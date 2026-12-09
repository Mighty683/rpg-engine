import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import type { Plugin } from "vite-plus";

const moduleId = "virtual:mcp-widget-bundle";
const resolvedId = "\0" + moduleId;
const buildScript = fileURLToPath(new URL("./build-mcp-widget.mjs", import.meta.url));

/** Isolate the iframe build from Histoire's concurrent Vue compilation and SFC descriptor cache. */
export function mcpWidgetBundle(): Plugin {
  const sources = new Set<string>();
  return {
    name: "game-table-mcp-widget",
    resolveId(id) {
      if (id === moduleId) return resolvedId;
    },
    async load(id) {
      if (id !== resolvedId) return;
      const worker = new Worker(buildScript, {
        env: { ...process.env, NODE_ENV: "production" },
      });
      const [bundle] = (await once(worker, "message")) as [
        { sources: string[]; renderer: string; componentStyles: string },
      ];
      sources.clear();
      for (const file of [...bundle.sources, buildScript]) {
        sources.add(file);
        this.addWatchFile(file);
      }
      return `export const renderer = ${JSON.stringify(bundle.renderer)}; export const componentStyles = ${JSON.stringify(bundle.componentStyles)};`;
    },
    handleHotUpdate({ file, modules, server }) {
      if (!sources.has(file)) return;
      const compiled = server.moduleGraph.getModuleById(resolvedId);
      if (compiled) return [...modules, compiled];
    },
  };
}
