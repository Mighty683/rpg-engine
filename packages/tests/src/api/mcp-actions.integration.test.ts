import { randomUUID } from "node:crypto";
import { expect, it } from "vite-plus/test";
import { createApiFixture, type ApiFixture } from "./fixtures.ts";
import { callMcpTool, issueMcpKey, mcpRpc } from "./mcp-fixture.ts";

const rollArgs = { kind: "free", dice: [10, 10], private: false };
type StreamReader = ReadableStreamDefaultReader<Uint8Array>;

async function stream(fixture: ApiFixture, actor: string, readers: StreamReader[]) {
  const response = await fixture.request(`/games/${fixture.ids.game}/events`, actor);
  expect(response.status).toBe(200);
  const reader = response.body!.getReader();
  readers.push(reader);
  const decoder = new TextDecoder();
  let buffer = "";
  return async function event() {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      while (!buffer.includes("\n\n")) {
        const { done, value } = await Promise.race([
          reader.read(),
          new Promise<never>((_, reject) => {
            timeout = setTimeout(() => reject(new Error("Expected a game event")), 1800);
          }),
        ]);
        clearTimeout(timeout);
        if (done) throw new Error("Game event stream ended");
        buffer += decoder.decode(value, { stream: true });
      }
      const end = buffer.indexOf("\n\n");
      const next = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      return next;
    } finally {
      clearTimeout(timeout);
    }
  };
}

async function actions(fixture: ApiFixture, actor = "gm") {
  const { secret, key } = await issueMcpKey(fixture, actor);
  const { game } = fixture.ids;
  const call = (name: string, args: Record<string, unknown> = {}) =>
    callMcpTool(fixture, secret, name, { gameId: game, ...args });
  return {
    key,
    secret,
    call,
    apply: (proposalId: string) => call("apply_proposal", { proposalId }),
  };
}

async function setActive(fixture: ApiFixture, active: boolean) {
  const { game, gmCharacter } = fixture.ids;
  const reply = await fixture.request(
    `/games/${game}/characters/${gmCharacter}/active`,
    "gm",
    "PUT",
    { active },
  );
  expect(reply.status).toBe(200);
}

async function seedNpc(fixture: ApiFixture) {
  const id = randomUUID();
  const npc = {
    name: "Hidden Guardian",
    relationship: "enemy",
    level: 20,
    visibility: "hidden",
    baseDice: { DEX: 6, INS: 8, MIG: 10, WLP: 12 },
    hp: { current: 11, max: 13 },
    mp: { current: 6, max: 8 },
    defense: 8,
    magicDefense: 9,
    notes: "Guarding the hidden vault",
    attacks: [
      {
        id: randomUUID(),
        name: "Rusty sword",
        reach: "melee",
        attributes: ["DEX", "MIG"],
        damageBonus: 4,
        damageType: "physical",
      },
    ],
  };
  const path = `/games/${fixture.ids.game}/npcs`;
  expect((await fixture.request(path, "gm", "POST", { id, npc })).status).toBe(201);
  return { id, npc, path };
}

