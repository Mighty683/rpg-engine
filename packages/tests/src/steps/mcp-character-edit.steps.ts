import { Given, Then, When } from "@cucumber/cucumber";
import { expect, inject } from "vite-plus/test";
import { databaseFromPool } from "../../../backend/src/database/client.ts";
import { createMcpKeyService } from "../../../backend/src/modules/account-keys/service.ts";
import { AgentEditPage } from "../pages/agent-edit-page.ts";
import { GameTablePage } from "../pages/game-table-page.ts";
import { McpAppHost } from "../support/mcp-app-host.ts";
import { seedGame, seedPool, type SeededGame } from "../support/seed.ts";
import type { BrowserWorld } from "../support/world.ts";

interface McpReviewContext {
  game: SeededGame;
  host: McpAppHost;
  table: GameTablePage;
  prepared?: Awaited<ReturnType<McpAppHost["prepare"]>>;
  release?: () => void;
}

const contexts = new WeakMap<BrowserWorld, McpReviewContext>();
const state = (world: BrowserWorld) => contexts.get(world)!;
const frontend = () => inject("frontendUrl");

async function prepareEdit(context: McpReviewContext, hp: number, ins?: number, lateInput = false) {
  const { host, game } = context;
  context.prepared = await host.prepare({
    gameId: game.gameId,
    id: game.gmCharacterId,
    changes: { resources: { hp }, ...(ins === undefined ? {} : { baseDice: { INS: ins } }) },
  });
  await host.show(context.prepared, { lateInput });
  if (!lateInput) await host.view.approval.waitFor();
}

async function status(context: McpReviewContext, expected: string) {
  const { status } = context.host.view;
  await expect.poll(() => status.getAttribute("data-state")).toBe(expected);
  return status.innerText();
}

async function tableCard(context: McpReviewContext, hp: number, ins: number) {
  await expect
    .poll(() => context.table.partyHealthAndInsight("Mira"))
    .toEqual({ hp, ins: `d${ins}` });
}

Given(
  "a manual-review GM has selected a game where Mira is active with HP 18 and base INS d10",
  async function (this: BrowserWorld) {
    const game = await seedGame({ gmName: "Mira" });
    const pool = await seedPool();
    let secret: string;
    try {
      await pool.query("UPDATE characters SET current_hp=18, ins_die=10 WHERE id=$1", [
        game.gmCharacterId,
      ]);
      ({ secret } = await createMcpKeyService(databaseFromPool(pool)).issue(game.gm.accountId));
    } finally {
      await pool.end();
    }
    const table = new GameTablePage(this.page);
    await table.signIn(frontend(), game.gm.username, game.gm.password);
    await table.openGame(frontend(), game.gameId);
    const hostPage = await this.browser!.newPage();
    const host = new McpAppHost(hostPage, `${frontend()}/api/mcp`, secret);
    await host.connect();
    contexts.set(this, { game, host, table });
  },
);

