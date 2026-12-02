CREATE TABLE mcp_api_keys (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  secret_digest bytea NOT NULL UNIQUE CHECK (octet_length(secret_digest) = 32),
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz CHECK (revoked_at >= created_at)
);

CREATE INDEX mcp_api_keys_active_account_idx
  ON mcp_api_keys (account_id, created_at DESC, id DESC)
  WHERE revoked_at IS NULL;
