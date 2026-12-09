# Game Table MCP Apps views — handover

**Updated:** 2026-12-09
**Sources:** [Story](story.md) · [Reviewed prototype](ux.md) · [Technical design](tech.md) · [HTTP contract](openapi.yaml)

## Acceptance criteria

- An authenticated GM using manual review can ask Codex Desktop to edit an active character in the selected game, compare the current and proposed values, and approve or dismiss from the conversation.
- The versioned iframe shows one Before and Proposed row per requested field. Base dice have labeled icons. One approval covers every row for one character. The review shows approval first and dismissal second, disables duplicate submissions while pending, and reports the result through visible status text.
- The preview leaves the sheet unchanged. A matching committed receipt confirms the character and revision. Dismissal closes the review locally. An uncertain reply allows a retry with the original proposal. Stale and expired reviews lead to fresh review, after reading the current sheet if an expired write was uncertain. Lost access ends the review with the public error.
- A supported host can load the bundled view through authenticated MCP discovery. Text-only clients retain conversational review. Automatic approval remains agent-driven. A clarification, incomplete result, or unsupported host leaves the view without an Apply action.
- Open all seven views from authenticated MCP results in Codex Desktop. Omit the gallery’s fixture selectors and simulated failure controls from the production iframe.

## Browser E2E

Add Gherkin journeys under `packages/tests/src/features`, using the actual MCP route and production iframe bundle with a browser host that forwards authenticated calls. Control bridge timing and delivery through the host fixture. Use reusable domain steps and page objects with `data-testid` selectors. Synchronize on observable state. [Package guidance](../../../packages/tests/AGENTS.md) · [Testing conventions](../../spec/testing.md)

### Review and decide

```gherkin
Scenario: E2E-01 — Review and apply one character edit
  Given a manual-review GM has selected a game where Mira is active with HP 18 and base INS d10
  When the GM asks to set Mira's HP to 12 and base INS to d12
  Then Mira's review shows 18 and 12 under Before and Proposed
  And it shows labeled d10 and d12 icons on the INS row
  And the game table still shows HP 18 and base INS d10
  When the GM approves the edit
  Then the review shows a committed outcome for Mira
  And after reloading the game table Mira has HP 12 and base INS d12

Scenario: E2E-02 — Dismiss an HP edit and continue play
  Given a manual-review GM has opened a review to change Mira's HP from 18 to 12 in the selected game
  When the GM dismisses the review
  Then the review shows dismissal and its approval control is closed
  And after reloading the game table Mira still has HP 18
  When the GM requests a new edit to set Mira's HP to 15 and approves it
  Then after reloading the game table Mira has HP 15
```

### Recover and continue

```gherkin
Scenario: E2E-03 — Recover a committed edit after a lost reply
  Given a manual-review GM has requested to set Mira's HP from 18 to 12 in the selected game
  And the host delivers the result before input and redelivers the same result
  Then approval becomes available only after the matching input arrives
  When the GM approves and the host withholds the reply after the commit
  Then approval is disabled while applying and success is withheld
  And the view offers a retry after the transport failure
  When the GM retries the original proposal
  Then the host forwards the original game and proposal IDs and receives the committed receipt
  And the reloaded table shows HP 12 at the revision committed by the first call

Scenario: E2E-04 — Request a fresh review after a stale edit
  Given a manual-review GM has opened a review to change Mira's HP from 18 to 12 in the selected game
  And another table action changes Mira's HP to 16
  When the GM approves the original review
  Then the review reports a stale edit and directs the GM to request a fresh review
  When the GM requests the edit again and reviews HP 16 before HP 12
  And the GM approves the fresh proposal
  Then the reloaded table shows HP 12
```

## API integration

Add HTTP cases under `packages/tests/src/api`, using the existing MCP integration fixtures. Assert JSON-RPC results or transport status according to the contract, and inspect persisted state for write boundaries.

### Discovery and authorization