When(
  "the GM asks to set Mira's HP to {int} and base INS to d{int} in the MCP host",
  async function (this: BrowserWorld, hp: number, ins: number) {
    await prepareEdit(state(this), hp, ins);
  },
);
When(
  "the GM asks to set Mira's HP to {int} in the MCP host",
  async function (this: BrowserWorld, hp: number) {
    await prepareEdit(state(this), hp);
  },
);
Then(
  "the review shows HP {int} before {int}",
  async function (this: BrowserWorld, before: number, proposed: number) {
    expect(await state(this).host.view.readRow("Current HP")).toMatchObject({
      before: String(before),
      proposed: String(proposed),
    });
  },
);
Then(
  "the review shows HP {int} before {int} and labeled d{int} and d{int} icons",
  async function (
    this: BrowserWorld,
    before: number,
    proposed: number,
    fromDie: number,
    toDie: number,
  ) {
    const { view } = state(this).host;
    expect(await view.readRow("Current HP")).toMatchObject({
      before: String(before),
      proposed: String(proposed),
    });
    expect(await view.readRow("Base INS die")).toEqual({
      before: `d${fromDie}`,
      proposed: `d${toDie}`,
      icons: [1, 1],
    });
    await expect.poll(() => view.fitsFrame()).toBe(true);
  },
);
Then(
  "Mira's table card still shows HP {int} and INS d{int}",
  async function (this: BrowserWorld, hp: number, ins: number) {
    await tableCard(state(this), hp, ins);
  },
);
When("the GM approves the MCP edit", async function (this: BrowserWorld) {
  await state(this).host.view.approval.click();
});
Then("the review confirms the committed edit for Mira", async function (this: BrowserWorld) {
  const context = state(this);
  expect(await status(context, "applied")).toMatch(/^Edit applied · Revision \d+$/);
  expect(await context.host.view.panel.innerText()).toContain("Mira");
  expect(context.host.calls.at(-1)?.result.structuredContent).toMatchObject({
    kind: "edit_character",
    characterId: context.game.gmCharacterId,
  });
});
Then(
  "after reloading Mira's table card shows HP {int} and INS d{int}",
  async function (this: BrowserWorld, hp: number, ins: number) {
    await this.page.reload();
    await tableCard(state(this), hp, ins);
  },
);
When("the GM dismisses the MCP review", async function (this: BrowserWorld) {
  await state(this).host.view.dismissal.click();
});
Then(
  "the closed review reports dismissal without an apply call",
  async function (this: BrowserWorld) {
    const context = state(this);
    expect(await status(context, "dismissed")).toBe("Review dismissed");
    expect(await context.host.view.approval.count()).toBe(0);
    expect(context.host.calls).toEqual([]);
  },
);
When(
  "the host prepares Mira's HP {int} edit and delivers duplicate results before input",
  async function (this: BrowserWorld, hp: number) {
    await prepareEdit(state(this), hp, undefined, true);
  },
);
Then("approval waits for the matching complete input", async function (this: BrowserWorld) {
  const context = state(this);
  expect(await status(context, "waiting")).toContain("Waiting for the host");
  expect(await context.host.view.approval.count()).toBe(0);
  await context.host.deliverInput(context.prepared!.input);
  await context.host.view.approval.waitFor();
});
When(
  "the GM approves and the MCP host withholds the reply after commit",
  async function (this: BrowserWorld) {
    const context = state(this);
    context.release = context.host.holdAndLoseNextReply();
    await context.host.view.approval.click();
    await expect
      .poll(() => context.host.calls[0]?.result.structuredContent)
      .toMatchObject({ kind: "edit_character", characterId: context.game.gmCharacterId });
  },
);
Then(
  "the view shows applying with approval disabled and success withheld",
  async function (this: BrowserWorld) {
    const context = state(this);
    expect(await status(context, "applying")).toBe("Applying edit…");
    expect(await context.host.view.approval.isDisabled()).toBe(true);
    expect(await context.host.view.dismissal.isDisabled()).toBe(true);
  },
);
When("the MCP host reports that the first reply was lost", function (this: BrowserWorld) {
  state(this).release!();
});
Then("the view offers a retry of the original proposal", async function (this: BrowserWorld) {
  const context = state(this);
  expect(await status(context, "error")).toContain("Outcome unconfirmed");
  expect(await context.host.view.approval.innerText()).toBe("Retry proposal");
});
When("the GM retries the original MCP proposal", async function (this: BrowserWorld) {
  await state(this).host.view.approval.click();
});
Then(
  "the host sends the original IDs and obtains the same committed receipt",
  async function (this: BrowserWorld) {
    const context = state(this);
    expect(await status(context, "applied")).toContain("Edit applied");
    const [first, replay] = context.host.calls;
    expect(context.host.calls).toHaveLength(2);
    expect(first!.args).toEqual({
      gameId: context.game.gameId,
      proposalId: context.prepared!.result.structuredContent!.proposalId,
    });
    expect(replay?.args).toEqual(first?.args);
    expect(replay?.result.structuredContent).toEqual(first?.result.structuredContent);
    expect(JSON.parse(replay!.result.content[0]!.text!)).toEqual(
      JSON.parse(first!.result.content[0]!.text!),
    );
  },
);
Then(
  "the reloaded table shows HP {int} at the revision committed by the first call",
  async function (this: BrowserWorld, hp: number) {
    const context = state(this);
    await this.page.reload();
    await tableCard(context, hp, 10);
    const pool = await seedPool();
    try {
      const { rows } = await pool.query("SELECT revision FROM characters WHERE id=$1", [
        context.game.gmCharacterId,
      ]);
      expect(rows[0]!.revision).toBe(context.host.calls[0]!.result.structuredContent!.revision);
    } finally {
      await pool.end();
    }
  },
);
When(
  "a second GM session changes Mira's HP to {int}",
  async function (this: BrowserWorld, hp: number) {
    const { game } = state(this);
    const second = await this.browser!.newPage();
    try {
      const table = new GameTablePage(second);
      await table.signIn(frontend(), game.gm.username, game.gm.password);
      await table.openGame(frontend(), game.gameId);
      const edit = new AgentEditPage(second);
      await edit.openCharacter("Mira");
      expect(await edit.changeHp(hp)).toBe(200);
    } finally {
      await second.close();
    }
  },
);
Then(
  "the review reports a stale edit and asks for a fresh review",
  async function (this: BrowserWorld) {
    const context = state(this);
    expect(await status(context, "stale")).toBe(
      "Character changed. Ask the agent for a new review.",
    );
    expect(await context.host.view.approval.count()).toBe(0);
  },
);
When("the GM prepares Mira's public INS roll", async function (this: BrowserWorld) {
  const c = state(this);
  c.prepared = await c.host.prepare(
    {
      gameId: c.game.gameId,
      actor: "Mira",
      kind: "attribute",
      attributes: ["INS", "INS"],
      private: false,
    },
    "prepare_throw",
  );
  await c.host.show(c.prepared);
  await c.host.view.approval.waitFor();
});
Then(
  "the roll review shows Mira, two INS dice and the public audience",
  async function (this: BrowserWorld) {
    const { view } = state(this).host;
    const panel = view.page.getByTestId("mcp-app-frame").contentFrame().getByTestId("roll-review");
    const text = await panel.innerText();
    expect(text).toContain("Mira");
    expect(text).toContain("Public roll");
    expect(text.match(/d10/g)).toHaveLength(2);
    expect(text.match(/INS/g)).toHaveLength(2);
    expect(await view.approval.innerText()).toBe("Approve roll");
  },
);
Then("the game has no recorded throws", async function (this: BrowserWorld) {
  const p = await seedPool();
  try {
    expect(
      (await p.query("SELECT id FROM throws WHERE game_id=$1", [state(this).game.gameId])).rows,
    ).toEqual([]);
  } finally {
    await p.end();
  }
});
When(
  "the GM approves the roll and loses the reply after commit",
  async function (this: BrowserWorld) {
    const c = state(this);
    const release = c.host.holdAndLoseNextReply();
    await c.host.view.approval.click();
    await expect.poll(() => c.host.calls.length).toBe(1);
    expect(await status(c, "applying")).toBe("Recording roll…");
    release();
  },
);
Then(
  "the result card shows the only stored throw and both receipts match",
  async function (this: BrowserWorld) {
    const c = state(this);
    expect(await status(c, "applied")).toBe("Roll recorded");
    const [first, replay] = c.host.calls;
    expect(replay?.args).toEqual(first?.args);
    expect(replay?.result.structuredContent).toEqual(first?.result.structuredContent);
    expect(JSON.parse(replay!.result.content[0]!.text!)).toEqual(
      JSON.parse(first!.result.content[0]!.text!),
    );
    const entry = c.host.view.page
      .getByTestId("mcp-app-frame")
      .contentFrame()
      .getByTestId("throw-entry");
    const id = await entry.getAttribute("data-throw-id");
    const p = await seedPool();
    try {
      expect(
        (await p.query("SELECT id FROM throws WHERE game_id=$1", [c.game.gameId])).rows,
      ).toEqual([{ id }]);
    } finally {
      await p.end();
    }
    expect(first?.result.structuredContent).toMatchObject({ kind: "roll", throw: { id } });
  },
);

