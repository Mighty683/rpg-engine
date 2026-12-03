import { publicRequest, request } from "../../shared/api";
import type { Account, ApprovalMode, ApprovalSettings, ApprovalSurface } from "./types";
import type { operations } from "@rpg-engine/api-schema";

function authRequest<T>(path: string, body?: Record<string, string>): Promise<T> {
  return publicRequest<T>(
    `/api/auth/${path}`,
    body
      ? {
          method: "POST",
          body: JSON.stringify(body),
        }
      : undefined,
  );
}

export const authApi = {
  current: () => authRequest<{ account: Account }>("me"),
  login: (username: string, password: string) =>
    authRequest<{ account: Account }>("login", { username, password }),
  register: (username: string, password: string) =>
    authRequest<{ account: Account }>("register", { username, password }),
  logout: () => authRequest<{ ok: true }>("logout", {}),
  listMcpKeys: () =>
    request<operations["listMcpApiKeys"]["responses"][200]["content"]["application/json"]>(
      "/api/account/mcp-keys",
    ),
  issueMcpKey: () =>
    request<operations["createMcpApiKey"]["responses"][201]["content"]["application/json"]>(
      "/api/account/mcp-keys",
      { method: "POST" },
    ),
  revokeMcpKey: (id: string) =>
    request<void>(`/api/account/mcp-keys/${encodeURIComponent(id)}`, { method: "DELETE" }),
  approvalSettings: (signal: AbortSignal) =>
    request<ApprovalSettings>("/api/account/agent-settings", { signal, cache: "no-store" }),
  setApprovalMode: (surface: ApprovalSurface, approvalMode: ApprovalMode) =>
    request<operations["setAgentApprovalSetting"]["responses"][200]["content"]["application/json"]>(
      `/api/account/agent-settings/${surface}`,
      { method: "PUT", body: JSON.stringify({ approvalMode }) },
    ),
};