it("MCP-API-07 prepares and applies each roll once, with post-commit audience-scoped hints", async () => {
  const f = await createApiFixture("mcp_roll_proposals");
  const readers: StreamReader[] = [];
  try {
    const { call, apply, key } = await actions(f);
    await seedNpc(f);
    const gm = await stream(f, "gm", readers);
    const player = await stream(f, "player", readers);
    expect(await gm()).toBe(": connected");
    expect(await player()).toBe(": connected");
    const publicRoll = await call("prepare_throw", { ...rollArgs, note: "Cross the bridge" });
    const privateRoll = await call("prepare_throw", {
      ...rollArgs,
      actor: "Hidden Guardian",
      note: "Hidden Guardian",
    });
    expect(publicRoll.isError).toBe(false);
    expect(privateRoll.isError).toBe(false);
    expect(publicRoll.data.preview).toMatchObject({
      private: false,
      setup: { note: "Cross the bridge" },
    });
    expect(privateRoll.data.preview).toMatchObject({ private: true, setup: { note: "" } });

    const ids = [publicRoll.data.proposalId, privateRoll.data.proposalId];
    const records = async () =>
      (
        await f.pool.query(
          "SELECT id, key_id, game_id, action, receipt, applied_at FROM mcp_action_proposals WHERE id=ANY($1) ORDER BY action->'input'->>'private'",
          [ids],
        )
      ).rows;
    const planned = await records();
    expect(planned).toMatchObject([
      {
        key_id: key.id,
        game_id: f.ids.game,
        action: { kind: "roll", input: { private: false } },
        receipt: null,
        applied_at: null,
      },
      {
        key_id: key.id,
        game_id: f.ids.game,
        action: { kind: "roll", input: { private: true } },
        receipt: null,
        applied_at: null,
      },
    ]);
    const rolls = () => f.pool.query("SELECT id, private, outcome FROM throws ORDER BY seq");
    expect((await rolls()).rowCount).toBe(0);
    const publicApplied = apply(ids[0]);
    const publicConcurrent = apply(ids[0]);
    expect(await gm()).toBe('data: {"type":"throws"}');
    expect((await rolls()).rows).toMatchObject([{ private: false }]);
    expect(await player()).toBe('data: {"type":"throws"}');
    const first = await publicApplied;
    expect(first).toMatchObject({
      isError: false,
      data: { kind: "roll", throw: { private: false } },
    });
    expect(await publicConcurrent).toEqual(first);
    expect(await apply(ids[0])).toEqual(first);

    const privateApplied = apply(ids[1]);
    expect(await gm()).toBe('data: {"type":"throws"}');
    expect((await rolls()).rows).toMatchObject([{ private: false }, { private: true }]);
    const second = await privateApplied;
    expect(second).toMatchObject({
      isError: false,
      data: { kind: "roll", throw: { private: true } },
    });
    expect(await apply(ids[1])).toEqual(second);
    expect((await records()).map(({ receipt }) => receipt)).toEqual([first.data, second.data]);

    const visibleReroll = await call("prepare_throw", {
      kind: "reroll",
      sourceThrowId: first.data.throw.id,
      private: true,
    });
    expect(visibleReroll.data).toMatchObject({
      proposalId: expect.any(String),
      preview: { private: true },
    });
    expect((await rolls()).rowCount).toBe(2);

    // The marker makes absence of extra or private hints deterministic without sleeping.
    await setActive(f, true);
    expect(await player()).toBe('data: {"type":"roster"}');
    expect(await gm()).toBe('data: {"type":"roster"}');
    const history = await (await f.request(`/games/${f.ids.game}/throws`, "player")).json();
    expect(history.throws.map(({ id }: { id: string }) => id)).toEqual([first.data.throw.id]);
    await f.pool.query("UPDATE games SET gm_account_id=$2 WHERE id=$1", [f.ids.game, f.ids.player]);
    expect(await apply(ids[1])).toMatchObject({
      isError: true,
      data: { code: "game_unavailable" },
    });
  } finally {
    await Promise.allSettled(readers.map((reader) => reader.cancel()));
    await f.cleanup();
  }
});

it("MCP-API-08 applies reviewed character and NPC changes with stable receipts and normal hints", async () => {
  const f = await createApiFixture("mcp_profile_proposals");
  const readers: StreamReader[] = [];
  try {
    await setActive(f, true);
    const { call, apply } = await actions(f);
    const { id: npcId, npc } = await seedNpc(f);
    const gm = await stream(f, "gm", readers);
    const player = await stream(f, "player", readers);
    expect(await gm()).toBe(": connected");
    expect(await player()).toBe(": connected");
    const charId = f.ids.gmCharacter;
    const profile = async () => ({
      character: (
        await f.pool.query("SELECT theme, revision FROM characters WHERE id=$1", [charId])
      ).rows[0],
      npc: (
        await f.pool.query(
          "SELECT current_hp, max_hp, current_mp, revision FROM npcs WHERE id=$1",
          [npcId],
        )
      ).rows[0],
      attacks: (await f.pool.query("SELECT id, name FROM npc_attacks WHERE npc_id=$1", [npcId]))
        .rows,
    });
    const before = await profile();
    const sheet = await call("prepare_character_edit", {
      id: charId,
      changes: { theme: "Reviewed theme" },
    });
    const creature = await call("prepare_npc_edit", { id: npcId, changes: { hpDelta: -4 } });
    expect(sheet.data.preview).toMatchObject({ changes: { theme: "Reviewed theme" } });
    expect(creature.data.preview).toMatchObject({ changes: { hp: { current: 7, max: 13 } } });
    expect(await profile()).toEqual(before);
    const sheetResult = await apply(sheet.data.proposalId);
    expect(sheetResult.data).toEqual({
      kind: "edit_character",
      characterId: charId,
      revision: before.character.revision + 1,
    });
    const npcResult = await apply(creature.data.proposalId);
    expect(npcResult.data).toEqual({ kind: "edit_npc", npcId, revision: before.npc.revision + 1 });
    expect(await apply(sheet.data.proposalId)).toEqual(sheetResult);
    expect(await apply(creature.data.proposalId)).toEqual(npcResult);
    expect(await profile()).toEqual({
      character: {
        ...before.character,
        theme: "Reviewed theme",
        revision: before.character.revision + 1,
      },
      npc: { ...before.npc, current_hp: 7, revision: before.npc.revision + 1 },
      attacks: [{ id: npc.attacks[0]!.id, name: "Rusty sword" }],
    });
    await setActive(f, false);
    for (const event of [gm, player]) {
      expect(await event()).toBe(`data: {"type":"sheet","characterId":"${charId}"}`);
      expect(await event()).toBe('data: {"type":"roster"}');
      expect(await event()).toBe('data: {"type":"npcs"}');
      expect(await event()).toBe('data: {"type":"roster"}');
    }
    expect((await f.pool.query("SELECT id FROM agent_turns")).rowCount).toBe(0);
  } finally {
    await Promise.allSettled(readers.map((reader) => reader.cancel()));
    await f.cleanup();
  }
});

