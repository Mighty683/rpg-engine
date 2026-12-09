export type CharacterEditReviewStatus =
  | "review"
  | "applying"
  | "applied"
  | "dismissed"
  | "stale"
  | "expired"
  | "error"
  | "unavailable"
  | "waiting"
  | "fallback";

export type ReviewValue = string | number | null;

export interface CharacterEditRow {
  label: string;
  kind?: "die";
  before: ReviewValue;
  after: ReviewValue;
}

export interface CharacterEditReviewView {
  characterName: string;
  changes: CharacterEditRow[];
  status: CharacterEditReviewStatus;
  revision?: number;
}

export interface CharacterEditInput {
  gameId: string;
  characterId: string;
  changes: Record<string, ReviewValue>;
}

export interface PreparedCharacterEdit {
  proposalId: string;
  expiresAt: number;
  approval: "manual" | "automatic";
  name: string;
  changes: Record<string, ReviewValue>;
  rows: CharacterEditRow[];
}

export interface CharacterCardBlock {
  type: "character-card";
  character: Omit<import("../game-table/types").PartyCharacter, "canRoll"> | null;
}

export interface RollHistoryView {
  type: "roll-history";
  rolls: import("../game-table/types").ThrowResultEntry[];
}

export interface NoteResultsView {
  type: "note-results";
  query: string;
  semanticStatus: "ready" | "indexing" | "unavailable";
  matchCount?: number;
  notes: { id: string; title: string; excerpt: string; source: "literal" | "semantic" }[];
}

type DisplayDie = { label: string | null; size: number };

export interface RollReviewDisplay {
  characterName: string;
  weapon: string | null;
  dice: DisplayDie[];
  modifier: number;
  private: boolean;
  redDice?: DisplayDie[];
  redModifier?: number;
  status: CharacterEditReviewStatus;
}

export interface PreparedRollBlock extends Omit<RollReviewDisplay, "status"> {
  type: "roll-review";
  proposalId: string;
  expiresAt: string;
  approval: "manual" | "automatic";
  input: Record<string, unknown> & { gameId: string };
}

export interface ComposedEditBlock {
  type: "proposal-review";
  gameId: string;
  characterId: string;
  proposalId: string;
  preview: { changes: Record<string, unknown> };
}

export type GameTableBlock =
  | ComposedEditBlock
  | CharacterCardBlock
  | RollHistoryView
  | NoteResultsView
  | PreparedRollBlock;
