# Game Table MCP Apps views and approvals

**Created:** 2026-12-08

A GM asks Codex Desktop to set Mira’s HP to 12. The agent calls the existing `prepare_character_edit` tool. Its MCP Apps resource renders the fields in the proposal, such as **Current HP · 18 → 12**. The server ships one versioned view with the tool. Each result supplies the data that determines its rows and available actions. The [user story](story.md) starts with manual approval. The [RPG web app](../agent-first-web-app/summary.md) has its own task.

## Architecture

The iframe renders an ordered list of blocks. For **Party cards + edit**, the server resolves the party and proposal references under the requesting GM’s key. The [gallery](ux.md) supplies fixtures locally.

The character widget uses the frontend’s Vue and Nuxt UI build. The host delivers character data to the iframe, where Vue passes each record to the same read-only party card used at the table. The HTML resource bundles the components and styles once, so a second character or a confirmed HP change can render from a new tool result. [Character widget](../../../packages/frontend/src/modules/mcp-app/ReadOnlyCharacterCard.vue) · [Bundled iframe](../../../packages/frontend/prototypes/mcp-apps/widget-document.ts)

### Character card

```mermaid
flowchart TD
    A["read_character · ID or exact name"] --> B["Resolve active member in selected game"]
    B -->|Match| C["Show read-only table card"]
    B -->|No unique match| D["Show unavailable character"]
```

### Party character cards

```mermaid
flowchart TD
    A["get_table"] --> B["Read active party in table order"]
    B -->|Members found| C["Show one read-only card per member"]
    B -->|Empty party| D["Show empty party state"]
```

### Character edit

```mermaid
sequenceDiagram
    actor GM
    participant H as Codex Desktop
    participant S as Game Table MCP
    participant V as CharacterEditReview
    GM->>H: Set Mira’s current HP to 12
    H->>S: Call prepare_character_edit with game, character and changes
    S-->>H: Prepared proposal, expiry, approval mode and diff
    H->>S: Read versioned UI resource if needed
    S-->>H: Bundled HTML
    V->>H: Initialize view bridge
    H-->>V: Deliver tool input and result
    V-->>GM: Show Mira’s current and proposed HP
    alt GM approves in manual mode
        GM->>V: Approve edit
        V->>H: Call apply_proposal with gameId and proposalId
        H->>S: Authenticated tool call
        S-->>H: Committed receipt or error
        H-->>V: Forward result
        V-->>GM: Show outcome
    else GM dismisses
        GM->>V: Dismiss
        V-->>GM: Close local review
    end
```

### Party cards + edit

```mermaid
flowchart TD
    A["present_table · party and edit references"] --> B["Validate game, key and proposal"]
    B -->|Eligible| C["Render blocks in requested order"]
    B -->|Invalid| D["Reject request"]
    C -->|Approve| E["apply_proposal"]
    C -->|Dismiss| F["Leave cards unchanged"]
    E -->|Matching receipt| G["Refresh party via get_table"]
    G -->|Success| H["Update affected card in place"]
    G -->|Read failed| I["Keep receipt and retry read"]
```

### Roll approval

```mermaid
flowchart TD
    A["prepare_throw"] --> B["Review actor, dice, modifier and audience"]
    B -->|Approve roll| C["apply_proposal"]
    B -->|Dismiss| D["Close without recording a roll"]
    C -->|Matching receipt| E["Show recorded throw"]
    C -->|Reply lost| F["Retry original proposal ID"]
    F --> C
```

### Recent rolls

```mermaid
flowchart TD
    A["read_throws"] --> B["Select public rolls and this GM’s private rolls"]
    B -->|Records found| C["Show result cards in returned order"]
    C --> D["Include dice, totals, opposed outcome and audience"]
    B -->|No visible rolls| E["Show empty history"]
```

### Session notes

```mermaid
flowchart TD
    A["search_notes"] --> B["Search the selected game's notebook"]
    B --> C["Report semantic indexing status"]
    C -->|Matches| D["Show titles, bounded excerpts and match sources"]
    C -->|No matches| E["Show empty results"]
```

