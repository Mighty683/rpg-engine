import { HstVue } from "@histoire/plugin-vue";
import { defineConfig } from "histoire";
import { mcpWidgetBundle } from "./scripts/mcp-widget-bundle";

export default defineConfig({
  plugins: [HstVue()],
  storyMatch: ["prototypes/**/*.story.vue"],
  setupFile: "./prototypes/histoire.setup.ts",
  vite: {
    plugins: [mcpWidgetBundle()],
    publicDir: "prototypes/public",
    ssr: { noExternal: ["@nuxt/ui"] },
  },
  outDir: "prototypes/dist",
});
