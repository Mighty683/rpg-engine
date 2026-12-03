# GM agent auto-approval implementation plan

[Required acceptance checks](handover.md)

| Wave | Owner and edit boundary | Delivery and verification | Depends on |
| --- | --- | --- | --- |
| 1 | Account preferences. Auth module, migration and grants, canonical settings contract. | Persist and expose scoped modes. Verify both defaults, independent updates, existing data, and restricted-role writes. Cover GMA-API-01. | Existing session and migration infrastructure |
| 2 | MCP execution. MCP module and action orchestration. | Add mode tools and revision-bound automatic application. Cover the MCP cases in GMA-API-02 and GMA-API-05. | Account preference capability from wave 1 |
| 3 | In-game execution. Agent module and turn orchestration. | Apply actions and history atomically and add idempotent replay. Cover the Agent cases in GMA-API-02, GMA-API-03, GMA-API-04, and GMA-API-06. | Preference capability from wave 1 and shared writer coordinated with wave 2 |
| 4 | Browser controls. Frontend account and Agent modules and browser acceptance tests. | Wire Account Settings and the production Agent header. Run GMA-E2E-01 through GMA-E2E-04 and review both screen sizes. | Settings and action response contracts from waves 1 and 3 |

The integration owner coordinates composition, generated API declarations, and shared contract changes. Run the affected API and browser suites before the production screen review and handover. Record external client behavior when an isolated client can be exercised.
