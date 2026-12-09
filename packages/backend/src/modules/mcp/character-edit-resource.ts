import { readFileSync } from "node:fs";
import { ResourceNotFoundError, type Server } from "@modelcontextprotocol/server";

export const characterEditResourceUri = "ui://rpg-engine/character-edit/v1";
export const gameTableResourceUri = "ui://rpg-engine/game-table/v1";
const definitions = [
  { uri: characterEditResourceUri, name: "character-edit", title: "Character edit" },
  { uri: gameTableResourceUri, name: "game-table", title: "Game Table" },
] as const;
const mimeType = "text/html;profile=mcp-app";
const metadata = {
  ui: {
    prefersBorder: false,
    csp: { connectDomains: [], resourceDomains: [], frameDomains: [], baseUriDomains: [] },
  },
};

/** Read once at process startup. A deployment must ship the view and server together. */
export function loadCharacterEditView() {
  return readFileSync(new URL("../../../dist/mcp-character-edit.html", import.meta.url), "utf8");
}

export function loadGameTableView() {
  return readFileSync(new URL("../../../dist/mcp-game-table.html", import.meta.url), "utf8");
}

export function gameTableResources(characterEdit?: string, gameTable?: string) {
  const views = [characterEdit, gameTable];
  return definitions.flatMap((definition, index) => {
    const text = views[index];
    return text ? [{ descriptor: { ...definition, mimeType }, text }] : [];
  });
}

export function registerGameTableResources(
  server: Server,
  resources: ReturnType<typeof gameTableResources>,
) {
  if (!resources.length) return;
  server.setRequestHandler("resources/list", async () => ({
    resources: resources.map(({ descriptor }) => descriptor),
  }));
  server.setRequestHandler("resources/read", async ({ params: { uri } }) => {
    const resource = resources.find(({ descriptor }) => descriptor.uri === uri);
    if (!resource) throw new ResourceNotFoundError(uri);
    return { contents: [{ uri, mimeType, text: resource.text, _meta: metadata }] };
  });
}
