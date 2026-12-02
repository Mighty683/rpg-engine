import type { AgentReadDependencies, ContextualAgentTool } from "../modules/agent/types.ts";
import type { GamesService } from "../modules/games/types.ts";
import type {
  McpActionApplier,
  McpActionWriters,
  McpProposalService,
  McpTool,
} from "../modules/mcp/types.ts";
import { uuidSchema } from "../shared/validation/schema.ts";
import { gameScopedSchema, withMcpGame } from "./mcp-tools.ts";

export function createMcpActionApplier(writers: McpActionWriters): McpActionApplier {
  return async (scope, access, actor, gameId, action) => {
    switch (action.kind) {
      case "roll":
        return {
          kind: action.kind,
          throw: await writers.roll(scope, access, actor, gameId, action.input),
        };
      case "edit_character":
        return {
          kind: action.kind,
          characterId: action.characterId,
          revision: await writers.editCharacter(scope, access, gameId, action),
        };
      case "edit_npc":
        return {
          kind: action.kind,
          npcId: action.npcId,
          revision: await writers.editNpc(scope, gameId, action),
        };
    }
  };
}

export function createMcpActionTools(
  deps: AgentReadDependencies & { games: GamesService; proposals: McpProposalService },
  prepareTools: readonly ContextualAgentTool[],
): McpTool[] {
  return [
    ...prepareTools.map((tool): McpTool => ({
      name: tool.name,
      description:
        tool.description + " Return the preview for review before calling apply_proposal.",
      parameters: gameScopedSchema(tool.parameters),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      async execute({ gameId, ...args }, request) {
        const id = gameId as string;
        const { action, data } = await withMcpGame(deps, request, id, (context) =>
          tool.execute(args, context),
        );
        if (!action) return data;
        const proposal = await deps.proposals.prepare(request, id, action);
        return { ...proposal, preview: data };
      },
    })),
    {
      name: "apply_proposal",
      description:
        "Apply the previously prepared roll or edit after the GM reviews and approves the preview.",
      parameters: gameScopedSchema({
        type: "object",
        properties: { proposalId: uuidSchema },
        required: ["proposalId"],
        additionalProperties: false,
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
      execute: ({ gameId, proposalId }, request) =>
        deps.proposals.apply(request, gameId as string, proposalId as string),
    },
  ];
}
