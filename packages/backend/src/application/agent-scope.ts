import { agentError } from "../modules/agent/errors.ts";
import type {
  AgentReadDependencies,
  AgentCallScope,
  AgentTable,
  AgentToolContext,
} from "../modules/agent/types.ts";
import { guardTurn } from "./agent-conversation.ts";

export async function readTable(
  ctx: AgentCallScope,
  deps: AgentReadDependencies,
): Promise<AgentTable> {
  const [party, npcs] = await Promise.all([
    deps.characters.listActiveParty(ctx.actor, ctx.gameId),
    deps.npcs.read(ctx.actor, ctx.gameId),
  ]);
  return { party: party.characters.slice(0, 50), npcs: npcs.slice(0, 50) };
}

export async function scopedReads(
  ctx: AgentCallScope,
  deps: AgentReadDependencies,
  message: string,
) {
  const table = await readTable(ctx, deps);
  const seenThrows = new Set<string>();
  const loadThrows = async () =>
    (await deps.throws.listThrows(ctx.actor, ctx.gameId, null, 20)).throws;
  const context: AgentToolContext = {
    ...ctx,
    ...deps,
    table,
    message,
    visibleThrows: async () => {
      const records = await loadThrows();
      for (const record of records) seenThrows.add(record.id);
      return records;
    },
  };
  async function recheck() {
    guardTurn(ctx.signal);
    await ctx.reauthorize();
    const now = await readTable(ctx, deps);
    for (const group of ["party", "npcs"] as const) {
      const allowed = new Set(now[group].map((row) => row.id));
      if (table[group].some((row) => !allowed.has(row.id)))
        throw agentError("agent_context_changed");
    }
    if (seenThrows.size) {
      const ids = new Set((await loadThrows()).map((row) => row.id));
      for (const id of seenThrows) if (!ids.has(id)) throw agentError("agent_context_changed");
    }
    guardTurn(ctx.signal);
  }
  return { context, recheck };
}
