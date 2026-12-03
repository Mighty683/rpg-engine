import type { GameActionApplier, GameActionWriters } from "../modules/agent/types.ts";

/** Dispatch a prepared Agent or MCP action through the existing game writers. */
export function createGameActionApplier(writers: GameActionWriters): GameActionApplier {
  return async (scope, access, actor, gameId, action) => {
    switch (action.kind) {
      case "roll":
        return {
          kind: action.kind,
          throw: await writers.roll(scope, access, actor, gameId, action.input),
        };
      case "edit_character":
        return {
          kind: action.kind,
          characterId: action.characterId,
          revision: await writers.editCharacter(scope, access, gameId, action),
        };
      case "edit_npc":
        return {
          kind: action.kind,
          npcId: action.npcId,
          revision: await writers.editNpc(scope, gameId, action),
        };
    }
  };
}
