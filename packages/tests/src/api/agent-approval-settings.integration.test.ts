import { expect, it } from "vite-plus/test";
import { databaseFromPool } from "../../../backend/src/database/client.ts";
import { createSession } from "../../../backend/src/modules/auth/sessions.ts";
import { createApiFixture } from "./fixtures.ts";

const settings = "/account/agent-settings";
const appOrigin = "https://rpg.example";
const manual = "manual_review";
const automatic = "auto_approval";

it("GMA-API-01 persists and authorizes two independent account approval preferences", async () => {
  const fixture = await createApiFixture("agent_approval_settings", { appOrigin });
  try {
    const request = fixture.request;
    const write = (surface: string, approvalMode: string) =>
      request(`${settings}/${surface}`, "player", "PUT", { approvalMode });

    async function read(actor: string, agentApprovalMode: string, mcpApprovalMode: string) {
      const response = await request(settings, actor);
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual({ agentApprovalMode, mcpApprovalMode });
    }

    async function expectRevisions(agent: string, mcp: string) {
      const result = await fixture.pool.query(
        "SELECT agent_approval_revision::text AS agent, mcp_approval_revision::text AS mcp FROM accounts WHERE id=$1",
        [fixture.ids.player],
      );
      expect(result.rows).toEqual([{ agent, mcp }]);
    }

    await read("player", manual, manual);
    await expectRevisions("0", "0");

    const enabled = await write("agent", automatic);
    expect(enabled.status).toBe(200);
    expect(enabled.headers.get("cache-control")).toBe("no-store");
    expect(await enabled.json()).toEqual({ approvalMode: automatic });
    await expectRevisions("1", "0");

    const otherSession = await createSession(
      databaseFromPool(fixture.pool),
      fixture.ids.player,
      new Date(Date.now() + 60_000),
    );
    await read(otherSession.token, automatic, manual);
    expect(await (await write("agent", automatic)).json()).toEqual({ approvalMode: automatic });
    await expectRevisions("1", "0");
    expect((await write("agent", manual)).status).toBe(200);
    await expectRevisions("2", "0");

    const writes = await Promise.all([write("agent", automatic), write("mcp", automatic)]);
    expect(writes.map((response) => response.status)).toEqual([200, 200]);
    await read("player", automatic, automatic);
    await expectRevisions("3", "1");
    await read("gm", manual, manual);

    expect((await request(settings, null)).status).toBe(401);
    expect((await request(settings, "invalid-session")).status).toBe(401);
    expect((await request(`${settings}/agent`, null, "PUT", { approvalMode: manual })).status).toBe(
      401,
    );
    expect(
      (await request(`${settings}/mcp`, "invalid-session", "PUT", { approvalMode: manual })).status,
    ).toBe(401);
    expect(
      (
        await request(
          `${settings}/agent`,
          "player",
          "PUT",
          { approvalMode: manual },
          "https://wrong.example",
        )
      ).status,
    ).toBe(403);
    const noCsrf = await fetch(`${fixture.origin}/api${settings}/mcp`, {
      method: "PUT",
      headers: {
        origin: appOrigin,
        cookie: `rpg_session=${fixture.tokens.player}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ approvalMode: manual }),
    });
    expect(noCsrf.status).toBe(403);
    expect(await noCsrf.json()).toEqual({ error: { code: "ERR85" } });
    expect((await write("game", manual)).status).toBe(400);
    expect((await write("agent", "unknown")).status).toBe(400);
    expect(
      (await request(`${settings}/mcp`, "player", "PUT", { approvalMode: manual, extra: true }))
        .status,
    ).toBe(400);
    await read("player", automatic, automatic);
    await expectRevisions("3", "1");
  } finally {
    await fixture.cleanup();
  }
});
