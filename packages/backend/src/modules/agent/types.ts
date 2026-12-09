import type { ApiSchema } from "@rpg-engine/api-schema";
import type { DatabaseTransaction, MutationTransaction } from "../../database/types.ts";
import type { ObjectInputSchema } from "../../shared/validation/types.ts";
import type { Actor } from "../auth/types.ts";
import type { GameAccess, GameActor } from "../games/types.ts";
import type { CharacterChanges, CharactersService, PartyCharacter } from "../characters/types.ts";
import type { NpcProfileChanges, NpcRecord, NpcsService } from "../npcs/types.ts";
import type { CreateThrowInput, ThrowRecord, ThrowsService } from "../throws/types.ts";
import type { GameNotesRetrieval } from "../game-notes/types.ts";

export type AgentToolName = ApiSchema["AgentToolSummary"]["tool"];
export type AgentToolSummary = ApiSchema["AgentToolSummary"];
export type AgentAction =
  | { kind: "roll"; input: CreateThrowInput; targetLabel?: string }
  | {
      kind: "edit_character";
      characterId: string;
      expectedRevision: number;
      changes: Pick<CharacterChanges, "name" | "theme" | "level" | "baseDice" | "resources">;
    }
  | {
      kind: "edit_npc";
      npcId: string;
      expectedRevision: number;
      changes: NpcProfileChanges;
    };
export type GameActionReceipt =
  | { kind: "roll"; throw: ThrowRecord }
  | { kind: "edit_character"; characterId: string; revision: number }
  | { kind: "edit_npc"; npcId: string; revision: number };
export type GameActionApplier = (
  scope: MutationTransaction,
  access: GameAccess,
  actor: GameActor,
  gameId: string,
  action: AgentAction,
) => Promise<GameActionReceipt>;
export interface GameActionWriters {
  roll(
    scope: MutationTransaction,
    access: GameAccess,
    actor: GameActor,
    gameId: string,
    input: CreateThrowInput,
  ): Promise<ThrowRecord>;
  editCharacter(
    scope: MutationTransaction,
    access: GameAccess,
    gameId: string,
    action: Extract<AgentAction, { kind: "edit_character" }>,
  ): Promise<number>;
  editNpc(
    scope: MutationTransaction,
    gameId: string,
    action: Extract<AgentAction, { kind: "edit_npc" }>,
  ): Promise<number>;
}
export type AgentTurnInput = ApiSchema["AgentTurnInput"];
type AgentRollResult = Pick<ThrowRecord, "characterName" | "equipmentName" | "private" | "outcome">;
export type AgentTurn = {
  id: string;
  reply: string;
  tools: AgentToolSummary[];
  action?: AgentAction;
  autoApplied?: true;
  roll?: AgentRollResult;
};
type AgentHistoryTurn = Omit<AgentTurn, "action"> & {
  message: string;
  author: string;
};
type AgentTurnRecord = Omit<AgentHistoryTurn, "author" | "roll">;
type AgentHistoryPage = { turns: AgentHistoryTurn[]; nextBefore: string | null };
type AgentPageQuery = { before: string | null; limit: number };
export type AgentContext = { actor: Actor; gameId: string };
export type AgentCallScope = { actor: GameActor; gameId: string } & {
  requestId?: string;
  reauthorize(): Promise<void>;
  signal: AbortSignal;
};
export type AgentRunContext = AgentCallScope & AgentContext & { idempotencyKey?: string };
export interface AgentHistory {
  page(context: AgentContext, query: AgentPageQuery): Promise<AgentHistoryPage>;
  replay(context: AgentRunContext, id: string, message: string): Promise<AgentTurn | undefined>;
  append(context: AgentRunContext, turn: AgentTurnRecord): Promise<void>;
  insert(tx: DatabaseTransaction, context: AgentRunContext, turn: AgentTurnRecord): Promise<void>;
}
export interface AgentRuntime {
  available: boolean;
  busy(gameId: string): boolean;
  run(context: AgentRunContext, message: string): Promise<AgentTurn>;
}

export type AgentCall = { id: string; name: string; arguments: string };
export type AgentMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string; calls: AgentCall[] }
  | { role: "tool"; content: string; callId: string; name: string };

interface AgentToolDefinition {
  name: AgentToolName;
  description: string;
  parameters: ObjectInputSchema;
}
export interface AgentCompletion {
  text: string;
  calls: AgentCall[];
  inputTokens: number;
  outputTokens: number;
}
export interface AgentProvider {
  complete(request: {
    messages: readonly AgentMessage[];
    tools: readonly AgentToolDefinition[];
    maxOutputTokens: number;
    signal: AbortSignal;
  }): Promise<AgentCompletion>;
}
export interface AgentToolResult {
  data: unknown;
  label: string;
  action?: AgentAction;
  /** Prepared-action preview for MCP clients when it differs from the in-game tool data. */
  mcpPreview?: object;
}
export interface AgentTool extends AgentToolDefinition {
  execute(args: Record<string, unknown>): Promise<AgentToolResult>;
}
export interface ContextualAgentTool extends AgentToolDefinition {
  execute(args: Record<string, unknown>, context: AgentToolContext): Promise<AgentToolResult>;
}
export interface AgentTable {
  party: PartyCharacter[];
  npcs: NpcRecord[];
}
export interface AgentReadDependencies {
  characters: CharactersService;
  npcs: NpcsService;
  throws: ThrowsService;
  /** Read-only GM notebook retrieval for the search_notes and get_notes tools. */
  notes: GameNotesRetrieval;
}
export interface AgentToolContext extends AgentCallScope, AgentReadDependencies {
  message: string;
  table: AgentTable;
  visibleThrows(): Promise<ThrowRecord[]>;
}
export type AgentToolFactory = (context: AgentToolContext) => AgentTool[];
