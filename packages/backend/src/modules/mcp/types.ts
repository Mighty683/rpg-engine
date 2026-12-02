import type { McpKeyIdentity } from "../account-keys/types.ts";
import type { ObjectInputSchema } from "../../shared/validation/types.ts";
import type { MutationTransaction } from "../../database/types.ts";
import type { AgentAction } from "../agent/types.ts";
import type { GameAccess, GameActor } from "../games/types.ts";
import type { CreateThrowInput, ThrowRecord } from "../throws/types.ts";

export interface McpCallContext {
  identity: McpKeyIdentity;
  signal: AbortSignal;
  reauthorize(): Promise<void>;
}

export interface McpTool {
  name: string;
  description: string;
  parameters: ObjectInputSchema;
  annotations?: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
  };
  execute(args: Record<string, unknown>, context: McpCallContext): Promise<unknown>;
}

export type McpToolErrorCode =
  | "invalid_arguments"
  | "game_unavailable"
  | "target_unavailable"
  | "credential_unavailable"
  | "proposal_unavailable"
  | "stale_revision"
  | "request_cancelled"
  | "tool_failed";

export interface McpRateOptions {
  windowMs: number;
  accountLimit: number;
  addressLimit: number;
}

export interface McpRateStore {
  init(options: { windowMs: number }): void;
  increment(key: string): Promise<{ totalHits: number; resetTime: Date | undefined }>;
}

export type McpActionReceipt =
  | { kind: "roll"; throw: ThrowRecord }
  | { kind: "edit_character"; characterId: string; revision: number }
  | { kind: "edit_npc"; npcId: string; revision: number };

export type McpActionApplier = (
  scope: MutationTransaction,
  access: GameAccess,
  actor: GameActor,
  gameId: string,
  action: AgentAction,
) => Promise<McpActionReceipt>;

export interface McpActionWriters {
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

export interface McpProposalService {
  prepare(
    request: McpCallContext,
    gameId: string,
    action: AgentAction,
  ): Promise<{ proposalId: string; expiresAt: string }>;
  apply(request: McpCallContext, gameId: string, proposalId: string): Promise<McpActionReceipt>;
  expire(): Promise<void>;
}
