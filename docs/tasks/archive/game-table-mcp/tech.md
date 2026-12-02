# Game Table MCP technical design

[UX](ux.md) · [OpenAPI 3.1](openapi.yaml) · [Handover](handover.md)

## Production boundary

| Entry point | Production connection |
| --- | --- |
| `/account/settings` | Add a signed-in route to the [Vue router](../../../../packages/frontend/src/main.ts) and an item to the [Account menu](../../../../packages/frontend/src/App.vue). Load key metadata through the [API services](../../../../packages/frontend/src/shared/api-services.ts) using the cookie-session client. Use the existing [ScreenSection](../../../../packages/frontend/src/shared/design-system/base/ScreenSection.vue), [ContentState](../../../../packages/frontend/src/shared/design-system/base/ContentState.vue), and [ConfirmDialog](../../../../packages/frontend/src/shared/design-system/base/ConfirmDialog.vue). There is no task-specific prototype to port. |
| `/api/account/mcp-keys` | The account-key module owns persistence and the key lifecycle. The controller derives the account from the existing session guard. Creation and revocation also require the normal write Origin check, CSRF token, and authenticated mutation limiter. |
| `/api/mcp` | Mount an exact-path, bearer-only Express adapter in [createApplication](../../../../packages/backend/src/app.ts) before `/api` cookie-session CSRF middleware. Keep request identity, the 96 KiB JSON limit, and the shared error boundary. Keep this path on the existing deployment and development `/api` proxy. |
| Game table actions | Compose shared table reads and proposal factories from [agent-turn](../../../../packages/backend/src/application/agent-turn.ts), [agent-reads](../../../../packages/backend/src/application/agent-reads.ts), [agent-rolls](../../../../packages/backend/src/application/agent-rolls.ts), and [agent-edits](../../../../packages/backend/src/application/agent-edits.ts). Use the same character, NPC, roll, and note services and their game rules. |

Narrow the domain `GameActor` to the account identity where the existing services only need `accountId`. Keep session identity on browser `Actor` and agent reauthorization where it is used. MCP request context carries `accountId` and `keyId` from the verified credential. Never construct a browser session from an MCP key. [Game actor](../../../../packages/backend/src/modules/games/types.ts) · [Session actor](../../../../packages/backend/src/modules/auth/types.ts)

The MCP adapter calls application operations directly. Its availability is independent of `AGENT_ENABLED` and the chat provider. Note search uses the existing lexical fallback when embeddings are unavailable. MCP calls do not create browser chat turns or use browser chat history. Any clarification needed by a tool comes back as a tool result. Pass relevant intent explicitly, including the weapon selection and private/public choice where the browser agent currently derives context from the message or review card. [Note retrieval](../../../../packages/backend/src/modules/game-notes/retrieval.ts) · [Roll review](../../../../packages/frontend/src/modules/agent/AgentTable.vue) · [Edit review](../../../../packages/frontend/src/modules/agent/useAgentEdit.ts)

## Data and flows

### Access and tool scope

```mermaid
flowchart LR
    Settings["Account Settings"] -->|Session cookie and CSRF on writes| Keys["Key lifecycle API"]
    Keys --> Store["Account-owned key records"]
    Client["Claude Code or Codex"] -->|Authorization bearer key| MCP["MCP adapter"]
    MCP -->|Resolve active digest| Store
    MCP --> Games["Current game GM authorization"]
    Games -->|GM games only| Discovery["Game discovery"]
    Games -->|GM for requested game| Services["Shared table reads and game actions"]
    Games -->|Other games| Deny["Game unavailable"]
```

- **Issue and revoke.** Generate 32 random bytes, encode as unpadded base64url, and prefix with `rpg_mcp_`. Persist only the SHA-256 digest and metadata. Return the plaintext once after insertion commits. Browser responses use `Cache-Control: no-store`. The frontend keeps the secret in dialog-local state, outside Vue Query cache, and clears it on dismissal or navigation. List active keys by newest first. Show the key ID’s first eight characters and creation time, with the full ID available as needed. Revocation is idempotent and owner-scoped. Missing and foreign IDs share a 404 response. Browser sign-out affects the cookie session. Revocation affects the selected account credential.
- **Authenticate each request.** Accept the key only in `Authorization: Bearer`. Treat absent, invalid, and revoked keys uniformly as HTTP 401 and never log the secret, its digest, authorization headers, bodies, or tool arguments. Validate a supplied Origin against the configured application origin and allow origin-less CLI traffic. Validate the public Host using the trusted deployment boundary and require HTTPS in production. Rate limit unauthenticated traffic by address and authenticated MCP traffic by account using the existing PostgreSQL limiter pattern. Use separate buckets for browser mutations and MCP requests.
- **Derive eligibility at use time.** `list_games` queries current GM ownership directly with a bounded page and deterministic ordering by creation time and ID. `get_table` and every game-scoped call require an explicit `gameId`. Derive GM access with the existing game access service, recheck key validity and GM access before returning game data, and give Player and unknown game IDs the same unavailable result. The currently supported RPG system follows the existing game access service. Key creation and discovery also work when the account currently GMs zero games. [Game access](../../../../packages/backend/src/modules/games/service.ts)

