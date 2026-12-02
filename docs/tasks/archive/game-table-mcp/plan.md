# Game Table MCP implementation plan

**Created:** 2026-11-30

The [handover](handover.md) defines acceptance and required checks. The [technical design](tech.md) and [OpenAPI contract](openapi.yaml) define the production boundaries and contracts.

## Ownership and dependencies

- Run the three waves in order. Assign one distinct sub-agent to implement and verify each wave. Start each from the previous verified revision. Workers must incorporate earlier changes and preserve existing workspace edits. Planning does not dispatch workers.
- The implementation coordinator owns shared contracts and integration across waves. Only the active wave owner edits the shared files needed for that wave, including the composition root, canonical API schema, generated declarations, database schema, migration journal, grants script, and shared test helpers. The coordinator reviews each shared change and integrates the wave before handing its revision to the next owner.
- Use the prepare-and-apply flow with approval handled by the external client. [Implementation decision](handover.md#verification-evidence)

## Wave 1 — Account Settings and key lifecycle

**Owner:** Account Settings and key lifecycle sub-agent.

**Edit boundary:** Account-key persistence and controller, the browser key operations in the canonical API contract and error mappings, the signed-in route and its API client, and key lifecycle tests. Own the key-table migration and corresponding runtime grants.

1. Add `mcp_api_keys`, its constraints, indexes, and grants. Apply the migration as the owner against a populated database and verify data preservation before running restricted-role checks. Existing demo fixtures supply accounts and games. Generate keys during tests through the account API.
2. Wire list, issue, and revoke through the existing session and write guards. Publish the browser operations in the canonical schema, regenerate types, and add the browser error mappings. Verify issuance and metadata with the API case in this wave.
3. Wire `/account/settings` into the signed-in shell and Account menu. Reuse the production `ScreenSection`, `ContentState`, and `ConfirmDialog` patterns. Implement the one-time secret dialog, copy fallback, revocation confirmation, and lost-response recovery. Show the endpoint and environment-variable-based client examples.
4. As soon as the route renders against the real backend, run the three browser journeys and review the full screen at both handover sizes. Use the documented UX and signed-in shell and dialog patterns as the comparison basis. Use an approved prototype if one becomes available. Record results in the handover.

**Delivery gate:** A signed-in account can create and copy a key, return to its saved metadata, and revoke it from the production route. Run `MCP-API-01`, `MCP-E2E-01` through `MCP-E2E-03`, the screen review, and key migration and restricted-role checks before Wave 2.

## Wave 2 — MCP transport, GM discovery, and shared reads

**Owner:** MCP transport and read tools sub-agent.

**Edit boundary:** MCP adapter and application read composition, account-key resolution used by the adapter, game actor and discovery interfaces, shared agent read context, MCP endpoint contract, and transport and read integration cases. Key settings UI and key-table schema are Wave 1 inputs.

1. Use the persisted key resolver and compose stateless Streamable HTTP at `/api/mcp`. Validate request authentication, Origin and Host, protocol metadata, body limits, and rate limits through the real Express and proxy paths. Add the MCP operation to the canonical contract and regenerate types. Verify both documented protocol revisions.
2. Wire `list_games`, `get_table`, and the existing agent read tools through current GM authorization. Reuse scoped projections and note retrieval. Verify discovery, revoked keys, role changes, read visibility, and operation with the chat provider disabled.
3. Run a read-only smoke check in Claude Code and Codex to select the SDK package version and identify any setup or transport mismatch before implementing mutation tools. Record the client versions for the final compatibility checks. Reconcile any changes to the connection instructions with the coordinator.

**Delivery gate:** The key generated in Wave 1 connects through the production endpoint, discovers only current GM games, and can read their table data. Run `MCP-API-02` through `MCP-API-05` and the read-only cases in `MCP-API-06` before Wave 3.

## Wave 3 — Prepared actions and final acceptance

**Owner:** MCP proposal and game mutation sub-agent.

**Edit boundary:** Proposal persistence and expiry, preparation and apply tools, transaction-bound roll and profile mutation paths, and write integration cases. Own the proposal-table migration and runtime grants. Use the Wave 2 adapter and read interfaces for composition.

1. Add `mcp_action_proposals`, its constraints, indexes, grants, and expiry maintenance. Test the upgrade from the prior revision against populated data, including existing active keys, before running proposal operations as the restricted role. Keep demo fixtures and generate proposals through normal operations.
2. Wire the existing roll and edit proposal logic. Apply with current key and GM authorization, the documented lock order, revision and expiry checks, and an atomic mutation and receipt. Preserve existing HTTP callers and publish the existing audience-scoped events after commit.
3. Complete `MCP-API-06` with the private reroll source case. Run it in full with `MCP-API-07` through `MCP-API-09`. Run the Claude Code and Codex checks for discovery, private and public roll preparation, review and application, and reconnect with a valid key after revocation. Record actual client versions and results in the handover.
4. The coordinator integrates the final revision, reruns `pnpm verify`, and ensures the handover records final test, screen, database, and compatibility evidence. Refresh screen captures if integration changes the reviewed view.

**Delivery gate:** A reviewed roll, character edit, or NPC edit applies once through MCP, and the game table receives the existing post-commit updates. Complete the handover checks against the delivered revision before marking the task implemented and archiving it.

## Required check ownership

| Handover check | Implement and first execute | Dependencies and final execution |
| --- | --- | --- |
| `MCP-API-01` | Wave 1 key lifecycle owner | Key migration and runtime grants, browser session API. Coordinator reruns in Wave 3. |
| `MCP-E2E-01`, `MCP-E2E-02`, `MCP-E2E-03` | Wave 1 Account Settings owner | Production route in the test stack, account API, real test database, and browser clipboard or response-loss fixtures. Coordinator reruns in Wave 3. |
| Production screen review | Wave 1 Account Settings owner | Full route with live key API at 390 × 844 and 1280 × 800. Coordinator confirms evidence for the final revision in Wave 3. |
| `MCP-API-02`, `MCP-API-03` | Wave 2 transport owner | Wave 1 session routes and persisted keys plus Wave 2 bearer endpoint. Coordinator reruns in Wave 3. |
| `MCP-API-04`, `MCP-API-05` | Wave 2 transport and read owner | Both protocol revisions, rate-limit fixtures, and current GM game fixtures. Coordinator reruns in Wave 3. |
| `MCP-API-06` | Wave 2 read owner for projections and visibility. Wave 3 proposal owner for private reroll preparation and the complete case. | Shared read tools and scoped fixtures for the read assertions, then `prepare_throw` for reroll rejection. Coordinator reruns the complete case in Wave 3. |
| `MCP-API-07`, `MCP-API-08`, `MCP-API-09` | Wave 3 proposal and mutation owner | Transport, proposal migration and grants, game mutations, and event fixtures. Coordinator reruns in Wave 3. |
| Database migration and data preservation | Wave 1 key owner and Wave 3 proposal owner, each for its migration | Populated pre-migration database and owner credentials. Wave 3 also applies both migrations to a database from before this feature. Verify existing application data survives and both new tables start empty. |
| Restricted runtime-role operations | Wave 1 key owner for credential operations. Wave 3 proposal owner for proposal operations and the combined check. | Apply owner-run migrations and grants first. Exercise allowed operations and denied privileges under the restricted role in each owning wave. |
| Claude Code and Codex compatibility | Wave 2 transport owner for the initial read-only check. Wave 3 proposal owner for the full check. | Real configured clients, endpoint, issued keys, read tools, and then proposal tools. Wave 3 records evidence for both clients on the delivered revision. |
