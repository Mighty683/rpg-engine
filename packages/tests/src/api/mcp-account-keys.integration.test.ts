import { createHash } from "node:crypto";
import { expect, it } from "vite-plus/test";
import { createApiFixture } from "./fixtures.ts";

it("MCP-API-01 issues account-owned keys and lists only active metadata", async () => {
  const diagnostics: unknown[] = [];
  const fixture = await createApiFixture("mcp_account_keys", {
    application: { errorLogger: (record) => diagnostics.push(record) },
  });
  try {
    async function issue(actor: string) {
      const response = await fixture.request("/account/mcp-keys", actor, "POST");
      expect(response.status).toBe(201);
      expect(response.headers.get("cache-control")).toBe("no-store");
      const payload = (await response.json()) as {
        key: { id: string; createdAt: string };
        secret: string;
      };
      expect(/^rpg_mcp_[A-Za-z0-9_-]{43}$/.test(payload.secret)).toBe(true);
      return payload;
    }
    const first = await issue("gm");
    const second = await issue("gm");
    const foreign = await issue("outsider");
    expect(first.secret !== second.secret && second.secret !== foreign.secret).toBe(true);

    const persisted = await fixture.pool.query<{
      account_id: string;
      secret_digest: Buffer;
      created_at: Date;
    }>("SELECT account_id, secret_digest, created_at FROM mcp_api_keys WHERE id=$1", [
      first.key.id,
    ]);
    const row = persisted.rows[0]!;
    expect(row.account_id).toBe(fixture.ids.gm);
    expect(row.created_at.toISOString()).toBe(first.key.createdAt);
    expect(row.secret_digest.equals(createHash("sha256").update(first.secret).digest())).toBe(true);

    async function list(expected: (typeof first.key)[]) {
      const response = await fixture.request("/account/mcp-keys", "gm");
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      const payload = await response.text();
      expect(
        payload.includes(first.secret) || payload.includes(row.secret_digest.toString("hex")),
      ).toBe(false);
      expect(JSON.parse(payload)).toEqual({ keys: expected });
    }
    await list([second.key, first.key]);
    expect(
      (await fixture.request(`/account/mcp-keys/${second.key.id}`, "gm", "DELETE")).status,
    ).toBe(204);
    await list([first.key]);
    expect(JSON.stringify(diagnostics).includes(first.secret)).toBe(false);
  } finally {
    await fixture.cleanup();
  }
});
