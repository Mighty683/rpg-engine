import type { Page } from "playwright";

const hostAddress = "http://mcp-app.test/";
const hostDocument = `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>MCP Apps test host</title></head>
  <body style="margin:0;color-scheme:light dark">
    <iframe data-testid="mcp-app-frame" sandbox="allow-scripts" title="Character edit review"
      style="width:100%;height:280px;display:block;border:0;color-scheme:light dark;background:transparent"></iframe>
    <script>
      const frame = document.querySelector("iframe");
      const send = (message) => frame.contentWindow.postMessage({jsonrpc:"2.0", ...message}, "*");
      window.addEventListener("message", async ({source,origin,data}) => {
        if (source !== frame.contentWindow || origin !== "null" || data?.jsonrpc !== "2.0") return;
        if (data.method === "ui/initialize") {
          send({id:data.id,result:{
            protocolVersion:data.params.protocolVersion,
            hostInfo:{name:"Game Table browser test", version:"1"},
            hostCapabilities:frame.dataset.serverTools === "true" ? {serverTools:{}} : {},
            hostContext:{},
          }});
        }
        if (data.method === "ui/notifications/initialized") frame.dataset.ready = "true";
        if (data.method === "ui/notifications/size-changed") {
          const {height} = data.params;
          if (Number.isFinite(height) && height > 0) frame.style.height = Math.min(height, 1000) + "px";
        }
        if (data.method === "tools/call") send({id:data.id, ...await window.forwardMcpCall(data.params)});
      });
    </script>
  </body>
</html>`;

export class McpAppPage {
  private readonly frame;
  readonly approval;
  readonly dismissal;
  readonly status;
  readonly panel;

  constructor(readonly page: Page) {
    this.frame = page.getByTestId("mcp-app-frame");
    const view = this.frame.contentFrame();
    this.approval = view.getByTestId("mcp-approve");
    this.dismissal = view.getByTestId("mcp-dismiss");
    this.status = view.getByTestId("review-status");
    this.panel = view.getByTestId("proposal-review");
  }

  async open(html: string, supportsTools = true) {
    await this.page.unroute(hostAddress);
    await this.page.route(hostAddress, (route) =>
      route.fulfill({ contentType: "text/html", body: hostDocument }),
    );
    await this.page.goto(hostAddress);
    await this.frame.evaluate(
      (element, config) => {
        element.dataset.serverTools = String(config.supportsTools);
        (element as HTMLIFrameElement).srcdoc = config.html;
      },
      { html, supportsTools },
    );
    await this.page
      .getByTestId("mcp-app-frame")
      .and(this.page.locator("[data-ready='true']"))
      .waitFor();
  }

  async notify(method: string, params: object) {
    await this.frame.evaluate(
      (element, message) => {
        (element as HTMLIFrameElement).contentWindow!.postMessage(message, "*");
      },
      { jsonrpc: "2.0", method, params },
    );
  }

  async readRow(label: string) {
    const row = this.panel.getByTestId("review-change").filter({ hasText: label });
    const before = row.getByTestId("review-before");
    const proposed = row.getByTestId("review-proposed");
    return {
      before: (await before.innerText()).trim(),
      proposed: (await proposed.innerText()).trim(),
      icons: [await before.locator("svg").count(), await proposed.locator("svg").count()],
    };
  }

  fitsFrame() {
    return this.panel.evaluate((panel) => {
      const bounds = panel.getBoundingClientRect();
      return Math.abs(bounds.bottom - window.innerHeight) < 1;
    });
  }
}
