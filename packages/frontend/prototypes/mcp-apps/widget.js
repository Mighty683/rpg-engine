import SessionNotes from "../../src/modules/mcp-app/SessionNotes.vue";
import CharacterEditReview from "../../src/modules/mcp-app/CharacterEditReview.vue";
import RollApproval from "../../src/modules/mcp-app/RollApproval.vue";
import { defineCustomElement } from "vue";
import RecentRolls from "../../src/modules/mcp-app/RecentRolls.vue";
import ReadOnlyCharacterCard from "../../src/modules/mcp-app/ReadOnlyCharacterCard.vue";

// Let the iframe stylesheet style the same component tree as the game table.
customElements.define(
  "rpg-character-card",
  defineCustomElement(ReadOnlyCharacterCard, { shadowRoot: false }),
);

customElements.define("rpg-recent-rolls", defineCustomElement(RecentRolls, { shadowRoot: false }));

customElements.define(
  "rpg-roll-approval",
  defineCustomElement(RollApproval, { shadowRoot: false }),
);

customElements.define(
  "rpg-character-edit-review",
  defineCustomElement(CharacterEditReview, { shadowRoot: false }),
);

customElements.define(
  "rpg-session-notes",
  defineCustomElement(SessionNotes, { shadowRoot: false }),
);

// Runs inside the opaque-origin iframe. Only the gallery host supplies results and handles actions.
const blocks = document.getElementById("blocks");
let hostOrigin = "*";

function send(message) {
  window.parent.postMessage(message, hostOrigin);
}

function element(tag, value, className) {
  const node = document.createElement(tag);
  if (value !== undefined) node.textContent = String(value);
  if (className) node.className = className;
  return node;
}

const attributeNames = ["DEX", "INS", "MIG", "WLP"];

function characterCard(character) {
  const card = document.createElement("rpg-character-card");
  card.character = character;
  return card;
}

const reviewStatuses = {
  review: "",
  applying: "Applying edit…",
  applied: "Edit applied",
  dismissed: "Review dismissed",
  stale: "Character changed. Ask the agent for a new review.",
  expired: "Proposal expired. Ask the agent for a fresh review.",
  error: "Outcome unconfirmed. Retry this proposal to retrieve its result.",
};

function proposalReview(block) {
  const panel = document.createElement("rpg-character-edit-review");
  panel.review = block;
  panel.mayApprove = block.status === "review" || block.status === "error";
  panel.mayDismiss = block.status === "review";
  for (const action of ["approve", "dismiss"])
    panel.addEventListener(action, () =>
      send({ type: `mcp-preview/${action}`, proposalId: block.proposalId }),
    );
  return panel;
}

function rollReview(block) {
  const panel = document.createElement("rpg-roll-approval");
  panel.review = block;
  panel.statusText = block.status === "applied" ? "Roll recorded" : reviewStatuses[block.status];
  for (const action of ["approve", "dismiss"]) {
    panel.addEventListener(action, () =>
      send({ type: `mcp-preview/${action}`, proposalId: block.proposalId }),
    );
  }
  return panel;
}

function noteResults(block) {
  const panel = document.createElement("rpg-session-notes");
  panel.result = block;
  return panel;
}

const isText = (value) => typeof value === "string";
const isCell = (value) => value === null || isText(value) || Number.isFinite(value);
const optionalInteger = (value) => value === null || Number.isInteger(value);
const rowsMatch = (rows, check) => Array.isArray(rows) && rows.every((row) => row && check(row));
const hasDice = (dice) => attributeNames.every((name) => Number.isInteger(dice?.[name]));

function isWeapon(weapon) {
  return (
    isText(weapon.id) &&
    isText(weapon.name) &&
    Array.isArray(weapon.accuracyDice) &&
    weapon.accuracyDice.length === 2 &&
    weapon.accuracyDice.every((die) => die === null || attributeNames.includes(die)) &&
    typeof weapon.ready === "boolean"
  );
}

