import { eq, sql } from "drizzle-orm";
import { accounts } from "../../database/schema.ts";
import type { Database, DatabaseTransaction } from "../../database/types.ts";
import type { ApprovalMode, ApprovalPreferences } from "./types.ts";

const columns = {
  agent: { enabled: accounts.agentAutoApproval, revision: accounts.agentApprovalRevision },
  mcp: { enabled: accounts.mcpAutoApproval, revision: accounts.mcpApprovalRevision },
};

function modeFromEnabled(enabled: boolean): ApprovalMode {
  return enabled ? "auto_approval" : "manual_review";
}

export function createApprovalPreferences(
  database: Database | DatabaseTransaction,
): ApprovalPreferences {
  return {
    async read(accountId, surface, options) {
      const { enabled, revision } = columns[surface];
      const query = database
        .select({ enabled, revision })
        .from(accounts)
        .where(eq(accounts.id, accountId));
      const [row] = await (options?.lock ? query.for("share") : query);
      return row ? { mode: modeFromEnabled(row.enabled), revision: row.revision } : null;
    },
    async readAll(accountId) {
      const [row] = await database
        .select({ agent: accounts.agentAutoApproval, mcp: accounts.mcpAutoApproval })
        .from(accounts)
        .where(eq(accounts.id, accountId));
      return row
        ? {
            agentApprovalMode: modeFromEnabled(row.agent),
            mcpApprovalMode: modeFromEnabled(row.mcp),
          }
        : null;
    },
    async set(accountId, surface, mode) {
      const { enabled, revision } = columns[surface];
      const autoApproval = mode === "auto_approval";
      const nextRevision = sql`${revision} + CASE WHEN ${enabled} = ${autoApproval} THEN 0 ELSE 1 END`;
      const changes =
        surface === "agent"
          ? { agentAutoApproval: autoApproval, agentApprovalRevision: nextRevision }
          : { mcpAutoApproval: autoApproval, mcpApprovalRevision: nextRevision };
      const [row] = await database
        .update(accounts)
        .set(changes)
        .where(eq(accounts.id, accountId))
        .returning({ revision });
      return row ? { mode, revision: row.revision } : null;
    },
  };
}
