# Game master — character-card review

**Method:** Simulated persona review, 2026-12-08. [Shared method and limitations](README.md)

## Scenario and evidence

During a session the GM asks for Nera Vale's card to resolve a check, then asks about Rowan Ash. The [provisional GM persona](../../personas/game-master.md) assumes familiarity with attribute dice and defenses. An earlier [simulated application review](../game-master-application-review.md) identified Nera under a player in character management and Rowan under GM characters. That describes the earlier seeded workspace. The gallery examples illustrate lookups by character name.

The GM's existing MCP authorization applies to the selected game. The active party can include both GM-controlled characters and a player's active character. The character read matches a table ID or unique exact name, and its stats section supplies current dice and effective defenses. Ownership alone cannot determine who is eligible for this lookup. [Active party projection](../../../../packages/backend/src/modules/characters/party-service.ts) · [Character read](../../../../packages/backend/src/application/agent-reads.ts)

## Simulated assessment

| During play | Predicted GM need | Design interpretation |
| --- | --- | --- |
| The prompt changes from Nera to Rowan. | The GM may check the name and class first to avoid using the wrong defense. | Lead with character identity. Switch the prompt and the whole card together. |
| The GM needs one number for a ruling. | Defense and Magic Defense may be more useful at a glance than a full sheet. For a check, the GM may need current attribute dice next. | The original review proposed grouping the four dice behind one disclosure and placing effective defenses next to resources. The current table card keeps the four dice visible together. |
| The requested character is unavailable. | The GM may need to distinguish a name mix-up from an empty resource such as zero HP. | Show an unavailable result, clear the former card, and let the next request identify a current party member. |

## Prompts for a participant interview

1. A player asks what Nera's Magic Defense is. Use the card as you would at the table. Which part gave you enough information to answer?
2. Now resolve a check for Rowan. How would you confirm whose values you are using and which dice to roll?
3. You ask for a character and receive an unavailable result. What would you try next? Would a list of active names help?
