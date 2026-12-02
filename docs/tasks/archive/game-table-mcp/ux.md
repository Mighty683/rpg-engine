# Game Table MCP UX

See the [UX guidelines](../../../spec/ux.md) and [UI conventions](../../../spec/ui.md).

## Domain language

| Term | Meaning |
| --- | --- |
| Account Settings | A new signed-in page for managing the account's MCP API keys. |
| MCP API key | An account credential that authenticates a client such as Claude Code or Codex. One key covers every game where the account currently has the GM role. |
| GM | The account's game master role in a specific game. The same account can be GM in one game and a Player in another. |
| Eligible game | A game where the authenticated account currently has the GM role. |

## Actions by role

| Role | Action | Screen or control | Scope |
| --- | --- | --- | --- |
| Signed-in account holder | Open Account Settings | Signed-in header → **Account** → **Account Settings** | Own account |
| Signed-in account holder | Generate and copy an API key | **Account Settings** → **Game Table MCP** → **Generate API key** → **Copy API key** | One account credential for all eligible games |
| Signed-in account holder | Revoke an API key | **Account Settings** → key row → **Revoke** → **Revoke API key** | The selected credential across all games and clients using it |
| GM | Configure the MCP client, choose a game, and use game table actions | Account Settings connection details and the external client | Eligible games and the in-game agent's action and visibility rules |
| Player | Use MCP in a game where they have the Player role | External client | Deferred. The GM role is required for this release. |

## Screen map

```mermaid
flowchart TD
    SignedIn["Signed-in screen"] -->|Account menu → Account Settings| Settings["Account Settings · Game Table MCP"]
    Settings -->|Generate API key succeeds| Reveal["API key dialog"]
    Reveal -->|Copy API key| Reveal
    Reveal -->|Done| Settings
    Settings -->|Revoke| Confirm["Revoke API key dialog"]
    Confirm -->|Cancel or revoke succeeds| Settings
    Settings -->|Games in signed-in header| Games["Games"]
    Settings -->|Use connection details in client| Client["Claude Code or Codex"]
```

## Data flows

### Generate and copy a key

```mermaid
sequenceDiagram
    actor User as Account holder
    participant Settings as Account Settings
    participant App as RPG Engine
    User->>Settings: Generate API key
    Settings->>App: Request a key with the signed-in session
    alt Session valid and key created
        App->>App: Save the account-owned key record
        App-->>Settings: Return key details and secret once
        Settings-->>User: Show key dialog and update the key list
        User->>Settings: Copy API key
        alt Clipboard write succeeds
            Settings-->>User: Show copied toast
        else Clipboard unavailable
            Settings-->>User: Show error toast and keep the key selectable
        end
    else Request rejected
        App-->>Settings: Return error
        Settings-->>User: Show error toast with the next step
    end
```

If the creation outcome is uncertain, refresh the key list before retrying. If a new key appears and its secret was lost, revoke it and generate another.

### Use a key from an external client

```mermaid
flowchart TD
    Request["Client sends API key with MCP request"] --> Auth{"Key active and valid?"}
    Auth -->|No| Invalid["Client shows authentication error"]
    Auth -->|Yes| Account["Resolve owning account and current GM access"]
    Account --> Operation{"List games or use a game?"}
    Operation -->|List games| List["Client lists eligible games or shows an empty state"]
    Operation -->|Use a game| Access{"Account is currently GM for this game?"}
    Access -->|Yes| Action["Apply in-game agent rules and return the permitted result"]
    Access -->|No| Denied["Client shows game access error"]
```

### Revoke a key

```mermaid
flowchart TD
    Row["Active key row"] -->|Revoke| Dialog["Confirm loss of access for clients using this key"]
    Dialog -->|Cancel| Row
    Dialog -->|Revoke API key| Request["Verify signed-in account owns the key and revoke it"]
    Request -->|Success| Result["Update key list and show success toast"]
    Result --> Deny["Reject subsequent requests using the revoked key"]
    Request -->|Failure| Retry["Show error toast and refresh key status before retrying if uncertain"]
```

## Screens and controls

- Add **Account Settings** to the existing Account menu and use the signed-in page layout. The [Account menu](../../../../packages/frontend/src/App.vue) is the entry point.
- Put **Generate API key**, active key rows with a recognizable identifier and creation date, and MCP connection details in one **Game Table MCP** section. Show the endpoint and setup instructions for Claude Code and Codex. Point users to their client's approval setting for `apply_proposal`. Use [ScreenSection](../../../../packages/frontend/src/shared/design-system/base/ScreenSection.vue) and [ContentState](../../../../packages/frontend/src/shared/design-system/base/ContentState.vue) for the section and its loading, empty, and retry states.
- Show the full key in a dialog after creation. Tell users to copy it before closing. Once closed, the active key list shows only the identifier and creation date. Use the existing [confirmation dialog](../../../../packages/frontend/src/shared/design-system/base/ConfirmDialog.vue) for revocation and name the affected key in the dialog.
- Keep key management available when the account currently GMs zero games. The client shows an empty game list. Access follows the account's current GM role as games become eligible or cease to be eligible.

## Prototype decisions

Account Settings uses the existing signed-in shell and dialog patterns. The production route is the review target. It supports one-time key display, separate revocation, and key generation before the account GMs a game. See the [production review evidence](handover.md#verification-evidence).
