# GM agent auto-approval handover

**Updated:** 2026-12-02

**Sources:** [User story](story.md) · [UX](ux.md) · [Technical design](tech.md) · [OpenAPI contract](openapi.yaml)

## Acceptance criteria

- **Account Settings** has separate **Auto-approval** switches in the **Agent** and **Game Table MCP** sections, with the MCP switch alongside the API keys. Both start in **Manual review**. Each switch saves independently.
- Each mode applies to every game the account currently GMs and persists across reloads. The in-game Agent chat header shows the current Agent mode and lets the GM change it with a switch that syncs with Account Settings. External chat can report and change MCP mode across the account's active keys and clients. Only current GM authority permits a table action in its target game.
- In **Auto-approval**, a clear request applies a validated roll, character edit, or NPC edit and reports the committed result as **Auto-applied** without a separate chat confirmation. Ambiguous requests still ask for clarification. In **Manual review**, the existing approval step applies to new proposals. Previously manual proposals still require approval after the account turns auto-approval on.
- Turning auto-approval off prevents pending automatic actions on that surface that have yet to pass the commit check. Changes on the other surface leave their eligibility intact. Retries of committed actions return the same result without applying it again. The existing roll audiences, revision checks, and post-commit updates apply in both modes. External clients retain their own tool permissions.

## Browser E2E tests

Put the scenarios in `packages/tests/src/features`. Drive the production routes through the real frontend and backend with deterministic Agent responses. Use reusable domain steps and page objects with `data-testid` selectors. [Package guidance](../../../../packages/tests/AGENTS.md) · [Testing conventions](../../../spec/testing.md)

```gherkin
Feature: Account-wide GM agent auto-approval

  Scenario: GMA-E2E-01 Enable from Account Settings and play in two games
    Given Avery is the GM of "The Lantern Road" and "Glasswater Isles" and both modes are set to Manual review
    When Avery opens Account Settings from the Account menu
    Then the Agent and Game Table MCP auto-approval switches are both off
    When Avery turns Agent auto-approval on and reloads Account Settings
    Then the Agent switch is on and the Game Table MCP switch is off
    When Avery opens the Agent in "The Lantern Road" and requests a clear roll
    Then the Agent shows Auto-approval on and reports one committed roll without asking for confirmation
    When Avery opens the Agent in "Glasswater Isles" and requests a clear character edit
    Then the Agent shows Auto-approval on and reports one committed edit for "Glasswater Isles"
    When Avery turns Agent auto-approval off in Account Settings and reopens the Agent in "The Lantern Road"
    Then the Agent shows Manual review and a new roll waits for approval

  Scenario: GMA-E2E-02 Change only the Agent mode from the chat header while switching games
    Given Avery is the GM of "The Lantern Road" and "Glasswater Isles"
    And the Agent uses Manual review and Game Table MCP uses Auto-approval
    When Avery turns Auto-approval on in the Agent chat header in "The Lantern Road"
    Then the header shows Auto-approval on and no chat turn is added
    When Avery opens the Agent in "Glasswater Isles"
    Then the chat header shows Auto-approval on and both Account Settings switches are on
    When Avery asks for an ambiguous roll in "Glasswater Isles"
    Then the Agent asks for clarification and the roll history stays unchanged
    When Avery supplies the missing detail in "Glasswater Isles"
    Then the Agent reports the committed roll without asking for confirmation
    When Avery turns Auto-approval off in the Agent chat header in "Glasswater Isles"
    Then the header shows Manual review
    When Avery reopens Account Settings and returns to the Agent in "The Lantern Road"
    Then the Agent switch is off, the Game Table MCP switch is on, and the Agent shows Manual review
    When Avery requests a clear NPC edit in "The Lantern Road"
    Then the existing proposal card appears and the NPC remains unchanged until Avery approves it

  Scenario: GMA-E2E-03 Reconcile uncertain saves from Settings and the Agent header
    Given Avery is the GM of "The Lantern Road" and is on Account Settings with both modes set to Manual review
    And the browser will lose the response to the next successful approval mode update
    When Avery switches Agent auto-approval on
    Then an error toast explains that the save could not be confirmed
    When the saved mode is refreshed
    Then the Agent switch shows the mode stored by the server and the Game Table MCP switch stays off
    And reopening the Agent in "The Lantern Road" shows that same confirmed mode in its header
    When the browser loses the response to Avery's successful save turning Auto-approval off in the header
    Then an error toast explains that the save could not be confirmed
    And the refreshed header and Account Settings both show Manual review for Agent

  Scenario: GMA-E2E-04 Change only the Game Table MCP mode from Account Settings
    Given Avery is the GM of "The Lantern Road" and "Glasswater Isles" and both modes are set to Manual review
    When Avery turns Game Table MCP auto-approval on beside the API keys and reloads Account Settings
    Then the Game Table MCP switch is on and the Agent switch stays off
    When Avery opens the Agent in each game
    Then the Agent shows Manual review in both games
    When Avery turns Game Table MCP auto-approval off and reloads Account Settings
    Then both switches are off
```

