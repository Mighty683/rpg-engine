import type { AgentToolContext, ContextualAgentTool } from "../modules/agent/types.ts";
import type { PartyCharacter } from "../modules/characters/types.ts";
import type { NoteSearchOutcome } from "../modules/game-notes/types.ts";
import type { McpTool } from "../modules/mcp/types.ts";
import type { ThrowRecord } from "../modules/throws/types.ts";
import { gameTableResourceUri } from "../modules/mcp/character-edit-resource.ts";

export const readViewUi = {
  resourceUri: gameTableResourceUri,
  visibility: ["model"],
} satisfies NonNullable<McpTool["ui"]>;

function characterCard(character?: PartyCharacter) {
  if (!character) return { type: "character-card", character: null };
  const { canRoll: _canRoll, ...snapshot } = character;
  return { type: "character-card", character: snapshot };
}

export function partyPresentation(party: PartyCharacter[]) {
  return { blocks: party.map(characterCard) };
}

function rollHistory(rolls: ThrowRecord[]) {
  return {
    type: "roll-history",
    rolls: rolls.map(
      ({
        id,
        private: privateRoll,
        kind,
        role,
        characterId,
        characterName,
        equipmentName,
        setup,
        outcome,
      }) => ({
        id,
        private: privateRoll,
        kind,
        role,
        characterId,
        characterName,
        equipmentName,
        outcome,
        setup: { type: setup.type, npcId: setup.npcId, note: setup.note },
        canRemove: false,
      }),
    ),
  };
}

function noteResults(query: string, outcome: NoteSearchOutcome) {
  return {
    type: "note-results",
    query,
    semanticStatus: outcome.semanticStatus,
    matchCount: outcome.matches.length,
    notes: outcome.matches.map(({ entryId, title, excerpt, source }) => ({
      id: entryId,
      title,
      excerpt,
      source,
    })),
  };
}

export async function executeReadView(
  tool: ContextualAgentTool,
  args: Record<string, unknown>,
  context: AgentToolContext,
) {
  if (tool.name === "read_throws") {
    const records = await context.visibleThrows();
    const { data } = await tool.execute(args, { ...context, visibleThrows: async () => records });
    return { result: data, presentation: { blocks: [rollHistory(records)] } };
  }
  const { data } = await tool.execute(args, context);
  if (tool.name === "search_notes") {
    const outcome = data as NoteSearchOutcome;
    return {
      ...outcome,
      presentation: { blocks: [noteResults(String(args.query).trim(), outcome)] },
    };
  }
  if (
    tool.name === "read_character" &&
    (args.sections as string[]).some((section) => section === "stats" || section === "full")
  ) {
    const result = data as { id?: string };
    const character = context.table.party.find((member) => member.id === result.id);
    return { ...result, presentation: { blocks: [characterCard(character)] } };
  }
  return data;
}