| MCP tools | Behavior |
| --- | --- |
| `list_games`, `get_table` | `list_games` accepts an optional opaque cursor and returns `{games, nextCursor}` with up to 50 eligible game summaries. `get_table` accepts `gameId` and returns the agent's bounded table snapshot with IDs and display names for active characters and NPCs. |
| `read_character`, `read_npc`, `read_throws`, `search_notes`, `get_notes` | Reuse the agent's validated reads, target selection, output bounds, and visibility. Resolve records within the requested game and preserve the private-roll and note rules. |
| `prepare_throw`, `prepare_character_edit`, `prepare_npc_edit` | Reuse the agent proposal schemas with an added `gameId`. Require an explicit `private` boolean for MCP roll proposals. Return a preview and, for actionable proposals, a `proposalId` and `expiresAt`. Include the chosen roll visibility, or the target and proposed profile changes. Preparation leaves game state unchanged. |
| `apply_proposal` | Accept `gameId` and `proposalId`. Apply the exact reviewed proposal through the existing mutation service, or return the existing receipt. A stale revision yields a request to prepare again. |

Publish strict tool schemas through `tools/list` and reuse them for argument validation. Keep server-built metadata and results structured, and mark game text such as notes and NPC descriptions as data. Use JSON-RPC errors for protocol failures and `isError` tool results with stable codes for invalid arguments, inaccessible games or targets, stale revisions, and unusable proposals. Keep successful roll, character, and NPC changes on the existing live event paths. [Fabula Ultima rules](../../../spec/fabula-ultima/README.md)

### Apply a prepared action

```mermaid
sequenceDiagram
    participant Client as MCP client
    participant Tool as MCP application service
    participant DB as PostgreSQL
    participant Table as Game table events
    Client->>Tool: Prepare action for game
    Tool->>DB: Verify key and GM access, read the target, save proposal
    Tool-->>Client: Return preview and expiring proposal ID
    Client->>Tool: Apply proposal after review
    Tool->>DB: Begin and check key, game, and proposal under locks
    alt Valid unconsumed proposal
        Tool->>DB: Apply game mutation and save receipt in the same transaction
        DB-->>Tool: Commit
        Tool->>Table: Publish existing audience-scoped event
        Tool-->>Client: Return committed result
    else Matching proposal already applied
        Tool-->>Client: Return saved receipt
    else Revoked, inaccessible, expired, or stale
        Tool-->>Client: Return safe error and roll back any pending write
    end
```

Lock the active key first, then the game, then the proposal matching the key and game. A revoke takes a conflicting lock on its key row. An apply holding that row's shared lock can finish before revocation, and later applies using the revoked key fail. Require current GM access under the game lock, including on retries. Check expiry after acquiring the locks. For a new apply, check that the character is still eligible for the agent action and the target revisions still match. Use the existing roll resolver, including its source, revision, and audience checks. Use server-side NPC merge and validation equivalent to the review flow. Commit the receipt and domain write together so concurrent calls or a lost response cannot roll twice or repeat an edit. Preserve existing HTTP callers through wrappers around shared transaction-bound operations. Publish once, after commit, using the existing [transaction helper](../../../../packages/backend/src/database/transaction.ts).

## Database changes

```mermaid
erDiagram
    ACCOUNT ||--o{ MCP_API_KEY : owns
    ACCOUNT ||--o{ GAME : manages
    MCP_API_KEY ||--o{ MCP_ACTION_PROPOSAL : prepares
    GAME ||--o{ MCP_ACTION_PROPOSAL : receives
    MCP_API_KEY {
        uuid id PK
        uuid account_id FK
        bytea secret_digest UK
        timestamptz created_at
        timestamptz revoked_at
    }
    MCP_ACTION_PROPOSAL {
        uuid id PK
        uuid key_id FK
        uuid game_id FK
        jsonb action
        timestamptz expires_at
        timestamptz applied_at
        jsonb receipt
    }
```