| ID | Input | Expected response and persisted effect |
| --- | --- | --- |
| API-01 | Initialize, list tools and resources, and read the view on separate POSTs with both `2026-07-28` and `2025-11-25` clients | Resource capability and exact `ui://rpg-engine/character-edit/v1` appear. Preparation links to it and has model visibility. Apply has model and app visibility. Unrelated tools retain model visibility. Exact read returns one `text/html;profile=mcp-app` document with local assets, empty external allowlists, and no credentials or game data. Authorized accounts receive identical bytes. Discovery changes no game or proposal state. |
| API-02 | Read an unknown URI, omit or mismatch the required modern routing headers, and try a valid read with missing and revoked keys | Unknown URI returns MCP resource-not-found. Invalid routing and authentication return contract errors before serving HTML. No proposal or game change occurs. |
| API-03 | Prepare or apply using a player account, a revoked key, the wrong key or game, or a GM whose access was removed. Prepare against an inactive or out-of-game character | The server enforces current authorization and target eligibility. Denied preparation yields no actionable result or new proposal. Denied apply leaves the character revision and receipt unchanged. |

### Proposal integrity and compatibility

| ID | Input | Expected response and persisted effect |
| --- | --- | --- |
| API-04 | Prepare a single HP change and a multi-field edit covering the supported name, theme, level, base dice and resource leaves, including a zero value and a cleared theme | Structured preview retains proposal ID, expiry and approval mode. Before and changes contain matching requested paths and preserve scalar types, zero and null. Before values come from the snapshot that supplied the stored expected revision. Text describes the proposal. Preparation stores a proposal and leaves the character unchanged. Stored action and in-game agent response stay compatible. |
| API-05 | Send an ambiguous edit that requires clarification | Return the existing text and structured reason with no actionable proposal. No proposal row or sheet write occurs. |
| API-06 | Apply an authorized manual proposal, including duplicate or concurrent submissions while valid | Return the matching `edit_character` receipt with character ID and committed revision. Every requested field and the stored receipt commit atomically. Duplicate calls return the original receipt and the character revision advances once. |
| API-07 | Apply a proposal after the target revision changes or after its ten-minute expiry | Return the corresponding public error, preserve the current sheet and revision, and record no applied receipt. A fresh proposal can use the current authorized snapshot. |
| API-08 | Use text-only tool calls to prepare and apply an eligible automatic edit, then attempt automatic apply after the approval preference revision changes | Eligible automatic apply commits once and returns the receipt. The changed preference yields `manual_review_required` and leaves the sheet and receipt unchanged until explicit approval. The legacy client can complete review from text and structured results. |

## Historical verification evidence for the character-edit baseline

The checked working tree is based on `6c80d7d`. The SHA-256 of the sorted checksums for changed implementation files is `7fe8a803abe7eb86bd4dc55531fcd0ed56b41e8ee1d42af0481921e0225a2e65`.

