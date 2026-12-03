import type { ApiSchema } from "@rpg-engine/api-schema";
import type { Request } from "express";
import type { ValidationFields } from "../../shared/validation/types.ts";

export type CredentialsInput = ApiSchema["Login"];
export type CredentialsValidation = CredentialsInput & { fields: ValidationFields };

type Account = ApiSchema["Account"];

export type ApprovalSurface = "agent" | "mcp";
export type ApprovalMode = ApiSchema["ApprovalMode"];
type ApprovalPreference = { mode: ApprovalMode; revision: bigint };

export interface ApprovalPreferences {
  /** Take a shared account lock when reading inside an automatic action transaction. */
  read(
    accountId: string,
    surface: ApprovalSurface,
    options?: { lock?: boolean },
  ): Promise<ApprovalPreference | null>;
  readAll(accountId: string): Promise<ApiSchema["AgentApprovalSettings"] | null>;
  set(
    accountId: string,
    surface: ApprovalSurface,
    mode: ApprovalMode,
  ): Promise<ApprovalPreference | null>;
}

export interface AuthService {
  requireActor(request: Request): Promise<Actor>;
  requireWriteOrigin(request: Request): void;
  authenticateAccount(
    username: string,
    password: string,
  ): Promise<{ status: "invalid" } | { status: "ok"; account: Account }>;
  getAccount(accountId: string): Promise<Account | null>;
  registerAccount(username: string, password: string): Promise<Account>;
  createSession(accountId: string, expiresAt: Date): Promise<{ sessionId: string; token: string }>;
  logout(sessionId: string): Promise<void>;
}

export type Actor = { accountId: string; sessionId: string };

export interface SessionService {
  create(accountId: string, expiresAt: Date): Promise<{ sessionId: string; token: string }>;
  resolve(this: void, token: string): Promise<Actor | null>;
  revoke(this: void, sessionId: string): Promise<void>;
}
