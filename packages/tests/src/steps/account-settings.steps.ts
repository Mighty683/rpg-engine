import { Given, Then, When } from "@cucumber/cucumber";
import { expect, inject } from "vite-plus/test";
import { databaseFromPool } from "../../../backend/src/database/client.ts";
import { createMcpKeyService } from "../../../backend/src/modules/account-keys/service.ts";
import { AccountSettingsPage } from "../pages/account-settings-page.ts";
import { GameTablePage } from "../pages/game-table-page.ts";
import { seedAccount, seedPool } from "../support/seed.ts";
import type { BrowserWorld } from "../support/world.ts";

type Context = {
  settings: AccountSettingsPage;
  keys: Map<string, string>;
  accountId: string;
  copiedSecret?: string;
  revocationId?: string;
};

const contexts = new WeakMap<BrowserWorld, Context>();
const context = (world: BrowserWorld) => contexts.get(world)!;
const frontend = () => inject("frontendUrl");

async function signIn(world: BrowserWorld) {
  const account = await seedAccount();
  await new GameTablePage(world.page).signIn(frontend(), account.username, account.password);
  const state = {
    accountId: account.accountId,
    settings: new AccountSettingsPage(world.page),
    keys: new Map<string, string>(),
  };
  contexts.set(world, state);
  return state;
}

Given(
  "Avery is signed in, has no API keys, and is GM of zero games",
  async function (this: BrowserWorld) {
    await signIn(this);
    await this.games.emptyState.waitFor();
  },
);

Given(
  "Avery has two active keys identified in the scenario as {string} and {string}",
  async function (this: BrowserWorld, first: string, second: string) {
    const state = await signIn(this);
    const pool = await seedPool();
    try {
      const keys = createMcpKeyService(databaseFromPool(pool));
      for (const label of [first, second]) {
        const { key } = await keys.issue(state.accountId);
        state.keys.set(label, key.id);
      }
    } finally {
      await pool.end();
    }
  },
);

Given("Avery has no API keys and is on Account Settings", async function (this: BrowserWorld) {
  const { settings } = await signIn(this);
  await settings.open();
  await settings.empty.waitFor();
});

Given(
  "the browser will lose the response to Avery's next successful key creation",
  async function (this: BrowserWorld) {
    await context(this).settings.loseNextCreationResponse();
  },
);

When(
  "Avery opens Account Settings from the signed-in Account menu",
  async function (this: BrowserWorld) {
    await context(this).settings.open();
  },
);

Then(
  "the Game Table MCP section shows the empty state, endpoint, and setup instructions for both clients",
  async function (this: BrowserWorld) {
    const { settings } = context(this);
    await settings.empty.waitFor();
    expect(await settings.endpoint.textContent()).toBe(`${frontend()}/api/mcp`);
    expect(await settings.codex.isVisible()).toBe(true);
    expect(await settings.claude.isVisible()).toBe(true);
  },
);

When(
  "Avery generates an API key and remembers it as {string}",
  async function (this: BrowserWorld, label: string) {
    const { settings, keys } = context(this);
    keys.set(label, await settings.generateAndReadId());
  },
);

When("Avery generates an API key", async function (this: BrowserWorld) {
  await context(this).settings.generate();
});

Then(
  "the creation dialog shows the full secret and explains that it must be copied before closing",
  async function (this: BrowserWorld) {
    const { settings } = context(this);
    await settings.secret.waitFor();
    expect(/^rpg_mcp_[A-Za-z0-9_-]{43}$/.test(await settings.secret.inputValue())).toBe(true);
    expect(await settings.secretInstructions.textContent()).toContain(
      "Copy this key before closing",
    );
  },
);

When(
  "Avery copies {string} and closes the dialog",
  async function (this: BrowserWorld, label: string) {
    const state = context(this);
    await this.page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    state.copiedSecret = await state.settings.secret.inputValue();
    await state.settings.copy();
    await expect
      .poll(() =>
        this.page.evaluate(
          async (key) => (await navigator.clipboard.readText()) === key,
          state.copiedSecret,
        ),
      )
      .toBe(true);
    await state.settings.closeSecret();
    await state.settings.row(state.keys.get(label)!).waitFor();
  },
);

Then(
  "the clipboard contains its secret and the page shows the identifier and creation date",
  async function (this: BrowserWorld) {
    const { settings, keys, copiedSecret } = context(this);
    expect(
      await this.page.evaluate(
        async (key) => (await navigator.clipboard.readText()) === key,
        copiedSecret,
      ),
    ).toBe(true);
    const id = keys.get("First key")!;
    const entry = await settings.row(id).textContent();
    expect(entry).toContain(id.slice(0, 8));
    expect(entry).toContain("Created");
  },
);

