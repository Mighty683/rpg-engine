import { expect, test } from "vite-plus/test";
import { createApp, h } from "vue";
import AgentMarkdown from "./AgentMarkdown.vue";

test("renders agent formatting and keeps unsafe content inert", () => {
  const root = document.createElement("div");
  const text = [
    "### Roll summary",
    "",
    "- **Success** with `DEX + INS`",
    "",
    "| Die | Result |",
    "| --- | --- |",
    "| d8 | 7 |",
    "",
    "[Rules](https://example.test/rules) [Unsafe](javascript:alert(1))",
    "",
    "<img src=x onerror=alert(1)> ![Remote](https://example.test/image.png)",
  ].join("\n");
  const app = createApp({ render: () => h(AgentMarkdown, { text }) });
  app.mount(root);
  try {
    expect(root.querySelector("h3")?.textContent).toBe("Roll summary");
    expect(root.querySelector("li strong")?.textContent).toBe("Success");
    expect(root.querySelector("li code")?.textContent).toBe("DEX + INS");
    expect(root.querySelector("tbody td")?.textContent).toBe("d8");
    expect(Array.from(root.querySelectorAll("a"), (link) => link.href)).toEqual([
      "https://example.test/rules",
    ]);
    expect(root.querySelector("img")).toBeNull();
    expect(root.textContent).toContain("<img src=x onerror=alert(1)>");
  } finally {
    app.unmount();
  }
});
