import { randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";
import { expect, it, vi } from "vite-plus/test";
import {
  gameTableResourceUri,
  loadCharacterEditView,
  loadGameTableView,
} from "../../../backend/src/modules/mcp/character-edit-resource.ts";
import { createApiFixture, csrfHeaders, readPersistedState, type ApiFixture } from "./fixtures.ts";
import {
  callMcpTool,
  issueMcpKey,
  legacyMcpVersion,
  mcpAccept,
  mcpRpc,
  modernMcpVersion,
  readMcpEnvelope,
} from "./mcp-fixture.ts";

const keyPath = "/account/mcp-keys";
const postHeaders = { "content-type": "application/json", accept: mcpAccept };
const viewUri = "ui://rpg-engine/character-edit/v1";
const viewMimeType = "text/html;profile=mcp-app";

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

it("API-01 and API-14 discover and read the packaged views with both MCP revisions", async () => {
  const f = await createApiFixture("mcp_apps_discovery", {
    application: { characterEditView: loadCharacterEditView(), gameTableView: loadGameTableView() },
  });
  try {
    const { secret } = await issueMcpKey(f, "gm");
    const other = await issueMcpKey(f, "outsider");
    const before = await gameState(f);
    const initialize = await mcpRpc(f, secret, "initialize", {
      protocolVersion: legacyMcpVersion,
      capabilities: {},
      clientInfo: { name: "integration-tests", version: "1" },
    });
    expect(initialize.status).toBe(200);
    expect((await readMcpEnvelope(initialize)).result).toMatchObject({
      protocolVersion: legacyMcpVersion,
      capabilities: { resources: {} },
    });
    const discover = await mcpRpc(f, secret, "server/discover", {}, { modern: true });
    expect(discover.status).toBe(200);
    expect((await readMcpEnvelope(discover)).result).toMatchObject({
      supportedVersions: [modernMcpVersion],
      capabilities: { resources: {} },
    });
    for (const modern of [false, true]) {
      const tools = await mcpRpc(f, secret, "tools/list", {}, { modern });
      expect(tools.status).toBe(200);
      expect(tools.headers.get("mcp-session-id")).toBeNull();
      const {
        result: { tools: descriptors },
      } = await readMcpEnvelope(tools);
      for (const { name, _meta } of descriptors) {
        expect(_meta.ui).toEqual(
          name === "prepare_character_edit"
            ? { resourceUri: viewUri, visibility: ["model"] }
            : name === "apply_proposal"
              ? { visibility: ["model", "app"] }
              : [
                    "present_table",
                    "get_table",
                    "read_character",
                    "read_throws",
                    "search_notes",
                    "prepare_throw",
                  ].includes(name)
                ? {
                    resourceUri: gameTableResourceUri,
                    visibility: name === "get_table" ? ["model", "app"] : ["model"],
                  }
                : { visibility: ["model"] },
        );
      }
      expect(descriptors.map(({ name }: { name: string }) => name)).toEqual(
        expect.arrayContaining(["prepare_character_edit", "apply_proposal", "set_approval_mode"]),
      );

      const resources = await mcpRpc(f, secret, "resources/list", {}, { modern });
      expect(resources.status).toBe(200);
      expect((await readMcpEnvelope(resources)).result.resources).toEqual([
        expect.objectContaining({ uri: viewUri, mimeType: viewMimeType }),
        expect.objectContaining({ uri: gameTableResourceUri, mimeType: viewMimeType }),
      ]);
      for (const uri of [viewUri, gameTableResourceUri]) {
        const resource = await mcpRpc(f, secret, "resources/read", { uri }, { modern });
        expect(resource.status).toBe(200);
        expect(resource.headers.get("cache-control")).toBe("no-store");
        const {
          result: { contents },
        } = await readMcpEnvelope(resource);
        expect(contents).toEqual([
          {
            uri,
            mimeType: viewMimeType,
            text: expect.stringContaining('<main id="blocks"'),
            _meta: {
              ui: {
                prefersBorder: false,
                csp: {
                  connectDomains: [],
                  resourceDomains: [],
                  frameDomains: [],
                  baseUriDomains: [],
                },
              },
            },
          },
        ]);
        const { text } = contents[0];
        expect(text).toContain("<!doctype html>");
        expect(text).toContain("<style>");
        expect(text).toContain("<script>");
        expect(text).not.toMatch(/<(?:script|img|link)\b[^>]*(?:src|href)\s*=/i);
        for (const privateValue of [
          secret,
          other.secret,
          f.ids.game,
          f.ids.gmCharacter,
          "GM sheet",
        ])
          expect(text).not.toContain(privateValue);
        const otherResource = await mcpRpc(f, other.secret, "resources/read", { uri }, { modern });
        expect(otherResource.status).toBe(200);
        expect((await readMcpEnvelope(otherResource)).result.contents[0].text).toBe(text);
      }
    }
    expect(await gameState(f)).toEqual(before);
  } finally {
    await f.cleanup();
  }
});

it("API-02 guards resource reads and preserves the resource-not-found error", async () => {
  const f = await createApiFixture("mcp_apps_read_errors", {
    application: { characterEditView: loadCharacterEditView(), gameTableView: loadGameTableView() },
  });
  try {
    const { secret, key } = await issueMcpKey(f, "gm");
    const before = await gameState(f);
    const unknownUri = "ui://rpg-engine/character-edit/v2";
    for (const modern of [false, true]) {
      const unknown = await mcpRpc(f, secret, "resources/read", { uri: unknownUri }, { modern });
      expect(unknown.status).toBe(200);
      expect(await readMcpEnvelope(unknown)).toMatchObject({
        error: { code: -32602, data: { uri: unknownUri } },
      });
    }
    const invalidRouting: NonNullable<Parameters<typeof mcpRpc>[4]>[] = [
      { omitHeaders: ["mcp-name"] },
      { headers: { "mcp-name": unknownUri } },
      { omitHeaders: ["mcp-method"] },
      { headers: { "mcp-method": "resources/list" } },
    ];
    for (const options of invalidRouting) {
      const response = await mcpRpc(
        f,
        secret,
        "resources/read",
        { uri: viewUri },
        { modern: true, ...options },
      );
      expect(response.status).toBe(400);
      expect(await readMcpEnvelope(response)).toMatchObject({ error: { code: -32020 } });
    }
    expect((await f.request(`${keyPath}/${key.id}`, "gm", "DELETE")).status).toBe(204);
    for (const invalid of [null, secret]) {
      for (const uri of [viewUri, gameTableResourceUri]) {
        const unauthorized = await mcpRpc(f, invalid, "resources/read", { uri }, { modern: true });
        expect(unauthorized.status).toBe(401);
        expect(unauthorized.headers.get("www-authenticate")).toBe("Bearer");
        expect(await unauthorized.json()).toEqual({ error: { code: "ERR01" } });
      }
    }
    expect(await gameState(f)).toEqual(before);
  } finally {
    await f.cleanup();
  }
});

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

it("API-09, API-10 and API-11 reuse active table, visibility and note search projections", async () => {
  vi.stubEnv("AGENT_ENABLED", "false");
  const f = await createApiFixture("mcp_read_projections");
  try {
    const { ids, pool } = f;
    const { secret } = await issueMcpKey(f, "gm");
    await pool.query("UPDATE characters SET gm_active=true WHERE id=$1", [ids.gmCharacter]);
    const activePartyCall = () => callMcpTool(f, secret, "get_table", { gameId: ids.game });
    const characterCall = (id: string) =>
      callMcpTool(f, secret, "read_character", { gameId: ids.game, id, sections: ["stats"] });
    const emptyCharacter = { blocks: [{ type: "character-card", character: null }] };
    const { data: active } = await activePartyCall();
    expect(
      active.presentation.blocks.map((block: { character: { id: string } }) => block.character.id),
    ).toEqual(active.party.map((member: { id: string }) => member.id));
    expect(active.party.map((member: { id: string }) => member.id)).toEqual(
      expect.arrayContaining([ids.gmCharacter, ids.playerCharacter]),
    );
    expect((await characterCall("Player sheet")).data).toMatchObject({
      id: ids.playerCharacter,
      presentation: { blocks: [{ character: { id: ids.playerCharacter } }] },
    });
    expect((await characterCall("nonexistent character")).data.presentation).toEqual(
      emptyCharacter,
    );
    await pool.query("UPDATE characters SET name='GM sheet' WHERE id=$1", [ids.playerCharacter]);
    expect((await characterCall("GM sheet")).data.presentation).toEqual(emptyCharacter);
    await pool.query("UPDATE characters SET name='Player sheet' WHERE id=$1", [
      ids.playerCharacter,
    ]);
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
    expect((await callMcpTool(f, secret, "read_throws", { gameId: ids.game })).data).toEqual({
      result: [],
      presentation: { blocks: [{ type: "roll-history", rolls: [] }] },
    });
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
    expect(await call("get_table")).toMatchObject({
      isError: false,
      data: {
        party: [{ id: ids.gmCharacter, name: "GM sheet" }],
        npcs: [{ id: npcId, name: "Hidden Sentinel", relationship: "enemy" }],
        presentation: { blocks: [{ type: "character-card", character: { id: ids.gmCharacter } }] },
      },
    });
    expect(
      (
        await call("read_character", {
          id: ids.gmCharacter,
          sections: ["stats", "skills", "equipment"],
        })
      ).data,
    ).toMatchObject({
      id: ids.gmCharacter,
      name: "GM sheet",
      level: 5,
      presentation: { blocks: [{ type: "character-card", character: { id: ids.gmCharacter } }] },
    });
    for (const unavailable of [ids.playerCharacter, ids.foreignCharacter])
      expect((await call("read_character", { id: unavailable, sections: ["stats"] })).data).toEqual(
        { found: false, presentation: { blocks: [{ type: "character-card", character: null }] } },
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
    expect(hits.presentation.blocks).toMatchObject([
      {
        type: "note-results",
        query: "northeast tower",
        semanticStatus: "unavailable",
        matchCount: 1,
        notes: [
          { id: noteId, source: "literal", excerpt: expect.stringContaining("northeast tower") },
        ],
      },
    ]);
    expect(
      (await call("search_notes", { query: "unmatched string" })).data.presentation.blocks[0],
    ).toMatchObject({ notes: [], matchCount: 0 });
    const notes = (await call("get_notes", { entryIds: [noteId, foreignNoteId] })).data;
    expect(notes).toMatchObject({
      entries: [{ entryId: noteId }],
      missingEntryIds: [foreignNoteId],
    });
    const history = (await call("read_throws")).data;
    const throws = history.result;
    expect(history.presentation.blocks).toMatchObject([
      {
        type: "roll-history",
        rolls: [
          { id: publicId, private: false, outcome: throws[0].outcome, canRemove: false },
          { id: ownPrivate, private: true, outcome: throws[1].outcome, canRemove: false },
        ],
      },
    ]);
    expect(history.presentation.blocks[0].rolls[0]).not.toHaveProperty("createdAt");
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
    await pool.query("UPDATE characters SET gm_active=false WHERE id=$1", [ids.gmCharacter]);
    expect((await activePartyCall()).data.presentation).toEqual({ blocks: [] });
  } finally {
    await f.cleanup();
  }
});

it("API-11 reports semantic matches and indexing independently from the match count", async () => {
  const vector = [1, ...Array<number>(1023).fill(0)];
  const f = await createApiFixture("mcp_notes_card_coverage", {
    application: { noteEmbeddings: { embed: async () => [vector] } },
  });
  const title = "River crossing";
  const content = { ops: [{ insert: "The brass compass was under the bridge.\n" }] };
  try {
    const { secret } = await issueMcpKey(f, "gm");
    const { ids, pool } = f;
    const note = randomUUID();
    const foreign = randomUUID();
    for (const [id, gameId] of [
      [note, ids.game],
      [foreign, ids.otherGame],
    ]) {
      await pool.query(
        "INSERT INTO game_note_entries(id,game_id,title,content,text_fingerprint) VALUES ($1,$2,$3,$4,'fixture')",
        [id, gameId, title, content],
      );
    }
    const search = async () =>
      (
        await callMcpTool(f, secret, "search_notes", {
          gameId: ids.game,
          query: "navigation",
        })
      ).data.presentation.blocks;
    expect(await search()).toMatchObject([
      { semanticStatus: "indexing", matchCount: 0, notes: [] },
    ]);
    for (const [id, gameId] of [
      [note, ids.game],
      [foreign, ids.otherGame],
    ]) {
      await pool.query(
        "INSERT INTO game_note_passages(game_id,entry_id,ordinal,passage_text,text_fingerprint,embedding) VALUES ($1,$2,0,$3,'fixture',$4::vector)",
        [gameId, id, "The brass compass was under the bridge.", JSON.stringify(vector)],
      );
    }
    const before = await gameState(f);
    expect(await search()).toMatchObject([
      {
        semanticStatus: "ready",
        matchCount: 1,
        notes: [
          {
            id: note,
            title,
            excerpt: "The brass compass was under the bridge.",
            source: "semantic",
          },
        ],
      },
    ]);
    expect(await gameState(f)).toEqual(before);
  } finally {
    await f.cleanup();
  }
});
