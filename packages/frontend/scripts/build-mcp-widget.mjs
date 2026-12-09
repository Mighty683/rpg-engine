import { randomUUID } from "node:crypto";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parentPort } from "node:worker_threads";
import { build } from "vite-plus";

const root = fileURLToPath(new URL("../", import.meta.url));
async function bundleWidget(source) {
  const entry = fileURLToPath(new URL(source, import.meta.url));
  const bundle = await build({
    root,
    configFile: fileURLToPath(new URL("../vite.config.ts", import.meta.url)),
    logLevel: "error",
    publicDir: false,
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    build: {
      write: false,
      cssCodeSplit: false,
      minify: true,
      lib: { entry, name: "GameTableWidget", formats: ["iife"] },
    },
  });
  const { output } = Array.isArray(bundle) ? bundle[0] : bundle;
  const script = output.find((item) => item.type === "chunk" && item.isEntry);
  const css = output.find((item) => item.type === "asset" && item.fileName.endsWith(".css"));
  if (!script) throw new Error("Missing MCP widget script");
  const sources = script.moduleIds
    .map((id) => id.split("?")[0])
    .filter((file) => file.startsWith(root) && !file.includes("/node_modules/"));
  const styles = css?.source ?? "";
  return { sources: [...new Set(sources)], renderer: script.code, componentStyles: styles };
}

if (parentPort) {
  parentPort.postMessage(await bundleWidget("../prototypes/mcp-apps/widget.js"));
} else {
  for (const [view, title] of [
    ["character-edit", "Character edit · Game Table"],
    ["game-table", "Game Table"],
  ]) {
    const { renderer, componentStyles } = await bundleWidget(
      `../src/modules/mcp-app/${view}-entry.ts`,
    );
    const dist = new URL("../../backend/dist/", import.meta.url);
    const target = new URL(`mcp-${view}.html`, dist);
    const pending = new URL(`mcp-${view}-${randomUUID()}.tmp`, dist);
    await mkdir(dist, { recursive: true });
    await writeFile(
      pending,
      `<!doctype html>
<html lang="en" class="dark">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
  <title>${title}</title>
  <style>${componentStyles.replace(/<\/style/gi, "<\\/style")}</style>
</head>
<body>
  <main id="blocks" aria-label="Game Table results"></main>
  <script>${renderer.replace(/<\/script/gi, "<\\/script")}</script>
</body>
</html>`,
    );
    await rename(pending, target);
  }
}
