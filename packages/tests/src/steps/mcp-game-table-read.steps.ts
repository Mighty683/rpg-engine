import { Given, Then, When } from "@cucumber/cucumber";
import { expect, inject } from "vite-plus/test";
import { randomUUID } from "node:crypto";
import { databaseFromPool } from "../../../backend/src/database/client.ts";
import { createMcpKeyService } from "../../../backend/src/modules/account-keys/service.ts";
import { McpAppHost } from "../support/mcp-app-host.ts";
import { seedGame, seedPool, type SeededGame } from "../support/seed.ts";
import type { BrowserWorld } from "../support/world.ts";

interface ReadContext {
  game: SeededGame;
  host: McpAppHost;
  result?: Record<string, unknown>;
}
const contexts = new WeakMap<BrowserWorld, ReadContext>();
const contextFor = (world: BrowserWorld) => contexts.get(world)!;
const frameFor = (world: BrowserWorld) => world.page.frameLocator("[data-testid=mcp-app-frame]");
async function show(world: BrowserWorld, tool: string, args: Record<string, unknown> = {}) {
  const context = contextFor(world);
  const prepared = await context.host.prepare({ gameId: context.game.gameId, ...args }, tool);
  expect(prepared.result.isError).not.toBe(true);
  context.result = prepared.result.structuredContent;
  await context.host.show(prepared);
}

