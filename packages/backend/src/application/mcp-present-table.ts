import type { AgentReadDependencies } from "../modules/agent/types.ts";
import type { GamesService } from "../modules/games/types.ts";
import { mcpToolError } from "../modules/mcp/errors.ts";
import type { McpProposalService, McpTool } from "../modules/mcp/types.ts";
import { uuidSchema } from "../shared/validation/schema.ts";
import { characterEditPreview } from "./agent-edits.ts";
import { partyPresentation, readViewUi } from "./mcp-read-views.ts";
import { gameScopedSchema, withMcpGame } from "./mcp-tools.ts";

type Reference = { type: "party" } | { type: "character-edit"; proposalId: string };

export function presentTable(
  deps: AgentReadDependencies & { games: GamesService; proposals: McpProposalService },
): McpTool {
  return {
    name: "present_table",
    description:
      "Show the active party alongside a pending manual character edit. Pass one party block and one character-edit block with the original proposalId, in display order.",
    ui: readViewUi,
    annotations: { readOnlyHint: true, openWorldHint: false },
    parameters: gameScopedSchema({
      type: "object",
      required: ["blocks"],
      additionalProperties: false,
      properties: {
        blocks: {
          type: "array",
          minItems: 2,
          maxItems: 2,
          items: {
            oneOf: [
              {
                type: "object",
                required: ["type"],
                additionalProperties: false,
                properties: { type: { const: "party" } },
              },
              {
                type: "object",
                required: ["type", "proposalId"],
                additionalProperties: false,
                properties: { type: { const: "character-edit" }, proposalId: uuidSchema },
              },
            ],
          },
        },
      },
    }),
    execute(args, request) {
      const blocks = args.blocks as Reference[];
      const ref = blocks.find((block) => block.type === "character-edit");
      if (!ref || !blocks.some((block) => block.type === "party"))
        throw mcpToolError("invalid_arguments");
      const gameId = args.gameId as string;
      return withMcpGame(deps, request, gameId, async (context) => {
        const { action, expiresAt } = await deps.proposals.inspectCharacterEdit(
          request,
          gameId,
          ref.proposalId,
        );
        const person = context.table.party.find((member) => member.id === action.characterId);
        if (!person) throw mcpToolError("target_unavailable");
        const record = await context.characters.getWorkspaceCharacter(
          context.actor,
          gameId,
          person.id,
        );
        if (action.expectedRevision !== record.revision || person.revision !== record.revision)
          throw mcpToolError("stale_revision");
        const review = {
          type: "proposal-review",
          characterId: person.id,
          gameId,
          proposalId: ref.proposalId,
          approval: "manual",
          expiresAt,
          preview: characterEditPreview(record.sheet, action.changes),
        };
        const party = partyPresentation(context.table.party).blocks;
        return {
          party: context.table.party.map(({ id, name }) => ({ id, name })),
          proposalId: ref.proposalId,
          preview: review.preview,
          presentation: {
            blocks: blocks[0]?.type === "party" ? [...party, review] : [review, ...party],
          },
        };
      });
    },
  };
}
