import { expect, test } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { createApp, h, shallowRef } from "vue";
import ReadOnlyCharacterCard from "../../src/modules/mcp-app/ReadOnlyCharacterCard.vue";
import { createWidgetFixtures } from "./fixtures";
import type { CharacterCardBlock } from "./types";

test("renders the table card with all dice visible and updates it when the GM changes characters", async () => {
  const { characterCards } = createWidgetFixtures();
  const nera = characterCards.find(({ id }) => id === "nera")!;
  const rowan = characterCards.find(({ id }) => id === "rowan")!;
  const character = shallowRef<CharacterCardBlock["character"]>(nera);
  const root = document.createElement("div");
  document.body.append(root);
  const app = createApp(() => h(ReadOnlyCharacterCard, { character: character.value }));
  app.mount(root);

  try {
    const card = page.getByTestId("party-card");
    const hp = card.getByTestId("party-hp");
    await expect.element(card).toHaveAttribute("data-character-id", nera.id);
    expect(card.element().querySelector(".character-name")).toHaveTextContent(nera.name);
    await expect.element(hp).toHaveTextContent(`${nera.resources.hp} / ${nera.maxima.hp}`);
    const healthBar = hp.element().closest('[role="progressbar"]');
    expect(healthBar).toHaveAttribute("aria-valuenow", String(nera.resources.hp));
    expect(healthBar).toHaveAttribute("aria-valuemax", String(nera.maxima.hp));
    expect(card.element().querySelector("details")).toBeNull();
    for (const attribute of ["DEX", "INS", "MIG", "WLP"] as const) {
      const die = card.getByTestId(`roll-attribute-${attribute}`);
      await expect.element(die).toBeVisible();
      await expect.element(die).toBeDisabled();
      expect(die.element().querySelector(".die-value")).toHaveTextContent(
        `d${(nera.currentDice ?? nera.baseDice)[attribute]}`,
      );
      expect(die.element().querySelector("svg.die-icon")).toBeVisible();
    }

    character.value = rowan;
    await expect.element(card).toHaveAttribute("data-character-id", rowan.id);
    expect(card.element().querySelector(".character-name")).toHaveTextContent(rowan.name);
    await expect.element(hp).toHaveTextContent(`${rowan.resources.hp} / ${rowan.maxima.hp}`);
    expect(
      card.getByTestId("roll-attribute-MIG").element().querySelector(".die-value"),
    ).toHaveTextContent(`d${(rowan.currentDice ?? rowan.baseDice).MIG}`);
    const weapon = card.getByTestId("roll-weapon");
    await expect.element(weapon).toBeDisabled();
    expect(weapon.element().textContent).toContain(rowan.weapons[0]!.name);

    character.value = null;
    await expect.element(page.getByTestId("character-card-unavailable")).toBeVisible();
    await expect.element(card).not.toBeInTheDocument();
  } finally {
    app.unmount();
    root.remove();
  }
});