When(
  "the GM opens the combined party and HP edit with {word} first",
  async function (this: BrowserWorld, first: string) {
    const { host, game } = state(this);
    const proposed = await host.prepare({
      gameId: game.gameId,
      id: game.gmCharacterId,
      changes: { resources: { hp: 12 }, baseDice: { INS: 12 } },
    });
    const party = { type: "party" };
    const edit = {
      type: "character-edit",
      proposalId: proposed.result.structuredContent!.proposalId,
    };
    const blocks = first === "edit" ? [edit, party] : [party, edit];
    const prepared = await host.prepare({ gameId: game.gameId, blocks }, "present_table");
    state(this).prepared = prepared;
    await host.show(prepared);
    await host.view.approval.waitFor();
  },
);

Then(
  "the combined view shows {word} first and Mira has HP {int}",
  async function (this: BrowserWorld, first: string, hp: number) {
    const { host, prepared, game } = state(this);
    const frame = host.view.page.getByTestId("mcp-app-frame").contentFrame();
    const cards = frame.getByTestId("party-card");
    const order = await cards.evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute("data-character-id")),
    );
    expect(order).toEqual(
      (prepared!.result.structuredContent!.party as { id: string }[]).map((member) => member.id),
    );
    const top = await host.view.panel.evaluate((node) => node.getBoundingClientRect().top);
    const cardTop = await cards.first().evaluate((node) => node.getBoundingClientRect().top);
    expect(top < cardTop).toBe(first === "edit");
    await expect
      .poll(() => cards.nth(order.indexOf(game.gmCharacterId)).getByTestId("party-hp").innerText())
      .toMatch(new RegExp(`^${hp}\\s*/`));
  },
);
When(
  "the GM approves the combined edit and the card refresh fails",
  async function (this: BrowserWorld) {
    const { host } = state(this);
    host.rejectNextRefresh();
    await host.view.approval.click();
    await host.view.page
      .getByTestId("mcp-app-frame")
      .contentFrame()
      .getByTestId("refresh-failed")
      .waitFor();
  },
);
When("the GM retries the card refresh", async function (this: BrowserWorld) {
  const { host } = state(this);
  await host.view.page
    .getByTestId("mcp-app-frame")
    .contentFrame()
    .getByTestId("retry-refresh")
    .click();
});
Then(
  "the combined view retains one edit receipt and sends only scoped refresh calls",
  async function (this: BrowserWorld) {
    const { host, game } = state(this);
    expect(await status(state(this), "applied")).toContain("Revision");
    expect(host.calls).toHaveLength(1);
    expect(host.refreshGames).toEqual([game.gameId, game.gameId]);
  },
);
