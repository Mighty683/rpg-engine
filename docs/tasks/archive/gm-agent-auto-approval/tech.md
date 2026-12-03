# GM agent auto-approval technical design

[User story](story.md) · [UX](ux.md) · [OpenAPI 3.1](openapi.yaml)

## Production boundary

| Entry point | Production connection |
| --- | --- |
| `/account/settings` | Add one switch in **Agent** and one in **Game Table MCP** beside the keys in [AccountSettingsView](../../../../packages/frontend/src/modules/auth/AccountSettingsView.vue). The [controller](../../../../packages/frontend/src/modules/auth/AccountSettingsController.vue) loads both preferences and saves each switch independently through the injected browser API client. Reuse the existing section, loading, retry, and toast patterns. |
| `/api/account/agent-settings` and `/api/account/agent-settings/{surface}` | Add a controller and preference store inside the auth module, which owns `accounts`. Reuse the session guard, Origin and CSRF checks, and authenticated mutation limiter. Derive account identity from the session. |
| In-game Agent | [AgentTable](../../../../packages/frontend/src/modules/agent/AgentTable.vue) supplies the approval switch to the [GameTable](../../../../packages/frontend/src/modules/game-table/GameTable.vue) drawer header. It uses the same account preference read and write as the Agent switch in Account Settings. [AgentPanel](../../../../packages/frontend/src/modules/agent/AgentPanel.vue) renders the transcript and composer. The [Agent controller](../../../../packages/backend/src/modules/agent/controller.ts) and [Agent runtime](../../../../packages/backend/src/application/agent-turn.ts) handle proposals, automatic execution, and history. |
| `/api/mcp` | Register `get_approval_mode` and `set_approval_mode` for the owning account's MCP preference through the existing [MCP controller](../../../../packages/backend/src/modules/mcp/controller.ts). Extend the existing [action tools](../../../../packages/backend/src/application/mcp-actions.ts) and [proposal service](../../../../packages/backend/src/modules/mcp/proposals.ts) with automatic application. Derive account identity from the active key and scope both tools to MCP. |

Compose browser and MCP workflows against the same auth-owned preference interface at [the composition root](../../../../packages/backend/src/app.ts). Account Settings is available to signed-in accounts before they GM a game. External mode commands also need only an active key and operate on its owning account without a `gameId`. Table reads and writes retain their current game scoping. Every action still requires current GM authority on its target game and uses existing Fabula Ultima validation, event visibility, and transactional writers. There are no prototype components to port. [Code conventions](../../../spec/code-conventions.md) · [Fabula Ultima rules](../../../spec/fabula-ultima/README.md)

## Account preferences

Store separate modes and revisions for `agent` and `mcp` on each account. Map `false` to `manual_review` and `true` to `auto_approval`. Keep repeated sets idempotent and advance only the revision for the changed mode. Account Settings and the Agent header use an account-keyed frontend query. Merge a successful write into only its corresponding mode and refresh from the server. Refresh on view open, focus, and the Agent's existing status polling cadence while open. Reconcile uncertain saves by reading again. Automatic execution always checks the server-side mode for its own surface.

Both browser switches for the Agent save through `PUT /api/account/agent-settings/agent`. Keep the preference writer out of the Agent turn handler and model tool registry. In external chat, advertise both mode tools and instruct the client to call the setter only after the account holder directly requests the change. Bind both tools to `mcp` in code and validate the requested mode and active credential on each call. The external client interprets the user's message and enforces any client-side tool permissions.

## Action execution

- **Automatic eligibility.** Bind each action to the revision of its own mode when prepared. Take a shared lock on the account row before the game lock and verify that surface's mode and revision under that lock. An off/on cycle invalidates earlier automatic eligibility on that surface. Changes to the other mode leave it eligible. A successful disable waits for already-committing actions holding the lock to finish. A manual proposal remains manual after a mode change. Mode-read failures leave the action unapplied. Recheck target eligibility, revisions, and private-roll visibility using the shared writers, including the hidden NPC free-roll guard.
- **In-game Agent.** Keep the model on the existing read and prepare tools. Once it produces a single valid action, the application layer chooses whether to return the manual card or apply it. Extract the shared game-action applier from the MCP-specific composition and pass it to both entry points. For a successful automatic action, persist the Agent turn with its automatic marker in the same transaction as the mutation. Insert the turn before linking a roll through `throws.agent_turn_id`. Use the existing history owner for the insert and the game domain owners for mutations. Store a server-authored edit outcome in the turn reply and render a roll from the committed throw. Publish only after commit.
- **In-game retries.** The updated browser supplies an optional UUID `Idempotency-Key` per send and reuses it for retries of that send. Use it as the Agent turn ID, matching the same GM, game, and normalized message on replay. Return an existing committed automatic result before calling the provider again. A reused ID that belongs to a different request, or a manual turn whose transient preview is gone, returns a conflict. In a concurrent race, the turn insert and domain writes share the transaction, so a losing insert cannot commit a duplicate action. Refresh history after an uncertain response and preserve the same retry key. Existing callers without a key keep the manual proposal response.
- **MCP.** Existing prepare tools still return the preview and `proposalId`, plus the `approval` value of `manual` or `automatic`. The client may follow an automatic preview with `apply_proposal` in the same turn using `approval: "automatic"`. Omitting `approval` keeps the existing manual call behavior after explicit user approval. On automatic apply, check the proposal's stored revision against the current MCP preference before a new mutation. Return existing receipts for authorized retries, including when the MCP mode changed after commit. Keep active key and GM checks before returning receipts. When the client attempted an automatic apply and the revision no longer qualifies, return `manual_review_required`. Ask for explicit approval of the preview if it remains usable, or prepare a fresh proposal if the game state changed.