## API integration tests

Use the shared PostgreSQL fixture and real HTTP routes in `packages/tests/src/api`. Control Agent outputs, synchronize concurrent requests where needed, and verify persisted state and event delivery. Run through `pnpm test:integration`. [Package guidance](../../../../packages/tests/AGENTS.md)

### Preference and access

| ID | Required coverage |
| --- | --- |
| GMA-API-01 | **Persist two independent account preferences.** A new account with zero GM games reads `manual_review` for both. Each authorized scoped PUT changes only the selected mode and advances only its revision. A second session reads both saved values. Repeating the PUT preserves the revision. Concurrent writes for different surfaces both persist. Another account retains both original modes. Missing or invalid credentials, Origin or CSRF failures, and invalid path or body values return contract errors and preserve both preferences. |
| GMA-API-02 | **Apply each mode across the same two GM games.** Give one account GM ownership of two games and the Player role in a third. Enable Agent through the preference endpoint and verify Agent actions auto-apply while MCP proposals require manual review in both GM games. Disable Agent through that endpoint and enable MCP via `set_approval_mode` without a game ID. Verify Agent actions require manual review while eligible MCP actions auto-apply in both GM games. Read MCP mode using two active keys and confirm the same value appears in Account Settings. Disable MCP using the second key and verify both games use Manual review for MCP while Agent stays unchanged. Verify the Player game and another account's game remain inaccessible for automatic writes. A revoked key cannot read or set MCP mode. |
| GMA-API-03 | **Keep preference writes out of in-game chat turns.** Change the Agent mode through the same account endpoint used by its header. Verify the write leaves MCP mode and revision intact, creates no chat turn, and never invokes the Agent provider. Send in-game messages requesting mode changes for either surface, quoted commands, and a normal request whose context includes a mode command in a retrieved note. Verify both persisted preferences and revisions stay unchanged. In the ambiguous action case, verify no roll, edit, or automatic receipt is written. |

### Automatic application and recovery

| ID | Required coverage |
| --- | --- |
| GMA-API-04 | **Commit browser actions and history once.** With Auto-approval on, use the upgraded Agent turn endpoint to apply a roll, character edit, and NPC edit. Verify a committed result, one mutation, and one turn marked `auto_applied` per request. A roll has the expected turn link and history projection after reload. Private roll results and hints reach only their authorized audience. Verify identical and concurrent retry attempts, including a retry after disabling the mode, produce at most one mutation and event. Reject the same ID with a different message, game, or account and disclose no prior result. A legacy request without an idempotency key returns a manual proposal and leaves game state unchanged until approved. |
| GMA-API-05 | **Apply MCP proposals using current MCP mode and authority.** Use the actual MCP tools to prepare and automatically apply an eligible roll and edit. Confirm one mutation and one persisted receipt per proposal, with matching receipts on authorized retries. Verify changing Agent mode leaves a prepared MCP proposal eligible for automatic apply. A proposal prepared in Manual review remains eligible only for manual approval. Prepare an automatic proposal, disable MCP auto-approval, and test that automatic apply fails both before and after turning it back on. The rejected attempts remain unconsumed and emit no event. Verify the existing explicit manual apply call remains compatible. Lost GM access or a revoked or different key prevents apply and receipt access. |
| GMA-API-06 | **Resolve in-flight changes and rollback cleanly.** Pause an in-game action after it reads the Agent mode and disable Agent auto-approval before commit. Verify no automatic mutation takes place. Repeat with a change to MCP mode and verify the in-game action still commits. Exercise the reverse ordering where a mutation commits before its own mode is disabled and verify its original receipt remains available. Simulate stale target revisions and a failure after action preparation while writing the turn or receipt. Verify failed writes preserve state or roll back the mutation and history or receipt together. Verify successful events are published after commit and repeat attempts produce no additional event. |

