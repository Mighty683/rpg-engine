import { AsyncLocalStorage } from "node:async_hooks";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler, Server, type CallToolResult } from "@modelcontextprotocol/server";
import type { Request, RequestHandler } from "express";
import { RequestError } from "arrow-express";
import { ipKeyGenerator } from "express-rate-limit";
import type { Configuration } from "../../types.ts";
import { compileObjectSchema } from "../../shared/validation/parse.ts";
import type { McpKeyService } from "../account-keys/types.ts";
import { mcpToolError, publicMcpError } from "./errors.ts";
import type { McpCallContext, McpRateOptions, McpRateStore, McpTool } from "./types.ts";
import { gameTableResources, registerGameTableResources } from "./character-edit-resource.ts";

const defaultRates = { windowMs: 60_000, accountLimit: 120, addressLimit: 30 };
const loopbackHost = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;
const bearerPattern = /^Bearer (rpg_mcp_[A-Za-z0-9_-]{43})$/i;

function allowedRequest(request: Request, config: Pick<Configuration, "appOrigin" | "production">) {
  const host = request.host;
  const origin = request.get("origin");
  if (!host) return false;
  if (config.appOrigin) {
    const configured = new URL(config.appOrigin);
    return (
      host.toLowerCase() === configured.host &&
      (origin === undefined || origin === configured.origin) &&
      (!config.production || request.secure)
    );
  }
  return (
    !config.production &&
    loopbackHost.test(host) &&
    (origin === undefined || origin === `http://${host}`)
  );
}

function result(value: unknown): CallToolResult {
  const data = (
    value && typeof value === "object" && !Array.isArray(value) ? value : { result: value ?? null }
  ) as Record<string, unknown>;
  const { presentation: _presentation, ...textData } = data;
  return { content: [{ type: "text", text: JSON.stringify(textData) }], structuredContent: data };
}

function toolDescriptor(tool: McpTool, availableUris: ReadonlySet<string>) {
  const { name, description, parameters, annotations, ui } = tool;
  return {
    name,
    description,
    inputSchema: parameters,
    annotations,
    _meta: {
      ui:
        ui && (!ui.resourceUri || availableUris.has(ui.resourceUri))
          ? ui
          : { visibility: ["model"] },
    },
  };
}

/** Mount only at the exact MCP path, before cookie-session CSRF middleware. */
export function createMcpRoute({
  tools,
  keys,
  config,
  stores,
  rateOptions,
  characterEditView,
  gameTableView,
  shutdown,
}: {
  tools: readonly McpTool[];
  keys: Pick<McpKeyService, "resolve">;
  config: Pick<Configuration, "appOrigin" | "production">;
  stores: { accounts: McpRateStore; addresses: McpRateStore };
  rateOptions?: Partial<McpRateOptions>;
  characterEditView?: string;
  gameTableView?: string;
  shutdown: AbortSignal;
}): { route: RequestHandler; close(): Promise<void> } {
  const resources = gameTableResources(characterEditView, gameTableView);
  const availableUris = new Set<string>(resources.map(({ descriptor }) => descriptor.uri));
  const rates = { ...defaultRates, ...rateOptions };
  for (const value of Object.values(rates)) {
    if (!Number.isSafeInteger(value) || value <= 0 || value > 2147483647)
      throw new Error("MCP limits must be positive 32-bit integers");
  }
  stores.accounts.init(rates);
  stores.addresses.init(rates);
  const requests = new AsyncLocalStorage<Omit<McpCallContext, "signal">>();
  const registry = new Map(
    tools.map((tool) => [tool.name, { ...tool, validate: compileObjectSchema(tool.parameters) }]),
  );
  const handler = createMcpHandler(
    () => {
      const request = requests.getStore();
      if (!request) throw new Error("MCP request context missing");
      const server = new Server(
        { name: "rpg-engine-game-table", version: "1.0.0" },
        {
          capabilities: { tools: {}, ...(resources.length > 0 && { resources: {} }) },
        },
      );
      registerGameTableResources(server, resources);
      server.setRequestHandler("tools/list", async () => ({
        tools: tools.map((tool) => toolDescriptor(tool, availableUris)),
      }));
      server.setRequestHandler("tools/call", async ({ params }, context) => {
        const signal = AbortSignal.any([
          context.mcpReq.signal,
          shutdown,
          AbortSignal.timeout(10_000),
        ]);
        try {
          const tool = registry.get(params.name);
          const args: unknown = params.arguments ?? {};
          if (!tool || !tool.validate(args)) throw mcpToolError("invalid_arguments");
          const output = await tool.execute(args, { ...request, signal });
          if (signal.aborted) throw mcpToolError("request_cancelled");
          return server.projectCallToolResult(result(output), undefined);
        } catch (error) {
          const publicError = publicMcpError(error);
          return server.projectCallToolResult({ ...result(publicError), isError: true }, undefined);
        }
      });
      return server;
    },
    { maxSubscriptions: 0, keepAliveMs: 0, maxRequestBodySize: 96 * 1024 },
  );
  const nodeHandler = toNodeHandler(
    {
      async fetch(request, options) {
        const response = await handler.fetch(request, options);
        // The SDK supplies a different cache header for legacy event-stream responses.
        response.headers.set("Cache-Control", "no-store");
        return response;
      },
    },
    { maxRequestBodySize: 96 * 1024 },
  );
  const route: RequestHandler = async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    if (!allowedRequest(request, config)) {
      response.status(403).json({ error: { code: "ERR82" } });
      return;
    }
    if (request.method !== "POST") {
      response.setHeader("Allow", "POST");
      response.sendStatus(405);
      return;
    }
    const secret = bearerPattern.exec(request.get("authorization") ?? "")?.[1];
    const identity = secret ? await keys.resolve(secret) : null;
    const rate = identity
      ? await stores.accounts.increment(identity.accountId)
      : await stores.addresses.increment(
          ipKeyGenerator(request.ip ?? request.socket.remoteAddress ?? "unknown"),
        );
    if (rate.totalHits > (identity ? rates.accountLimit : rates.addressLimit)) {
      const retryAfter = Math.max(
        1,
        Math.ceil(((rate.resetTime?.getTime() ?? Date.now() + rates.windowMs) - Date.now()) / 1000),
      );
      response.setHeader("Retry-After", String(retryAfter));
      response.status(429).json({ error: { code: "ERR86" } });
      return;
    }
    if (!identity || !secret) {
      response.setHeader("WWW-Authenticate", "Bearer");
      throw new RequestError(401, { error: { code: "unauthorized" } });
    }
    if (!request.is("application/json")) {
      response.sendStatus(415);
      return;
    }
    const reauthorize = async () => {
      const current = await keys.resolve(secret);
      if (current?.keyId !== identity.keyId || current.accountId !== identity.accountId)
        throw mcpToolError("credential_unavailable");
    };
    await requests.run({ identity, reauthorize }, () =>
      nodeHandler(request, response, request.body),
    );
  };
  return { route, close: () => handler.close() };
}
