import { visibleNoteText } from "../game-notes/note-document";
import { createPrototypeSeed, projectParty } from "../mock-backend/store";
import type { Character } from "../../src/modules/characters/types";
import type {
  CharacterCardBlock,
  NoteResultsBlock,
  ProposalReviewBlock,
  RollHistoryBlock,
} from "./types";

function characterSnapshot(record: Character): NonNullable<CharacterCardBlock["character"]> {
  const { canRoll: _canRoll, ...member } = projectParty(record);
  return {
    ...member,
    classSummary: member.classSummary ?? member.classes.map((name) => ({ name, level: null })),
    currentDice: member.currentDice ?? record.derived.currentDice,
  };
}

/** Snapshot of one GM's visible tool results, private to each gallery variant. */
export function createWidgetFixtures() {
  const { characters, notes, throws: rolls } = createPrototypeSeed();
  const characterCards = characters.map(characterSnapshot);
  const target = characterCards.find((character) => character.id === "nera")!;
  const proposedResources = { hp: 28, mp: 40 };
  const proposedBaseDice = { INS: 12 };
  const proposalReview: ProposalReviewBlock = {
    type: "proposal-review",
    proposalId: "ea525b46-4c85-4da9-bc93-d1cf105fe32c",
    characterName: target.name,
    changes: [
      { label: "Current HP", before: target.resources.hp, after: proposedResources.hp },
      { label: "Current MP", before: target.resources.mp, after: proposedResources.mp },
      {
        kind: "die",
        label: "Base INS die",
        before: `d${target.baseDice.INS}`,
        after: `d${proposedBaseDice.INS}`,
      },
    ],
    status: "review",
  };

  const rollHistory: RollHistoryBlock = {
    type: "roll-history",
    rolls: rolls.map((roll) => ({
      ...roll,
      private: roll.kind === "opposed-check",
      canRemove: false,
    })),
  };

  const ferry = notes.find((entry) => entry.title === "The ferryman’s price")!;
  const noteResults: NoteResultsBlock = {
    type: "note-results",
    query: "compass",
    semanticStatus: "ready",
    notes: [
      {
        id: ferry.id,
        title: ferry.title,
        excerpt: visibleNoteText(ferry.content),
        source: "literal",
      },
      {
        id: "e13b1361-ba00-4534-8dd9-a091f77c8998",
        title: "At the tollhouse",
        excerpt:
          "The guard locked Mara’s brass navigation instrument in the chest beneath the stairs.",
        source: "semantic",
      },
    ],
  };
  return {
    characterCards,
    proposalReview,
    rollHistory,
    noteResults,
    characterId: target.id,
    initialRevision: target.revision,
    proposedResources,
    proposedBaseDice,
  };
}
