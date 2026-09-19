const EMPLOYEE_AUTH_MIGRATIONS = [
  `CREATE TABLE IF NOT EXISTS employee_auth_users (
    id BIGSERIAL PRIMARY KEY,
    app_id TEXT NOT NULL,
    tenant_key TEXT NOT NULL,
    open_id TEXT NOT NULL,
    display_name TEXT NOT NULL DEFAULT '',
    auth_revision BIGINT NOT NULL DEFAULT 1 CHECK (auth_revision > 0),
    verified_at TIMESTAMPTZ,
    invalidated_at TIMESTAMPTZ,
    last_login_at TIMESTAMPTZ NOT NULL,
    UNIQUE (app_id, tenant_key, open_id)
  )`,
  `CREATE TABLE IF NOT EXISTS employee_auth_transactions (
    state_digest TEXT PRIMARY KEY CHECK (state_digest ~ '^[a-f0-9]{64}$'),
    binding_digest TEXT NOT NULL CHECK (binding_digest ~ '^[a-f0-9]{64}$'),
    app_id TEXT NOT NULL,
    tenant_key TEXT NOT NULL,
    pkce_verifier TEXT NOT NULL CHECK (pkce_verifier ~ '^[A-Za-z0-9_-]{43}$'),
    return_path TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    CHECK (expires_at > created_at AND expires_at <= created_at + INTERVAL '5 minutes')
  )`,
  `CREATE INDEX IF NOT EXISTS employee_auth_transactions_expiry_idx ON employee_auth_transactions (expires_at)`,
  `CREATE TABLE IF NOT EXISTS employee_auth_sessions (
    token_digest TEXT PRIMARY KEY CHECK (token_digest ~ '^[a-f0-9]{64}$'),
    user_id BIGINT NOT NULL REFERENCES employee_auth_users(id),
    auth_revision BIGINT NOT NULL CHECK (auth_revision > 0),
    issued_at TIMESTAMPTZ NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    CHECK (expires_at > issued_at AND expires_at <= issued_at + INTERVAL '168 hours')
  )`,
  `CREATE INDEX IF NOT EXISTS employee_auth_sessions_user_idx ON employee_auth_sessions (user_id)`,
  `CREATE INDEX IF NOT EXISTS employee_auth_sessions_expiry_idx ON employee_auth_sessions (expires_at)`,
];

module.exports = { EMPLOYEE_AUTH_MIGRATIONS };
