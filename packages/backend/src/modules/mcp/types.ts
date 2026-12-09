import type { McpKeyIdentity } from "../account-keys/types.ts";
import type { ObjectInputSchema } from "../../shared/validation/types.ts";
import type { AgentAction, GameActionReceipt } from "../agent/types.ts";
import type { ApprovalMode } from "../auth/types.ts";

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
  ui?: {
    resourceUri?: string;
    visibility: ("model" | "app")[];
  };
  execute(args: Record<string, unknown>, context: McpCallContext): Promise<unknown>;
}

export type McpToolErrorCode =
  | "invalid_arguments"
  | "game_unavailable"
  | "target_unavailable"
  | "credential_unavailable"
  | "proposal_unavailable"
  | "manual_review_required"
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

export interface McpProposalService {
  getApprovalMode(request: McpCallContext): Promise<ApprovalMode>;
  setApprovalMode(request: McpCallContext, mode: ApprovalMode): Promise<ApprovalMode>;
  prepare(
    request: McpCallContext,
    gameId: string,
    action: AgentAction,
  ): Promise<{ proposalId: string; expiresAt: string; approval: "manual" | "automatic" }>;
  inspectCharacterEdit(
    request: McpCallContext,
    gameId: string,
    proposalId: string,
  ): Promise<{
    action: Extract<AgentAction, { kind: "edit_character" }>;
    expiresAt: string;
  }>;
  apply(
    request: McpCallContext,
    gameId: string,
    proposalId: string,
    automatic: boolean,
  ): Promise<GameActionReceipt>;
  expire(): Promise<void>;
}
