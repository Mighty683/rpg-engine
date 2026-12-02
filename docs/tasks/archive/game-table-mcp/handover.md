# Game Table MCP handover

**Updated:** 2026-11-30

**Sources:** [Task summary](summary.md) · [UX and prototype design](ux.md) · [Technical design](tech.md) · [OpenAPI contract](openapi.yaml)

## Acceptance criteria

- A signed-in user can open **Account → Account Settings** even with zero GM games. They can generate and copy a key, find the endpoint and setup instructions for Claude Code and Codex, and revoke individual keys. The full secret appears only in the creation dialog. Returning to the page shows active key identifiers and creation dates. Account Settings reports failed operations with actionable toasts.
- The key belongs to the account and works across every supported game where the account currently has the GM role. Discovery excludes games where the account plays or has no access. Each game action checks the current GM role. Revoking a key rejects subsequent requests using it. Other keys and the browser session continue to work.
- MCP exposes the in-game agent's table reads and prepares rolls, character edits, and NPC edits under the same game and visibility rules. Applying an eligible proposal changes the game exactly once and publishes the usual post-commit event to the correct audience. MCP works with the in-game chat provider disabled.
- The browser uses its existing session, Origin, and CSRF controls for key management. MCP authenticates with its own bearer credential. Persist only the key digest and metadata. Scope proposals to their key and game, and enforce their expiry and revision checks.

## Browser E2E tests

Implement in `packages/tests/src/features` using the real frontend and backend. Keep the scenarios in Gherkin, use reusable domain step definitions, and put `data-testid` selectors and UI interactions in page objects. Refer to keys and games by explicit scenario names. [Package guidance](../../../../packages/tests/AGENTS.md) · [Testing conventions](../../../spec/testing.md)

```gherkin
Feature: Account Settings for Game Table MCP

  Scenario: MCP-E2E-01 Generate and keep an account key
    Given Avery is signed in, has no API keys, and is GM of zero games
    When Avery opens Account Settings from the signed-in Account menu
    Then the Game Table MCP section shows the empty state, endpoint, and setup instructions for both clients
    When Avery generates an API key and remembers it as "First key"
    Then the creation dialog shows the full secret and explains that it must be copied before closing
    When Avery copies "First key" and closes the dialog
    Then the clipboard contains its secret and the page shows the identifier and creation date
    When Avery returns through Games and reloads Account Settings
    Then only the persistent metadata for "First key" is visible

  Scenario: MCP-E2E-02 Revoke only the selected account key
    Given Avery has two active keys identified in the scenario as "Codex key" and "Claude Code key"
    When Avery opens Account Settings and chooses Revoke on "Codex key"
    Then the dialog identifies "Codex key" and explains the effect on connected clients
    When Avery cancels
    Then both key rows remain visible
    When Avery opens the same confirmation and confirms revocation
    Then a toast confirms revocation and only the "Claude Code key" row remains
    When Avery reloads Account Settings
    Then "Claude Code key" remains and Avery can still open Games

  Scenario: MCP-E2E-03 Recover a key when the creation response is lost
    Given Avery has no API keys and is on Account Settings
    And the browser will lose the response to Avery's next successful key creation
    When Avery generates an API key
    Then an error toast directs Avery to check the key list before retrying
    When Avery refreshes the list
    Then exactly one key appears, identified in the scenario as "Lost key", with metadata only
    When Avery revokes "Lost key" and generates a replacement
    Then the replacement can be copied from its creation dialog
    And after reloading the replacement is the only active key
```

## API integration tests

Implement in `packages/tests/src/api` with the shared API fixture and PostgreSQL. Drive the real HTTP entry points and assert persisted effects with fixture reads or direct pool queries. Keep secrets out of assertion output and diagnostic artifacts. Run the package suites with `pnpm test:integration`. [Package guidance](../../../../packages/tests/AGENTS.md)

### Credential boundaries

| ID | Required coverage |
| --- | --- |
| MCP-API-01 | **Issue and list safely.** With a valid session, Origin, and CSRF token, create two keys. Each request returns 201 and a different secret with `Cache-Control: no-store`. The persisted row has the session account's ID, creation time, and SHA-256 digest matching that secret. A subsequent list exposes only active metadata, ordered newest first, and excludes another account's keys. No secret or digest appears in list responses or captured diagnostics. |
| MCP-API-02 | **Reject cross-credential and cross-account requests.** Try signed-out and bearer-only requests on browser key routes, missing or invalid Origin and CSRF on signed-in writes, and revocation of a foreign or unknown key. Expect the documented 401, 403, or indistinguishable 404 responses as applicable and unchanged key rows. At `/api/mcp`, try a cookie alone, a key in the URL or body, and a malformed bearer key. All return 401 with a bearer challenge and create no proposal or game mutation. |
| MCP-API-03 | **Enforce revocation per key.** Confirm an owner can revoke a key twice with 204 and one persisted revocation timestamp. Compare subsequent requests using that key with requests using a missing or invalid credential. A sibling key still works, and browser sign-out affects the cookie session while the sibling key remains valid. |

### Transport, game scope, and visibility

