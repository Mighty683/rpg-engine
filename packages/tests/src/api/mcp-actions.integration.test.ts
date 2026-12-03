import { randomUUID } from "node:crypto";
import { expect, it } from "vite-plus/test";
import { createApiFixture, type ApiFixture } from "./fixtures.ts";
import { openGameEventStream, type StreamReader } from "./game-event-fixture.ts";
import { callMcpTool, issueMcpKey, mcpRpc } from "./mcp-fixture.ts";

const rollArgs = { kind: "free", dice: [10, 10], private: false };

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
    applyAutomatically: (proposalId: string) =>
      call("apply_proposal", { proposalId, approval: "automatic" }),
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
    const gm = await openGameEventStream(f, "gm", readers);
    const player = await openGameEventStream(f, "player", readers);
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

it("GMA-API-02 shares MCP mode across keys and GM games while preserving Agent mode", async () => {
  const f = await createApiFixture("mcp_approval_modes");
  try {
    const { game, gm, otherGame } = f.ids;
    await f.pool.query("UPDATE games SET gm_account_id=$2 WHERE id=$1", [otherGame, gm]);
    const owner = await actions(f);
    const sibling = await actions(f);
    const player = await actions(f, "player");
    const outsider = await actions(f, "outsider");
    const mode = (secret: string) => callMcpTool(f, secret, "get_approval_mode");
    const setMode = (secret: string, approvalMode: string) =>
      callMcpTool(f, secret, "set_approval_mode", { approvalMode });

    expect(await mode(owner.secret)).toMatchObject({
      isError: false,
      data: { approvalMode: "manual_review" },
    });
    expect(
      await callMcpTool(f, owner.secret, "set_approval_mode", {
        approvalMode: "auto_approval",
        surface: "agent",
      }),
    ).toMatchObject({ isError: true, data: { code: "invalid_arguments" } });
    const agentWrite = await f.request("/account/agent-settings/agent", "gm", "PUT", {
      approvalMode: "auto_approval",
    });
    expect(agentWrite.status).toBe(200);
    for (const gameId of [game, otherGame]) {
      expect(await owner.call("prepare_throw", { ...rollArgs, gameId })).toMatchObject({
        isError: false,
        data: { approval: "manual" },
      });
    }

    expect(await setMode(owner.secret, "auto_approval")).toMatchObject({
      isError: false,
      data: { approvalMode: "auto_approval" },
    });
    expect(await mode(sibling.secret)).toEqual(await mode(owner.secret));
    async function expectAccountModes(agentApprovalMode: string, mcpApprovalMode: string) {
      const response = await f.request("/account/agent-settings", "gm");
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ agentApprovalMode, mcpApprovalMode });
    }
    await expectAccountModes("auto_approval", "auto_approval");
    expect(
      (
        await f.request("/account/agent-settings/agent", "gm", "PUT", {
          approvalMode: "manual_review",
        })
      ).status,
    ).toBe(200);
    for (const gameId of [game, otherGame]) {
      const prepared = await sibling.call("prepare_throw", { ...rollArgs, gameId });
      expect(prepared).toMatchObject({ isError: false, data: { approval: "automatic" } });
      expect(
        await sibling.call("apply_proposal", {
          gameId,
          proposalId: prepared.data.proposalId,
          approval: "automatic",
        }),
      ).toMatchObject({ isError: false, data: { kind: "roll" } });
    }
    expect(await mode(player.secret)).toMatchObject({ data: { approvalMode: "manual_review" } });
    for (const restricted of [player, outsider]) {
      expect((await setMode(restricted.secret, "auto_approval")).isError).toBe(false);
      expect(await restricted.call("prepare_throw", rollArgs)).toMatchObject({
        isError: true,
        data: { code: "game_unavailable" },
      });
    }
    expect((await setMode(sibling.secret, "manual_review")).isError).toBe(false);
    await expectAccountModes("manual_review", "manual_review");
    const savedRolls = await f.pool.query("SELECT game_id FROM throws");
    expect(savedRolls.rows).toHaveLength(2);
    expect(savedRolls.rows).toEqual(
      expect.arrayContaining([{ game_id: game }, { game_id: otherGame }]),
    );
    for (const gameId of [game, otherGame]) {
      expect(await owner.call("prepare_throw", { ...rollArgs, gameId })).toMatchObject({
        isError: false,
        data: { approval: "manual" },
      });
    }
    expect((await f.request(`/account/mcp-keys/${sibling.key.id}`, "gm", "DELETE")).status).toBe(
      204,
    );
    for (const [name, args] of [
      ["get_approval_mode", {}],
      ["set_approval_mode", { approvalMode: "auto_approval" }],
    ]) {
      const denied = await mcpRpc(f, sibling.secret, "tools/call", { name, arguments: args });
      expect(denied.status).toBe(401);
    }
    await expectAccountModes("manual_review", "manual_review");
  } finally {
    await f.cleanup();
  }
});

