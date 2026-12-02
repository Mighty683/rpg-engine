CREATE TABLE mcp_action_proposals (
  id uuid PRIMARY KEY,
  key_id uuid NOT NULL REFERENCES mcp_api_keys(id) ON DELETE CASCADE,
  game_id uuid NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  action jsonb NOT NULL CHECK (
    jsonb_typeof(action) = 'object'
    AND coalesce(action->>'kind', '') IN ('roll', 'edit_character', 'edit_npc')
  ),
  expires_at timestamptz NOT NULL,
  applied_at timestamptz,
  receipt jsonb CHECK (jsonb_typeof(receipt) = 'object' AND octet_length(receipt::text) <= 16384),
  CHECK ((applied_at IS NULL) = (receipt IS NULL))
);

CREATE INDEX mcp_action_proposals_key_idx ON mcp_action_proposals (key_id);
CREATE INDEX mcp_action_proposals_game_idx ON mcp_action_proposals (game_id);
CREATE INDEX mcp_action_proposals_expiry_idx ON mcp_action_proposals (expires_at, id);
