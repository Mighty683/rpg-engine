import { expect, it } from "vite-plus/test";
import { readGameTableBlocks } from "./game-table-payload.ts";

it("keeps all 50 party cards with a single matching edit at either end", () => {
  const id = "40d71166-e8a9-4ad7-8cb3-483b50f207ca";
  const cards = Array.from({ length: 50 }, (_, i) => ({
    type: "character-card",
    character: {
      id: i === 0 ? id : String(i),
      name: "Party member",
      classes: [],
      weapons: [],
      resources: {},
      maxima: {},
      baseDice: {},
    },
  }));
  const review = {
    type: "proposal-review",
    gameId: id,
    characterId: id,
    proposalId: id,
    approval: "manual",
    expiresAt: "2026-12-10T00:00:00Z",
    preview: { prepared: true, name: "Party member", changes: { level: 6 }, before: { level: 5 } },
  };
  const parse = (blocks: unknown[]) => readGameTableBlocks({ presentation: { blocks } });
  expect(parse([review, ...cards])).toHaveLength(51);
  expect(parse([...cards, review])).toHaveLength(51);
  expect(parse([cards[0], review, cards[1]])).toBeUndefined();
  expect(parse([review, ...cards.slice(1)])).toBeUndefined();
  expect(parse([review, review, cards[0]])).toBeUndefined();
  expect(parse([...cards, cards[0]])).toBeUndefined();
});
