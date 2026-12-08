import { expect, test, vi } from "vite-plus/test";
import { apiServicesKey } from "../../shared/api-services";
import { browserApiServices } from "../../shared/api-services.browser-support";
import { page } from "vite-plus/test/browser";
import { createApp, defineComponent, h } from "vue";
import { createMemoryHistory, createRouter } from "vue-router";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import UApp from "@nuxt/ui/components/App.vue";
import ui from "@nuxt/ui/vue-plugin";
import { createFrontendI18n } from "../../shared/i18n";
import { account } from "../auth/session";
import GameTable from "./GameTable.vue";
import "../../style.css";

const character = {
  id: "character-1",
  revision: 0,
  name: "Hero",
  classes: ["Lantern Guard 5"],
  classSummary: [{ name: "Lantern Guard", level: 5 }],
  baseDice: { DEX: 8, INS: 8, MIG: 6, WLP: 6 },
  currentDice: { DEX: 8, INS: 10, MIG: 6, WLP: 6 },
  resources: { hp: 6, mp: 8, ip: 5, fabula: 3 },
  maxima: { hp: 10, mp: 10, ip: 5 },
  defense: 8,
  magicDefense: 8,
  weapons: [],
  canRoll: true,
};

function tableFixtures(role: "GM" | "Player"): Record<string, unknown> {
  const members = role === "Player" ? [{ accountId: role, activeCharacterId: character.id }] : [];
  const characters =
    role === "Player" ? [{ id: character.id, name: character.name, level: 5 }] : [];
  return {
    members: { members },
    characters: { characters },
    [character.id]: { character: { sheet: { equipment: [] } } },
  };
}

async function mountTable(
  post: (body: unknown) => Promise<Response>,
  role: "GM" | "Player" = "GM",
) {
  const fixtures = tableFixtures(role);
  let revision = 0;
  let historyReads = 0;
  const submissions: unknown[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith("/auth/csrf")) return Response.json({ csrfToken: "test-token" });
      if (url.includes("/throws") && init?.method === "POST") {
        if (typeof init.body !== "string") throw new Error("Expected a JSON request body");
        const body = JSON.parse(init.body);
        submissions.push(body);
        return post(body);
      }
      if (url.includes("/throws")) {
        historyReads++;
        return Response.json({ throws: [] });
      }
      if (url.endsWith("/party"))
        return Response.json({ characters: [{ ...character, revision }] });
      const fixture = fixtures[url.slice(url.lastIndexOf("/") + 1)];
      if (fixture) return Response.json(fixture);
      throw new Error(`Unexpected request: ${url}`);
    }),
  );
  account.value = { id: role, username: role };
  const root = document.createElement("div");
  document.body.append(root);
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: "/", component: GameTable }],
  });
  await router.push("/");
  const app = createApp(
    defineComponent({
      setup: () => () =>
        h(UApp, null, {
          default: () => h(GameTable, { gameId: "game-1", role, throwsHint: 0 }),
        }),
    }),
  );
  app
    .provide(apiServicesKey, browserApiServices)
    .use(router)
    .use(ui)
    .use(createFrontendI18n())
    .use(VueQueryPlugin, {
      queryClient: new QueryClient({
        defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
      }),
    });
  app.mount(root);
  return {
    submissions,
    historyReads: () => historyReads,
    setRevision: (value: number) => {
      revision = value;
    },
    cleanup: () => {
      app.unmount();
      root.remove();
      account.value = null;
      vi.unstubAllGlobals();
    },
  };
}

