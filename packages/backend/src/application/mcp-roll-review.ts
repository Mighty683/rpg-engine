import type { AgentToolContext } from "../modules/agent/types.ts";
import type { CreateThrowInput } from "../modules/throws/types.ts";

/** Display the resolved dice before the GM commits the stored roll proposal. */
export async function rollReview(context: AgentToolContext, input: CreateThrowInput) {
  const { setup } = input;
  const source = input.sourceThrowId
    ? (await context.visibleThrows()).find((roll) => roll.id === input.sourceThrowId)
    : undefined;
  if (input.sourceThrowId && !source) return;
  const id = "npcId" in setup ? setup.npcId : setup.characterId;
  const character = context.table.party.find((row) => row.id === id);
  const npc = context.table.npcs.find((row) => row.id === id);
  const characterName = character?.name ?? npc?.name ?? (id === "gm" ? "GM" : undefined);
  if (!characterName) return;
  const base = { type: "roll-review", characterName, private: input.private === true };
  const unlabeled = (size: number) => ({ size, label: null });
  if (setup.type === "weapon" || setup.type === "npc-attack") {
    const weapon =
      setup.type === "weapon"
        ? character?.weapons.find((item) => item.id === setup.equipmentId)
        : npc?.view === "gm" && npc.attacks.find((item) => item.id === setup.attackId);
    if (!weapon) return;
    const attributes = "attributes" in weapon ? weapon.attributes : weapon.accuracyDice;
    const savedAttack = source?.setup.type === "npc-attack" ? source.setup.attack : null;
    const bonus =
      savedAttack?.accuracyBonus ??
      source?.setup.weaponBonus ??
      ("accuracyBonus" in weapon
        ? weapon.accuracyBonus
        : Math.floor((npc?.view === "gm" ? npc.level : 0) / 10));
    return {
      ...base,
      weapon: savedAttack?.name ?? weapon.name,
      modifier: setup.modifier + (bonus ?? 0),
      dice: setup.dice.map((size, index) => ({
        size,
        label: source?.setup.dice[index]?.label ?? attributes[index] ?? null,
      })),
      redDice: [],
      redModifier: 0,
    };
  }
  const dice =
    setup.type === "free"
      ? setup.dice.map(unlabeled)
      : setup.attributes.flatMap((label) =>
          label && setup.dice[label] ? [{ label, size: setup.dice[label] }] : [],
        );
  return {
    ...base,
    dice,
    modifier: setup.modifier,
    weapon: null,
    redDice: setup.redDice.map(unlabeled),
    redModifier: setup.redModifier,
  };
}
