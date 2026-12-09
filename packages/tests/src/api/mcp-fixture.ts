import { expect } from "vite-plus/test";
import type { ApiFixture } from "./fixtures.ts";

export const mcpAccept = "application/json, text/event-stream";
export const legacyMcpVersion = "2025-11-25";
export const modernMcpVersion = "2026-07-28";

export async function issueMcpKey(fixture: ApiFixture, actor: string) {
  const response = await fixture.request("/account/mcp-keys", actor, "POST");
  expect(response.status).toBe(201);
  return (await response.json()) as { key: { id: string }; secret: string };
}

export function mcpRpc(
  fixture: ApiFixture,
  secret: string | null,
  method: string,
  params: Record<string, unknown> = {},
  options: {
    modern?: boolean;
    id?: number | null;
    headers?: Record<string, string>;
    omitHeaders?: string[];
  } = {},
) {
  const version = options.modern ? modernMcpVersion : legacyMcpVersion;
  const headers: Record<string, string> = {
    accept: mcpAccept,
    "content-type": "application/json",
    "mcp-protocol-version": version,
    ...(secret ? { authorization: `Bearer ${secret}` } : {}),
    ...(options.modern ? { "mcp-method": method } : {}),
    ...(options.modern && method === "tools/call" ? { "mcp-name": String(params.name) } : {}),
    ...(options.modern && method === "resources/read" ? { "mcp-name": String(params.uri) } : {}),
    ...options.headers,
  };
  for (const header of options.omitHeaders ?? []) delete headers[header];
  return fetch(`${fixture.origin}/api/mcp`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      jsonrpc: "2.0",
      ...(options.id === null ? {} : { id: options.id ?? 1 }),
      method,
      params: options.modern
        ? {
            ...params,
            _meta: {
              "io.modelcontextprotocol/protocolVersion": version,
              "io.modelcontextprotocol/clientInfo": { name: "integration-tests", version: "1" },
              "io.modelcontextprotocol/clientCapabilities": {},
            },
          }
        : params,
    }),
  });
}

export async function readMcpEnvelope(response: Response) {
  if (!response.headers.get("content-type")?.startsWith("text/event-stream"))
    return response.json();
  const encoded = (await response.text()).split(/\r?\n/).find((line) => line.startsWith("data: "));
  if (!encoded) throw new Error("Expected a result in the MCP event stream");
  return JSON.parse(encoded.slice("data: ".length));
}

export async function callMcpTool(
  fixture: ApiFixture,
  secret: string,
  name: string,
  args: Record<string, unknown> = {},
) {
  const response = await mcpRpc(fixture, secret, "tools/call", { name, arguments: args });
  expect(response.status).toBe(200);
  const { result } = await readMcpEnvelope(response);
  return { isError: result.isError === true, data: result.structuredContent };
}
