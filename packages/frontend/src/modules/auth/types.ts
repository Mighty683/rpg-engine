import type { ApiSchema } from "@rpg-engine/api-schema";

export type McpKey = ApiSchema["McpApiKey"];
export type Account = ApiSchema["Account"];
export type ApprovalSettings = ApiSchema["AgentApprovalSettings"];
export type ApprovalMode = ApiSchema["ApprovalMode"];
export type ApprovalSurface = "agent" | "mcp";
export type ApprovalControlState = {
  mode?: ApprovalMode;
  selected?: ApprovalMode;
  loading: boolean;
  failed: boolean;
};
