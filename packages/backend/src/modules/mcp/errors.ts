import type { McpToolErrorCode } from "./types.ts";

export function mcpToolError(code: McpToolErrorCode) {
  return Object.assign(new Error(code), { code });
}

const messages: Record<McpToolErrorCode, string> = {
  invalid_arguments: "Check the tool name and its arguments.",
  game_unavailable: "This game is unavailable to the current account.",
  target_unavailable: "This game table record is unavailable.",
  credential_unavailable: "Use an active Game Table MCP API key.",
  proposal_unavailable: "Prepare the action again with the current API key and game.",
  manual_review_required: "Ask the GM to approve the preview, or prepare the action again.",
  stale_revision: "The table has changed. Prepare the action again.",
  request_cancelled: "The tool request was cancelled or timed out.",
  tool_failed: "The game table operation could not be completed.",
};

export function publicMcpError(error: unknown) {
  const { code, reason } = (error ?? {}) as { code?: string; reason?: string };
  const publicCode: McpToolErrorCode =
    code && Object.hasOwn(messages, code)
      ? (code as McpToolErrorCode)
      : code === "validation" || (code === "agent_failed" && reason === "invalid_tool_arguments")
        ? "invalid_arguments"
        : code === "agent_context_changed" ||
            code === "not_found" ||
            code === "forbidden" ||
            code === "inactive_character"
          ? "target_unavailable"
          : code === "agent_timeout"
            ? "request_cancelled"
            : "tool_failed";
  return { code: publicCode, message: messages[publicCode] };
}
