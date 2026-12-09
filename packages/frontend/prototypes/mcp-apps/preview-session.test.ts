import { describe, expect, it } from "vite-plus/test";
import { createWidgetFixtures } from "./fixtures";
import { createPreviewSession, readFrameMessage } from "./preview-session";

const original = createWidgetFixtures();
const originalParty = original.characterCards.map((character) => ({
  type: "character-card",
  character,
}));
const { proposalId } = original.proposalReview;
const approve = { type: "mcp-preview/approve", proposalId } as const;

describe("MCP iframe host", () => {
  it("reveals one recorded roll only after approval or recovery of a lost reply", () => {
    const session = createPreviewSession();
    const results = () => session.blocks("roll-review", false, false);
    const [review] = results();
    if (review?.type !== "roll-review") throw new Error("Missing roll proposal");
    const approveRoll = { type: "mcp-preview/approve", proposalId: review.proposalId } as const;

    expect(results()).toEqual([expect.objectContaining({ status: "review" })]);
    session.act(approveRoll, "Lost reply");
    expect(results()).toEqual([expect.objectContaining({ status: "error" })]);
    session.act(approveRoll, "Lost reply");
    session.act(approveRoll, "Success");
    expect(results()).toEqual([
      expect.objectContaining({ status: "applied" }),
      expect.objectContaining({
        type: "roll-history",
        rolls: [expect.objectContaining({ id: "approved-longsword-roll" })],
      }),
    ]);
  });

  it("shows Nera’s table resources and unranked class without granting roll actions", () => {
    const session = createPreviewSession();
    expect(session.blocks("character", true, false)).toEqual([
      { type: "character-card", character: null },
    ]);
    const [card] = session.blocks("character", false, false);
    expect(card).toMatchObject({
      type: "character-card",
      character: {
        id: "nera",
        name: "Nera Vale",
        level: 5,
        classes: ["Elementalist"],
        classSummary: [{ name: "Elementalist", level: null }],
        resources: { hp: 16, mp: 32, ip: 3, fabula: 2 },
        maxima: { hp: 35, mp: 45, ip: 6 },
        defense: 8,
        magicDefense: 10,
        weapons: [],
        currentDice: { DEX: 8, INS: 10, MIG: 6, WLP: 8 },
      },
    });
    expect(card).not.toHaveProperty("character.canRoll");
  });

  it("shows the requested active player character and handles an unavailable id", () => {
    const session = createPreviewSession();
    session.act(approve, "Success");
    expect(session.blocks("character", false, false, "rowan")[0]).toMatchObject({
      type: "character-card",
      character: {
        id: "rowan",
        name: "Rowan Ash",
        classes: ["Guardian"],
        classSummary: [{ name: "Guardian", level: null }],
        resources: { hp: 28, mp: 24, ip: 5, fabula: 3 },
        maxima: { hp: 55, mp: 45, ip: 6 },
        weapons: [
          {
            id: "longsword",
            name: "Longsword",
            equipped: true,
            accuracyDice: ["DEX", "MIG"],
            accuracyBonus: 1,
          },
        ],
      },
    });
    expect(session.blocks("character", false, false, "other-game")).toEqual([
      { type: "character-card", character: null },
    ]);
  });

  it("shows each party member's individual card in table order and updates only the approved target", () => {
    const session = createPreviewSession();
    const [rowan] = session.blocks("character", false, false, "rowan");
    const [nera] = session.blocks("character", false, false, "nera");
    expect(session.blocks("party", false, false)).toEqual([rowan, nera]);
    expect(session.blocks("combined", false, false)).toEqual([
      rowan,
      nera,
      original.proposalReview,
    ]);
    session.act({ ...approve, proposalId: "another-proposal" }, "Success");
    expect(session.blocks("review", false, false)).toEqual([original.proposalReview]);

    session.act(approve, "Success");
    session.act(approve, "Success");
    const party = session.blocks("party", false, false);
    const [review] = session.blocks("review", false, false);
    expect(party[0]).toEqual(originalParty[0]);
    expect(party[1]).toMatchObject({
      type: "character-card",
      character: {
        id: "nera",
        revision: original.initialRevision + 1,
        resources: original.proposedResources,
        baseDice: original.proposedBaseDice,
        currentDice: original.proposedBaseDice,
      },
    });
    expect(review).toMatchObject({ status: "applied", revision: original.initialRevision + 1 });
    expect(session.blocks("character", false, false)[0]).toMatchObject({
      character: { resources: original.proposedResources, baseDice: original.proposedBaseDice },
    });
    expect(session.blocks("combined", false, false)).toEqual([...party, review]);
    expect(session.blocks("combined", false, true)).toEqual([review, ...party]);
    expect(createPreviewSession().blocks("party", false, false)).toEqual(originalParty);
  });

  it("recovers a lost reply using the same proposal", () => {
    const session = createPreviewSession();
    session.act(approve, "Lost reply");
    expect(session.blocks("review", false, false)[0]).toMatchObject({ status: "error" });
    expect(session.blocks("party", false, false)).toEqual(originalParty);
    expect(session.blocks("character", false, false)[0]).toMatchObject({
      character: {
        id: original.characterId,
        resources: { hp: 16 },
        revision: original.initialRevision,
      },
    });
    session.act(approve, "Lost reply");
    expect(session.blocks("character", false, false)[0]).toMatchObject({
      character: { resources: original.proposedResources, baseDice: original.proposedBaseDice },
    });
    expect(session.blocks("review", false, false)[0]).toMatchObject({
      status: "applied",
      revision: original.initialRevision + 1,
    });
  });

  it.each([
    ["Stale revision", "stale"],
    ["Expired proposal", "expired"],
  ] as const)("keeps the original HP on %s and requires a new proposal", (outcome, status) => {
    const session = createPreviewSession();
    session.act(approve, outcome);
    session.act(approve, "Success");
    expect(session.blocks("review", false, false)[0]).toMatchObject({ status });
    expect(session.blocks("party", false, false)).toEqual(originalParty);
  });

  it("dismisses a review without applying a subsequent approval", () => {
    const session = createPreviewSession();
    session.act({ type: "mcp-preview/dismiss", proposalId }, "Success");
    session.act(approve, "Success");
    expect(session.blocks("review", false, false)[0]).toMatchObject({ status: "dismissed" });
    expect(session.blocks("party", false, false)).toEqual(originalParty);
  });

  it("projects empty read results without changing the saved examples", () => {
    const session = createPreviewSession();
    expect(session.blocks("party", true, false)).toEqual([]);
    expect(session.blocks("rolls", true, false)).toEqual([{ ...original.rollHistory, rolls: [] }]);
    expect(session.blocks("notes", true, false)).toEqual([{ ...original.noteResults, notes: [] }]);
    expect(session.blocks("party", false, false)).toEqual(originalParty);
    expect(session.blocks("rolls", false, false)).toEqual([original.rollHistory]);
    expect(session.blocks("notes", false, false)).toEqual([original.noteResults]);
  });

  it("rejects malformed or unrelated messages before touching the preview", () => {
    const invalid = [
      null,
      {},
      "approve",
      { type: "mcp-preview/resize", height: Infinity },
      { type: "mcp-preview/resize", height: -1 },
      { type: "mcp-preview/approve", proposalId: 9 },
    ];
    expect(invalid.map(readFrameMessage)).toEqual(invalid.map(() => undefined));
    expect(readFrameMessage(approve)).toEqual(approve);
    expect(readFrameMessage({ type: "mcp-preview/ready" })).toEqual({ type: "mcp-preview/ready" });
    expect(readFrameMessage({ type: "mcp-preview/resize", height: 123 })).toEqual({
      type: "mcp-preview/resize",
      height: 123,
    });
  });
});
