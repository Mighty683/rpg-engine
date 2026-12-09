import assert from "node:assert/strict";
import type { Page } from "playwright";
import { McpAppPage } from "../pages/mcp-app-page.ts";

interface ApplyArguments {
  gameId: string;
  proposalId: string;
}

interface ToolResult {
  isError?: boolean;
  content: { type: string; text?: string }[];
  structuredContent?: Record<string, unknown>;
}

interface PreparedReview {
  html: string;
  input: Record<string, unknown>;
  result: ToolResult;
}

/** A browser host that forwards only widget apply calls, keeping the key in the test process. */
export class McpAppHost {
  readonly view: McpAppPage;
  readonly calls: { args: ApplyArguments; result: ToolResult }[] = [];
  private nextReply?: ReturnType<typeof Promise.withResolvers<void>>;
  private rejectNext = false;
  private rejectRefresh = false;
  readonly refreshGames: string[] = [];

  constructor(
    page: Page,
    private readonly endpoint: string,
    private readonly secret: string,
  ) {
    this.view = new McpAppPage(page);
  }

  async connect() {
    await this.view.page.exposeFunction(
      "forwardMcpCall",
      async (call: { name: string; arguments: ApplyArguments }) => {
        if (call.name === "get_table") {
          this.refreshGames.push(call.arguments.gameId);
          if (this.rejectRefresh) {
            this.rejectRefresh = false;
            return { error: { code: -32000, message: "Refresh failed." } };
          }
          return { result: await this.rpc<ToolResult>("tools/call", call) };
        }
        assert.equal(call.name, "apply_proposal");
        if (this.rejectNext) {
          this.rejectNext = false;
          return { error: { code: -32601, message: "Host blocked the tool call." } };
        }
        const held = this.nextReply;
        this.nextReply = undefined;
        const response = await this.request("tools/call", call);
        if (response.status === 401 || response.status === 403)
          return {
            error: {
              code: -32000,
              message: "MCP authorization ended.",
              data: { status: response.status },
            },
          };
        const result = await this.readResult<ToolResult>(response);
        this.calls.push({ args: call.arguments, result });
        if (!held) return { result };
        await held.promise;
        return { error: { code: -32000, message: "The post-commit response was lost." } };
      },
    );
  }

  async prepare(
    input: Record<string, unknown>,
    tool = "prepare_character_edit",
  ): Promise<PreparedReview> {
    const { tools } = await this.rpc<{
      tools: { name: string; _meta: { ui: { resourceUri?: string } } }[];
    }>("tools/list");
    const uri = tools.find(({ name }) => name === tool)?._meta.ui.resourceUri;
    assert(uri);
    const { contents } = await this.rpc<{ contents: { text: string }[] }>("resources/read", {
      uri,
    });
    assert(contents[0]?.text);
    const result = await this.rpc<ToolResult>("tools/call", {
      name: tool,
      arguments: input,
    });
    return { html: contents[0].text, input, result };
  }

  async show(
    prepared: PreparedReview,
    options: { lateInput?: boolean; supportsTools?: boolean } = {},
  ) {
    await this.view.open(prepared.html, options.supportsTools);
    if (!options.lateInput) await this.deliverInput(prepared.input);
    await this.deliverResult(prepared.result);
    if (options.lateInput) await this.deliverResult(prepared.result);
  }

  deliverInput(input: Record<string, unknown>) {
    return this.view.notify("ui/notifications/tool-input", { arguments: input });
  }

  deliverResult(result: ToolResult) {
    return this.view.notify("ui/notifications/tool-result", result);
  }

  holdAndLoseNextReply() {
    const held = Promise.withResolvers<void>();
    this.nextReply = held;
    return held.resolve;
  }

  rejectNextRefresh() {
    this.rejectRefresh = true;
  }

  rejectNextApply() {
    this.rejectNext = true;
  }

  private async request(method: string, params: object = {}) {
    return fetch(this.endpoint, {
      method: "POST",
      headers: {
        accept: "application/json, text/event-stream",
        "content-type": "application/json",
        "mcp-protocol-version": "2025-11-25",
        authorization: `Bearer ${this.secret}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
  }

  private async readResult<T>(response: Response): Promise<T> {
    assert.equal(response.status, 200);
    const text = await response.text();
    const data = text.split(/\r?\n/).find((line) => line.startsWith("data: "));
    const envelope = JSON.parse(data?.slice(6) ?? text) as { result?: T };
    assert(envelope.result);
    return envelope.result;
  }

  private async rpc<T>(method: string, params?: object) {
    return this.readResult<T>(await this.request(method, params));
  }
}
