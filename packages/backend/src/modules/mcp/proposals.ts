import { randomUUID } from "node:crypto";
import { and, asc, eq, gt, inArray, isNull, lte, sql } from "drizzle-orm";
import { mcpActionProposals, mcpApiKeys } from "../../database/schema.ts";
import { transaction } from "../../database/transaction.ts";
import type { Database, DatabaseTransaction } from "../../database/types.ts";
import type { GameAccessFactory } from "../games/types.ts";
import { mcpToolError } from "./errors.ts";
import type { McpActionApplier, McpCallContext, McpProposalService } from "./types.ts";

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

/** Binds each proposal to its credential and game, and commits its receipt with the game change. */
export function createMcpProposalService(
  database: Database,
  accessFor: GameAccessFactory,
  applyAction: McpActionApplier,
): McpProposalService {
  async function lockScope(tx: DatabaseTransaction, request: McpCallContext, gameId: string) {
    checkSignal(request.signal);
    await lockActiveKey(tx, request);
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
    prepare(request, gameId, action) {
      return transaction(database, async (tx) => {
        await lockScope(tx, request, gameId);
        const proposalId = randomUUID();
        const [row] = await tx
          .insert(mcpActionProposals)
          .values({
            id: proposalId,
            keyId: request.identity.keyId,
            gameId,
            action,
            expiresAt: sql`clock_timestamp() + interval '10 minutes'`,
          })
          .returning({ expiresAt: mcpActionProposals.expiresAt });
        checkSignal(request.signal);
        return { proposalId, expiresAt: row!.expiresAt.toISOString() };
      });
    },
    apply(request, gameId, proposalId) {
      return transaction(database, async (tx, afterCommit) => {
        const access = await lockScope(tx, request, gameId);
        const [proposal] = await tx
          .select()
          .from(mcpActionProposals)
          .where(
            and(
              eq(mcpActionProposals.id, proposalId),
              eq(mcpActionProposals.keyId, request.identity.keyId),
              eq(mcpActionProposals.gameId, gameId),
            ),
          )
          .for("update");
        if (!proposal) throw mcpToolError("proposal_unavailable");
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
        checkSignal(request.signal);
        if (proposal.receipt) return proposal.receipt;
        const receipt = await applyAction(
          { tx, afterCommit },
          access,
          request.identity,
          gameId,
          proposal.action,
        );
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
