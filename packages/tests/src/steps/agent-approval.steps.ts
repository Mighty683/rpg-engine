import { Given, Then, When } from "@cucumber/cucumber";
import { expect } from "vite-plus/test";
import { AccountSettingsPage } from "../pages/account-settings-page.ts";
import { AgentPage } from "../pages/agent-page.ts";
import { AgentEditPage } from "../pages/agent-edit-page.ts";
import { AgentRollPage } from "../pages/agent-roll-page.ts";
import { GameTablePage } from "../pages/game-table-page.ts";
import type { AgentWorld } from "../support/agent-game.ts";
import { approvalProvider } from "../support/agent-approval.ts";
import { seedAgentRolls } from "../support/agent-rolls.ts";
import { startAgentServer } from "../support/agent-server.ts";
import { seedGame, seedPool } from "../support/seed.ts";

type Game = Awaited<ReturnType<typeof seedGame>> & { npcId: string };
const games = new WeakMap<AgentWorld, Map<string, Game>>();
const game = (world: AgentWorld, name: string) => games.get(world)!.get(name)!;
const settings = (world: AgentWorld) => new AccountSettingsPage(world.page);
const enabled = (value: string) => value === "on";

async function persisted(world: AgentWorld, name: string) {
  const pool = await seedPool();
  const { gameId, gmCharacterId, npcId } = game(world, name);
  try {
    const result = await pool.query<{ rolls: number; hp: number; notes: string }>(
      `SELECT
        (SELECT count(*)::int FROM throws WHERE game_id = $1) AS rolls,
        (SELECT current_hp FROM characters WHERE id = $2) AS hp,
        (SELECT notes FROM npcs WHERE id = $3) AS notes`,
      [gameId, gmCharacterId, npcId],
    );
    return result.rows[0]!;
  } finally {
    await pool.end();
  }
}

async function expectApproval(world: AgentWorld, autoApproval: boolean) {
  await expect.poll(() => world.agent.approval.isEnabled()).toBe(true);
  await expect.poll(() => world.agent.approval.isChecked()).toBe(autoApproval);
  expect(await world.agent.approvalMode.textContent()).toBe(
    autoApproval ? "Auto-approval on" : "Manual review",
  );
}

Given(
  "Avery is the GM of {string} and {string} with both approval modes off",
  async function (this: AgentWorld, first: string, second: string) {
    const firstGame = await seedGame({ name: first });
    const secondGame = await seedGame({ name: second, gm: firstGame.gm });
    const scenarios = new Map<string, Game>();
    const pool = await seedPool();
    try {
      for (const [name, data] of [
        [first, firstGame],
        [second, secondGame],
      ] as const) {
        const { agile } = await seedAgentRolls(
          pool,
          data.gameId,
          data.gmCharacterId,
          data.playerCharacterId,
        );
        scenarios.set(name, { ...data, npcId: agile });
      }
    } finally {
      await pool.end();
    }
    games.set(this, scenarios);
    this.agentServer = await startAgentServer(approvalProvider);
    this.agent = new AgentPage(this.page);
    await this.page.setViewportSize({ width: 390, height: 844 });
    await new GameTablePage(this.page).signIn(
      this.agentServer.url,
      firstGame.gm.username,
      firstGame.gm.password,
    );
  },
);

When("Avery opens approval settings", async function (this: AgentWorld) {
  if (await this.agent.draft.isVisible()) await this.agent.close();
  await settings(this).open();
});

Then(
  /^approval settings show Agent (on|off) and MCP (on|off)$/,
  async function (this: AgentWorld, agent: string, mcp: string) {
    const view = settings(this);
    for (const [surface, mode] of [
      ["agent", agent],
      ["mcp", mcp],
    ] as const) {
      const approval = view.approval(surface);
      await expect.poll(() => approval.isEnabled()).toBe(true);
      expect(await approval.isChecked()).toBe(enabled(mode));
    }
  },
);

When(
  /^Avery sets (Agent|MCP) auto-approval (on|off) in settings and reloads$/,
  async function (this: AgentWorld, name: "Agent" | "MCP", mode: string) {
    const surface = name === "Agent" ? "agent" : "mcp";
    const approval = settings(this).approval(surface);
    await approval.setChecked(enabled(mode));
    await expect.poll(() => approval.isEnabled()).toBe(true);
    await this.page.reload();
  },
);

When("Avery turns on Agent auto-approval in settings", async function (this: AgentWorld) {
  await settings(this).approval("agent").check();
});

When("Avery opens the approval chat in {string}", async function (this: AgentWorld, name: string) {
  await new GameTablePage(this.page).openGame(this.agentServer.url, game(this, name).gameId);
  await this.agent.open();
});

When(
  /^Avery turns (on|off) the Agent header switch$/,
  async function (this: AgentWorld, mode: string) {
    await this.agent.approval.setChecked(enabled(mode));
  },
);

When(
  "the browser will lose the next successful Agent approval save response",
  async function (this: AgentWorld) {
    await settings(this).loseNextApprovalResponse();
  },
);

Then("the approval save toast reports an uncertain outcome", async function (this: AgentWorld) {
  await settings(this).approvalSaveUnconfirmed.first().waitFor();
});

Then("the header shows Manual review", async function (this: AgentWorld) {
  await expectApproval(this, false);
});

Then("the header shows Auto-approval on and chat is empty", async function (this: AgentWorld) {
  await expectApproval(this, true);
  expect(await this.agent.messages.count()).toBe(0);
});

Then(
  "the header shows Auto-approval on and there is one automatic roll in {string}",
  async function (this: AgentWorld, name: string) {
    await expectApproval(this, true);
    const rolls = new AgentRollPage(this.page);
    await rolls.result.waitFor();
    expect(await this.agent.automaticResults.count()).toBe(1);
    expect(await rolls.preview.count()).toBe(0);
    expect((await persisted(this, name)).rolls).toBe(1);
  },
);

Then(
  "the header shows Auto-approval on and Robert has 8 HP in {string}",
  async function (this: AgentWorld, name: string) {
    await expectApproval(this, true);
    await this.agent.automaticResults.waitFor();
    expect(await new AgentEditPage(this.page).diff.count()).toBe(0);
    expect((await persisted(this, name)).hp).toBe(8);
  },
);

Then(
  "the header shows Manual review and a roll awaits approval in {string}",
  async function (this: AgentWorld, name: string) {
    await expectApproval(this, false);
    await new AgentRollPage(this.page).preview.waitFor();
    expect((await persisted(this, name)).rolls).toBe(1);
  },
);

Then(
  "the Agent asks for a detail and no roll is committed in {string}",
  async function (this: AgentWorld, name: string) {
    await expect.poll(() => this.agent.transcript.innerText()).toContain("Which dice?");
    expect((await persisted(this, name)).rolls).toBe(0);
  },
);

Then(
  "the header shows Manual review and the NPC remains unchanged in {string} until approved",
  async function (this: AgentWorld, name: string) {
    await expectApproval(this, false);
    const edit = new AgentEditPage(this.page);
    await edit.review();
    expect((await persisted(this, name)).notes).toBe("Hidden ambush");
    expect(await edit.accept("PUT")).toBe(200);
    expect((await persisted(this, name)).notes).toBe("guarding the bridge");
  },
);
