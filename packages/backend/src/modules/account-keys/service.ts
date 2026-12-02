import { createHash, randomBytes, randomUUID } from "node:crypto";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { mcpApiKeys } from "../../database/schema.ts";
import type { Database } from "../../database/types.ts";
import type { McpKeyService } from "./types.ts";

const metadata = { id: mcpApiKeys.id, createdAt: mcpApiKeys.createdAt };
const secretPattern = /^rpg_mcp_[A-Za-z0-9_-]{43}$/;

function present(row: { id: string; createdAt: Date }) {
  return { id: row.id, createdAt: row.createdAt.toISOString() };
}

function mcpKeyDigest(secret: string) {
  return createHash("sha256").update(secret).digest();
}

/** Account-scoped key administration and per-request credential resolution. */
export function createMcpKeyService(database: Database): McpKeyService {
  return {
    async list(accountId) {
      const rows = await database
        .select(metadata)
        .from(mcpApiKeys)
        .where(and(eq(mcpApiKeys.accountId, accountId), isNull(mcpApiKeys.revokedAt)))
        .orderBy(desc(mcpApiKeys.createdAt), desc(mcpApiKeys.id));
      return rows.map(present);
    },
    async issue(accountId) {
      const id = randomUUID();
      const secret = `rpg_mcp_${randomBytes(32).toString("base64url")}`;
      const [row] = await database
        .insert(mcpApiKeys)
        .values({ id, accountId, secretDigest: mcpKeyDigest(secret) })
        .returning(metadata);
      return { key: present(row!), secret };
    },
    async revoke(accountId, keyId) {
      const rows = await database
        .update(mcpApiKeys)
        .set({ revokedAt: sql`coalesce(${mcpApiKeys.revokedAt}, now())` })
        .where(and(eq(mcpApiKeys.accountId, accountId), eq(mcpApiKeys.id, keyId)))
        .returning({ id: mcpApiKeys.id });
      return rows.length > 0;
    },
    async resolve(secret) {
      if (!secretPattern.test(secret)) return null;
      const [row] = await database
        .select({ accountId: mcpApiKeys.accountId, keyId: mcpApiKeys.id })
        .from(mcpApiKeys)
        .where(
          and(eq(mcpApiKeys.secretDigest, mcpKeyDigest(secret)), isNull(mcpApiKeys.revokedAt)),
        );
      return row ?? null;
    },
  };
}
