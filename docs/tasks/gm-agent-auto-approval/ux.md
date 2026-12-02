# GM agent auto-approval UX

See the [user story](story.md), [UX guidelines](../../spec/ux.md), and [UI conventions](../../spec/ui.md).

## Domain language

| Term | Meaning |
| --- | --- |
| Approval mode | The setting that controls how the agent handles proposals for a GM in a game. |
| Manual review | The default mode. The agent shows the proposal and waits for the GM to approve it. |
| Auto-approval | The mode in which the agent applies proposals for clear requests and reports the result without a separate confirmation. |
| Proposal | A specific roll, character edit, or NPC edit prepared in response to a GM request. |

## Actions by role

| Role | Action | Screen or control | Scope |
| --- | --- | --- | --- |
| GM | Ask to turn on auto-approval | In-game Agent or external client chat | Selected game |
| GM | Ask to turn off auto-approval | In-game Agent or external client chat | Selected game |
| GM | Toggle auto-approval | Game Settings → **Agent** → **Auto-approval** | Open game |
| GM | Check which approval mode is active | Game Settings toggle, mode label in the in-game Agent, or status question in either chat | Selected game |
| GM | Request a roll or edit | In-game Agent or external client chat | Active approval mode for the selected game |
| GM | Approve or dismiss a pending proposal | Existing proposal card or external client chat | One proposal prepared for manual review |
| Player | Change the agent's approval mode | GM Agent and MCP | Player mode management is deferred. |

## Screen map

```mermaid
flowchart TD
    Table["GM game table"] -->|Open Agent| Panel["Agent panel · Mode label above composer"]
    Panel -->|Close Agent| Table
    Panel -->|Send on, off, or status request| Panel
    Table -->|Open Settings| Settings["Game Settings · Agent"]
    Settings -->|Toggle Auto-approval| Settings
    Settings -->|Return to game table| Table
    Client["External client chat"] -->|Name or select a GM game| GameChat["External chat for selected game"]
    GameChat -->|Send on, off, or status request| GameChat
    Panel -->|Request action in Manual review| Card["Existing proposal card"]
    Card -->|Approve or dismiss| Panel
    GameChat -->|Request action in Manual review| Message["Proposal preview in chat"]
    Message -->|Approve or dismiss| GameChat
    Panel -->|Request clear action in Auto-approval| Panel
    GameChat -->|Request clear action in Auto-approval| GameChat
```

## Data flows

### Change or check the mode

```mermaid
sequenceDiagram
    actor GM
    participant Chat as Agent chat or Game Settings
    participant Mode as Approval mode for GM and game
    GM->>Chat: Ask to change or check the mode, or use the Settings toggle
    alt Target game or requested mode is unclear
        Chat-->>GM: Ask which game or mode they mean
    else Status request for a known game
        Chat->>Mode: Read the current mode
        Mode-->>Chat: Return the active mode
        Chat-->>GM: Show the active mode for the game
    else Explicit change for a known game
        Chat->>Mode: Set the requested mode for the current GM and game
        alt Change confirmed
            Mode-->>Chat: Return the active mode
            Chat-->>GM: Acknowledge the change and update the mode displayed in both views
        else Change failed or result is uncertain
            Chat-->>GM: Report the problem and check saved status before auto-applying
        end
    end
```

Use the game already open in the in-game Agent. In an external chat, use the game the GM named or selected. If several games are plausible, ask the GM to choose one. A direct request from the GM changes the mode. Quoted phrases, game notes, and NPC dialogue are treated as chat content. Repeating the same request reports the current mode. Mode changes apply to new proposals. A proposal already waiting for manual review still needs its own approval.

In Game Settings, changing the toggle saves the same mode for the open game immediately. The switch reflects the selection while it saves. Once saved, the in-game Agent label and external status replies reflect the confirmed mode. On rejection, restore the previous value and show an error toast. If the save outcome is uncertain, refresh the mode before showing it as confirmed and offer retry through the error toast.

### Handle a requested action

```mermaid
flowchart TD
    Request["GM requests a roll or edit"] --> Clear{"Action and target clear?"}
    Clear -->|No| Clarify["Ask for the missing detail in chat"]
    Clear -->|Yes| Mode{"Current approval mode verified?"}
    Mode -->|Unknown| Recover["Check mode before applying and report any failure"]
    Mode -->|Manual review| Preview["Show the existing proposal and wait for approval"]
    Mode -->|Auto-approval| Apply["Validate and apply the proposal"]
    Apply -->|Committed| Result["Report actual result in chat and update game table"]
    Apply -->|Target or mode changed| Recheck["Report the change and follow the current mode on retry"]
```

If the GM turns auto-approval off while an action is pending, check the current mode before applying it. If the action already completed, report its result. For an uncertain action outcome, check what was saved before attempting it again.

## Screens and copy

| GM says | Agent replies after checking the game and mode |
| --- | --- |
| “Turn on auto-approval.” | “Auto-approval is on for The Lantern Road. I’ll apply clear requests without asking again.” |
| “Turn off auto-approval.” | “Manual review is active for The Lantern Road. I’ll ask before applying new rolls or edits.” |
| “Which approval mode is active?” | “Auto-approval is active for The Lantern Road.” |

- **In-game Agent.** Show one persistent text label above the message composer. Use **Manual review** or **Auto-approval on**. The label stays visible while chat scrolls and updates when the saved mode is known. Show **Checking approval mode…** while loading and **Approval mode unavailable** if the current mode cannot be read. Use the existing toast pattern for API errors. Reuse the review cards and roll result view already wired into the panel. [AgentPanel](../../../packages/frontend/src/modules/agent/AgentPanel.vue) · [AgentTable](../../../packages/frontend/src/modules/agent/AgentTable.vue)
- **Game Settings.** Add an **Agent** section on the existing GM-only Settings screen. Use a single switch labeled **Auto-approval** with the helper text “Apply clear roll and edit requests without asking each time.” Off means **Manual review**. While loading, show a placeholder until the switch value is known. If loading fails, offer **Retry** and show an error toast. The switch saves on change. Reopening Settings shows the mode last saved from either Settings or chat. [GameSettings](../../../packages/frontend/src/modules/games/GameSettings.vue)
- **External client chat.** Acknowledge mode changes in chat and include the game name. Report the active mode when asked and when the GM switches games. Mark a successful automatic action with **Auto-applied** and its result, such as “Auto-applied. Nera has 16 HP remaining.” The mode controls the agent's review step. The external client's own tool permissions still apply. [Existing MCP action tools](../../../packages/backend/src/application/mcp-actions.ts)

## Prototype decisions

The OpenCode conversation showed four separate confirmation requests for two attacks and two damage applications. Use that sequence to review the design with the GM. Verify that auto-approval applies each clear request and reports each actual result, while manual review keeps its proposal step. Check that a change made from Settings appears in chat and that a change made from chat appears in Settings, including after reopening the game.

**Untested assumption.** The mode belongs to the GM and game. It follows that GM across the in-game Agent and external clients for that game and stays active until explicitly changed. Each game starts in Manual review. Review whether returning to a game with auto-approval still active is clear from the panel label and external status messages. The design uses the existing chat surfaces. Prototype and user verification are pending.
