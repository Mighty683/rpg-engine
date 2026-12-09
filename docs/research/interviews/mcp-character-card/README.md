# Game Table MCP character card — simulated persona review

**Date:** 2026-12-08

**Research question.** When a GM asks about an active player character during play, what does the GM need to see, and what might the player expect that request to reveal or change?

## Method and scope

Two independent desk reviews used the project's provisional personas. The GM review considered the person making the lookup in an external agent chat. The player review considered the person whose character the GM looks up. Both traced a named-character lookup and considered a missing result. The reports distinguish repository and prototype evidence from predicted reactions and design interpretations.

- [Game master review](game-master.md)
- [Player review](player.md)

The prototype uses local fixtures and a simulated host bridge. No participants were recruited, interviewed or observed. This exercise cannot establish how common a need is, whether players expect a notification, or whether the card speeds up play. The walkthrough prompts in each report can be used in a real session.

The reviews describe the earlier prototype with expandable attribute dice. The current gallery uses the game table’s character card and keeps all four dice visible. [Current gallery design](../../../tasks/agent-first-generative-ui/ux.md)

## Design implications to test

Keep the target character's name prominent and the lookup read-only. Offer a separate proposal when the GM asks for a change. The GM can already read an active player-controlled character from the selected game's MCP table. Player-initiated access and sharing the card with other people are separate product decisions. [Prototype and user flow](../../../tasks/agent-first-generative-ui/ux.md) · [Game Table access](../../../../packages/backend/src/application/mcp-tools.ts)

For a paired session, ask the player to spend MP after the GM opens the card. Then ask the GM whether the character can afford another ability. Watch which value each person uses and whether either asks for a fresh lookup. This would test the freshness concern raised in the player review without assuming that automatic refresh is necessary.
