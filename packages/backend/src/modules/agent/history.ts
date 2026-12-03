import { and, desc, eq, gt, lt, sql } from "drizzle-orm";
import { accounts, agentTurns, sessions, throws } from "../../database/schema.ts";
import type { Database, DatabaseTransaction } from "../../database/types.ts";
import type { GameAccess, GameAccessFactory } from "../games/types.ts";
import { compileSchema } from "../../shared/validation/parse.ts";
import { agentError } from "./errors.ts";
import { agentToolsSchema } from "./schema.ts";
import type { AgentHistory, AgentContext } from "./types.ts";

export function requireAgentGm(access: GameAccess | null) {
  if (!access) throw Object.assign(new Error("Game not found."), { code: "not_found" });
  if (access.role !== "GM")
    throw Object.assign(new Error("GM access required."), { code: "forbidden" });
}
function scope({ actor, gameId }: AgentContext) {
  return and(eq(agentTurns.gameId, gameId), eq(agentTurns.gmAccountId, actor.accountId));
}
const fields = {
  id: agentTurns.id,
  author: agentTurns.author,
  message: agentTurns.message,
  reply: agentTurns.reply,
  tools: agentTurns.tools,
};
const rollFields = {
  characterName: throws.characterName,
  equipmentName: throws.equipmentName,
  private: throws.private,
  outcome: throws.outcome,
};
const snapshot = { isolationLevel: "repeatable read", accessMode: "read only" } as const;
const validTools = compileSchema(agentToolsSchema);

async function sessionAuthor(tx: DatabaseTransaction, { actor }: AgentContext) {
  const [account] = await tx
    .select({ author: accounts.username })
    .from(sessions)
    .innerJoin(accounts, eq(sessions.accountId, accounts.id))
    .where(
      and(
        eq(sessions.id, actor.sessionId),
        eq(accounts.id, actor.accountId),
        gt(sessions.expiresAt, sql`clock_timestamp()`),
      ),
    );
  if (!account) throw agentError("unauthorized");
  return account.author;
}

const insertTurn: AgentHistory["insert"] = async (tx, context, turn) => {
  if (!validTools(turn.tools)) throw new Error("Invalid Agent tool summary.");
  context.signal.throwIfAborted();
  const author = await sessionAuthor(tx, context);
  const [inserted] = await tx
    .insert(agentTurns)
    .values({
      id: turn.id,
      gameId: context.gameId,
      gmAccountId: context.actor.accountId,
      author,
      message: turn.message,
      tools: turn.tools,
      reply: turn.reply,
      autoApplied: turn.autoApplied,
    })
    .onConflictDoNothing({ target: agentTurns.id })
    .returning({ id: agentTurns.id });
  if (!inserted) throw agentError("agent_request_conflict");
  context.signal.throwIfAborted();
};

export function createAgentHistory(
  database: Database,
  gameAccessFor: GameAccessFactory,
): AgentHistory {
  return {
    page(context, { before, limit }) {
      return database.transaction(async (tx) => {
        requireAgentGm(await gameAccessFor(tx).gameAccess(context.actor, context.gameId));
        let beforeSequence: bigint | undefined;
        if (before) {
          const [anchor] = await tx
            .select({ sequence: agentTurns.sequence })
            .from(agentTurns)
            .where(and(scope(context), eq(agentTurns.id, before)));
          if (!anchor) throw Object.assign(new Error("Turn unavailable."), { code: "not_found" });
          beforeSequence = anchor.sequence;
        }
        const rows = await tx
          .select({
            ...fields,
            autoApplied: agentTurns.autoApplied,
            roll: rollFields,
          })
          .from(agentTurns)
          .leftJoin(
            throws,
            and(
              eq(throws.agentTurnId, agentTurns.id),
              eq(throws.gameId, context.gameId),
              eq(throws.authorAccountId, context.actor.accountId),
              eq(throws.deleted, false),
            ),
          )
          .where(
            and(
              scope(context),
              beforeSequence !== undefined ? lt(agentTurns.sequence, beforeSequence) : undefined,
            ),
          )
          .orderBy(desc(agentTurns.sequence))
          .limit(limit + 1);
        const turns = rows
          .slice(0, limit)
          .reverse()
          .map(({ roll, autoApplied, ...turn }) => ({
            ...turn,
            ...(autoApplied ? { autoApplied: true as const } : {}),
            ...(roll ? { roll } : {}),
          }));
        return { turns, nextBefore: rows.length > limit ? turns[0]!.id : null };
      }, snapshot);
    },
    replay(context, id, message) {
      return database.transaction(async (tx) => {
        await sessionAuthor(tx, context);
        requireAgentGm(await gameAccessFor(tx).gameAccess(context.actor, context.gameId));
        context.signal.throwIfAborted();
        const [turn] = await tx
          .select({
            id: agentTurns.id,
            message: agentTurns.message,
            autoApplied: agentTurns.autoApplied,
            gameId: agentTurns.gameId,
            accountId: agentTurns.gmAccountId,
            reply: agentTurns.reply,
            tools: agentTurns.tools,
            roll: rollFields,
          })
          .from(agentTurns)
          .leftJoin(
            throws,
            and(
              eq(throws.agentTurnId, agentTurns.id),
              eq(throws.gameId, context.gameId),
              eq(throws.authorAccountId, context.actor.accountId),
            ),
          )
          .where(eq(agentTurns.id, id));
        if (!turn) return;
        if (
          !turn.autoApplied ||
          turn.accountId !== context.actor.accountId ||
          turn.gameId !== context.gameId ||
          turn.message !== message
        )
          throw agentError("agent_request_conflict");
        return {
          id: turn.id,
          reply: turn.reply,
          tools: turn.tools,
          autoApplied: true,
          ...(turn.roll ? { roll: turn.roll } : {}),
        };
      }, snapshot);
    },
    append(context, turn) {
      return database.transaction(async (tx) => {
        requireAgentGm(await gameAccessFor(tx).lockGame(context.actor, context.gameId));
        await insertTurn(tx, context, turn);
      });
    },
    insert: insertTurn,
  };
}