test("a pending roll cannot be submitted twice, and an uncertain response refreshes history", async () => {
  let rejectRoll!: (reason: Error) => void;
  const table = await mountTable(
    () =>
      new Promise<Response>((_resolve, reject) => {
        rejectRoll = reject;
      }),
  );
  try {
    await expect.element(page.getByTestId("roll-attribute-DEX")).toBeVisible();
    const tabs = ["open-character-sheets", "edge-tab-npcs", "edge-tab-history"].map((id) =>
      document.querySelector<HTMLElement>(`[data-testid="${id}"]`),
    );
    expect(tabs.every((tab) => tab?.parentElement === tabs[0]?.parentElement)).toBe(true);
    expect(Number.parseFloat(getComputedStyle(tabs[1]!).marginTop)).toBeLessThan(0);
    expect(Number.parseFloat(getComputedStyle(tabs[2]!).marginTop)).toBeLessThan(0);
    await expect.element(page.getByTestId("edge-tab-history")).toBeVisible();
    await expect.element(page.getByTestId("make-roll")).not.toBeInTheDocument();
    await page.getByTestId("edge-tab-history").click();
    await page.getByTestId("make-roll").click();
    await page.getByTestId("add-die-d8").click();
    await page.getByTestId("private-roll").click();
    await page.getByTestId("submit-free-roll").click();
    await expect.element(page.getByTestId("submit-free-roll")).toBeDisabled();
    expect(table.submissions).toHaveLength(1);
    expect(table.submissions[0]).toMatchObject({
      sourceThrowId: null,
      private: true,
      setup: { type: "free", dice: [8] },
    });
    const initialReads = table.historyReads();
    rejectRoll(new Error("connection lost"));
    await expect.poll(() => table.historyReads()).toBeGreaterThan(initialReads);
    await expect.element(page.getByTestId("free-roll-dialog")).not.toBeInTheDocument();
    await expect
      .poll(() => document.body.textContent)
      .toContain("Check history before rolling again");
  } finally {
    table.cleanup();
  }
});

test("a stale character roll closes and a new roll uses the refreshed revision", async () => {
  const table = await mountTable(async () =>
    Response.json({ error: { code: "ERR01" } }, { status: 409 }),
  );
  try {
    await page.getByTestId("roll-attribute-DEX").click();
    table.setRevision(1);
    await page.getByTestId("private-roll").click();
    await page.getByTestId("submit-roll").click();
    await expect.element(page.getByTestId("roll-dialog")).not.toBeInTheDocument();
    await expect.poll(() => document.body.textContent).toContain("Open the roll again");
    await expect.poll(() => table.historyReads()).toBeGreaterThan(1);
    await page.getByTestId("roll-attribute-DEX").click();
    await page.getByTestId("submit-roll").click();
    await expect.poll(() => table.submissions.length).toBe(2);
    expect(table.submissions[0]).toMatchObject({ private: true, setup: { expectedRevision: 0 } });
    expect(table.submissions[1]).toMatchObject({ private: false, setup: { expectedRevision: 1 } });
  } finally {
    table.cleanup();
  }
});

test("the player can expand their pinned card, roll a stat, and use the side panels", async () => {
  const table = await mountTable(async () => Response.json({}), "Player");
  const playerCard = page.getByTestId("player-character");
  const party = page.getByTestId("party-list");
  const summary = page.getByTestId("collapsed-player-character");
  const expand = page.getByTestId("open-player-character");
  const collapse = page.getByTestId("collapse-player-character");
  const history = page.getByTestId("edge-tab-history");
  const rolls = page.getByTestId("player-quick-rolls");

  try {
    await expect.poll(() => playerCard.query()?.textContent).toContain("Lantern Guard lv. 5");
    await expect.element(party.getByTestId("party-card")).not.toBeInTheDocument();
    await expect.element(summary).not.toBeInTheDocument();

    await collapse.click();
    await expect.element(playerCard).not.toBeInTheDocument();
    await expect.element(summary).toBeVisible();
    expect(summary.element().textContent).toContain("Hero");
    expect(summary.element().textContent).toContain("Lv 5");
    await expect.element(summary.getByTestId("player-summary-hp")).toHaveTextContent("6 / 10");
    expect(summary.element().textContent).toContain("8 / 10");
    await expect.element(expand).toHaveFocus();

    await rolls.getByTestId("roll-attribute-INS").click();
    const roll = page.getByTestId("roll-dialog");
    await expect.element(roll.getByTestId("die-size-INS-10")).toBeChecked();
    await expect.element(playerCard).not.toBeInTheDocument();
    await expect.element(summary).not.toBeInTheDocument();
    await roll.getByTestId("cancel-roll").click();
    await expect.element(summary).toBeVisible();

    await history.click();
    await expect.element(page.getByTestId("make-roll")).toBeVisible();
    await expect.element(summary).not.toBeInTheDocument();
    await expect.element(playerCard).not.toBeInTheDocument();
    await history.click();
    await expect.element(summary).toBeVisible();

    const hpBar = summary.getByTestId("player-summary-hp").element().getBoundingClientRect();
    const resourceHit = document.elementFromPoint(
      hpBar.x + hpBar.width / 2,
      hpBar.y + hpBar.height / 2,
    );
    expect(resourceHit).toBe(expand.element());
    (resourceHit as HTMLButtonElement).click();
    await expect.element(playerCard).toBeVisible();
    await expect.element(collapse).toHaveFocus();
  } finally {
    table.cleanup();
  }
});