function isCharacterCard(value) {
  return (
    value === null ||
    Boolean(
      value &&
      isText(value.id) &&
      isText(value.name) &&
      Array.isArray(value.classes) &&
      value.classes.every(isText) &&
      (value.classSummary === undefined ||
        rowsMatch(
          value.classSummary,
          (entry) => isText(entry.name) && optionalInteger(entry.level),
        )) &&
      [value.level ?? null, value.defense, value.magicDefense].every(optionalInteger) &&
      ["hp", "mp", "ip", "fabula"].every((key) => Number.isInteger(value.resources?.[key])) &&
      ["hp", "mp", "ip"].every((key) => Number.isInteger(value.maxima?.[key])) &&
      hasDice(value.baseDice) &&
      (value.currentDice === undefined || hasDice(value.currentDice)) &&
      rowsMatch(value.weapons, isWeapon) &&
      (value.tags === undefined ||
        rowsMatch(value.tags, (tag) => isText(tag.name) && isText(tag.color))),
    )
  );
}

const rollKinds = [
  "attribute-check",
  "attribute-roll",
  "weapon-accuracy",
  "free",
  "opposed-check",
  "opposed-roll",
];

function isRollSide(side) {
  return (
    Number.isInteger(side?.total) &&
    Number.isInteger(side.modifier) &&
    rowsMatch(
      side.dice,
      (die) =>
        (die.label === null || isText(die.label)) &&
        Number.isInteger(die.size) &&
        Number.isInteger(die.face),
    )
  );
}

function isRoll(roll) {
  return (
    isText(roll.id) &&
    isText(roll.characterName) &&
    isText(roll.role) &&
    typeof roll.private === "boolean" &&
    rollKinds.includes(roll.kind) &&
    roll.setup != null &&
    isRollSide(roll.outcome?.first) &&
    (roll.outcome.second == null || isRollSide(roll.outcome.second))
  );
}

function renderBlock(block) {
  if (!block) return null;
  switch (block.type) {
    case "character-card":
      return isCharacterCard(block.character) ? characterCard(block.character) : null;
    case "proposal-review":
      return isText(block.proposalId) &&
        isText(block.characterName) &&
        Object.hasOwn(reviewStatuses, block.status) &&
        block.changes?.length > 0 &&
        rowsMatch(block.changes, (r) => isText(r.label) && isCell(r.before) && isCell(r.after))
        ? proposalReview(block)
        : null;
    case "roll-review":
      return isText(block.proposalId) &&
        isText(block.characterName) &&
        (block.weapon === null || isText(block.weapon)) &&
        typeof block.private === "boolean" &&
        Number.isInteger(block.modifier) &&
        Object.hasOwn(reviewStatuses, block.status) &&
        rowsMatch(
          block.dice,
          (die) => (die.label === null || isText(die.label)) && Number.isInteger(die.size),
        )
        ? rollReview(block)
        : null;
    case "roll-history": {
      if (!rowsMatch(block.rolls, isRoll)) return null;
      const panel = document.createElement("rpg-recent-rolls");
      panel.rolls = block.rolls;
      return panel;
    }
    case "note-results":
      return isText(block.query) &&
        ["ready", "indexing", "unavailable"].includes(block.semanticStatus) &&
        rowsMatch(
          block.notes,
          (r) =>
            isText(r.id) &&
            isText(r.title) &&
            isText(r.excerpt) &&
            ["literal", "semantic"].includes(r.source),
        )
        ? noteResults(block)
        : null;
    default:
      return null;
  }
}

function render(result) {
  if (!result.length) {
    const empty = element("p", "No active characters in this result.", "empty-result");
    empty.dataset.testid = "empty-result";
    empty.setAttribute("role", "status");
    blocks.replaceChildren(empty);
    return;
  }
  const openKeys = new Set(
    [...blocks.querySelectorAll("details[open]")].map((node) => node.dataset.key),
  );
  const panels = result.map((block) => {
    const panel = renderBlock(block);
    if (!panel) return element("p", "This result could not be displayed.");
    if (block.type !== "proposal-review") panel.dataset.testid = block.type;
    return panel;
  });
  blocks.replaceChildren(...panels);
  for (const details of blocks.querySelectorAll("details"))
    details.open = openKeys.has(details.dataset.key);
}

window.addEventListener("message", (event) => {
  if (event.source !== window.parent || event.data?.type !== "mcp-preview/render") return;
  if (!Array.isArray(event.data.blocks)) return;
  hostOrigin = event.origin === "null" ? "*" : event.origin;
  render(event.data.blocks);
});

new ResizeObserver(() => {
  send({ type: "mcp-preview/resize", height: Math.ceil(blocks.getBoundingClientRect().height) });
}).observe(blocks);
send({ type: "mcp-preview/ready" });