The existing route authenticates the bearer key for each POST and enforces Origin, Host and rate limits. The host owns the credential and proxies widget calls. Package a self-contained HTML resource with the backend, including its local script, styles and MCP Apps bridge client. Render character strings as text. The resource bytes are identical across games and contain no proposal data. Use the host sandbox with empty external network and asset allowlists. [MCP controller](../../../packages/backend/src/modules/mcp/controller.ts) · [MCP Apps architecture](https://apps.extensions.modelcontextprotocol.io/api/documents/overview.html) · [OpenAI widget hosting](https://developers.openai.com/plugins/build/chatgpt-ui#widget-origins)

## Mapping tool results to the reviewed views

The seven gallery variants compose five block types. Character edit is the implemented baseline. The MCP server supplies authorized display data. Gallery messages and records are fixtures. [Block types](../../../packages/frontend/prototypes/mcp-apps/types.ts) · [Gallery session](../../../packages/frontend/prototypes/mcp-apps/preview-session.ts)

| Block | Source and rendering decision |
| --- | --- |
| Character card | Resolve an active member in the selected game. Project current dice, resources and maxima, defenses, classes and weapons into the table card. Set roll permission to false in the view. Repeat this block in party order for multi-character requests. An empty party and an unavailable individual have distinct empty states. |
| Character edit | Derive one typed row per requested leaf using the original snapshot. Map base dice to the shared die icon using numeric sides and retain the visible die label. Send one proposal ID for all rows targeting the same character. After a successful receipt, refresh its authorized projection before updating its card, including derived values. |
| Roll approval | Connect the existing `prepare_throw` manual proposal to the shared iframe renderer. Project the actor, roll kind or weapon, resolved dice, modifiers and audience from the prepared setup. Validate proposal identity before enabling approval. Route the click through `apply_proposal`. Render the returned throw with the table result component. A retry uses the original proposal ID and must yield the same recorded throw. [Roll preparation](../../../packages/backend/src/application/agent-rolls.ts) · [Action result](../../../packages/backend/src/application/game-action.ts) |
| Recent rolls | Project the GM-visible `read_throws` results into the read-only table result card. Preserve recorded faces, modifiers, opposed sides, winner, ordering and private markers. Omit reroll and remove actions. |
| Session notes | Render bounded excerpts, match source and indexing state from authorized `search_notes` results. A full note requires a separate authorized read. |

Bundle the shared Vue components, Nuxt UI styles and game tokens into the resource. Match the iframe and document color schemes so transparent gaps composite over the host. The host supplies structured game data after initialization. For production verification, compare the rendered card and roll views with the table at wide and narrow widths, then exercise the real host bridge with manual approval, dismissal and replay. The gallery has verified the visual behavior and simulated those interactions. Authenticated Codex Desktop verification remains outstanding.

## Existing character-edit discovery and review contract

| Entry point | Decision |
| --- | --- |
| `tools/list` | Extend the MCP tool descriptor and its explicit projection to publish `_meta.ui.resourceUri: "ui://rpg-engine/character-edit/v1"` on `prepare_character_edit`. Publish model visibility for preparation and unrelated tools, including approval settings. Give `apply_proposal` both model and app visibility so the host can bridge the button. |
| `resources/list` and `resources/read` | Advertise the resources capability and list the versioned resource. Read the exact URI and return one text resource with its URI, MIME type `text/html;profile=mcp-app` and bundled HTML. Return an MCP resource-not-found error for unknown URIs. The server can load the bundle once at startup. |
| `tools/call prepare_character_edit` | Preserve `{proposalId, expiresAt, approval, preview}` and the clarification result `{reason}`. Add `preview.before` with the same nested paths as `preview.changes`, projected from the authorized character sheet read that produced `expectedRevision`. For example, render `before.resources.hp = 18` beside `changes.resources.hp = 12`. Attach the previous values through the MCP adapter. Keep stored action and in-game agent responses compatible. |
| `tools/call apply_proposal` | A manual click sends the original tool input’s `gameId` and the result’s `proposalId`. The server retrieves the stored action and validates it. Display success only on a matching `edit_character` receipt containing `characterId` and committed `revision`. The receipt confirms the edit at that revision. It contains no current character sheet. |

The prepare implementation already reads the character record, normalizes requested fields and captures the revision. Build the diff from that single read and the normalized action. Include only requested leaves across name, theme, level, base dice and resources. Preserve zero and null, including a cleared theme. Present an unsupported or incomplete payload as a text preview for review in chat. Preserve both the tool’s text content and its structured result for tool-only clients. [Tool preparation](../../../packages/backend/src/application/agent-edits.ts) · [MCP action adapter](../../../packages/backend/src/application/mcp-actions.ts) · [Receipt construction](../../../packages/backend/src/application/game-action.ts)

Each POST creates its own SDK server. Publish stable, optional UI metadata for stateless discovery, including when a legacy client’s capabilities are unavailable on a later request. A host supporting the `io.modelcontextprotocol/ui` extension and resource MIME type can render the view. Other clients can complete the same review in conversation. The view registers input and result listeners before connecting the bridge and enables manual approval only after receiving matching, complete input and an actionable result from the host with tool-call support. [Tool descriptor](../../../packages/backend/src/modules/mcp/types.ts) · [MCP Apps specification](https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/2026-01-26/apps.mdx)

## Approval and recovery rules


- **Manual review.** Disable duplicate clicks while apply is pending. Dismissal closes the local review and lets the proposal expire. A clarification, a tool error or an incomplete input offers no Apply action.
- **Automatic approval.** Preserve the agent’s existing same-turn `apply_proposal` with `approval: "automatic"` for an eligible, clear request. The preparation widget displays the preview without initiating another apply. The host reports the outcome from the separate apply call. If the server returns `manual_review_required`, the agent asks for explicit approval of the preview in chat.
- **Recovery.** On an uncertain apply response, retry the same proposal while it is valid. For a stale revision, prepare and review a fresh diff. After expiry, read the current character before proposing another edit if the previous write was uncertain. An unavailable game, target or credential ends the review. Show the server’s public error or host transport failure. [Proposal service](../../../packages/backend/src/modules/mcp/proposals.ts) · [Public tool errors](../../../packages/backend/src/modules/mcp/errors.ts)

## Data model and rollout

```mermaid
erDiagram
    accounts ||--o{ mcp_api_keys : owns
    mcp_api_keys ||--o{ mcp_action_proposals : prepares
    games ||--o{ mcp_action_proposals : scopes
```

The UI reuses the existing tables. The proposal’s primary key is its UUID. Required foreign keys to the key and game cascade on parent deletion. The proposal service checks the active key, current GM role, matching key and game, and ten-minute expiry under locks. The character writer checks target eligibility and expected revision. A single transaction commits the edit and receipt together. A valid replay returns the same receipt. Automatic applies also use the stored approval preference revision for new writes. The expiry index supports existing cleanup. [Key migration](../../../packages/backend/drizzle/016_mcp_api_keys.sql) · [Proposal migration](../../../packages/backend/drizzle/017_mcp_action_proposals.sql) · [Approval revision migration](../../../packages/backend/drizzle/018_approval_preferences.sql) · [Proposal service](../../../packages/backend/src/modules/mcp/proposals.ts)

Run `pnpm --filter @rpg-engine/backend build` and ship `packages/backend/dist/mcp-character-edit.html` with the backend release. The backend loads the document on startup. The backend's `dev` command and `pnpm test:integration` build it before serving it. On incompatible view changes publish a new URI. A rollback to a tools-only server permits chat review of live proposals using their original keys and IDs. This release requires no migration, backfill, grant or seed changes.

## Database verification preparation

Run `pnpm test:integration` for a disposable PostgreSQL instance, or set `TEST_DATABASE_URL` to an existing disposable test database. For rollout verification, use a separate disposable PostgreSQL database with `vector` enabled. Run the following from the tools-only checkout with the migration owner and a restricted login named `rpg_runtime`. [Integration setup](../../../README.md#testing) · [Database roles](../../../README.md#database-roles)

```sh
MIGRATION_DATABASE_URL="$ROLLOUT_OWNER_URL" pnpm --filter @rpg-engine/backend migrate
psql "$ROLLOUT_OWNER_URL" -v app_schema=public -v app_role=rpg_runtime -f packages/backend/scripts/runtime-grants.sql
DATABASE_URL="$ROLLOUT_OWNER_URL" pnpm seed:demo
DATABASE_URL="$ROLLOUT_RUNTIME_URL" pnpm --filter @rpg-engine/backend dev
```

Sign in to the disposable game and issue a GM key. Set the account's MCP approval preference through its existing tool. Prepare a proposal against an active character immediately before rollout and save its ID, expected revision and expiry. Start the candidate on the same database with the restricted runtime URL. Compare the migration journal and retained records before applying the live proposal. Prepare an additional proposal on the candidate and verify the tools-only server can apply and replay it using its original key and ID.

## HTTP and verification

All operations use the existing bearer-authenticated `POST /api/mcp`. The JSON-RPC envelopes and HTTP errors use the canonical schema. On the 2026-07-28 transport, `Mcp-Method` mirrors the RPC method and `Mcp-Name` mirrors the resource URI on a read or the tool name on a call. The HTTP documentation must cover the resource-read header when implementing the feature. Retain the 2025-11-25 compatibility path. [Task OpenAPI 3.1 contract](openapi.yaml) · [Canonical OpenAPI](../../../packages/api-schema/openapi.yaml)

- Extend discovery and transport coverage for both protocol versions, descriptor visibility, resource MIME and contents, unknown URI, invalid routing headers, missing or revoked keys, and text-only review. Assert that reading the resource returns the same bytes across accounts. [MCP transport tests](../../../packages/tests/src/api/mcp-read.integration.test.ts) · [MCP fixture](../../../packages/tests/src/api/mcp-fixture.ts)
- Exercise single and multi-field previews, typed values, manual and automatic apply, stale revisions and replay against persisted state. Verify clarification and access failures expose no actionable proposal. [MCP action integration tests](../../../packages/tests/src/api/mcp-actions.integration.test.ts)
- Test the view with a simulated host bridge, including late input, duplicate result delivery, dismissal, host rejection and a lost apply reply. Run a real Codex Desktop smoke test with a GM key. Record host version, manual review, persisted character revision and text-only fallback in handover.

## Full-release MCP contract

Keep the existing edit URI and add `ui://rpg-engine/game-table/v1` to discovery and authenticated resource reads on the same endpoint. Bundle the shared production renderer as self-contained HTML. Publish the new URI on the tools below except `prepare_character_edit`, which retains its existing URI. Preserve existing text, structured results and legacy transport. Add an optional ordered block list to the structured result, retaining the existing result wrapper for lists. Use the [prototype block types](../../../packages/frontend/prototypes/mcp-apps/types.ts) as the display contract. HTML contains no account or game data. Send authorized values only through tool results.

| Gallery variant | Tool and display contract |
| --- | --- |
| Character card | For a stats lookup through `read_character`, resolve the scoped ID or unique exact name against the active party and project the shared table card, including classes and weapons. Return an empty state for an unavailable match without revealing other characters. |
| Party character cards | `get_table` projects one card per active member in table order, including GM-controlled characters. Preserve the empty party state. |
| Character edit | Keep `prepare_character_edit` and the existing URI, input matching, diff and receipt contract above. |
| Party cards + edit | Add model-visible `present_table(gameId, blocks)`. Accept exactly one `{type: "party"}` and one `{type: "character-edit", proposalId}` in either order. Resolve both under the current GM key and game. Load the stored normalized action and verify the target, expected revision, expiry and manual eligibility before exposing controls. Derive Before values only at the expected revision. Reject invalid or repeated descriptors and foreign proposals without disclosing their contents. |
| Roll approval | `prepare_throw` supplies the stored actor, weapon if present, labeled dice, modifier and audience. The manual button submits the original game and proposal IDs via `apply_proposal`. Bind the resulting recorded throw to the matching receipt. If a separate lookup is needed, resolve the receipt's throw ID under GM visibility. Never select the latest roll as a substitute. |
| Recent rolls | `read_throws` projects the existing ordered, audience-filtered results, including recorded faces, totals and opposed outcomes. Omit timestamps, reroll and remove controls. |
| Session notes | `search_notes` projects query, titled bounded excerpts, literal or semantic source and indexing status. Report the match count separately from indexing status. No full-entry fetch or cross-game search. |

In a composed result, a matching committed receipt triggers one scoped refresh through app-visible `get_table` for the originating game. Replace the affected card with authoritative data at the committed revision or later, preserving block and party order. If refresh fails, retain the receipt and offer a read retry. Never resubmit the write to refresh a card. Dismiss locally. Retrying an uncertain apply reuses its proposal ID. Keep automatic approval agent-driven. Use host tool calls for writes and the scoped refresh. A button click does not require a chat message.

Reuse the shared table and gallery components with the production host bridge, including resize notifications, transparent gaps, theme inheritance and narrow stacking. Package both URIs for dev and build. Scope authorization at each tool call. Reuse existing domain reads, proposals, grants and receipt transactions. No schema or seed change is planned.
