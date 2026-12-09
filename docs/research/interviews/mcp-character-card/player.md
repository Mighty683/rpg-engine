# Player perspective on the GM’s character card

**Date:** 2026-12-08

**Method:** Independent simulated review using the provisional player persona, the previous simulated player walkthrough, the Histoire character-card source and the current Game Table MCP read path. No player participated.

## Scenario and evidence

Nera’s player is deciding what to do on their turn. The GM asks their agent for Nera’s character card. The player supplies the perspective for this review. Their interaction is with their own character sheet and the GM at the table. The authenticated MCP lookup belongs to the GM.

- The player persona assumes that someone may manage their character while also following the conversation. In an earlier simulated walkthrough, Nera’s sheet was editable for the demo player, Rowan’s was read-only, and a saved HP edit survived reload. [Provisional player persona](../../personas/player.md) · [Earlier player walkthrough](../player-application-review.md)
- The current MCP adapter checks GM access for the game. The character lookup resolves an active table member by ID or a unique exact name. A missing or ambiguous target yields no record. The stats read includes current resources, maxima and effective defenses. [MCP access checks](../../../../packages/backend/src/application/mcp-tools.ts) · [Character lookup](../../../../packages/backend/src/application/agent-reads.ts)
- The prototype used in this review showed identity, class, HP, MP, defenses and initiative. The GM could expand the attribute dice. The current gallery uses the table card, with all four dice visible beside the other character stats and weapons. Both designs give an unavailable character a distinct empty state and put edits in a separate review. [Gallery story](../../../../packages/frontend/prototypes/mcp-apps/GameTableMcp.story.vue) · [Table card](../../../../packages/frontend/src/modules/game-table/PartyCharacterCard.vue)

## Predicted player feedback

| Moment during play | Hypothesis to test |
| --- | --- |
| The GM asks whether Nera can afford an ability. | Naming Nera and reading the current and maximum MP aloud may let the player confirm the ruling without leaving the conversation. A health bar alone would be harder to compare with the MP cost. |
| The GM reads a defense or die that differs from the player’s recollection. | The player may want to know whether the figure includes an override or ongoing modifier. The effective value answers the immediate question, but a conditional skill could still affect the ruling. |
| The player changes HP after the card appeared in the GM’s chat. | If the GM refers back to that card, the two participants may see different values. The player may need to distinguish an earlier lookup from a failed save before anyone proposes a correction. |

## Interpretation

Keep identification and resource counts visible. Keep dice detail within reach of the GM when a player questions a ruling. Treat the card as a read at a particular moment. For a discrepancy, have the GM look up the same character again before considering an edit. A lookup itself supplies no reason to apply a change. Whether players want a visible freshness cue or an explanation of how a stat was calculated remains an open question.

## Follow-up with a real player and GM

1. Ask the GM to look up Nera while the player decides whether to spend MP. Which details do they actually exchange? Can both identify the relevant value?
2. Let the player update HP after the lookup, then ask the pair to settle the current value. What do they check before deciding to refresh or edit?
3. Give the player a conditional ability relevant to a check. Ask them to explain which die they expect and what they would need the GM to verify before rolling.
