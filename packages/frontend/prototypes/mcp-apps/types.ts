import type { PartyCharacter, ThrowRecord } from "../../src/modules/game-table/types";

export interface CharacterCardBlock {
  type: "character-card";
  character: Omit<PartyCharacter, "canRoll"> | null;
}

export type ProposalStatus =
  | "review"
  | "applying"
  | "applied"
  | "dismissed"
  | "stale"
  | "expired"
  | "error";

export interface ProposalReviewBlock {
  type: "proposal-review";
  proposalId: string;
  characterName: string;
  changes: {
    kind?: "die";
    label: string;
    before: string | number | null;
    after: string | number | null;
  }[];
  status: ProposalStatus;
  revision?: number;
}

export interface RollReviewBlock {
  type: "roll-review";
  proposalId: string;
  characterName: string;
  dice: { label: string | null; size: number }[];
  weapon: string | null;
  modifier: number;
  private: boolean;
  status: ProposalStatus;
}

export interface RollHistoryBlock {
  type: "roll-history";
  rolls: ThrowRecord[];
}

export interface NoteResultsBlock {
  type: "note-results";
  query: string;
  semanticStatus: "ready" | "indexing" | "unavailable";
  notes: { id: string; title: string; excerpt: string; source: "literal" | "semantic" }[];
}

export type WidgetBlock =
  | CharacterCardBlock
  | ProposalReviewBlock
  | RollReviewBlock
  | RollHistoryBlock
  | NoteResultsBlock;

/** Gallery-only messages between the host fixture and its sandboxed iframe. */
export type WidgetMessage =
  | { type: "mcp-preview/ready" }
  | { type: "mcp-preview/resize"; height: number }
  | { type: "mcp-preview/approve" | "mcp-preview/dismiss"; proposalId: string };

export interface HostMessage {
  type: "mcp-preview/render";
  blocks: WidgetBlock[];
}
