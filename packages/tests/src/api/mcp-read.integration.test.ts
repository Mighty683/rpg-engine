import { randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";
import { expect, it, vi } from "vite-plus/test";
import { createApiFixture, csrfHeaders, readPersistedState, type ApiFixture } from "./fixtures.ts";
import {
  callMcpTool,
  issueMcpKey,
  legacyMcpVersion,
  mcpAccept,
  mcpRpc,
  readMcpEnvelope,
} from "./mcp-fixture.ts";

const keyPath = "/account/mcp-keys";
const postHeaders = { "content-type": "application/json", accept: mcpAccept };

async function gameState(fixture: ApiFixture) {
  return {
    ...(await readPersistedState(fixture)),
    throws: (await fixture.pool.query("SELECT id, private, outcome FROM throws ORDER BY id")).rows,
    turns: (await fixture.pool.query("SELECT id FROM agent_turns ORDER BY id")).rows,
    notes: (await fixture.pool.query("SELECT id, revision FROM game_note_entries ORDER BY id"))
      .rows,
    npcs: (await fixture.pool.query("SELECT id, revision FROM npcs ORDER BY id")).rows,
    proposals: (await fixture.pool.query("SELECT id FROM mcp_action_proposals ORDER BY id")).rows,
  };
}

it("MCP-API-02 rejects account-key and game access credential confusion", async () => {
  const configuredOrigin = "http://allowed.example";
  const f = await createApiFixture("mcp_credential_boundaries", { appOrigin: configuredOrigin });
  try {
    const foreign = await issueMcpKey(f, "outsider");
    const owner = await issueMcpKey(f, "gm");
    const before = (
      await f.pool.query("SELECT id, account_id, revoked_at FROM mcp_api_keys ORDER BY id")
    ).rows;
    const state = await gameState(f);
    const cookie = `rpg_session=${f.tokens.gm}`;
    const csrf = await csrfHeaders(f.origin, cookie);
    const headers = { origin: configuredOrigin, ...csrf };
    async function browser(path: string, method: string, proposed: Record<string, string>) {
      return fetch(`${f.origin}/api${path}`, { method, headers: proposed });
    }
    for (const [path, method] of [
      [keyPath, "GET"],
      [keyPath, "POST"],
      [`${keyPath}/${owner.key.id}`, "DELETE"],
    ] as const) {
      const anonymous =
        method === "GET"
          ? { origin: configuredOrigin }
          : { origin: configuredOrigin, ...(await csrfHeaders(f.origin)) };
      expect((await browser(path, method, anonymous)).status).toBe(401);
      expect(
        (await browser(path, method, { ...anonymous, authorization: `Bearer ${owner.secret}` }))
          .status,
      ).toBe(401);
    }
    for (const [path, method] of [
      [keyPath, "POST"],
      [`${keyPath}/${owner.key.id}`, "DELETE"],
    ] as const) {
      expect((await browser(path, method, { ...csrf })).status).toBe(403);
      expect(
        (await browser(path, method, { ...headers, origin: "http://denied.example" })).status,
      ).toBe(403);
      expect(
        (await browser(path, method, { origin: configuredOrigin, cookie: csrf.cookie })).status,
      ).toBe(403);
      expect((await browser(path, method, { ...headers, "x-csrf-token": "invalid" })).status).toBe(
        403,
      );
    }
    const foreignResponse = await browser(`${keyPath}/${foreign.key.id}`, "DELETE", headers);
    const unknownResponse = await browser(`${keyPath}/${randomUUID()}`, "DELETE", headers);
    expect(foreignResponse.status).toBe(404);
    expect(unknownResponse.status).toBe(404);
    expect(await foreignResponse.json()).toEqual(await unknownResponse.json());

    const probe = { jsonrpc: "2.0", id: 1, method: "tools/list" };
    for (const candidate of [
      { headers: { cookie } },
      { path: `?key=${encodeURIComponent(owner.secret)}` },
      { body: { ...probe, key: owner.secret } },
      { headers: { authorization: "Bearer incorrect-format" } },
    ]) {
      // Set the configured Host through Node's HTTP API without resolving it externally.
      const rejection = await new Promise<{
        status: number | undefined;
        challenge: string | undefined;
      }>((resolve, reject) => {
        const request = httpRequest(
          `${f.origin}/api/mcp${candidate.path ?? ""}`,
          {
            method: "POST",
            headers: { ...postHeaders, host: "allowed.example", ...candidate.headers },
          },
          (response) => {
            response.resume();
            resolve({
              status: response.statusCode,
              challenge: response.headers["www-authenticate"],
            });
          },
        );
        request.once("error", reject);
        request.end(JSON.stringify(candidate.body ?? probe));
      });
      expect(rejection).toEqual({ status: 401, challenge: "Bearer" });
    }
    expect(
      (await f.pool.query("SELECT id, account_id, revoked_at FROM mcp_api_keys ORDER BY id")).rows,
    ).toEqual(before);
    expect(await gameState(f)).toEqual(state);
  } finally {
    await f.cleanup();
  }
});

it("MCP-API-03 isolates revocation and cookie logout across active keys", async () => {
  const f = await createApiFixture("mcp_key_revocation");
  try {
    const revoked = await issueMcpKey(f, "gm");
    const sibling = await issueMcpKey(f, "gm");
    const revokePath = `${keyPath}/${revoked.key.id}`;
    const stamp = async () =>
      (await f.pool.query("SELECT revoked_at FROM mcp_api_keys WHERE id=$1", [revoked.key.id]))
        .rows[0]?.revoked_at;
    expect((await f.request(revokePath, "gm", "DELETE")).status).toBe(204);
    const first = await stamp();
    expect(first).toBeInstanceOf(Date);
    expect((await f.request(revokePath, "gm", "DELETE")).status).toBe(204);
    expect(await stamp()).toEqual(first);
    for (const secret of [revoked.secret, null, "invalid"]) {
      const response = await mcpRpc(f, secret, "tools/list");
      expect(response.status).toBe(401);
      expect(response.headers.get("www-authenticate")).toBe("Bearer");
      expect(await response.json()).toEqual({ error: { code: "ERR01" } });
    }
    expect((await mcpRpc(f, sibling.secret, "tools/list")).status).toBe(200);
    expect((await f.request("/auth/logout", "gm", "POST")).ok).toBe(true);
    expect((await f.request(keyPath, "gm")).status).toBe(401);
    expect((await mcpRpc(f, sibling.secret, "tools/list")).status).toBe(200);
  } finally {
    await f.cleanup();
  }
});

it("MCP-API-04 serves both stateless protocol revisions and enforces transport boundaries", async () => {
  vi.stubEnv("AGENT_ENABLED", "false");
  const f = await createApiFixture("mcp_transport", {
    application: { mcpLimits: { accountLimit: 10, addressLimit: 2 } },
  });
  try {
    const { secret } = await issueMcpKey(f, "gm");
    const before = await gameState(f);
    const initialize = await mcpRpc(f, secret, "initialize", {
      protocolVersion: legacyMcpVersion,
      capabilities: {},
      clientInfo: { name: "integration-tests", version: "1" },
    });
    expect(initialize.status).toBe(200);
    expect((await readMcpEnvelope(initialize)).result.protocolVersion).toBe(legacyMcpVersion);
    const initialized = await mcpRpc(f, secret, "notifications/initialized", {}, { id: null });
    expect(initialized.status).toBe(202);
    expect(await initialized.text()).toBe("");
    for (const modern of [false, true]) {
      const list = await mcpRpc(f, secret, "tools/list", {}, { modern });
      expect(list.status).toBe(200);
      expect(list.headers.get("content-type")).toContain(
        modern ? "application/json" : "text/event-stream",
      );
      expect(list.headers.get("mcp-session-id")).toBeNull();
      expect((await readMcpEnvelope(list)).result.tools).toContainEqual(
        expect.objectContaining({
          name: "list_games",
          annotations: expect.objectContaining({ readOnlyHint: true }),
        }),
      );
      const call = await mcpRpc(
        f,
        secret,
        "tools/call",
        { name: "list_games", arguments: {} },
        { modern },
      );
      expect((await readMcpEnvelope(call)).result.structuredContent.games).toEqual([
        expect.objectContaining({ id: f.ids.game }),
      ]);
    }
    for (const method of ["GET", "DELETE"]) {
      const response = await fetch(`${f.origin}/api/mcp`, {
        method,
        headers: { accept: mcpAccept },
      });
      expect(response.status).toBe(405);
      expect(response.headers.get("allow")).toBe("POST");
    }
    expect(
      (
        await mcpRpc(
          f,
          secret,
          "tools/list",
          {},
          { modern: true, headers: { "mcp-method": "tools/call" } },
        )
      ).status,
    ).toBe(400);
    expect(
      (await mcpRpc(f, secret, "tools/list", {}, { headers: { origin: "https://denied.example" } }))
        .status,
    ).toBe(403);
    expect((await mcpRpc(f, secret, "tools/list", {}, { headers: { origin: "" } })).status).toBe(
      403,
    );
    const hostStatus = await new Promise<number | undefined>((resolve, reject) => {
      const request = httpRequest(
        `${f.origin}/api/mcp`,
        { method: "GET", headers: { host: "denied.example" } },
        (response) => {
          response.resume();
          resolve(response.statusCode);
        },
      );
      request.once("error", reject);
      request.end();
    });
    expect(hostStatus).toBe(403);
    const oversized = await fetch(`${f.origin}/api/mcp`, {
      method: "POST",
      headers: { ...postHeaders, authorization: `Bearer ${secret}` },
      body: JSON.stringify({ pad: "x".repeat(96 * 1024) }),
    });
    expect(oversized.status).toBe(413);
    for (let attempt = 0; attempt < 3; attempt++) {
      const response = await mcpRpc(f, null, "tools/list");
      expect(response.status).toBe(attempt < 2 ? 401 : 429);
      if (attempt === 2) expect(Number(response.headers.get("retry-after"))).toBeGreaterThan(0);
    }
    for (let attempt = 0; attempt < 4; attempt++) {
      const response = await mcpRpc(f, secret, "tools/list");
      expect(response.status).toBe(attempt < 3 ? 200 : 429);
      if (attempt === 3) expect(Number(response.headers.get("retry-after"))).toBeGreaterThan(0);
    }
    expect(await gameState(f)).toEqual(before);
  } finally {
    await f.cleanup();
  }
});

it("MCP-API-05 discovers only current GM games with stable paging", async () => {
  const f = await createApiFixture("mcp_game_scope");
  try {
    const gm = await issueMcpKey(f, "gm");
    const player = await issueMcpKey(f, "player");
    const extra = Array.from({ length: 51 }, () => randomUUID());
    // Dates differ within one millisecond, which exercises the full SQL cursor precision.
    await f.pool.query(
      `INSERT INTO games (id,name,system_id,gm_account_id,created_at)
       SELECT id,'MCP game','fabula-ultima',$2,'2030-01-01T00:00:00Z'::timestamptz + n * interval '1 microsecond'
       FROM unnest($1::uuid[]) WITH ORDINALITY AS seed(id,n)`,
      [extra, f.ids.gm],
    );
    await f.pool.query(
      "INSERT INTO players (id, game_id, account_id, name) VALUES ($1,$2,$3,'MCP GM as a player')",
      [randomUUID(), f.ids.otherGame, f.ids.gm],
    );
    const first = (await callMcpTool(f, gm.secret, "list_games")).data;
    expect(first.games.map((game: { id: string }) => game.id)).toEqual(extra.slice(1).reverse());
    expect(first.nextCursor).toBeTypeOf("string");
    const second = (await callMcpTool(f, gm.secret, "list_games", { cursor: first.nextCursor }))
      .data;
    expect(second.games.map((game: { id: string }) => game.id)).toEqual([extra[0], f.ids.game]);
    expect(second.nextCursor).toBeNull();
    expect((await callMcpTool(f, player.secret, "list_games")).data).toEqual({
      games: [],
      nextCursor: null,
    });
    for (const id of [f.ids.game, extra[0]!])
      expect((await callMcpTool(f, gm.secret, "get_table", { gameId: id })).isError).toBe(false);
    const inaccessible = await callMcpTool(f, gm.secret, "get_table", { gameId: f.ids.otherGame });
    expect(inaccessible).toMatchObject({ isError: true, data: { code: "game_unavailable" } });
    expect(await callMcpTool(f, gm.secret, "get_table", { gameId: randomUUID() })).toEqual(
      inaccessible,
    );
    expect(await callMcpTool(f, gm.secret, "list_games", { cursor: "invalid" })).toMatchObject({
      isError: true,
      data: { code: "invalid_arguments" },
    });
    const state = await gameState(f);
    await f.pool.query("UPDATE games SET gm_account_id=$2 WHERE id=$1", [f.ids.game, f.ids.player]);
    expect(await callMcpTool(f, gm.secret, "get_table", { gameId: f.ids.game })).toEqual(
      inaccessible,
    );
    expect((await callMcpTool(f, player.secret, "get_table", { gameId: f.ids.game })).isError).toBe(
      false,
    );
    expect((await callMcpTool(f, player.secret, "list_games")).data.games).toEqual([
      expect.objectContaining({ id: f.ids.game }),
    ]);
    expect(
      (await callMcpTool(f, gm.secret, "list_games", { cursor: first.nextCursor })).data.games,
    ).toEqual([expect.objectContaining({ id: extra[0] })]);
    expect(await gameState(f)).toEqual(state);
  } finally {
    await f.cleanup();
  }
});

it("MCP-API-06 reuses active table, visibility and note search projections", async () => {
  vi.stubEnv("AGENT_ENABLED", "false");
  const f = await createApiFixture("mcp_read_projections");
  try {
    const { ids, pool } = f;
    const { secret } = await issueMcpKey(f, "gm");
    await pool.query("UPDATE characters SET gm_active=true WHERE id=$1", [ids.gmCharacter]);
    const npcId = randomUUID();
    const noteId = randomUUID();
    const foreignNoteId = randomUUID();
    const npc = {
      name: "Hidden Sentinel",
      relationship: "enemy",
      visibility: "hidden",
      level: 20,
      baseDice: { DEX: 6, INS: 8, MIG: 10, WLP: 12 },
      hp: { current: 10, max: 10 },
      mp: { current: 5, max: 5 },
      defense: 8,
      magicDefense: 8,
      notes: "Sentinel GM context",
      attacks: [],
    };
    expect(
      (await f.request(`/games/${ids.game}/npcs`, "gm", "POST", { id: npcId, npc })).status,
    ).toBe(201);
    for (const [gameId, actor, id] of [
      [ids.game, "gm", noteId],
      [ids.otherGame, "outsider", foreignNoteId],
    ] as const) {
      const response = await f.request(`/games/${gameId}/notes`, actor, "POST", {
        id,
        title: "Sentinel location",
        content: { ops: [{ insert: "The sentinel is in the northeast tower.\n" }] },
      });
      expect(response.status).toBe(201);
    }
    async function roll(actor: string, privateRoll: boolean, characterId: string) {
      const response = await f.request(`/games/${ids.game}/throws`, actor, "POST", {
        sourceThrowId: null,
        private: privateRoll,
        setup: {
          type: "free",
          characterId,
          dice: [8, 6],
          modifier: 0,
          redDice: [],
          redModifier: 0,
          note: "",
        },
      });
      expect(response.status).toBe(201);
      return (await response.json()).throw.id;
    }
    const publicId = await roll("gm", false, "gm");
    const ownPrivate = await roll("gm", true, "gm");
    const peerPrivateResponse = await f.request(`/games/${ids.game}/throws`, "player", "POST", {
      sourceThrowId: null,
      private: true,
      setup: {
        type: "attribute",
        characterId: ids.playerCharacter,
        expectedRevision: 0,
        attributes: ["DEX"],
        dice: {},
        modifier: 0,
        redDice: [],
        redModifier: 0,
        note: "",
      },
    });
    expect(peerPrivateResponse.status).toBe(201);
    const otherPrivate = (await peerPrivateResponse.json()).throw.id;
    await pool.query("UPDATE players SET active_character_id=NULL WHERE id=$1", [ids.member]);
    const state = await gameState(f);
    const call = (name: string, params = {}) =>
      callMcpTool(f, secret, name, { gameId: ids.game, ...params });
    expect(await call("get_table")).toEqual({
      isError: false,
      data: {
        party: [{ id: ids.gmCharacter, name: "GM sheet" }],
        npcs: [{ id: npcId, name: "Hidden Sentinel", relationship: "enemy" }],
      },
    });
    expect(
      (
        await call("read_character", {
          id: ids.gmCharacter,
          sections: ["stats", "skills", "equipment"],
        })
      ).data,
    ).toMatchObject({ id: ids.gmCharacter, name: "GM sheet", level: 5 });
    for (const unavailable of [ids.playerCharacter, ids.foreignCharacter])
      expect((await call("read_character", { id: unavailable, sections: ["stats"] })).data).toEqual(
        { found: false },
      );
    expect(
      await call("read_character", { id: ids.gmCharacter, sections: ["unknown"] }),
    ).toMatchObject({ isError: true, data: { code: "invalid_arguments" } });
    const npcWithoutNotes = (await call("read_npc", { id: npcId })).data;
    expect(npcWithoutNotes).toMatchObject({ id: npcId, view: "gm", name: "Hidden Sentinel" });
    expect(npcWithoutNotes).not.toHaveProperty("notes");
    expect((await call("read_npc", { id: npcId, includeNotes: true })).data.notes).toBe(
      "Sentinel GM context",
    );
    const hits = (await call("search_notes", { query: "northeast tower" })).data;
    expect(hits.semanticStatus).toBe("unavailable");
    expect(hits.matches).toMatchObject([{ entryId: noteId, source: "literal" }]);
    const notes = (await call("get_notes", { entryIds: [noteId, foreignNoteId] })).data;
    expect(notes).toMatchObject({
      entries: [{ entryId: noteId }],
      missingEntryIds: [foreignNoteId],
    });
    const throws = (await call("read_throws")).data.result;
    expect(throws.map((record: { id: string }) => record.id)).toEqual([publicId, ownPrivate]);
    expect(throws.some((record: { id: string }) => record.id === otherPrivate)).toBe(false);
    const inaccessibleReroll = await call("prepare_throw", {
      kind: "reroll",
      private: false,
      sourceThrowId: otherPrivate,
    });
    expect(inaccessibleReroll).toEqual(
      await call("prepare_throw", {
        kind: "reroll",
        private: false,
        sourceThrowId: randomUUID(),
      }),
    );
    expect(inaccessibleReroll.data).toEqual({ reason: "The source throw is unavailable." });
    expect(await gameState(f)).toEqual(state);
  } finally {
    await f.cleanup();
  }
});
