import type {
  AgentReadDependencies,
  AgentToolContext,
  ContextualAgentTool,
} from "../modules/agent/types.ts";
import type { GamesService, GmGamesCursor } from "../modules/games/types.ts";
import { mcpToolError } from "../modules/mcp/errors.ts";
import type { McpCallContext, McpTool } from "../modules/mcp/types.ts";
import { compileObjectSchema } from "../shared/validation/parse.ts";
import { uuidSchema } from "../shared/validation/schema.ts";
import type { ObjectInputSchema } from "../shared/validation/types.ts";
import { agentReadTools } from "./agent-reads.ts";
import { scopedReads } from "./agent-scope.ts";
import { executeReadView, partyPresentation, readViewUi } from "./mcp-read-views.ts";

const emptySchema: ObjectInputSchema = {
  type: "object",
  additionalProperties: false,
  properties: {},
};
const readAnnotations = { readOnlyHint: true, openWorldHint: false };
const cursorSchema = compileObjectSchema({
  type: "object",
  required: ["id", "createdAt"],
  additionalProperties: false,
  properties: {
    id: uuidSchema,
    createdAt: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{6}Z$" },
  },
});

function decodeCursor(cursor: unknown): GmGamesCursor | null {
  if (typeof cursor !== "string") return null;
  const text = Buffer.from(cursor, "base64url").toString("utf8");
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw mcpToolError("invalid_arguments");
  }
  if (!cursorSchema(value)) throw mcpToolError("invalid_arguments");
  const { id, createdAt } = value as GmGamesCursor;
  // Date alone normalizes impossible calendar dates, which PostgreSQL rejects.
  const date = new Date(createdAt);
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, -1) !== createdAt.slice(0, -4) ||
    createdAt.startsWith("0000")
  )
    throw mcpToolError("invalid_arguments");
  return { id, createdAt };
}

export function gameScopedSchema(schema: ObjectInputSchema): ObjectInputSchema {
  return {
    ...schema,
    required: ["gameId", ...(schema.required ?? [])],
    properties: { ...schema.properties, gameId: uuidSchema },
  };
}

/** Resolve current GM access on both sides of a scoped operation. */
export async function withMcpGame<T>(
  deps: AgentReadDependencies & { games: GamesService },
  request: McpCallContext,
  gameId: string,
  work: (context: AgentToolContext) => Promise<T> | T,
): Promise<T> {
  const { identity: actor, signal } = request;
  async function reauthorize() {
    await request.reauthorize();
    if ((await deps.games.gameAccess(actor, gameId))?.role !== "GM")
      throw mcpToolError("game_unavailable");
  }
  if (signal.aborted) throw mcpToolError("request_cancelled");
  await reauthorize();
  const { context, recheck } = await scopedReads({ actor, gameId, signal, reauthorize }, deps, "");
  try {
    const result = await work(context);
    await recheck();
    return result;
  } catch (error) {
    await reauthorize();
    throw error;
  }
}

function adaptReadTool(
  tool: ContextualAgentTool,
  deps: AgentReadDependencies & { games: GamesService },
): McpTool {
  return {
    name: tool.name,
    description: tool.description,
    parameters: gameScopedSchema(tool.parameters),
    annotations: readAnnotations,
    ...(["read_character", "search_notes", "read_throws"].includes(tool.name) && {
      ui: readViewUi,
    }),
    execute: ({ gameId, ...args }, request) =>
      withMcpGame(deps, request, gameId as string, (context) =>
        executeReadView(tool, args, context),
      ),
  };
}

export function createMcpReadTools(
  deps: AgentReadDependencies & { games: GamesService },
): McpTool[] {
  return [
    {
      name: "list_games",
      annotations: readAnnotations,
      description:
        "List games you currently GM. Pass the returned nextCursor to continue when present.",
      parameters: {
        ...emptySchema,
        properties: { cursor: { type: "string", maxLength: 160, pattern: "^[A-Za-z0-9_-]+$" } },
      },
      async execute({ cursor }, request) {
        const page = await deps.games.listGmGames(request.identity, decodeCursor(cursor));
        await request.reauthorize();
        return {
          games: page.games,
          nextCursor: page.next
            ? Buffer.from(JSON.stringify(page.next)).toString("base64url")
            : null,
        };
      },
    },
    {
      name: "get_table",
      ui: { ...readViewUi, visibility: ["model", "app"] },
      annotations: readAnnotations,
      description:
        "Read the active party and NPCs in one of your games. Use their IDs to call other tools.",
      parameters: gameScopedSchema(emptySchema),
      execute: ({ gameId }, request) =>
        withMcpGame(deps, request, gameId as string, ({ table }) => ({
          presentation: partyPresentation(table.party),
          party: table.party.map(({ id, name }) => ({ id, name })),
          npcs: table.npcs.map(({ id, name, relationship }) => ({ id, name, relationship })),
        })),
    },
    ...agentReadTools.map((tool) => adaptReadTool(tool, deps)),
  ];
}
