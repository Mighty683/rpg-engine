import { randomUUID } from "node:crypto";
import { and, asc, eq, gt, inArray, isNull, lte, sql } from "drizzle-orm";
import { mcpActionProposals, mcpApiKeys } from "../../database/schema.ts";
import { transaction } from "../../database/transaction.ts";
import type { Database, DatabaseTransaction, MutationTransaction } from "../../database/types.ts";
import type { GameActionApplier } from "../agent/types.ts";
import type { ApprovalPreferences } from "../auth/types.ts";
import type { GameAccessFactory } from "../games/types.ts";
import { mcpToolError } from "./errors.ts";
import type { McpCallContext, McpProposalService } from "./types.ts";

function checkSignal(signal: AbortSignal) {
  if (signal.aborted) throw mcpToolError("request_cancelled");
}

async function lockActiveKey(tx: DatabaseTransaction, { identity }: McpCallContext) {
  const [key] = await tx
    .select({ id: mcpApiKeys.id })
    .from(mcpApiKeys)
    .where(
      and(
        eq(mcpApiKeys.id, identity.keyId),
        eq(mcpApiKeys.accountId, identity.accountId),
        isNull(mcpApiKeys.revokedAt),
      ),
    )
    .for("share");
  if (!key) throw mcpToolError("credential_unavailable");
}

async function lockAvailableProposal(
  tx: DatabaseTransaction,
  keyId: string,
  gameId: string,
  proposalId: string,
) {
  const [proposal] = await tx
    .select()
    .from(mcpActionProposals)
    .where(
      and(
        eq(mcpActionProposals.id, proposalId),
        eq(mcpActionProposals.keyId, keyId),
        eq(mcpActionProposals.gameId, gameId),
      ),
    )
    .for("update");
  if (!proposal) throw mcpToolError("proposal_unavailable");

  // Check expiry after acquiring the lock because the proposal can expire while waiting.
  const [live] = await tx
    .select({ id: mcpActionProposals.id })
    .from(mcpActionProposals)
    .where(
      and(
        eq(mcpActionProposals.id, proposalId),
        gt(mcpActionProposals.expiresAt, sql`clock_timestamp()`),
      ),
    );
  if (!live) throw mcpToolError("proposal_unavailable");
  return proposal;
}

/** Binds each proposal to its credential and game, and commits its receipt with the game change. */
export function createMcpProposalService(
  database: Database,
  accessFor: GameAccessFactory,
  applyAction: GameActionApplier,
  preferencesFor: (tx: DatabaseTransaction) => ApprovalPreferences,
): McpProposalService {
  function withActiveKey<T>(
    request: McpCallContext,
    work: (scope: MutationTransaction) => Promise<T>,
  ): Promise<T> {
    return transaction(database, async (tx, afterCommit) => {
      checkSignal(request.signal);
      await lockActiveKey(tx, request);
      const result = await work({ tx, afterCommit });
      checkSignal(request.signal);
      return result;
    });
  }

  async function lockMcpPreference(tx: DatabaseTransaction, request: McpCallContext) {
    const preference = await preferencesFor(tx).read(request.identity.accountId, "mcp", {
      lock: true,
    });
    if (!preference) throw mcpToolError("credential_unavailable");
    return preference;
  }

  async function lockGame(tx: DatabaseTransaction, request: McpCallContext, gameId: string) {
    checkSignal(request.signal);
    const access = await accessFor(tx)
      .lockGame(request.identity, gameId)
      .catch((error: unknown) => {
        if ((error as { code?: string })?.code === "not_found")
          throw mcpToolError("game_unavailable");
        throw error;
      });
    if (access.role !== "GM") throw mcpToolError("game_unavailable");
    checkSignal(request.signal);
    return access;
  }

  return {
    getApprovalMode(request) {
      return withActiveKey(request, async ({ tx }) => (await lockMcpPreference(tx, request)).mode);
    },
    setApprovalMode(request, mode) {
      return withActiveKey(request, async ({ tx }) => {
        const preference = await preferencesFor(tx).set(request.identity.accountId, "mcp", mode);
        if (!preference) throw mcpToolError("credential_unavailable");
        return preference.mode;
      });
    },
    prepare(request, gameId, action) {
      return withActiveKey(request, async ({ tx }) => {
        const { mode, revision } = await lockMcpPreference(tx, request);
        const autoApprovalRevision = mode === "auto_approval" ? revision : null;
        await lockGame(tx, request, gameId);
        const proposalId = randomUUID();
        const [row] = await tx
          .insert(mcpActionProposals)
          .values({
            id: proposalId,
            keyId: request.identity.keyId,
            gameId,
            action,
            autoApprovalRevision,
            expiresAt: sql`clock_timestamp() + interval '10 minutes'`,
          })
          .returning({ expiresAt: mcpActionProposals.expiresAt });
        return {
          proposalId,
          expiresAt: row!.expiresAt.toISOString(),
          approval: autoApprovalRevision === null ? "manual" : "automatic",
        };
      });
    },
    inspectCharacterEdit(request, gameId, proposalId) {
      return withActiveKey(request, async ({ tx }) => {
        await lockGame(tx, request, gameId);
        const row = await lockAvailableProposal(tx, request.identity.keyId, gameId, proposalId);
        if (
          row.receipt ||
          row.autoApprovalRevision !== null ||
          row.action.kind !== "edit_character"
        )
          throw mcpToolError("proposal_unavailable");
        return { action: row.action, expiresAt: row.expiresAt.toISOString() };
      });
    },
    apply(request, gameId, proposalId, automatic) {
      return withActiveKey(request, async (scope) => {
        const { tx } = scope;
        const preference = automatic ? await lockMcpPreference(tx, request) : null;
        const access = await lockGame(tx, request, gameId);
        const proposal = await lockAvailableProposal(
          tx,
          request.identity.keyId,
          gameId,
          proposalId,
        );
        checkSignal(request.signal);
        if (proposal.receipt) return proposal.receipt;
        if (
          preference &&
          (preference.mode !== "auto_approval" ||
            proposal.autoApprovalRevision !== preference.revision)
        )
          throw mcpToolError("manual_review_required");
        const receipt = await applyAction(scope, access, request.identity, gameId, proposal.action);
        checkSignal(request.signal);
        await tx
          .update(mcpActionProposals)
          .set({ receipt, appliedAt: sql`clock_timestamp()` })
          .where(eq(mcpActionProposals.id, proposalId));
        return receipt;
      });
    },
    async expire() {
      const expired = database
        .select({ id: mcpActionProposals.id })
        .from(mcpActionProposals)
        .where(lte(mcpActionProposals.expiresAt, sql`statement_timestamp()`))
        .orderBy(asc(mcpActionProposals.expiresAt), asc(mcpActionProposals.id))
        .limit(250)
        .for("update", { skipLocked: true });
      await database.delete(mcpActionProposals).where(inArray(mcpActionProposals.id, expired));
    },
  };
}

export function scheduleMcpProposalExpiry(proposals: Pick<McpProposalService, "expire">) {
  let timer: ReturnType<typeof setTimeout>;
  let disposed = false;
  function schedule() {
    timer = setTimeout(async () => {
      try {
        await proposals.expire();
      } catch {
        console.warn("Could not clean up expired MCP proposals.");
      } finally {
        if (!disposed) schedule();
      }
    }, 60_000).unref();
  }
  schedule();
  return () => {
    disposed = true;
    clearTimeout(timer);
  };
}
