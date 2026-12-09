# Game Table MCP Apps views — implementation plan

**Created:** 2026-12-09

Implement the seven views in the [UX](ux.md) using the [MCP contracts](tech.md) and [HTTP schema](openapi.yaml). Waves 1 and 2 cover Character edit. Waves 3–5 cover the remaining six views. Wave 6 verifies all seven.

Assign one sub-agent per wave. Run waves in order. Each owner preserves existing changes and records results in the [handover](handover.md). The coordinator resolves changes to shared contracts and checks the final revision before archiving.

## Wave 1 — Character edit preparation and apply through MCP

**Owner:** Proposal contract sub-agent.

**Edit boundary:** The contextual character-edit preparation in `agent-edits.ts`, the result projection in `mcp-actions.ts`, and the corresponding HTTP action cases in `packages/tests/src/api/mcp-actions.integration.test.ts`. Use the existing proposal service and character writer for apply.

1. Prepare an isolated tools-only baseline using the existing migrations and grants. Preserve a populated rollout fixture with a GM key, approval preferences and an active character. Prepare a live proposal on that baseline immediately before the Wave 2 rollout check so it stays within its ten-minute validity window. Run migration setup as the owner and runtime checks as the restricted role. This release has no schema, migration, grant, backfill, or seed changes. [Database verification preparation](tech.md#database-verification-preparation)
2. Derive `preview.before` from the same authorized snapshot that supplies `expectedRevision`. Project only the normalized requested leaves, including zero and null, through the MCP adapter. Preserve stored actions, the in-game agent response, and the MCP text and structured results, including clarification.
3. Keep the existing manual and automatic apply paths, live authorization, eligibility and expiry checks, and atomic character write and receipt. Exercise stale edits, concurrent applies, replay and automatic preference changes against persisted state.

**Delivery gate:** A text-only MCP client can prepare and review the typed diff and apply an authorized edit once. Run `API-03` through `API-08` and verify prepare, apply, replay and a denied operation on the prepared schema under the restricted role. Hand the verified tool result and apply contract to Wave 2.

## Wave 2 — Production iframe, discovery and release verification

**Owner:** MCP Apps integration sub-agent.

**Edit boundary:** The MCP route and descriptor, UI metadata on tool registration, application wiring for the bundled resource, canonical API schema and generated declarations, shared character-edit view and bridge, widget build and its startup and test entry points, discovery API tests, and MCP Apps browser fixtures, steps and page objects. Use Wave 1’s prepare and apply contract.

1. Extract and reuse the gallery’s approved review panel, change rows, die icons and styles. Keep the gallery rendering the shared review with its fixtures. Build the production HTML with the MCP Apps bridge and ship it with the backend. Wire artifact generation and loading into the affected build, dev startup and integration test paths so discovery and HTML are available together from a clean checkout.
2. Publish the versioned resource and UI metadata through the authenticated route. Keep stateless discovery, the legacy protocol and text review working. Apply the resource-read header and response contract in canonical OpenAPI, regenerate declarations with `pnpm api:generate` and run `pnpm check`. Run `API-01` and `API-02` against the real bundle.
3. Connect the shared view to host input and tool results. Require matching actionable manual input and host tool-call support before enabling approval. Route clicks through authenticated `apply_proposal`, show success only for a matching committed receipt, and implement local dismissal and the recovery states in the handover. Keep automatic approval agent-driven.
4. As soon as the production route renders the review, compare the whole iframe with the approved prototype at wide and narrow host widths on light and dark backgrounds. Use equivalent data and record viewport sizes, captures and differences. Finish the comparison when pending, applying, applied, dismissed and recovery states are wired. Include the fallback and unsupported-host cases in the handover.
5. Add and run `E2E-01` through `E2E-04` with a browser host fixture that obtains the production HTML and forwards authenticated calls to the real MCP route. Control late input, duplicate delivery and the lost post-commit reply through the fixture.
6. Smoke-test the affected startup path and run the authenticated Codex Desktop and tool-only checks. Prepare the live proposal on the populated tools-only baseline from Wave 1, then run candidate and tools-only rollback checks. Verify migration state and retained data, and exercise discovery and proposal operations with the existing restricted runtime role.

**Delivery gate:** The delivered backend serves and runs the approved character-edit review through MCP. The coordinator runs `pnpm test:integration` on the integrated revision and confirms the screen, host and database evidence matches that revision. Refresh affected evidence after fixes.

## Character-edit checks

| Handover check | Implement and first execute | Dependencies and final execution |
| --- | --- | --- |
| `API-03`–`API-08` | Wave 1 proposal contract owner | Existing migrated test database, GM and key fixtures, character snapshots, proposal service and approval preference fixtures. Coordinator reruns in Wave 2. |
| `API-01`, `API-02` | Wave 2 MCP Apps integration owner | Authenticated resource registration, packaged HTML, both protocol revisions and the transport fixture. Coordinator reruns in Wave 2. |
| `E2E-01`–`E2E-04` | Wave 2 MCP Apps integration owner | Wave 1 tool contract, production bundle and bridge, browser host fixture and real game table. Coordinator reruns in Wave 2. |
| Browser and API suites | Implementation coordinator in Wave 2 | Integrated candidate with the production bundle available to the test stack and an isolated PostgreSQL instance. Record the revision, suite result and each required ID in the handover. |
| Production screen comparison | Wave 2 MCP Apps integration owner | Reviewed Character edit variant, production resource and host fixture. Start at first render and finish across the required states on the delivered revision. |
| Authenticated Codex Desktop smoke | Wave 2 MCP Apps integration owner | Delivered backend reachable by Codex Desktop, a GM key for the test game, a way to exercise lost-reply replay through the host bridge, and a tool-only client for fallback. Record the host version and persisted outcomes. |
| Database and rollout | Wave 1 proposal contract owner prepares and verifies the baseline. Wave 2 MCP Apps integration owner executes candidate and rollback verification. | Existing migration owner and restricted role, populated tools-only baseline with live proposal, packaged candidate and tools-only rollback. Record migration state, retained data and restricted-role outcomes. |

## Remaining implementation waves

Each owner runs the assigned checks against the production MCP endpoint.

| Wave and owner | Dependencies and edit boundary | Delivery and verification |
| --- | --- | --- |
| 3 · Read views owner | After Wave 2. Own shared renderer/build, MCP resource registry, read adapters, canonical OpenAPI and read tests for this wave. | Ship Character card, Party character cards, Recent rolls and Session notes. Reuse the table and gallery components. Run API-09, API-10, API-11, API-14 and E2E-05, E2E-06, E2E-07. Compare each production view at both widths and themes. |
| 4 · Roll review owner | After Wave 3. Own prepare/apply roll projection, roll block, descriptor and related tests. | Ship Roll approval, local dismissal, result display and retry with the original proposal ID. Run API-12 and E2E-08, compare the review and confirmed result, and rerun discovery. |
| 5 · Composition owner | After Waves 2–4. Own presentation tool, authorized proposal lookup, composition renderer, scoped refresh, descriptor and related tests. | Ship Party cards + edit in both orders. Run API-13 and E2E-09, verify recovery and compare both layouts with the gallery. |
| 6 · Release verification owner | After Wave 5. Own integrated checks, host evidence and handover. Coordinate any fixes with the responsible wave owner. | Rerun API-01 through API-14 and E2E-01 through E2E-09, repository checks, builds, restricted-role rollout and rollback. Start the app with `pnpm dev` and open each view in Codex Desktop. Record seven production comparisons, actual host outcomes and unresolved failures in the handover. |