| Check | Evidence for the delivered revision | Status |
| --- | --- | --- |
| Browser and API suites | `pnpm test:integration` passed with 21 backend migration and integration tests, 104 cross-module API tests, and 66 Chromium E2E tests. `API-01`–`API-02` passed in the MCP read suite, `API-03`–`API-08` in the MCP action suite, and `E2E-01`–`E2E-04` in the MCP character edit feature. | Passed |
| Production screen comparison | Chromium compared the production MCP HTML and the **Character edit** gallery with the same HP, MP, and INS edits at 668×307 and 304×280 on light and dark hosts. Panel bounds, transparent canvas, rows, icons, and action order matched with no overflow. A one-pixel difference in PNG bounds came from the Histoire iframe's rounding. Pending, applying, applied, dismissed, retry, stale, expired, uncertain expiry, host rejection, revoked key, unsupported host, incomplete and mismatched input, clarification, and automatic approval were also captured. [Prototype](ux.md) · [Local comparison and capture index](/home/tomasz-szarek/.codex/visualizations/2026/12/09/01a25c81-a7fc-7a50-98a3-b0537320d9e1/mcp-character-edit/comparison.json) | Passed |
| Authenticated Codex Desktop smoke | The bundled Codex app-server `0.174.0-alpha.17` in legacy tool-only mode received the matching typed and text preview for Vela Cinder's HP change from 32 to 31. Prepare left revision 3 intact. Apply and replay returned the same revision 4 receipt. | Tool-only passed. The graphical smoke is pending in Desktop build `26.1201.41126`. |
| Database and rollout | On PostgreSQL 17.12 and pgvector 0.8.7, the migration owner reapplied the migrator and all 18 existing journal rows and hashes matched. The candidate kept the original key, approval preference, Rowan Ash sheet, and live proposal row. The restricted backend role discovered and read the view, applied the tools-only proposal, then prepared and applied a new typed diff. A second key was denied with the sheet and receipt unchanged. Replay returned the original receipt. The tools-only revision applied and replayed a live candidate proposal with the original key and ID. Rowan ended at HP 16, revision 10. [Database preparation](tech.md#database-verification-preparation) | Passed |
| Dev entry point | `pnpm --filter @rpg-engine/backend dev` built OpenAPI and the widget, started on loopback with the restricted runtime role, and served the authenticated iframe. The HTML SHA-256 matched the screen comparison at `cfe794965060c4b1a1737c7c2cddac63f326add0586d58c09a8464be15d861d5`. | Passed |

### Wave 1 verification

- `API-03`–`API-08` passed with `pnpm --filter @rpg-engine/tests test:api --run src/api/mcp-actions.integration.test.ts src/api/agent-edits.integration.test.ts`. All 10 tests passed across the two files, including the in-game edit response and rollback when the receipt write fails. The changed sources passed `vp check`.
- The tools-only revision `6c80d7d` applied all 18 migrations to disposable PostgreSQL 17.12 with pgvector 0.8.7. The migration owner applied the existing grants. The restricted backend role authenticated a GM key, retained manual approval at preference revision 2, and prepared an edit to Rowan Ash. A second key was denied and left the sheet and receipt unchanged. Apply set HP to 18 at revision 1. Replay returned the same receipt and revision.
- The bundled Codex app-server `0.174.0-alpha.17` passed authenticated text-only discovery and review on the tools-only revision. Preview left Vela Cinder at HP 35 and revision 0. Apply committed HP 34 at revision 1. Replay returned that receipt and revision.

### Integrated verification

- `pnpm install --frozen-lockfile`, `pnpm check`, and `pnpm knip` passed with the pinned pnpm `12.21.0`. OpenAPI lint reported zero warnings. All 367 unit and prototype tests passed with `pnpm test`.
- The backend and frontend production builds passed. The frontend build reported a size warning for its main entry chunk. All 40 frontend browser component and prototype tests passed with `pnpm --filter @rpg-engine/frontend test:browser --run`.
- The first integrated browser run exposed fixture assertions that included the die label and compared serialized receipt member order. The fixtures now read the visible die value and compare receipt values. The repeat full suite passed.
- The screen comparison exposed an iframe resize issue. The bridge now enables SDK auto-resizing explicitly, and `E2E-01` checks that the host frame fits the review. The verified build uses the same artifact hash for the dev and screen checks above.

### Codex Desktop manual check

Desktop build `26.1201.41126` is installed. This session cannot control its native conversation UI. The inline approve, dismiss, and lost-reply checks still require an operator in Desktop. Connect the isolated candidate as a streamable HTTP MCP server with a disposable GM key. For lost-reply recovery, use a loopback proxy that drops one successful apply response after the backend commits. Compare the subsequent retry's proposal ID and receipt with the first persisted write. This check remains open alongside the full-release checks below. [Codex MCP configuration](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)

Gallery checks documented in the UX are reference evidence. The production route, screen comparison, authenticated Desktop UI and candidate rollout have separate checks above.

## Full-release acceptance and outstanding verification

The historical results above apply to character edit. Each wave records its results below. Run the API and browser journeys in `packages/tests` against the production MCP endpoint and packaged HTML.

| API integration | Expected result and persisted effects |
| --- | --- |
| API-09 · Character card and Party character cards | Resolve active GM- and player-controlled members by ID or unique exact name and preserve party order. Cover missing, ambiguous, inactive, empty and foreign-game inputs. No unauthorized values or writes. |
| API-10 · Recent rolls | Seed public, own-private, other-private and opposed records. Assert visible order, faces, modifiers, totals, winner and markers, including empty history. Reads leave the log unchanged. |
| API-11 · Session notes | Search literal and semantic matches, no matches, indexing and unavailable cases. Assert bounded source-labeled excerpts and coverage status. No foreign notebook text or writes. |
| API-12 · Roll approval | Preparation records no throw. Approve a manual public and private setup and compare stored audience and dice with the displayed record. Replay each original ID after a lost reply and verify one throw and receipt per proposal. Reject expired, revoked or foreign approvals without writing. |
| API-13 · Party cards + edit | Resolve both block orders. Reject invalid references, wrong game/key, inactive target, stale revision, expired proposal or ineligible review. Prepare changes no sheet. Approve once and reread the affected card at the committed revision or later. |
| API-14 · Shared discovery | Exercise both protocol versions, both URIs, per-tool visibility, authenticated resource reads, stable credential-free HTML, unknown URI and missing/revoked key. Existing text-only results remain usable. |

~~~gherkin
Scenario: E2E-05 — Character card and Party character cards
  Given a game with active GM and player characters and an inactive character
  When the GM asks for one active character and then the party
  Then each result shows the shared read-only card with HP, MP, dice, points, defenses, classes and weapons
  And only active members appear in party order with equal row heights and narrow stacking
  And an unavailable character and an empty party show their empty states

Scenario: E2E-06 — Recent rolls
  Given a visible opposed result and rolls with different audiences
  When the GM opens history and inspects a result
  Then the recorded dice, totals, winner and private markers match the visible log in order
  And there is no reroll or remove action and an empty history has an empty state

Scenario: E2E-07 — Session notes
  Given a GM with searchable notebook entries
  When the GM searches for a recorded detail
  Then the iframe shows the matching titles, excerpts and sources
  And a search with no matches shows an empty result
  And the view reports incomplete coverage when semantic indexing is in progress or unavailable

Scenario: E2E-08 — Roll approval
  Given a prepared manual roll
  When the GM inspects the actor, weapon, dice, modifier and audience and chooses Dismiss
  Then the review closes without recording a roll
  When the GM approves a fresh proposal and retries after a lost reply
  Then the displayed result matches the stored throw ID and the proposal has recorded exactly one throw

Scenario: E2E-09 — Party cards + edit
  Given the same party and multi-field edit displayed in either block order
  When the GM dismisses the proposal
  Then all card values remain unchanged
  When the GM approves a fresh proposal and receives its matching receipt
  Then the affected card refreshes in place and the party and block order remain unchanged
  And a failed refresh can be retried without another write
~~~

Compare **every variant** with the corresponding Histoire example using equivalent data on light and dark hosts at wide and narrow widths. Record dimensions, captures and differences. Verify transparent gaps, readable controls, button order, empty and recovery states, and host resizing. Start the app using `pnpm dev`, connect Codex Desktop to its MCP endpoint and exercise all seven views in chat. Record host version, tool, visible result and persisted effects for approve, dismiss and lost-reply replay. Preserve text-only fallback. Record Desktop results separately from gallery results. Keep the task open while any required check is pending or failing.


### Wave 3 · Production read views

- API-09, API-10, API-11 and API-14 passed in the MCP read integration suite. The suite exercised both protocol versions and resource URIs, current GM visibility, active-party order, empty and ambiguous character results, private roll suppression, and literal and semantic note coverage. The legacy text payloads remain on the existing tools.
- E2E-05, E2E-06 and E2E-07 passed in Chromium against the authenticated production MCP adapter and packaged Game Table HTML. Tested the shared read-only character and party cards, their empty states, stacked cards at narrow width, the visible opposed throw and winner, and an expanded note and missing-match coverage.
- Compared Character card, Party character cards, Recent rolls and Session notes from the live `pnpm dev` endpoint with the corresponding Histoire examples. Both sides fit at 668 and 304 px on light and dark host backgrounds, with transparent iframe gaps and no uncaught browser errors. The live game and gallery use different seeded titles and record counts. The production note view also displays the match count and coverage. [Captures and sizing metrics](/home/tomasz-szarek/.codex/visualizations/2026/12/09/01a25c81-a7fc-7a50-98a3-b0537320d9e1/mcp-read-views/metrics.json)
- Wave 4 covers roll approval. Wave 5 covers composition. See Wave 6 for release status.

### Wave 4 · Roll approval

- API-12 and discovery passed in the MCP action and read integration suites (17 tests). Public and private proposals left the log unchanged until approval. Concurrent apply and replay returned the original throw. Expired, revoked and foreign proposals left the log unchanged.
- E2E-08 passed against the packaged iframe and authenticated MCP endpoint in Chromium. Dismissing Mira’s INS check recorded nothing. Approval followed by a lost reply and retry returned the same receipt and displayed the only stored throw ID.
- Compared the pending and confirmed production panels against the gallery at 668 and 304 px on both host themes. All 16 captures fit their frames. The review heights matched at both widths. The live test rolled Nera’s Roadwarden Rapier. The gallery used Rowan’s Longsword and a fixed outcome. [Comparison metrics and capture names](/home/tomasz-szarek/.codex/visualizations/2026/12/09/01a25c81-a7fc-7a50-98a3-b0537320d9e1/mcp-roll-review/metrics.json)
- Backend build, frontend and test type checks, `pnpm check` and `pnpm knip` passed. See Waves 5 and 6 for composition and release verification.

### Wave 5 · Party cards + edit

- API-13 passed for both block orders. The server rejected duplicate references, wrong keys and games, inactive targets, stale revisions, expired proposals, automatic proposals and previously applied proposals. The MCP read and action suites passed all 18 tests.
- E2E-09 passed against the packaged iframe. Dismissal kept Mira at HP 18. Approval committed HP 12 and INS d12 once. A failed card refresh preserved the receipt. Retrying fetched the affected card through `get_table` for the same game and preserved party order. The four standalone edit journeys also passed after extracting their shared review component.
- The production and gallery views placed the review on the requested side of the cards at 668 and 304 px on both host themes. All 16 captures fit their frames with transparent gaps. The live game and gallery contain different rosters. [Comparison metrics and capture names](/home/tomasz-szarek/.codex/visualizations/2026/12/09/01a25c81-a7fc-7a50-98a3-b0537320d9e1/mcp-composed-edit/metrics.json)
- The payload test covers the 50-card limit with an additional review block. Backend build, frontend and test type checks, `pnpm knip` and `pnpm check` passed. Full-suite and graphical Desktop evidence belongs to Wave 6.

### Wave 6 · Integrated release verification

- Tested the working tree based on `6c80d7d`. The [implementation file manifest](/home/tomasz-szarek/.codex/visualizations/2026/12/09/01a25c81-a7fc-7a50-98a3-b0537320d9e1/mcp-wave6/implementation.sha256) identifies the changed files, including deletions.
- [Full `pnpm verify` run](/home/tomasz-szarek/.codex/visualizations/2026/12/09/01a25c81-a7fc-7a50-98a3-b0537320d9e1/mcp-wave6/verify.log) passed. The run covered 368 unit and prototype tests, 40 frontend browser component tests, 21 backend migration and integration tests, 106 API tests, and 71 Chromium E2E tests. All 14 API acceptance cases and all nine browser journeys passed. Both builds, schema checks, type checks, and `pnpm knip` passed. The frontend build reported its existing main chunk size warning.
- Started the integrated app with `pnpm dev` using a fresh seeded PostgreSQL database and a restricted runtime login. The migration owner reapplied the migrator. All 18 migration hashes and timestamps, the GM key, approval preference, character and pending proposal matched the tools-only baseline. The candidate applied the baseline proposal. The tools-only server applied the candidate proposal after rollback. Both servers rejected a second key and replayed the original receipt without changing the character twice. Rowan finished at HP 16, revision 4.
- The bundled Codex app-server `0.174.0-alpha.17` connected to the integrated endpoint from a fresh client. It discovered `present_table` and called the tools for all seven views. The combined result contained three cards and one review. Vela’s edit preview left HP 35 at revision 0. Approval set HP to 34 at revision 1. Replay returned the same receipt. All calls retained their text fallback.
- Compared all seven packaged views with Histoire at 304 and 668 px on light and dark hosts. All 87 captures fit their frames. The composed view preserved block order in both layouts. The standalone edit comparison also covered dismissal, pending approval, retries and expired or invalid proposals. [Character edit](/home/tomasz-szarek/.codex/visualizations/2026/12/09/01a25c81-a7fc-7a50-98a3-b0537320d9e1/mcp-wave6/mcp-character-edit/comparison.json) · [Four read views](/home/tomasz-szarek/.codex/visualizations/2026/12/09/01a25c81-a7fc-7a50-98a3-b0537320d9e1/mcp-wave6/mcp-read-views/metrics.json) · [Roll approval](/home/tomasz-szarek/.codex/visualizations/2026/12/09/01a25c81-a7fc-7a50-98a3-b0537320d9e1/mcp-wave6/mcp-roll-review/metrics.json) · [Party cards + edit](/home/tomasz-szarek/.codex/visualizations/2026/12/09/01a25c81-a7fc-7a50-98a3-b0537320d9e1/mcp-wave6/mcp-composed-edit/metrics.json)
- **Open — Codex Desktop graphical verification.** The active chat received character, party, roll-history and notes blocks. Its cached catalog lacked `present_table`. The desktop control interface exposed no native conversation window or open MCP Apps panel. Inline rendering, approval, dismissal and lost-reply recovery in the Desktop conversation remain unverified. Keep the task open.