| Table | Schema and access |
| --- | --- |
| `mcp_api_keys` | UUID primary key generated by the app. Required `account_id` references `accounts(id)` with `ON DELETE CASCADE`. Required globally unique `secret_digest` with a 32-byte check. Required `created_at` defaults to `now()`. Nullable `revoked_at` must be at or after creation. Index `(account_id, created_at DESC, id DESC) WHERE revoked_at IS NULL` for active lists. Runtime grants `SELECT`, `INSERT`, and `UPDATE (revoked_at)`. |
| `mcp_action_proposals` | UUID primary key generated by the app. Required `key_id` and `game_id` reference their parent rows with `ON DELETE CASCADE` and each has an index. Required `action` is a validated JSONB object discriminated by roll, character edit, or NPC edit. Required `expires_at` is ten minutes after preparation. Nullable `applied_at` and `receipt` are set together and the receipt is a bounded JSONB object. Index `expires_at` for cleanup. Runtime grants `SELECT`, `INSERT`, `UPDATE (applied_at, receipt)`, and `DELETE` for expiry cleanup. |

The application purges expired proposals in batches of up to 250 every minute. Apply checks expiry against the database clock after locking the proposal. [Migration 016](../../../../packages/backend/drizzle/016_mcp_api_keys.sql) adds keys and [migration 017](../../../../packages/backend/drizzle/017_mcp_action_proposals.sql) adds proposals. The [runtime grants script](../../../../packages/backend/scripts/runtime-grants.sql) grants the privileges above. Existing accounts, sessions, games, and agent turns need no backfill. Generate a fresh key in Account Settings as `demo-gm` when testing a seeded instance.

From the repository root, use a local pgvector database with `MIGRATION_DATABASE_URL` set to the migration owner and `DATABASE_URL` set to the runtime role. Apply grants as the migration owner, then seed through the runtime role.

```sh
pnpm --filter @rpg-engine/backend migrate
psql "$MIGRATION_DATABASE_URL" -v app_schema=public -v app_role=rpg_runtime -f packages/backend/scripts/runtime-grants.sql
pnpm seed:demo
```

`pnpm seed:demo --reset` is destructive. It drops and rebuilds the schema and deletes generated keys and proposals along with other data. Use it only with a disposable loopback database and an owner `DATABASE_URL`, then reapply runtime grants. [Local database setup](../../../../README.md#local-postgresql-with-podman) · [Database roles](../../../../README.md#database-roles)

## API contract

The [task OpenAPI contract](openapi.yaml) specifies browser key management and the MCP HTTP envelope. The [canonical API schema](../../../../packages/api-schema/openapi.yaml) publishes both operations and supplies generated types. The SDK owns the JSON-RPC envelope and tool discovery exposes tool input schemas. Browser routes use the canonical error bodies and shared codes. [Backend validation and error conventions](../../../spec/tech.md)

Serve stateless Streamable HTTP on `/api/mcp` via the official TypeScript SDK. Target `2026-07-28` and support the SDK's stateless `2025-11-25` compatibility path for older clients. The client's `Accept` header advertises both JSON and event-stream. The modern path responds with JSON and the SDK's compatibility path frames request results as request-scoped events. Standalone GET and DELETE return HTTP 405. Forward the protocol and routing headers through the proxy. Use configured bearer API keys as required by the task. This is a static credential integration outside the specification's recommended OAuth discovery flow. [Current Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http) · [2025 transport](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) · [SDK compatibility](https://ts.sdk.modelcontextprotocol.io/v2/protocol-versions) · [MCP authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)

Account Settings derives the endpoint from the signed-in page's origin, which also serves `/api`. Setup examples reference `RPG_ENGINE_MCP_KEY` through Codex's `bearer_token_env_var` and Claude Code's HTTP `Authorization` header expansion. [Codex MCP configuration](https://learn.chatgpt.com/docs/extend/mcp?surface=cli) · [Claude Code MCP configuration](https://code.claude.com/docs/en/mcp#environment-variable-expansion-in-mcpjson)

## Review and verification

- The server requires prepare then apply and enforces the exact payload, expiry, and one-time execution. The external client's tool permission settings govern user approval.
- Verify supported Claude Code and Codex versions against a running server, including successful connection, tool discovery, private/public roll preparation, confirmation, and recovery after key revocation. Select the SDK package version against that compatibility evidence.
- Extend the existing [guard tests](../../../../packages/backend/src/modules/auth/guards.test.ts), [agent tool tests](../../../../packages/backend/src/application/agent-reads.test.ts), and [migration tests](../../../../packages/backend/src/migrations.test.ts) at the affected boundaries. Integration coverage should prove session/CSRF isolation, GM-only discovery across games, revocation, stale proposals, concurrent replay, and existing event audiences. The task handover owns acceptance criteria and verification evidence.
