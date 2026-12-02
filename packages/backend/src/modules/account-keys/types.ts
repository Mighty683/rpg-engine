import type { ApiSchema } from "@rpg-engine/api-schema";

export type McpKeyIdentity = { accountId: string; keyId: string };
export type McpKey = ApiSchema["McpApiKey"];

export interface McpKeyService {
  list(accountId: string): Promise<McpKey[]>;
  issue(accountId: string): Promise<{ key: McpKey; secret: string }>;
  revoke(accountId: string, keyId: string): Promise<boolean>;
  resolve(secret: string): Promise<McpKeyIdentity | null>;
}
