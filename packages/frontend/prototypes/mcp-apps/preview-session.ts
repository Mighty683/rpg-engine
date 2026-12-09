import { makeThrow } from "../domain/fixtures";
import { createWidgetFixtures } from "./fixtures";
import type { CharacterCardBlock, RollReviewBlock, WidgetBlock, WidgetMessage } from "./types";

export const examples = [
  { id: "party", title: "Party character cards", prompt: "Show me the party’s character cards." },
  { id: "character", title: "Character card", prompt: "Show me Nera’s stats." },
  {
    id: "review",
    title: "Character edit",
    prompt: "Set Nera’s HP to 28, MP to 40, and base INS to d12.",
  },
  {
    id: "combined",
    title: "Party cards + edit",
    prompt:
      "Show me the party’s character cards, then prepare to set Nera’s HP to 28, MP to 40, and base INS to d12.",
  },
  {
    id: "roll-review",
    title: "Roll approval",
    prompt: "Roll a public Longsword accuracy check for Rowan Ash.",
  },
  { id: "rolls", title: "Recent rolls", prompt: "Show me the latest rolls and how they resolved." },
  { id: "notes", title: "Session notes", prompt: "Find the session notes about the compass." },
] as const;

export type ExampleId = (typeof examples)[number]["id"];

export const applyOutcomes = [
  "Success",
  "Stale revision",
  "Expired proposal",
  "Lost reply",
] as const;
export type ApplyOutcome = (typeof applyOutcomes)[number];

export function readFrameMessage(data: unknown): WidgetMessage | undefined {
  if (!data || typeof data !== "object" || !("type" in data)) return;
  const { type } = data;
  if (type === "mcp-preview/ready") return { type };
  if (type === "mcp-preview/resize" && "height" in data && typeof data.height === "number") {
    if (Number.isFinite(data.height) && data.height > 0) return { type, height: data.height };
  }
  if (type === "mcp-preview/approve" || type === "mcp-preview/dismiss") {
    if ("proposalId" in data && typeof data.proposalId === "string")
      return { type, proposalId: data.proposalId };
  }
}

function characterCard(character: CharacterCardBlock["character"]): CharacterCardBlock {
  return { type: "character-card", character };
}

/** One isolated conversation result. A lost reply can be recovered using the original proposal. */
export function createPreviewSession() {
  const fixtures = createWidgetFixtures();
  const review = fixtures.proposalReview;
  const roll = makeThrow("weapon-accuracy", false);
  roll.id = "approved-longsword-roll";
  roll.setup.note = "";
  const rollReview: RollReviewBlock = {
    type: "roll-review",
    proposalId: "69279d8f-cae0-4861-b8d3-094beae16b02",
    characterName: roll.characterName,
    dice: roll.setup.dice,
    weapon: roll.equipmentName,
    modifier: roll.setup.modifier,
    private: roll.private,
    status: "review",
  };
  const target = fixtures.characterCards.find(({ id }) => id === fixtures.characterId)!;
  const party = fixtures.characterCards.map(characterCard);
  let committedRevision: number | undefined;

  function blocks(
    example: ExampleId,
    empty: boolean,
    reviewFirst: boolean,
    characterId = "nera",
  ): WidgetBlock[] {
    switch (example) {
      case "review":
        return [review];
      case "combined":
        return reviewFirst ? [review, ...party] : [...party, review];
      case "party":
        return empty ? [] : party;
      case "character": {
        const stats = fixtures.characterCards.find(({ id }) => id === characterId);
        return [characterCard(empty ? null : (stats ?? null))];
      }
      case "roll-review":
        return rollReview.status === "applied"
          ? [rollReview, { type: "roll-history", rolls: [roll] }]
          : [rollReview];
      case "rolls":
        return [empty ? { ...fixtures.rollHistory, rolls: [] } : fixtures.rollHistory];
      case "notes":
        return [empty ? { ...fixtures.noteResults, notes: [] } : fixtures.noteResults];
    }
  }

  function apply(outcome: ApplyOutcome) {
    if (committedRevision === undefined) {
      if (outcome === "Stale revision") return "stale";
      if (outcome === "Expired proposal") return "expired";
      committedRevision = fixtures.initialRevision + 1;
      if (outcome === "Lost reply") return "error";
    }
    Object.assign(target.resources, fixtures.proposedResources);
    target.baseDice = { ...target.baseDice, ...fixtures.proposedBaseDice };
    target.currentDice = {
      ...(target.currentDice ?? target.baseDice),
      ...fixtures.proposedBaseDice,
    };
    target.revision = committedRevision;
    review.revision = committedRevision;
    return "applied";
  }

  function act(message: WidgetMessage, outcome: ApplyOutcome) {
    if (!("proposalId" in message)) return;
    if (message.proposalId === rollReview.proposalId) {
      if (message.type === "mcp-preview/dismiss" && rollReview.status === "review") {
        rollReview.status = "dismissed";
      }
      if (message.type === "mcp-preview/approve") {
        if (rollReview.status === "error") rollReview.status = "applied";
        else if (rollReview.status === "review") {
          rollReview.status =
            outcome === "Stale revision"
              ? "stale"
              : outcome === "Expired proposal"
                ? "expired"
                : outcome === "Lost reply"
                  ? "error"
                  : "applied";
        }
      }
      return;
    }
    if (message.proposalId !== review.proposalId) return;
    if (message.type === "mcp-preview/dismiss" && review.status === "review") {
      review.status = "dismissed";
    }
    if (message.type === "mcp-preview/approve" && ["review", "error"].includes(review.status)) {
      review.status = apply(outcome);
    }
  }

  return { act, blocks };
}
