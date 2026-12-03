# GM agent auto-approval UX

See the [user story](story.md), [UX guidelines](../../../spec/ux.md), and [UI conventions](../../../spec/ui.md).

## Domain language

| Term | Meaning |
| --- | --- |
| Approval mode | An account-wide preference for either the in-game Agent or external MCP clients. Each mode applies across every game the account GMs. |
| Manual review | The default mode. The agent shows the proposal and waits for the GM to approve it. |
| Auto-approval | The mode in which the agent applies proposals for clear requests and reports the result without a separate confirmation. |
| Proposal | A specific roll, character edit, or NPC edit prepared in response to a GM request. |

## Actions by role

| Role | Action | Screen or control | Scope |
| --- | --- | --- | --- |
| GM | Toggle in-game Agent auto-approval | **Auto-approval** switch in the Agent chat header | In-game Agent, across all GM games |
| GM | Ask to turn MCP auto-approval on or off | External client chat | All MCP clients and keys on the account, across all GM games |
| Account holder | Toggle in-game Agent auto-approval | Account → **Account Settings** → **Agent** → **Auto-approval** | In-game Agent, across all GM games |
| Account holder | Toggle MCP auto-approval | Account → **Account Settings** → **Game Table MCP** → **Auto-approval** | All MCP clients and keys on the account, across all GM games |
| GM | Check which approval mode is active | Both switches in Account Settings, the in-game Agent chat header, or a status question in external client chat | Both modes in Settings, Agent mode in the header, or MCP mode in external chat |
| GM | Request a roll or edit | In-game Agent or external client chat | Target game, using the mode for the current surface |
| GM | Approve or dismiss a pending proposal | Existing proposal card or external client chat | One proposal prepared for manual review |

## Screen map

```mermaid
flowchart TD
    Table["GM game table"] -->|Open Agent| Panel["Agent panel · Auto-approval switch in chat header"]
    Panel -->|Close Agent| Table
    Table -->|Account menu → Account Settings| Settings["Account Settings · Agent beside Game Table MCP"]
    Settings -->|Open Games| Games["Games"]
    Games -->|Open game| Table
    Client["External client chat"] -->|Name or select a GM game| GameChat["External chat for selected game"]
    Panel -->|Request action in Manual review| Card["Existing proposal card"]
    Card -->|Approve or dismiss| Panel
    GameChat -->|Request action in Manual review| Message["Proposal preview in chat"]
    Message -->|Approve or dismiss| GameChat
```

## User flows

### Change or check the mode

External chat changes or reads MCP mode for all active keys on the account without selecting a game. Ask for clarification if the desired mode is unclear. If the GM asks an external client to change the in-game Agent mode, direct them to the Agent chat header or its switch in Account Settings.

The Agent header and Account Settings share the saved Agent preference. Each switch saves its own preference immediately and reflects the selection while saving. The Agent header shows the confirmed mode, and MCP status replies read the confirmed MCP value. On rejection, restore the affected switch and show an error toast. If the save outcome is uncertain, refresh the mode before showing it as confirmed and offer retry through the error toast.

### Handle a requested action

Use the open or selected game. If the action or target is unclear, ask the GM for the missing detail. In Manual review, the GM sees a proposal and decides whether to approve it. With Auto-approval on, the GM sees the result after the action is applied. A proposal already waiting for manual review still needs its own approval. If the mode cannot be verified or the game state changed, tell the GM and offer manual review or a fresh request as appropriate.

If the GM turns auto-approval off while an action is pending, check the current mode before applying it. If the action already completed, report its result. For an uncertain action outcome, check what was saved before attempting it again.

## Screens and copy

| GM says in external chat | External client replies |
| --- | --- |
| “Turn on auto-approval.” | “MCP auto-approval is on for all games you GM.” |
| “Turn off auto-approval.” | “MCP is back to manual review in all games you GM.” |
| “Which approval mode is active?” | “MCP is in auto-approval mode.” |

- **In-game Agent.** Add a switch labeled **Auto-approval** to the chat header so it stays visible while the transcript scrolls. Show **Manual review** when off and **Auto-approval on** when on. Give the switch a stable accessible name. Account Settings describes the account-wide scope. Disable it until the saved mode is known and during a save. Show **Checking approval mode…** while loading and **Approval mode unavailable** with **Retry** if the mode cannot be read. Use the existing toast pattern for API errors. Reuse the review cards and roll result view already wired into the panel. [AgentPanel](../../../../packages/frontend/src/modules/agent/AgentPanel.vue) · [AgentTable](../../../../packages/frontend/src/modules/agent/AgentTable.vue)
- **Account Settings.** Add a switch labeled **Auto-approval** in the **Agent** section and a separate **Auto-approval** switch in **Game Table MCP**, beside the API keys. Give each switch helper text naming the surface and its scope across all games the account GMs. Off means **Manual review**. While loading, show placeholders until the saved values are known. If loading fails, offer **Retry** and show an error toast. Reopening Settings shows the last saved value for each switch. [AccountSettingsView](../../../../packages/frontend/src/modules/auth/AccountSettingsView.vue)
- **External client chat.** Acknowledge mode changes in chat and state that they apply across the account. Report the active mode when asked. Mark successful actions with **Auto-applied** and the result, such as “Auto-applied. Nera has 16 HP remaining.” Name the game when the target would be unclear. The external client's own tool permissions still apply. [Existing MCP action tools](../../../../packages/backend/src/application/mcp-actions.ts)

## Prototype decisions

The OpenCode conversation showed four separate confirmation requests for two attacks and two damage applications. Use that sequence to review the design with the GM. Verify that auto-approval applies each clear request and reports each result. Check that the Agent header and its Settings switch stay in sync after reopening or switching games. Compare the MCP switch with an external status reply. Review both mixed states with one setting on and the other off.

Each setting starts in Manual review and persists across games and reloads until the account holder changes it. The MCP setting also persists across clients and API keys on that account. Prototype and user verification are pending.
