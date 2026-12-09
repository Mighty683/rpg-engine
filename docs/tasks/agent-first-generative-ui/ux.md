# Game Table MCP Apps — iframe prototypes

A GM asking “Who needs healing?” sees one character card per active party member in the same iframe. Each card shows current and maximum HP. If the GM also asks to heal someone, the iframe can show the proposed edit alongside the cards.

Open **Prototypes → Game Table MCP Apps** in the [Histoire gallery](../../../packages/frontend/prototypes/README.md). Each variant supplies a different tool result to the same sandboxed view. The gallery acts as the host and uses deterministic examples. The layouts illustrate possible agent choices. [Gallery story](../../../packages/frontend/prototypes/mcp-apps/GameTableMcp.story.vue) · [Block and message types](../../../packages/frontend/prototypes/mcp-apps/types.ts)

In **Party character cards**, inspect each member using the same card as a single-character lookup. In **Party cards + edit**, approve Nera’s HP change from 16 to 28, MP change from 32 to 40, and base INS change from d10 to d12 together, then compare her updated card with the receipt. **Show edit first** moves the proposal ahead of the cards and preserves their order. Under **Apply outcome**, try **Lost reply** and then **Retry proposal**. **Restart review** restores the starting fixture. Each read-only variant also has an **Empty result** control.

In **Character card**, use **Character requested by the GM** to switch between Nera Vale and Rowan Ash. The iframe renders the game table’s own character card in read-only mode. DEX, INS, MIG and WLP are always visible beneath HP and MP. The card also shows Inventory Points, Fabula Points, Defense, Magic Defense, classes and weapons. Each card keeps the table’s background. The host’s background shows through the space around and between cards. [Game table card](../../../packages/frontend/src/modules/game-table/PartyCharacterCard.vue)

In **Roll approval**, review Rowan’s public Longsword accuracy check, including the dice and modifier. **Approve roll** reveals the recorded outcome using the same result card as the game table. **Dismiss** closes the review without recording a roll. The gallery simulates preparation and approval using a fixed outcome.

A GM can look up an active character controlled by a player or by the GM. A player’s inactive characters do not enter the active-party lookup. Player-initiated MCP access is deferred. [Active party rules](../../../packages/backend/src/modules/characters/party-service.ts) · [Simulated GM and player reviews](../../research/interviews/mcp-character-card/README.md)

## Decisions from the prototype review

- **Character cards.** Use the table’s own card for both individual and party lookups. Align cards in a row to equal height and stack them at narrow widths. Keep dice and weapons at full contrast for reading, with roll actions disabled. Leave the iframe canvas transparent and retain the card surface.
- **Character edit.** Show one row per requested field in Before and Proposed columns. Display the corresponding die icon beside each die label. One approval covers every row for one character. Editing two characters requires separate proposals. After confirmation, refresh the affected card in place and preserve party order.
- **Roll approval.** Use the roll modal’s actor and weapon heading, labeled die tiles, modifier and audience. The GM reviews a fixed setup. Place **Approve roll** first and **Dismiss** second on the left, matching **Approve edit**. These buttons communicate the pending decision. Show status text when the action has an outcome or needs recovery.
- **Recent rolls.** Use the table’s result cards with visible dice, totals, opposed outcomes and private markers. These are read-only records. Approval of a new roll reveals its result only after confirmation.

These decisions came from direct review of the gallery. The earlier persona interviews were simulations. The relative usefulness of combined views during a live session still needs observation.

## What is worth showing?

| Priority and GM question | Proposed view and reason | Data and limits |
| --- | --- | --- |
| First · “Who needs healing?” | **Party character cards.** Compare current and maximum HP across cards in party order. | `get_table` lists active party IDs and names. A production widget can reuse the game’s authorized active-party projection, which already supplies the table cards’ stats, classes and weapons. |
| First · “What is Nera’s Magic Defense?” | **Character card.** The GM can check the defense, then read the current dice and weapon details directly on the same card. | `read_character` accepts a game-scoped ID or unique exact name. Its `stats` section supplies resources, effective dice, defenses and classes. The `equipment` section supplies up to 20 items for a focused weapon lookup. An unavailable match yields an empty state. |
| First · “What did we just roll?” | **Recent rolls.** Show each result and its audience. Let the GM inspect the dice behind a total. This helps resolve a question during play without rolling again. | `read_throws` returns the last visible rolls, including public rolls and the requesting GM’s own private rolls. Keep the ordering, privacy flag, and recorded outcome. This result supplies no timestamp. |
| Next · “Where did we record the ferryman’s terms?” | **Session notes.** Show a titled excerpt for each match and how it was found. The GM can check the source before repeating a claim to the players. | `search_notes` yields bounded excerpts and match sources. A full-entry view would need `get_notes` with a returned entry ID. Report incomplete search coverage when semantic indexing is in progress or unavailable. |
| Candidate · “Which defense does this NPC have?” | A compact NPC reference could show defenses, HP and attacks together. Useful when identifying a target or preparing a roll. | `read_npc` supports these fields and returns up to 20 attacks. Request GM notes only when relevant. Evaluate this after the initial character and party views. |
| Candidate · “What does this character have equipped?” | A focused equipment or skill reference could support a ruling. Limit the view to the section the GM asked about. | `read_character` accepts equipment and skills sections. Preserve conditional skill text and the distinction between base and effective statistics. |

