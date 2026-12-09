import DieIcon from "../../src/shared/design-system/domain/DieIcon.vue";
import RollApproval from "./RollApproval.vue";
import { defineCustomElement } from "vue";
import RecentRolls from "./RecentRolls.vue";
import ReadOnlyCharacterCard from "./ReadOnlyCharacterCard.vue";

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

customElements.define("rpg-die-icon", defineCustomElement(DieIcon, { shadowRoot: false }));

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

function section(name, label) {
  const panel = element("section");
  panel.setAttribute("aria-label", name);
  const header = element("header");
  header.append(element("h2", name));
  if (label) header.append(element("span", label, "meta"));
  panel.append(header);
  return panel;
}

function addList(panel, items, render, emptyText) {
  if (!items.length) {
    panel.append(element("p", emptyText, "detail"));
    return;
  }
  const list = element("ul", undefined, "list");
  for (const item of items) {
    const row = element("li");
    render(row, item);
    list.append(row);
  }
  panel.append(list);
}

const attributeNames = ["DEX", "INS", "MIG", "WLP"];

function characterCard(character) {
  const card = document.createElement("rpg-character-card");
  card.character = character;
  return card;
}

function changesTable(changes) {
  const table = element("table", undefined, "diff");
  table.setAttribute("aria-label", "Proposed field changes");
  const headings = table.createTHead().insertRow();
  for (const title of ["Field", "Before", "Proposed"]) {
    const th = element("th", title, "field-head");
    th.scope = "col";
    headings.append(th);
  }
  const body = table.createTBody();
  for (const change of changes) {
    const row = body.insertRow();
    row.insertCell().textContent = change.label;
    for (const value of [change.before, change.after]) {
      const cell = row.insertCell();
      const text = value === null ? "None" : String(value);
      if (change.kind === "die" && /^d(?:6|8|10|12)$/.test(text)) {
        const die = document.createElement("rpg-die-icon");
        die.sides = Number(text.slice(1));
        const display = element("span", undefined, "diff-die");
        display.append(die, text);
        cell.append(display);
      } else {
        cell.textContent = text;
      }
    }
  }
  return table;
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

function reviewAction(type, proposalId, label, primary = false) {
  const button = element("button", label, primary ? "primary" : undefined);
  button.type = "button";
  button.dataset.testid = `mcp-${type}`;
  button.addEventListener("click", () => send({ type: `mcp-preview/${type}`, proposalId }));
  return button;
}

function proposalReview(block) {
  const panel = section(block.characterName, "Character edit");
  panel.append(changesTable(block.changes));

  const result =
    block.status === "applied" && Number.isInteger(block.revision)
      ? `Edit applied · Revision ${block.revision}`
      : reviewStatuses[block.status];
  const status = element("p", result, "status-line");
  status.setAttribute("role", "status");
  status.dataset.state = block.status;
  status.dataset.testid = "review-status";
  if (result) panel.append(status);
  if (!["review", "error"].includes(block.status)) return panel;

  const actions = element("div", undefined, "actions");
  actions.append(
    reviewAction(
      "approve",
      block.proposalId,
      block.status === "error" ? "Retry proposal" : "Approve edit",
      true,
    ),
  );
  if (block.status === "review")
    actions.append(reviewAction("dismiss", block.proposalId, "Dismiss"));
  panel.append(actions);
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

function disclosure(key, title, meta, body) {
  const details = element("details");
  details.dataset.key = key;
  const summary = element("summary");
  summary.dataset.testid = key;
  summary.append(element("span", title, "summary-label name"), element("span", meta, "meta"));
  details.append(summary, typeof body === "string" ? element("p", body, "detail") : body);
  return details;
}

function noteResults(block) {
  const panel = section("Session notes", "GM notebook");
  panel.append(element("p", `“${block.query}”`, "query"));
  addList(
    panel,
    block.notes,
    (row, note) => {
      const match = note.source === "literal" ? "Text match" : "Semantic match";
      row.append(disclosure(`note-${note.id}`, note.title, match, note.excerpt));
    },
    block.semanticStatus === "ready" ? "No relevant notes found." : "No matching text found.",
  );
  if (block.semanticStatus === "indexing")
    panel.append(element("p", "Semantic search is still indexing.", "meta"));
  if (block.semanticStatus === "unavailable")
    panel.append(element("p", "Semantic search unavailable. Try Search all entries.", "meta"));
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
    panel.dataset.testid = block.type;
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