| ID | Required coverage |
| --- | --- |
| MCP-API-04 | **Exercise Streamable HTTP.** With the in-game agent provider disabled, discover and call a tool through `2026-07-28` and the stateless `2025-11-25` compatibility flow using the same account key. Verify JSON-RPC results in the SDK's JSON and request-scoped event formats, accepted compatibility notifications, and 405 for standalone GET and DELETE. Reject malformed or mismatched protocol metadata, a disallowed Origin or Host, and an oversized body. On a configured rate-limit breach, verify 429 with `Retry-After`. Rejected calls leave proposals and game state unchanged. |
| MCP-API-05 | **Resolve GM access live across games.** Use one key against two GM games, a Player game, and an unknown game. Discovery returns only GM games with stable paging, and Player and unknown game calls produce the same unavailable result. A zero-GM account gets an empty list. Change the fixture's GM assignment after issuing the keys and verify eligibility updates without generating a new key. Rejected calls reveal no game data and create no proposals. |
| MCP-API-06 | **Use shared read projections.** Verify table IDs, active characters, NPC details, and note search and fetch within the requested game. Exercise lexical note search without embeddings. Use cross-game IDs, an inactive character, and invalid tool arguments to establish safe failure behavior. `read_throws` returns public rolls and the caller's private rolls while omitting another account's private rolls. A reroll request using another account's private source produces no actionable proposal. Reads leave game data and browser agent history unchanged. |

### Proposals and game updates

| ID | Required coverage |
| --- | --- |
| MCP-API-07 | **Prepare and apply a roll once.** Prepare public and private rolls and verify the preview and stored intent before any throw or event exists. Apply each proposal through MCP, retry after success, and submit concurrent applies for the same proposal. Verify one canonical throw and one stored receipt per proposal, with matching receipts on eligible retries. Public hints reach game members. Private hints and results reach only the author. Verify the event consumers can read the committed data when the hint arrives. |
| MCP-API-08 | **Persist exactly the reviewed edits.** Prepare and apply an active character edit and an NPC edit using a relative HP change. Assert no profile changes during preparation, one revision advance per changed target, correct merged values, and the expected existing sheet, roster, or NPC hints for the fields changed. A replay returns the original receipt without another revision or event. Browser agent history gains no turn. |
| MCP-API-09 | **Reject unusable proposals and preserve state.** Attempt to apply a proposal with a sibling key, another account's key, a different game ID, altered arguments, or after expiry. Also test a revoked key, GM access lost after preparation, a character no longer eligible, and a stale target revision. Assert the documented HTTP or tool error, no disclosure outside the authorized scope, and no new game write, applied receipt, or event. In a separate case, force the domain write or receipt write to fail within the transaction and verify both roll back. |

## Production screen review

Review complete captures of the delivered `/account/settings` route at **390 × 844** and **1280 × 800**. Include the signed-in header and Account menu, loading and retry states, empty and populated key lists, creation dialog with a disposable example value, clipboard failure with selectable key, revocation confirmation, and recovery toast. Check that the key and endpoint fit at narrow widths, the dialog clears its secret on dismissal or navigation, and the connection examples contain only placeholders or environment variable references.

The UX has no approved task prototype. Compare the production screen against the documented UX and the existing signed-in shell and dialog patterns. If a prototype is approved during implementation, compare the same states at both sizes and record any differences. Use disposable keys and redact secrets before storing captures. [UX and prototype decisions](ux.md#prototype-decisions)

## Verification evidence

| Evidence | Status |
| --- | --- |
| `MCP-E2E-01` through `MCP-E2E-03` and `MCP-API-01` through `MCP-API-09` | Passed on the integrated working tree based on `f7eae6f`. `pnpm verify` passed the contract checks, builds, 355 unit tests, 37 browser component tests, 21 backend integration tests, 88 cross-module API integration tests, and 58 browser E2E tests against isolated PostgreSQL 17 with pgvector. |
| Production screen review at both sizes | Passed on the real frontend and backend dev routes using the documented UX and signed-in UI patterns. Checked the Account menu, loading, retry, empty and populated lists, connection examples, copy failure, confirmation, and lost-response recovery. Both widths fit without horizontal overflow. Captures with the key field masked were saved under `/tmp/rpg-engine-mcp-verification/screens/`. |
| Database migration and data preservation | Applied `016` and `017` as the migration owner in PostgreSQL 17 with pgvector. The combined upgrade matched row counts and digests for 24 existing tables, including populated account, session, game, and agent history tables. Both MCP tables started empty. Applying `017` separately preserved existing active and revoked key records. [Database preparation](tech.md#database-changes) |
| Restricted runtime-role operations | Verified issue, resolve, list, and revoke under the restricted role. Through the dev proxy, prepared and applied a roll, replayed it for the same receipt, rejected an expired proposal, and verified the role could remove expired rows. PostgreSQL denied key deletion, creation-time updates, proposal action or game changes, and schema object creation with SQLSTATE `42501`. [Database grants](tech.md#database-changes) |
| Claude Code and Codex compatibility | Claude Code `2.1.332` with a deterministic local provider and Codex CLI `0.166.0-alpha.6` through its app-server both discovered games, prepared and applied public and private rolls and both edit types, lost discovery after revocation, and reconnected using a valid replacement key. The harness explicitly authorized tool calls. Interactive approval prompts were outside this check. |

**Implementation decision.** Use the documented prepare-and-apply flow for external clients. The server verifies the prepared payload and enforces single application. User approval follows the external client's permission settings. [Technical review](tech.md#review-and-verification)
