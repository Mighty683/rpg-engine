import { transaction } from "../database/transaction.ts";
import { agentError } from "../modules/agent/errors.ts";
import { requireAgentGm } from "../modules/agent/history.ts";
import type { AgentAction } from "../modules/agent/types.ts";
import type { AgentAutoApproval, AgentAutoApprovalDependencies } from "./types.ts";

function committedReply(action: AgentAction) {
  if (action.kind === "roll") return "Roll applied.";
  const hp =
    action.kind === "edit_character" ? action.changes.resources?.hp : action.changes.hp?.current;
  const profile = action.kind === "edit_character" ? "Character" : "NPC";
  return hp === undefined ? `${profile} profile saved.` : `${profile} HP is now ${hp}.`;
}

/** Revalidates the Agent preference and commits the turn and its game action together. */
export function createAgentAutoApproval({
  database,
  preferencesFor,
  gameAccessFor,
  history,
  applyAction,
}: AgentAutoApprovalDependencies): AgentAutoApproval {
  const preferences = preferencesFor(database);
  return {
    async revision(accountId) {
      const current = await preferences.read(accountId, "agent");
      return current?.mode === "auto_approval" ? current.revision : undefined;
    },
    apply(context, revision, { id, message, tools, action }) {
      return transaction(database, async (tx, afterCommit) => {
        const current = await preferencesFor(tx).read(context.actor.accountId, "agent", {
          lock: true,
        });
        if (current?.mode !== "auto_approval" || current.revision !== revision) return;
        const { actor, gameId, signal } = context;
        const access = await gameAccessFor(tx).lockGame(actor, gameId);
        requireAgentGm(access);
        const turn = { id, reply: committedReply(action), tools, autoApplied: true as const };
        await history.insert(tx, context, { ...turn, message });
        const linkedAction =
          action.kind === "roll"
            ? { ...action, input: { ...action.input, agentTurnId: id } }
            : action;
        const result = await applyAction(
          { tx, afterCommit },
          access,
          actor,
          gameId,
          linkedAction,
        ).catch((error: unknown) => {
          const code = (error as { code?: string })?.code;
          if (
            code &&
            [
              "stale_revision",
              "inactive_character",
              "not_found",
              "forbidden",
              "validation",
            ].includes(code)
          )
            throw agentError("agent_context_changed");
          throw error;
        });
        signal.throwIfAborted();
        if (result.kind !== "roll") return turn;
        const { characterName, equipmentName, private: privateRoll, outcome } = result.throw;
        return { ...turn, roll: { characterName, equipmentName, private: privateRoll, outcome } };
      });
    },
  };
}
