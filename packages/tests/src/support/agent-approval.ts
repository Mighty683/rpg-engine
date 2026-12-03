import type { AgentProvider } from "../../../backend/src/modules/agent/types.ts";
import { agentReply } from "./agent-provider.ts";
import { editProvider } from "./agent-edits.ts";
import { rollProvider } from "./agent-rolls.ts";

export const approvalProvider: AgentProvider = {
  complete(input) {
    const last = input.messages.at(-1)!;
    if (last.content === "Roll something") return Promise.resolve(agentReply("Which dice?"));
    const editing =
      last.role === "tool"
        ? last.name?.endsWith("_edit")
        : /Set Robert|Change Agile/.test(last.content);
    return (editing ? editProvider : rollProvider).complete(input);
  },
};
