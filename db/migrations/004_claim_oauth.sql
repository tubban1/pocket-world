CREATE TABLE pw.claim_codes (
  code_hash text PRIMARY KEY, guest_id uuid NOT NULL REFERENCES pw.guest_sessions(id),
  character_id uuid NOT NULL REFERENCES pw.characters(id),
  expires_at timestamptz NOT NULL, claimed_by uuid REFERENCES pw.accounts(id), used_at timestamptz
);
CREATE TABLE pw.oauth_clients (
  client_id text PRIMARY KEY, client_name text NOT NULL, redirect_uris text[] NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE pw.oauth_codes (
  code_hash text PRIMARY KEY, client_id text NOT NULL REFERENCES pw.oauth_clients(client_id),
  account_id uuid NOT NULL REFERENCES pw.accounts(id), redirect_uri text NOT NULL, code_challenge text NOT NULL,
  scopes text[] NOT NULL, resource text NOT NULL, expires_at timestamptz NOT NULL, used_at timestamptz
);
CREATE TABLE pw.oauth_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), kind text NOT NULL CHECK (kind IN ('access','refresh')),
  token_hash text NOT NULL UNIQUE, family_id uuid NOT NULL, client_id text NOT NULL REFERENCES pw.oauth_clients(client_id),
  account_id uuid NOT NULL REFERENCES pw.accounts(id), scopes text[] NOT NULL, resource text NOT NULL,
  expires_at timestamptz NOT NULL, revoked_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX oauth_tokens_family ON pw.oauth_tokens (family_id);
CREATE TABLE pw.login_states (
  state_hash text PRIMARY KEY, browser_hash text NOT NULL, nonce text NOT NULL, code_verifier text NOT NULL,
  return_to text NOT NULL, expires_at timestamptz NOT NULL
);
CREATE TABLE pw.account_sessions (
  secret_hash text PRIMARY KEY, account_id uuid NOT NULL REFERENCES pw.accounts(id),
  expires_at timestamptz NOT NULL, revoked_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
