import { randomUUID } from "node:crypto";
import { agentError } from "../modules/agent/errors.ts";
import type { AgentRunContext, AgentRuntime } from "../modules/agent/types.ts";
import { createAgentReads } from "./agent-reads.ts";
import { answerTurn, initialMessages, beforeDeadline } from "./agent-conversation.ts";
import type { AgentDependencies, AgentUsage } from "./types.ts";
import { scopedReads } from "./agent-scope.ts";

async function runTurn(
  ctx: AgentRunContext,
  deps: AgentDependencies,
  message: string,
  usage: AgentUsage,
) {
  const { totalHits, resetTime } = await deps.countTurn(ctx.actor.accountId);
  if (totalHits > 6)
    throw agentError(
      "rate_limited",
      Math.max(1, Math.ceil(((resetTime?.getTime() ?? Date.now() + 60_000) - Date.now()) / 1000)),
    );
  const { context, recheck } = await scopedReads(ctx, deps, message);
  const registry = [...createAgentReads(context), ...(deps.proposals?.(context) ?? [])];
  const previous = await deps.history.page(ctx, { before: null, limit: 4 });
  const basic = {
    party: context.table.party.map(({ name, id }) => ({ name, id })),
    npcs: context.table.npcs.map(({ id, name, relationship }) => ({ id, name, relationship })),
  };
  const last = previous.turns.at(-1);
  const options = last?.reply.match(/^Which weapon: (.+)\?$/)?.[1];
  const selectsWeapon = options
    ?.split(", ")
    .some((name) => name.toLowerCase() === message.trim().toLowerCase());
  const request = selectsWeapon && last ? last.message + "\nSelected weapon: " + message : message;
  const messages = initialMessages(
    basic,
    previous.turns.map((t) => t.message),
    request,
    last?.reply.slice(0, 1000),
  );
  const answer = await answerTurn(deps.provider, registry, messages, ctx.signal, recheck, usage);
  const turn = { id: randomUUID(), ...answer };
  await deps.history.append(ctx, { id: turn.id, message, reply: turn.reply, tools: turn.tools });
  return turn;
}

/** One backend process owns game and process admission slots. */
export function createAgentRuntime(deps: AgentDependencies): AgentRuntime {
  const active = new Set<string>();
  return {
    available: true,
    busy: (gameId) => active.has(gameId),
    async run(ctx, message) {
      if (active.has(ctx.gameId)) throw agentError("agent_game_busy");
      if (active.size >= 10) throw agentError("agent_busy", 1);
      active.add(ctx.gameId);
      const started = performance.now();
      const signal = AbortSignal.any([ctx.signal, AbortSignal.timeout(10_000), deps.shutdown]);
      const usage: AgentUsage = { calls: 0, input: 0, output: 0 };
      let result = "failed";
      let reason: string | undefined;
      try {
        const turn = await beforeDeadline(
          () => runTurn({ ...ctx, signal }, deps, message, usage),
          signal,
        );
        result = "completed";
        return turn;
      } catch (error) {
        if (signal.aborted) {
          result = "agent_timeout";
          throw agentError("agent_timeout");
        }
        const code = (error as { code?: string })?.code;
        if (code === "agent_failed") reason = (error as { reason?: string }).reason;
        if (
          code &&
          [
            "agent_failed",
            "agent_unavailable",
            "rate_limited",
            "agent_context_changed",
            "unauthorized",
            "forbidden",
            "not_found",
          ].includes(code)
        )
          result = code;
        throw error;
      } finally {
        active.delete(ctx.gameId);
        console.info("Agent turn", {
          requestId: ctx.requestId,
          result,
          ...(reason ? { reason } : {}),
          elapsedMs: Math.round(performance.now() - started),
          ...usage,
        });
      }
    },
  };
}