it("GMA-API-05 binds automatic MCP proposals to their own mode and commits once", async () => {
  const f = await createApiFixture("mcp_automatic_proposals");
  const readers: StreamReader[] = [];
  try {
    const owner = await actions(f);
    const sibling = await actions(f);
    const { id: npcId } = await seedNpc(f);
    const events = await openGameEventStream(f, "gm", readers);
    expect(await events()).toBe(": connected");
    const setMode = async (approvalMode: string) => {
      const result = await callMcpTool(f, owner.secret, "set_approval_mode", { approvalMode });
      expect(result).toEqual({ isError: false, data: { approvalMode } });
    };
    const prepareRoll = (note: string) => owner.call("prepare_throw", { ...rollArgs, note });
    const prepareManual = await prepareRoll("Needs manual review");
    expect(prepareManual.data.approval).toBe("manual");
    const manualId = prepareManual.data.proposalId;

    await setMode("auto_approval");
    const expectManualReview = async (proposalId: string) => {
      expect(await owner.applyAutomatically(proposalId)).toMatchObject({
        isError: true,
        data: { code: "manual_review_required" },
      });
    };
    await expectManualReview(manualId);
    const preparedRoll = await prepareRoll("Automatic roll");
    expect(preparedRoll.data.approval).toBe("automatic");
    const rollId = preparedRoll.data.proposalId;
    const preparedEdit = await owner.call("prepare_npc_edit", {
      id: npcId,
      changes: { hpDelta: -4 },
    });
    expect(preparedEdit.data.approval).toBe("automatic");
    const editId = preparedEdit.data.proposalId;
    const stale = await prepareRoll("Invalidated on disable");
    const staleId = stale.data.proposalId;

    expect(
      (
        await f.request("/account/agent-settings/agent", "gm", "PUT", {
          approvalMode: "auto_approval",
        })
      ).status,
    ).toBe(200);
    expect(await sibling.applyAutomatically(rollId)).toMatchObject({
      isError: true,
      data: { code: "proposal_unavailable" },
    });
    const [roll, retry] = await Promise.all([
      owner.applyAutomatically(rollId),
      owner.applyAutomatically(rollId),
    ]);
    expect(roll).toMatchObject({ isError: false, data: { kind: "roll" } });
    expect(retry).toEqual(roll);
    expect(await events()).toBe('data: {"type":"throws"}');
    const edit = await owner.applyAutomatically(editId);
    expect(edit).toMatchObject({ isError: false, data: { kind: "edit_npc", npcId } });
    expect(await events()).toBe('data: {"type":"npcs"}');

    await setMode("manual_review");
    expect(await owner.applyAutomatically(rollId)).toEqual(roll);
    expect(await owner.applyAutomatically(editId)).toEqual(edit);
    await expectManualReview(staleId);
    await setMode("auto_approval");
    await expectManualReview(staleId);
    expect(
      (
        await f.pool.query("SELECT receipt, applied_at FROM mcp_action_proposals WHERE id=$1", [
          staleId,
        ])
      ).rows,
    ).toEqual([{ receipt: null, applied_at: null }]);
    expect((await f.pool.query("SELECT game_id FROM throws")).rows).toEqual([
      { game_id: f.ids.game },
    ]);
    expect((await f.pool.query("SELECT current_hp FROM npcs WHERE id=$1", [npcId])).rows).toEqual([
      { current_hp: 7 },
    ]);
    expect(
      (
        await f.pool.query(
          "SELECT receipt FROM mcp_action_proposals WHERE id=$1 OR id=$2 ORDER BY receipt->>'kind'",
          [editId, rollId],
        )
      ).rows,
    ).toEqual([{ receipt: edit.data }, { receipt: roll.data }]);

    expect((await owner.apply(manualId)).isError).toBe(false);
    expect(await events()).toBe('data: {"type":"throws"}');
    await setActive(f, true);
    expect(await events()).toBe('data: {"type":"roster"}');
    await f.pool.query("UPDATE games SET gm_account_id=$2 WHERE id=$1", [f.ids.game, f.ids.player]);
    expect(await owner.applyAutomatically(rollId)).toMatchObject({
      isError: true,
      data: { code: "game_unavailable" },
    });
    await f.pool.query("UPDATE games SET gm_account_id=$2 WHERE id=$1", [f.ids.game, f.ids.gm]);
    expect((await f.request(`/account/mcp-keys/${owner.key.id}`, "gm", "DELETE")).status).toBe(204);
    expect(
      (
        await mcpRpc(f, owner.secret, "tools/call", {
          name: "apply_proposal",
          arguments: { gameId: f.ids.game, proposalId: rollId, approval: "automatic" },
        })
      ).status,
    ).toBe(401);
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
    const gm = await openGameEventStream(f, "gm", readers);
    const player = await openGameEventStream(f, "player", readers);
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
    const events = await openGameEventStream(f, "gm", readers);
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
