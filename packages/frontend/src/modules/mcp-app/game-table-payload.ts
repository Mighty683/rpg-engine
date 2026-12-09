import { characterEditInput, preparedCharacterEdit, record } from "./character-edit-payload.ts";
import type { GameTableBlock } from "./types";

function isBlock(value: unknown): value is GameTableBlock {
  const block = record(value);
  if (!block) return false;
  switch (block.type) {
    case "proposal-review":
      return (
        block.approval === "manual" &&
        !!preparedCharacterEdit(block) &&
        !!characterEditInput({
          gameId: block.gameId,
          id: block.characterId,
          changes: record(block.preview)?.changes,
        })
      );
    case "roll-review": {
      const diceValid = (dice: unknown) =>
        Array.isArray(dice) &&
        dice.every((d) => {
          const die = record(d);
          return (
            !!die &&
            Number.isInteger(die.size) &&
            (typeof die.label === "string" || die.label === null)
          );
        });
      return (
        typeof block.proposalId === "string" &&
        typeof record(block.input)?.gameId === "string" &&
        typeof block.expiresAt === "string" &&
        Number.isFinite(Date.parse(block.expiresAt)) &&
        (block.approval === "manual" || block.approval === "automatic") &&
        typeof block.characterName === "string" &&
        typeof block.private === "boolean" &&
        (typeof block.weapon === "string" || block.weapon === null) &&
        Number.isInteger(block.modifier) &&
        diceValid(block.dice) &&
        (block.dice as unknown[]).length > 0 &&
        diceValid(block.redDice) &&
        Number.isInteger(block.redModifier)
      );
    }
    case "character-card": {
      const character = record(block.character);
      return (
        block.character === null ||
        (typeof character?.id === "string" &&
          typeof character.name === "string" &&
          Array.isArray(character.classes) &&
          Array.isArray(character.weapons) &&
          !!record(character.resources) &&
          !!record(character.maxima) &&
          !!record(character.baseDice))
      );
    }
    case "roll-history":
      return (
        Array.isArray(block.rolls) &&
        block.rolls.every((roll) => {
          const entry = record(roll);
          const first = record(record(entry?.outcome)?.first);
          return !!entry && !!record(entry.setup) && Array.isArray(first?.dice);
        })
      );
    case "note-results":
      return (
        typeof block.query === "string" &&
        ["ready", "indexing", "unavailable"].includes(String(block.semanticStatus)) &&
        Array.isArray(block.notes) &&
        block.notes.every((note) => {
          const match = record(note);
          return (
            typeof match?.id === "string" &&
            typeof match.title === "string" &&
            typeof match.excerpt === "string" &&
            (match.source === "literal" || match.source === "semantic")
          );
        })
      );
    default:
      return false;
  }
}

export function readGameTableBlocks(result: unknown) {
  const blocks = record(record(result)?.presentation)?.blocks;
  // The table read returns up to 50 cards. A composition adds its review to those cards.
  if (!Array.isArray(blocks) || blocks.length > 51 || !blocks.every(isBlock)) return;
  const reviews = blocks.filter((block) => block.type === "proposal-review");
  if (!reviews.length) return blocks.length <= 50 ? blocks : undefined;
  const review = reviews[0]!;
  if (
    reviews.length === 1 &&
    (blocks[0] === review || blocks.at(-1) === review) &&
    blocks.every((block) => block === review || block.type === "character-card") &&
    blocks.some(
      (block) => block.type === "character-card" && block.character?.id === review.characterId,
    )
  )
    return blocks;
}