A live initiative tracker would need authoritative encounter order and updates. Current character initiative values and recent throws cannot establish whose turn it is. A player-facing recap would need its own permission and audience design. Both are deferred.

**Evidence.** The current MCP tools define which reads and changes are possible. The project’s provisional GM persona motivates keeping these answers compact enough to use during play. The priorities above are design hypotheses for review, based on repository evidence and simulated examples. [MCP reads](../../../packages/backend/src/application/mcp-tools.ts) · [Character, NPC, roll and notebook projections](../../../packages/backend/src/application/agent-reads.ts) · [Table and roll limits](../../../packages/backend/src/application/agent-scope.ts) · [Provisional GM persona](../../research/personas/game-master.md)

## Roles and controls

| Role | Action | Screen or control | Scope |
| --- | --- | --- | --- |
| GM | Compare members’ HP and inspect their stats | Party character cards | Active characters in the selected game |
| GM | Look up one character and inspect their effective dice | Character card | Any character in the selected game’s MCP active party, including a player-controlled character |
| GM | Approve or dismiss a prepared roll | Roll approval | One prepared roll for the current game |
| GM | Inspect a recorded outcome | Recent rolls | Rolls visible to this GM |
| GM | Inspect a source excerpt | Session notes | The selected game's private notebook |
| GM | Review, approve or dismiss a proposed change | Character edit or Party cards + edit | The prepared character edit in manual mode |
| Prototype reviewer | Compare layouts and inspect failure or narrow-width states | Histoire variant and review controls | Local examples |
| Player | Open a player-scoped view | Deferred | The current Game Table MCP requires GM access |

## Flow during play

```mermaid
flowchart TD
    subgraph chat["External host conversation"]
        ask["GM asks about the current game"]
        subgraph frame["Game Table result iframe"]
            read["Inspect one or more character cards, rolls or notes"]
            review["Review proposed changes or prepared dice"]
            receipt["See edit receipt or recorded roll"]
            dismissed["See dismissed review"]
            recover["See reason and recovery action"]
        end
        follow["Continue in conversation"]
    end
    ask -->|Question about game state| read
    ask -->|Edit or roll request| review
    read -->|Request also includes an edit| review
    read --> follow
    review -->|Approve and receive receipt| receipt
    review -->|Dismiss| dismissed
    review -->|Apply unavailable or uncertain| recover
    recover -->|Retry same proposal or request a fresh review| review
    receipt --> follow
    dismissed --> follow
```

## Manual review states

```mermaid
stateDiagram-v2
    [*] --> Review
    Review --> Applying: Approve
    Review --> Dismissed: Dismiss
    Applying --> Applied: Receipt received
    Applying --> Uncertain: Reply lost
    Uncertain --> Applying: Retry same proposal
    Applying --> Stale: Character revision changed
    Applying --> Expired: Proposal expired
    Stale --> [*]
    Expired --> [*]
    Applied --> [*]
    Dismissed --> [*]
```

A proposal is a preview until the server confirms the write. Dismissal leaves the party values alone. A stale or expired proposal requires fresh review. After a lost reply, retrying the same proposal can recover the receipt without applying the change twice. Roll and note inspection are local read interactions. They do not submit game actions.

## Prototype and production boundary

The prototype passes already-resolved display data into a real iframe. Its small local message bridge stands in for MCP Apps tool-result delivery and tool calls. The production design still needs authenticated host testing. For composable views, a proposed presentation tool would accept an ordered list of allowed block types and game-scoped references. RPG Engine would resolve and validate those references before supplying display values. This keeps private notes, visible rolls and edit proposals within the current GM’s access. The existing single-edit tool can use the same renderer with one review block.

In a narrow frame, can the GM find Nera’s card and verify her HP against the proposal? Compare **Party cards + edit** with **Character edit**, and try moving the proposal first. A second question is whether note excerpts answer enough questions during play to justify adding full-entry drill-down.

**Verification.** Chromium checks covered equal-height party cards, narrow stacking, transparent gaps on light and dark hosts, full-contrast read-only controls, and both die icons in the edit diff. Approving the combined example updated Nera’s HP, MP and INS. The roll preview showed the prepared dice before approval and the recorded result afterward. Dismissal produced no roll. Ten host tests passed, including lost-reply recovery. These checks used gallery fixtures. [Character card browser test](../../../packages/frontend/prototypes/mcp-apps/ReadOnlyCharacterCard.browser.ts) · [Host tests](../../../packages/frontend/prototypes/mcp-apps/preview-session.test.ts)
