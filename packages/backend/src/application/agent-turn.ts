import { randomUUID } from "node:crypto";
import { agentError } from "../modules/agent/errors.ts";
import type { AgentRunContext, AgentRuntime, AgentTurn } from "../modules/agent/types.ts";
import { createAgentReads } from "./agent-reads.ts";
import { answerTurn, initialMessages, beforeDeadline } from "./agent-conversation.ts";
import type { ActiveAgentTurn, AgentDependencies, AgentUsage } from "./types.ts";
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
  const approvalRevision = ctx.idempotencyKey
    ? await deps.autoApproval.revision(ctx.actor.accountId)
    : undefined;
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
  const turn = { id: ctx.idempotencyKey ?? randomUUID(), ...answer };
  if (approvalRevision !== undefined && turn.action) {
    const applied = await deps.autoApproval.apply(ctx, approvalRevision, {
      id: turn.id,
      message,
      tools: turn.tools,
      action: turn.action,
    });
    if (applied) return applied;
  }
  await deps.history.append(ctx, { id: turn.id, message, reply: turn.reply, tools: turn.tools });
  return turn;
}

async function replay(context: AgentRunContext, deps: AgentDependencies, message: string) {
  const id = context.idempotencyKey;
  if (!id) return;
  return beforeDeadline(() => deps.history.replay(context, id, message), context.signal);
}

async function waitForMatchingTurn(
  prior: ActiveAgentTurn,
  context: AgentRunContext,
  deps: AgentDependencies,
  message: string,
): Promise<AgentTurn | undefined> {
  if (
    !context.idempotencyKey ||
    prior.idempotencyKey !== context.idempotencyKey ||
    prior.accountId !== context.actor.accountId
  )
    throw agentError("agent_game_busy");
  if (prior.message !== message) throw agentError("agent_request_conflict");
  await beforeDeadline(() => prior.finished, context.signal);
  return replay(context, deps, message);
}

async function completeTurn(
  context: AgentRunContext,
  deps: AgentDependencies,
  message: string,
  usage: AgentUsage,
) {
  const { signal } = context;
  try {
    return await beforeDeadline(() => runTurn(context, deps, message, usage), signal);
  } catch (error) {
    if (signal.aborted) throw agentError("agent_timeout");
    if ((error as { code?: string })?.code === "agent_request_conflict") {
      const committed = await replay(context, deps, message);
      if (committed) return committed;
    }
    throw error;
  }
}

const loggedFailures = new Set([
  "agent_failed",
  "agent_unavailable",
  "agent_timeout",
  "rate_limited",
  "agent_context_changed",
  "agent_request_conflict",
  "unauthorized",
  "forbidden",
  "not_found",
]);

async function runAdmittedTurn(context: AgentRunContext, deps: AgentDependencies, message: string) {
  const started = performance.now();
  const usage: AgentUsage = { calls: 0, input: 0, output: 0 };
  let result = "failed";
  let reason: string | undefined;
  try {
    const turn = await completeTurn(context, deps, message, usage);
    result = "completed";
    return turn;
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code === "agent_failed") reason = (error as { reason?: string }).reason;
    if (code && loggedFailures.has(code)) result = code;
    throw error;
  } finally {
    console.info("Agent turn", {
      requestId: context.requestId,
      result,
      ...(reason ? { reason } : {}),
      elapsedMs: Math.round(performance.now() - started),
      ...usage,
    });
  }
}

/** One backend process owns game and process admission slots. */
export function createAgentRuntime(deps: AgentDependencies): AgentRuntime {
  const active = new Map<string, ActiveAgentTurn>();
  return {
    available: true,
    busy: (gameId) => active.has(gameId),
    async run(ctx, message) {
      const signal = AbortSignal.any([ctx.signal, AbortSignal.timeout(10_000), deps.shutdown]);
      const context = { ...ctx, signal };
      if (active.has(ctx.gameId) || active.size >= 10) {
        const committed = await replay(context, deps, message);
        if (committed) return committed;
      }
      let prior = active.get(ctx.gameId);
      while (prior) {
        const duplicate = await waitForMatchingTurn(prior, context, deps, message);
        if (duplicate) return duplicate;
        prior = active.get(ctx.gameId);
      }
      if (active.size >= 10) throw agentError("agent_busy", 1);
      let finish = () => {};
      const finished = new Promise<void>((resolve) => {
        finish = resolve;
      });
      active.set(ctx.gameId, {
        idempotencyKey: ctx.idempotencyKey,
        accountId: ctx.actor.accountId,
        message,
        finished,
      });
      try {
        const committed = await replay(context, deps, message);
        if (committed) return committed;
        return await runAdmittedTurn(context, deps, message);
      } finally {
        active.delete(ctx.gameId);
        finish();
      }
    },
  };
}