it("MCP-API-09 rejects forged, stale or expired proposals and rolls back a failed receipt write", async () => {
  const f = await createApiFixture("mcp_proposal_guards");
  const readers: StreamReader[] = [];
  try {
    const { game, gm, gmCharacter, otherGame, player } = f.ids;
    const owner = await actions(f);
    const sibling = await actions(f);
    const outsider = await actions(f, "outsider");
    const revocable = await actions(f);
    const creature = await seedNpc(f);
    await f.pool.query("UPDATE npcs SET visibility='visible' WHERE id=$1", [creature.id]);
    const events = await stream(f, "gm", readers);
    expect(await events()).toBe(": connected");
    const prepareRoll = async (side = owner) =>
      (await side.call("prepare_throw", rollArgs)).data.proposalId;
    const proposalId = await prepareRoll();
    const publicNpc = await owner.call("prepare_throw", { ...rollArgs, actor: creature.npc.name });
    expect(publicNpc.data).toMatchObject({
      proposalId: expect.any(String),
      preview: { private: false },
    });
    await f.pool.query("UPDATE npcs SET visibility='hidden', revision=revision+1 WHERE id=$1", [
      creature.id,
    ]);
    expect(await owner.apply(publicNpc.data.proposalId)).toMatchObject({
      isError: true,
      data: { code: "stale_revision" },
    });
    const expiredId = await prepareRoll();
    const revokedId = await prepareRoll(revocable);
    expect(await sibling.apply(proposalId)).toMatchObject({
      isError: true,
      data: { code: "proposal_unavailable" },
    });
    expect(await outsider.apply(proposalId)).toMatchObject({
      isError: true,
      data: { code: "game_unavailable" },
    });
    await f.pool.query("UPDATE games SET gm_account_id=$2 WHERE id=$1", [otherGame, gm]);
    expect(await owner.call("apply_proposal", { gameId: otherGame, proposalId })).toMatchObject({
      isError: true,
      data: { code: "proposal_unavailable" },
    });
    expect(await owner.call("apply_proposal", { proposalId, private: true })).toMatchObject({
      isError: true,
      data: { code: "invalid_arguments" },
    });
    await f.pool.query(
      "UPDATE mcp_action_proposals SET expires_at=now()-interval '1 second' WHERE id=$1",
      [expiredId],
    );
    expect(await owner.apply(expiredId)).toMatchObject({
      isError: true,
      data: { code: "proposal_unavailable" },
    });
    expect((await f.request(`/account/mcp-keys/${revocable.key.id}`, "gm", "DELETE")).status).toBe(
      204,
    );
    const denied = await mcpRpc(f, revocable.secret, "tools/call", {
      name: "apply_proposal",
      arguments: { gameId: game, proposalId: revokedId },
    });
    expect(denied.status).toBe(401);
    await f.pool.query("UPDATE games SET gm_account_id=$2 WHERE id=$1", [game, player]);
    expect(await owner.apply(proposalId)).toMatchObject({
      isError: true,
      data: { code: "game_unavailable" },
    });
    await f.pool.query("UPDATE games SET gm_account_id=$2 WHERE id=$1", [game, gm]);

    await f.pool.query("UPDATE characters SET gm_active=true WHERE id=$1", [gmCharacter]);
    const edit = await owner.call("prepare_character_edit", {
      id: gmCharacter,
      changes: { theme: "Never applied" },
    });
    const editId = edit.data.proposalId;
    await f.pool.query("UPDATE characters SET gm_active=false WHERE id=$1", [gmCharacter]);
    expect(await owner.apply(editId)).toMatchObject({
      isError: true,
      data: { code: "target_unavailable" },
    });
    await f.pool.query("UPDATE characters SET gm_active=true, revision=revision+1 WHERE id=$1", [
      gmCharacter,
    ]);
    expect(await owner.apply(editId)).toMatchObject({
      isError: true,
      data: { code: "stale_revision" },
    });
    expect(
      (await f.pool.query("SELECT theme FROM characters WHERE id=$1", [gmCharacter])).rows[0].theme,
    ).toBeNull();

    await f.pool.query(`
      CREATE FUNCTION reject_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'fixture receipt failure'; END; $$;
      CREATE TRIGGER reject_receipt BEFORE UPDATE ON mcp_action_proposals
      FOR EACH ROW EXECUTE FUNCTION reject_receipt()
    `);
    expect(await owner.apply(proposalId)).toMatchObject({
      isError: true,
      data: { code: "tool_failed" },
    });
    expect((await f.pool.query("SELECT id FROM throws")).rowCount).toBe(0);
    expect(
      (
        await f.pool.query(
          "SELECT id FROM mcp_action_proposals WHERE receipt IS NOT NULL OR applied_at IS NOT NULL",
        )
      ).rowCount,
    ).toBe(0);
    await setActive(f, false);
    expect(await events()).toBe('data: {"type":"roster"}');
  } finally {
    await Promise.allSettled(readers.map((reader) => reader.cancel()));
    await f.cleanup();
  }
});