Keep lock order consistent. MCP automatic attempts take the active key lock, the shared account preference lock, the game lock, then the proposal lock. Browser automatic turns take the preference lock before the game lock and validate the session in the transaction before writing. Account preference writes take the account row lock without locking games. The MCP setter locks the active key first. Verify current credentials, GM access, and any applicable proposal scope and expiry before returning an action result. An already committed result can be replayed after disable without executing again.

## Database changes

```mermaid
erDiagram
    ACCOUNT ||--o{ MCP_API_KEY : owns
    MCP_API_KEY ||--o{ MCP_ACTION_PROPOSAL : prepares
    ACCOUNT ||--o{ AGENT_TURN : submits
    ACCOUNT {
        uuid id PK
        boolean agent_auto_approval
        bigint agent_approval_revision
        boolean mcp_auto_approval
        bigint mcp_approval_revision
    }
    MCP_ACTION_PROPOSAL {
        uuid id PK
        bigint auto_approval_revision
    }
    AGENT_TURN {
        uuid id PK
        boolean auto_applied
    }
```

| Table | Schema and grants |
| --- | --- |
| `accounts` | Add `agent_auto_approval` and `mcp_auto_approval` as `boolean NOT NULL DEFAULT false`. Add `agent_approval_revision` and `mcp_approval_revision` as `bigint NOT NULL DEFAULT 0` with a separate nonnegative check on each. Grant runtime `UPDATE` on these four columns alongside existing `SELECT, INSERT`. Keep the auth module as the write owner and use the existing account primary key. |
| `mcp_action_proposals` | Add nullable `auto_approval_revision bigint` with a nonnegative check. Set it to the account's MCP revision at preparation when eligible. `NULL` identifies manual proposals, including all pre-migration rows. Existing `SELECT, INSERT, DELETE` and column-specific update grants suffice. |
| `agent_turns` | Add `auto_applied boolean NOT NULL DEFAULT false`. Use the existing UUID primary key for idempotent turn IDs and existing game/GM scope for replay. Add the marker on insert using the existing grants. Preserve the existing throw link and history indexes. |

Add the next [Drizzle migration and journal entry](../../../../packages/backend/drizzle) and align the [schema](../../../../packages/backend/src/database/schema.ts). No new indexes or seed changes are needed. Defaults preserve existing accounts in manual review, preserve all saved turns, and keep pending MCP proposals eligible for explicit review only. Apply migrations and the [runtime grants](../../../../packages/backend/scripts/runtime-grants.sql) as the database owner against a local pgvector instance, then seed as the runtime role. Set `MIGRATION_DATABASE_URL` and `DATABASE_URL` to those respective roles.

```sh
pnpm --filter @rpg-engine/backend migrate
psql "$MIGRATION_DATABASE_URL" -v app_schema=public -v app_role=rpg_runtime -f packages/backend/scripts/runtime-grants.sql
pnpm seed:demo
```

`pnpm seed:demo --reset` drops and rebuilds the schema and deletes credentials and settings. Use it only with a disposable loopback database and an owner `DATABASE_URL`, then reapply grants. [Database roles and local setup](../../../../README.md#database-roles)

## API contract

The [task OpenAPI contract](openapi.yaml) covers browser preference reads and writes, Agent status and turn changes, and the MCP HTTP envelope. MCP tool arguments are advertised through `tools/list`. Keep the existing transport and credential boundary. Add `GET /api/account/agent-settings` returning `{agentApprovalMode, mcpApprovalMode}` and `PUT /api/account/agent-settings/{surface}` accepting a strict `{approvalMode}` body and returning that surface's confirmed mode. Only `agent` and `mcp` are valid path values. Both responses use `Cache-Control: no-store`. Register operation errors and return canonical shared error bodies. At implementation, update the [canonical API schema](../../../../packages/api-schema/openapi.yaml), generated declarations, and frontend error catalog, and check structural parity with the Ajv schemas. [Backend validation and error conventions](../../../spec/tech.md)

| MCP tool | Input and result |
| --- | --- |
| `get_approval_mode` | Accept an empty object and return `{approvalMode}` for MCP. Mark it read-only. |
| `set_approval_mode` | Accept and return `{approvalMode}` using `manual_review` or `auto_approval`. Advertise that it changes MCP mode for all keys and GM games on the account. |
| `prepare_throw`, `prepare_character_edit`, `prepare_npc_edit` | Keep their existing inputs and clarification results. Add `approval` to actionable preview results. |
| `apply_proposal` | Keep `gameId` and `proposalId`. Accept optional `approval: "automatic"`. Keep the committed result shape and report an automatic eligibility failure through `isError` with `manual_review_required`. |

## Review and verification

- Verify how OpenCode and other configured clients handle an automatic preview followed by `apply_proposal` in the same turn. The server can enforce its own approval mode, and client-side permission prompts still depend on the client.
- Use the existing [Agent runtime](../../../../packages/tests/src/api/agent-runtime.integration.test.ts), [Agent history](../../../../packages/tests/src/api/agent-history.integration.test.ts), [MCP action](../../../../packages/tests/src/api/mcp-actions.integration.test.ts), and [Account Settings](../../../../packages/tests/src/features/mcp-account-keys.feature) cases as regression anchors. The handover covers both mixed-mode combinations across two games, independent mode revisions, pending manual proposals, exactly-once retries, and private-roll audiences. Verify the migration on a populated database and exercise the restricted application role.
