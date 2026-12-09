import copy from "../../shared/i18n/mcp-app.en.json";
import type {
  CharacterEditInput,
  CharacterEditRow,
  PreparedCharacterEdit,
  ReviewValue,
} from "./types.ts";

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const attributes = ["DEX", "INS", "MIG", "WLP"] as const;
const dice = [6, 8, 10, 12];
const resources = ["hp", "mp", "ip", "fabula"] as const;
const fields = ["name", "theme", "level", "baseDice", "resources"];

export function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" && uuid.test(value);
}

function readGroup(
  value: unknown,
  group: string,
  keys: readonly string[],
  valid: (value: number) => boolean,
  changes: Record<string, ReviewValue>,
) {
  const data = record(value);
  if (!data || !Object.keys(data).length) return false;
  for (const [key, leaf] of Object.entries(data)) {
    if (!keys.includes(key) || typeof leaf !== "number" || !valid(leaf)) return false;
    changes[`${group}.${key}`] = leaf;
  }
  return true;
}

function readChanges(value: unknown): Record<string, ReviewValue> | undefined {
  const data = record(value);
  if (!data) return;
  const keys = Object.keys(data);
  if (!keys.length || keys.some((key) => !fields.includes(key))) return;
  const { name, theme, level, baseDice, resources: resourceValues } = data;
  const changes: Record<string, ReviewValue> = {};
  if (Object.hasOwn(data, "name")) {
    if (typeof name !== "string" || !name.trim()) return;
    changes.name = name.trim();
  }
  if (Object.hasOwn(data, "theme")) {
    if (theme !== null && typeof theme !== "string") return;
    changes.theme = theme?.trim() || null;
  }
  if (Object.hasOwn(data, "level")) {
    if (typeof level !== "number" || !Number.isSafeInteger(level) || level < 5 || level > 50)
      return;
    changes.level = level;
  }
  if (
    Object.hasOwn(data, "baseDice") &&
    !readGroup(baseDice, "baseDice", attributes, (value) => dice.includes(value), changes)
  )
    return;
  if (
    Object.hasOwn(data, "resources") &&
    !readGroup(
      resourceValues,
      "resources",
      resources,
      (value) => Number.isSafeInteger(value) && value >= 0,
      changes,
    )
  )
    return;
  return changes;
}

function reviewRows(before: Record<string, ReviewValue>, changes: Record<string, ReviewValue>) {
  const rows: CharacterEditRow[] = [];
  for (const field of ["name", "theme", "level"] as const) {
    if (Object.hasOwn(changes, field))
      rows.push({ label: copy[field], before: before[field]!, after: changes[field]! });
  }
  for (const resource of resources) {
    const field = `resources.${resource}`;
    if (Object.hasOwn(changes, field))
      rows.push({ label: copy[resource], before: before[field]!, after: changes[field]! });
  }
  for (const attribute of attributes) {
    const field = `baseDice.${attribute}`;
    if (Object.hasOwn(changes, field))
      rows.push({
        kind: "die",
        label: copy.baseDie.replace("{attribute}", attribute),
        before: before[field]!,
        after: changes[field]!,
      });
  }
  return rows;
}

export function characterEditInput(value: unknown): CharacterEditInput | undefined {
  const data = record(value);
  if (!isUuid(data?.gameId) || !isUuid(data.id)) return;
  const changes = readChanges(data.changes);
  if (changes) return { gameId: data.gameId, characterId: data.id, changes };
}

export function preparedCharacterEdit(value: unknown): PreparedCharacterEdit | undefined {
  const data = record(value);
  if (!isUuid(data?.proposalId) || typeof data.expiresAt !== "string") return;
  if (data.approval !== "manual" && data.approval !== "automatic") return;
  const expiresAt = Date.parse(data.expiresAt);
  const preview = record(data.preview);
  if (
    !Number.isFinite(expiresAt) ||
    preview?.prepared !== true ||
    typeof preview.name !== "string" ||
    !preview.name.trim()
  )
    return;
  const before = readChanges(preview.before);
  const changes = readChanges(preview.changes);
  if (!before || !changes) return;
  const keys = Object.keys(changes);
  if (
    keys.length !== Object.keys(before).length ||
    keys.some((field) => !Object.hasOwn(before, field))
  )
    return;
  return {
    proposalId: data.proposalId,
    expiresAt,
    approval: data.approval,
    name: preview.name,
    changes,
    rows: reviewRows(before, changes),
  };
}

export function inputMatchesPreview(input: CharacterEditInput, prepared: PreparedCharacterEdit) {
  const fields = Object.keys(prepared.changes);
  return (
    fields.length === Object.keys(input.changes).length &&
    fields.every((field) => input.changes[field] === prepared.changes[field])
  );
}
