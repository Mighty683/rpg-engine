import type { InputSchema } from "../../shared/validation/types.ts";
import type { ApiSchema } from "@rpg-engine/api-schema";
import type { ApprovalSurface, CredentialsInput } from "./types.ts";

/** Password length uses existing UTF-16 and UTF-8 byte rules in the contract. */
export const credentialsSchema: InputSchema<CredentialsInput> = {
  type: "object",
  required: ["username", "password"],
  properties: {
    username: { type: "string", pattern: "^[A-Za-z0-9_.-]{3,32}$" },
    password: { type: "string" },
  },
  additionalProperties: true,
};

/** Login accepts arbitrary string credentials; malformed values become invalid credentials, not 422. */
export const credentialTextSchema: InputSchema<string> = { type: "string" };

export const approvalSurfaceSchema: InputSchema<ApprovalSurface> = {
  type: "string",
  enum: ["agent", "mcp"],
};

export const approvalSettingSchema: InputSchema<ApiSchema["AgentApprovalSetting"]> = {
  type: "object",
  required: ["approvalMode"],
  properties: { approvalMode: { type: "string", enum: ["manual_review", "auto_approval"] } },
  additionalProperties: false,
};