## Production screen review

Review `/account/settings` and the in-game Agent at **390 × 844** and **1280 × 800**. Capture both Settings switches and the Agent header switch with its mode visible while chat scrolls. Cover both combinations where only one preference is on, plus loading, saving, rejected or uncertain save with recovery, and a manual proposal beside a committed automatic result. Verify the header and Settings switches stay in sync after changes from either control and while switching games. Verify the MCP switch reflects a change made from an external client.

Use the documented flow and existing UI patterns as the comparison basis. If a prototype is approved during implementation, compare the same states at both sizes. Record the comparison and any discrepancies for the delivered revision. Mask any disposable MCP key in captures. [UX and prototype decisions](ux.md#prototype-decisions)

## Verification evidence

| Evidence | Status |
| --- | --- |
| `GMA-E2E-01` through `GMA-E2E-04` | Passed in real Chromium against isolated PostgreSQL. [Browser scenarios](../../../../packages/tests/src/features/gm-agent-auto-approval.feature) |
| `GMA-API-01` through `GMA-API-06` | Passed. The PostgreSQL API suite passed 98 cases. [Account preferences](../../../../packages/tests/src/api/agent-approval-settings.integration.test.ts) · [Agent automatic actions](../../../../packages/tests/src/api/agent-auto-approval.integration.test.ts) · [MCP action tools](../../../../packages/tests/src/api/mcp-actions.integration.test.ts) |
| Repository regression checks | Knip, `pnpm check`, backend and frontend builds, 356 unit tests, and 38 browser component tests passed. `pnpm test:integration` passed 21 backend and 98 API cases. In Chromium, 61 of 62 scenarios passed on the first run. The existing public NPC roll scenario timed out when the submit button detached. The isolated NPC rerun passed all seven scenarios. |
| Production screen review | Passed at 390 × 844 and 1280 × 800 using the real signed-in routes and the documented UX flow. Captures in `/tmp/gma-production-review` show both mixed Settings states, loading, saving, uncertain save recovery, and both Agent modes. The header toggle stays visible while chat scrolls and fits alongside the close button at both sizes. A manual proposal and a committed result can appear together. The header uses the existing drawer actions slot. The scope caption was subsequently removed from the header. |
| Migration and existing data | Passed on disposable PostgreSQL 17 with pgvector. Applied migration 018 to pre-existing account, history, linked roll, and pending proposal rows. Both modes defaulted to Manual review with revision zero. The turn and throw link survived, and the pending proposal had no automatic eligibility. [Database preparation](tech.md#database-changes) |
| Restricted application role | Passed with production runtime grants. The running application read and saved both preferences, then committed automatic Agent and MCP rolls with the history marker, proposal revision, and receipt. The role was denied writes to the account username and stored proposal revision. [Database grants](tech.md#database-changes) |
| External client behavior | MCP tool calls changed the MCP mode while Agent mode stayed unchanged, then prepared, applied, and replayed an automatic roll through the authenticated transport. Same-turn OpenCode behavior and its prompt settings remain unverified. OpenCode 2.2.7 reported no configured MCP servers in the temporary profiles used for the check. [OpenCode MCP configuration](https://opencode.ai/docs/mcp-servers/#config) |