Given(
  "a Game Table MCP host with active and inactive characters",
  async function (this: BrowserWorld) {
    const game = await seedGame({ gmName: "Mira", playerCharacters: 2, gmWeapon: "complete" });
    const pool = await seedPool();
    try {
      const { secret } = await createMcpKeyService(databaseFromPool(pool)).issue(game.gm.accountId);
      const host = new McpAppHost(this.page, `${inject("frontendUrl")}/api/mcp`, secret);
      await host.connect();
      contexts.set(this, { game, host });
    } finally {
      await pool.end();
    }
  },
);
When("the GM opens the character card in the MCP host", async function (this: BrowserWorld) {
  await show(this, "read_character", { id: "Mira", sections: ["stats"] });
});
Then("the active character card is read-only", async function (this: BrowserWorld) {
  const card = frameFor(this).getByTestId("party-card");
  await card.waitFor();
  expect(await card.innerText()).toContain("Mira");
  expect(await card.getByTestId("party-hp").innerText()).toMatch(/\d+\s*\/\s*\d+/);
  expect(await card.getByTestId("party-mp").innerText()).toMatch(/\d+\s*\/\s*\d+/);
  for (const attr of ["DEX", "INS", "MIG", "WLP"]) {
    expect(await card.getByTestId(`roll-attribute-${attr}`).isDisabled()).toBe(true);
  }
  expect(await card.getByTestId("roll-weapon").isDisabled()).toBe(true);
});
When("the GM opens the party cards in the MCP host", async function (this: BrowserWorld) {
  await show(this, "get_table");
});
Then(
  "the party contains the active characters in order and stacks on narrow screens",
  async function (this: BrowserWorld) {
    const { game, result } = contextFor(this);
    const cards = frameFor(this).getByTestId("party-card");
    await expect.poll(() => cards.count()).toBe(2);
    const order = await cards.evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute("data-character-id")),
    );
    expect(order).toEqual(((result?.party ?? []) as { id: string }[]).map((member) => member.id));
    expect(order).toEqual(expect.arrayContaining([game.gmCharacterId, game.playerCharacterId]));
    await this.page.setViewportSize({ width: 304, height: 900 });
    const positions = () =>
      cards.evaluateAll((nodes) =>
        nodes.map((node) => Math.round(node.getBoundingClientRect().left)),
      );
    await expect.poll(positions).toEqual([0, 0]);
  },
);
When(
  "the GM requests an inactive character and opens an empty party",
  async function (this: BrowserWorld) {
    const { game } = contextFor(this);
    await show(this, "read_character", { id: game.playerCharacterIds[1], sections: ["stats"] });
    await frameFor(this).getByTestId("character-card-unavailable").waitFor();
    const pool = await seedPool();
    try {
      await pool.query("UPDATE characters SET gm_active=false WHERE id=$1", [game.gmCharacterId]);
      await pool.query("UPDATE players SET active_character_id=NULL WHERE id=$1", [
        game.membershipId,
      ]);
    } finally {
      await pool.end();
    }
    await show(this, "get_table");
  },
);
Then("both views show their corresponding empty states", async function (this: BrowserWorld) {
  const empty = frameFor(this).getByTestId("empty-result");
  await empty.waitFor();
  expect(await empty.innerText()).toMatch(/No active characters/);
});
When(
  "the GM opens empty roll history and records an opposed roll",
  async function (this: BrowserWorld) {
    await show(this, "read_throws");
    expect(await frameFor(this).getByTestId("roll-history").innerText()).toContain(
      "No rolls visible",
    );
    const { game } = contextFor(this);
    const pool = await seedPool();
    try {
      const id = randomUUID();
      await pool.query(
        "INSERT INTO throws(id,game_id,seq,private,author_account_id,kind,role,character_id,character_name,setup,outcome) VALUES ($1,$2,1,true,$3,'opposed-roll','GM',$4,'Mira',$5,$6)",
        [
          id,
          game.gameId,
          game.gm.accountId,
          game.gmCharacterId,
          {
            type: "free",
            note: "Opposed test",
            dice: [{ size: 8, label: null }],
            modifier: 2,
            redDice: [{ size: 6, label: null }],
            redModifier: 0,
          },
          {
            first: {
              dice: [{ label: null, size: 8, face: 5 }],
              modifier: 2,
              total: 7,
              result: "none",
            },
            second: {
              dice: [{ label: null, size: 6, face: 3 }],
              modifier: 0,
              total: 3,
              result: "none",
            },
            winner: "first",
          },
        ],
      );
    } finally {
      await pool.end();
    }
    await show(this, "read_throws");
  },
);
Then(
  "the history shows the saved dice and opposed result as read-only",
  async function (this: BrowserWorld) {
    const entry = frameFor(this).getByTestId("throw-entry");
    await entry.waitFor();
    expect(await entry.getByTestId("private-throw").isVisible()).toBe(true);
    expect(await entry.getByTestId("throw-modifier").innerText()).toContain("2");
    expect(await entry.getByTestId("throw-result").innerText()).toMatch(/7\s+vs\.?\s+3/i);
    expect(await entry.getByTestId("throw-outcome").innerText()).toContain("Mira");
    expect(await entry.getByTestId("reroll-throw").count()).toBe(0);
    expect(await entry.getByTestId("remove-throw").count()).toBe(0);
  },
);
When("the GM searches the MCP notebook for a saved detail", async function (this: BrowserWorld) {
  const { game } = contextFor(this);
  const pool = await seedPool();
  try {
    await pool.query(
      "INSERT INTO game_note_entries(id,game_id,title,content,text_fingerprint) VALUES ($1,$2,$3,$4,'fixture')",
      [
        randomUUID(),
        game.gameId,
        "River crossing",
        { ops: [{ insert: "The brass compass was under the bridge.\n" }] },
      ],
    );
  } finally {
    await pool.end();
  }
  await show(this, "search_notes", { query: "brass compass" });
});
Then(
  "note matches disclose their excerpts and report incomplete coverage",
  async function (this: BrowserWorld) {
    const frame = frameFor(this);
    const summary = frame.locator("summary[data-testid^='note-']");
    await summary.waitFor();
    expect(await summary.innerText()).toMatch(/River crossing\s+Text match/);
    await summary.click();
    expect(await frame.locator("details[open] p").innerText()).toContain("under the bridge");
    expect(await frame.getByTestId("note-match-count").innerText()).toContain("1");
    expect(await frame.getByTestId("note-coverage").innerText()).toMatch(/unavailable|indexing/);
  },
);
When(
  "the GM searches the MCP notebook for an unmatched detail",
  async function (this: BrowserWorld) {
    await show(this, "search_notes", { query: "unmatched detail" });
  },
);
Then(
  "the view shows the empty result and incomplete coverage",
  async function (this: BrowserWorld) {
    const frame = frameFor(this);
    expect(await frame.getByTestId("note-results").innerText()).toContain(
      "No matching text found.",
    );
    expect(await frame.getByTestId("note-coverage").innerText()).toMatch(/unavailable|indexing/);
  },
);