When(
  "Avery returns through Games and reloads Account Settings",
  async function (this: BrowserWorld) {
    await this.games.returnToGames();
    await this.games.emptyState.waitFor();
    await context(this).settings.open();
    await this.page.reload();
  },
);

Then(
  "only the persistent metadata for {string} is visible",
  async function (this: BrowserWorld, label: string) {
    const { settings, keys } = context(this);
    await settings.row(keys.get(label)!).waitFor();
    expect(await settings.rows.count()).toBe(1);
    expect(await settings.secret.count()).toBe(0);
  },
);

When(
  "Avery opens Account Settings and chooses Revoke on {string}",
  async function (this: BrowserWorld, label: string) {
    const state = context(this);
    state.revocationId = state.keys.get(label)!;
    await state.settings.open();
    await state.settings.revoke(state.revocationId);
  },
);

Then(
  "the dialog identifies {string} and explains the effect on connected clients",
  async function (this: BrowserWorld, label: string) {
    const { settings, keys } = context(this);
    const text = await settings.confirmationText();
    expect(text).toContain(keys.get(label)!.slice(0, 8));
    expect(text).toContain("Clients using this key will lose access");
  },
);

When("Avery cancels", async function (this: BrowserWorld) {
  await context(this).settings.cancelRevocation();
});

Then("both key rows remain visible", async function (this: BrowserWorld) {
  expect(await context(this).settings.rows.count()).toBe(2);
});

When(
  "Avery opens the same confirmation and confirms revocation",
  async function (this: BrowserWorld) {
    const { settings, revocationId } = context(this);
    await settings.revoke(revocationId!);
    await settings.confirmRevocation();
  },
);

Then(
  "a toast confirms revocation and only the {string} row remains",
  async function (this: BrowserWorld, label: string) {
    const { settings, keys } = context(this);
    await settings.revocationToast.waitFor();
    await expect.poll(() => settings.rows.count()).toBe(1);
    expect(await settings.row(keys.get(label)!).isVisible()).toBe(true);
  },
);

When("Avery reloads Account Settings", async function (this: BrowserWorld) {
  await this.page.reload();
});

Then(
  "{string} remains and Avery can still open Games",
  async function (this: BrowserWorld, label: string) {
    const { settings, keys } = context(this);
    await settings.row(keys.get(label)!).waitFor();
    expect(await settings.rows.count()).toBe(1);
    await this.games.returnToGames();
    await this.games.emptyState.waitFor();
  },
);

Then(
  "an error toast directs Avery to check the key list before retrying",
  async function (this: BrowserWorld) {
    const { settings } = context(this);
    await settings.creationError.waitFor();
    expect(await settings.creationError.textContent()).toContain(
      "Refresh the key list before trying again",
    );
  },
);

When("Avery refreshes the list", async function (this: BrowserWorld) {
  await context(this).settings.refresh();
});

Then(
  "exactly one key appears, identified in the scenario as {string}, with metadata only",
  async function (this: BrowserWorld, label: string) {
    const { settings, keys } = context(this);
    await expect.poll(() => settings.rows.count()).toBe(1);
    const testId = await settings.rows.getAttribute("data-testid");
    keys.set(label, testId!.slice("mcp-key-".length));
    expect(await settings.secret.count()).toBe(0);
  },
);

When(
  "Avery revokes {string} and generates a replacement",
  async function (this: BrowserWorld, label: string) {
    const { settings, keys } = context(this);
    const id = keys.get(label)!;
    await settings.revoke(id);
    await settings.confirmRevocation();
    await settings.row(id).waitFor({ state: "hidden" });
    keys.set("replacement", await settings.generateAndReadId());
  },
);

Then("the replacement can be copied from its creation dialog", async function (this: BrowserWorld) {
  const { settings } = context(this);
  await this.page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const secret = await settings.secret.inputValue();
  await settings.copy();
  await expect
    .poll(() =>
      this.page.evaluate(async (key) => (await navigator.clipboard.readText()) === key, secret),
    )
    .toBe(true);
  await settings.closeSecret();
});

Then("after reloading the replacement is the only active key", async function (this: BrowserWorld) {
  const { settings, keys } = context(this);
  await this.page.reload();
  await settings.row(keys.get("replacement")!).waitFor();
  expect(await settings.rows.count()).toBe(1);
  expect(await settings.secret.count()).toBe(0);
});
