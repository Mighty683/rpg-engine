ALTER TABLE accounts
  ADD COLUMN agent_auto_approval boolean NOT NULL DEFAULT false,
  ADD COLUMN agent_approval_revision bigint NOT NULL DEFAULT 0 CHECK (agent_approval_revision >= 0),
  ADD COLUMN mcp_auto_approval boolean NOT NULL DEFAULT false,
  ADD COLUMN mcp_approval_revision bigint NOT NULL DEFAULT 0 CHECK (mcp_approval_revision >= 0);

ALTER TABLE mcp_action_proposals
  ADD COLUMN auto_approval_revision bigint CHECK (auto_approval_revision >= 0);

ALTER TABLE agent_turns
  ADD COLUMN auto_applied boolean NOT NULL DEFAULT false;
