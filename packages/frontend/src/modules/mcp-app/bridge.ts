import { App, PostMessageTransport } from "@modelcontextprotocol/ext-apps";

/** Each bridge instance belongs to the single preparation call that created the frame. */
export function characterEditBridge(handlers: {
  input: (args: unknown) => void;
  result: (data: unknown) => void;
  cancel: () => void;
}) {
  const app = new App(
    { name: "rpg-engine-character-edit", version: "1.0.0" },
    {},
    { strict: true, autoResize: true },
  );
  app.addEventListener("toolinput", ({ arguments: args }) => handlers.input(args));
  app.addEventListener("toolresult", (result) =>
    handlers.result(result.isError ? undefined : result.structuredContent),
  );
  app.addEventListener("toolcancelled", handlers.cancel);
  return {
    async connect() {
      await app.connect(new PostMessageTransport(window.parent, window.parent), {
        timeout: 10_000,
      });
      const tool = app.getHostContext()?.toolInfo?.tool.name;
      return (
        (tool === undefined || tool === "prepare_character_edit") &&
        app.getHostCapabilities()?.serverTools !== undefined
      );
    },
    close: () => app.close(),
    apply: (gameId: string, proposalId: string) =>
      app.callServerTool(
        {
          name: "apply_proposal",
          arguments: { gameId, proposalId },
        },
        { timeout: 15_000 },
      ),
  };
}
