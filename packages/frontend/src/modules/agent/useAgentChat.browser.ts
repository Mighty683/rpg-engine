import { expect, test, vi } from "vite-plus/test";
import { createApp, defineComponent, h } from "vue";
import ui from "@nuxt/ui/vue-plugin";
import UApp from "@nuxt/ui/components/App.vue";
import { apiServicesKey } from "../../shared/api-services";
import { browserApiServices } from "../../shared/api-services.browser-support";
import { useAgentChat } from "./useAgentChat";
import type { AgentStatus, AgentTurn, HistoryTurn } from "./types";
import type { ApiServices } from "../../shared/types";

function mountChat(agent: ApiServices["agent"]) {
  let chat!: ReturnType<typeof useAgentChat>;
  const component = defineComponent({
    setup() {
      chat = useAgentChat("game");
      return () => h("div");
    },
  });
  const root = document.createElement("div");
  document.body.append(root);
  const app = createApp({ render: () => h(UApp, null, { default: () => h(component) }) })
    .provide(apiServicesKey, { ...browserApiServices, agent })
    .use(ui);
  app.mount(root);
  chat.setOpen(true);
  return {
    chat,
    close: () => {
      app.unmount();
      root.remove();
    },
  };
}

test("paginates history, preserves an unsent draft and rolls back a failed optimistic send", async () => {
  const turn = (id: string): HistoryTurn => ({
    id,
    author: "GM",
    message: id,
    reply: "Reply",
    tools: [],
  });
  const status = vi.fn(
    async (_game: string, _signal?: AbortSignal, before?: string): Promise<AgentStatus> => ({
      available: true,
      busy: false,
      turns: [turn(before ? "older" : "newest")],
      nextBefore: before ? null : "newest",
    }),
  );
  let failRequest!: (error: Error) => void;
  const submit = vi.fn(
    () =>
      new Promise<AgentTurn>((_resolve, reject) => {
        failRequest = reject;
      }),
  );
  const { chat, close } = mountChat({ status, submit });
  try {
    await expect.poll(() => chat.available.value).toBe(true);
    await chat.older();
    await chat.older();
    expect(
      chat.messages.value
        .filter((message) => message.role === "user")
        .map((message) => message.text),
    ).toEqual(["older", "newest"]);
    expect(status).toHaveBeenCalledTimes(2);
    chat.draft.value = "draft";
    chat.setOpen(false);
    expect(chat.draft.value).toBe("draft");
    const sending = chat.submit();
    expect(chat.draft.value).toBe("");
    expect(chat.messages.value.at(-1)?.text).toBe("draft");
    chat.draft.value = "next";
    failRequest(new Error("offline"));
    await sending;
    expect(chat.messages.value.some((message) => message.text === "draft")).toBe(false);
    expect(chat.draft.value).toBe("next");
  } finally {
    close();
  }
});

test("reuses the key of an uncertain send and renders its committed result only once", async () => {
  const message = "Roll 2d10";
  const status = vi.fn(async (): Promise<AgentStatus> => ({
    available: true,
    busy: false,
    turns: [],
    nextBefore: null,
  }));
  const submit = vi.fn(
    async (
      _game: string,
      _message: string,
      _signal: AbortSignal,
      id: string,
    ): Promise<AgentTurn> => {
      if (submit.mock.calls.length === 1) throw new Error("Response lost");
      const result = { id, reply: "Rolled 12.", tools: [], autoApplied: true };
      status.mockResolvedValue({
        available: true,
        busy: false,
        nextBefore: null,
        turns: [{ ...result, author: "GM", message }],
      });
      return result;
    },
  );
  const { chat, close } = mountChat({ status, submit });
  try {
    await expect.poll(() => chat.available.value).toBe(true);
    chat.draft.value = message;
    await chat.submit();
    expect(chat.draft.value).toBe(message);
    await chat.submit();
    expect(submit.mock.calls[0]![3]).toBe(submit.mock.calls[1]![3]);
    await expect.poll(() => chat.messages.value.filter((row) => row.autoApplied)).toHaveLength(1);
    expect(chat.draft.value).toBe("");
  } finally {
    close();
  }
});
