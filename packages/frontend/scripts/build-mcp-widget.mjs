import { fileURLToPath } from "node:url";
import { parentPort } from "node:worker_threads";
import { build } from "vite-plus";

const root = fileURLToPath(new URL("../", import.meta.url));
const entry = fileURLToPath(new URL("../prototypes/mcp-apps/widget.js", import.meta.url));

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
parentPort.postMessage({
  sources: [...new Set(sources)],
  renderer: script.code,
  componentStyles: css?.source ?? "",
});
