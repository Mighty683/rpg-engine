import theme from "../../src/style.css?inline";
import layout from "../../src/modules/mcp-app/game-table-layout.css?raw";
import { componentStyles, renderer } from "virtual:mcp-widget-bundle";

/** The same offline document renders every simulated MCP result in the gallery. */
export const widgetDocument = `<!doctype html>
<html lang="en" class="dark">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
  <title>Game Table review</title>
  <style>${theme}\n${componentStyles}\n${layout}</style>
</head>
<body>
  <main id="blocks" aria-label="Game Table results"></main>
  <script>${renderer.replace(/<\/script/gi, "<\\/script")}</script>
</body>
</html>`;
