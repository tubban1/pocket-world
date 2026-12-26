CREATE TABLE pw.accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  issuer text NOT NULL, subject text NOT NULL,
  ai_daily_limit_micro_usd bigint NOT NULL DEFAULT 0 CHECK (ai_daily_limit_micro_usd BETWEEN 0 AND 1000000),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (issuer, subject)
);
CREATE TABLE pw.guest_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  secret_hash text NOT NULL UNIQUE,
  cohort text NOT NULL DEFAULT 'A' CHECK (cohort IN ('A','B')),
  expires_at timestamptz NOT NULL, revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX guest_sessions_expiry ON pw.guest_sessions (expires_at) WHERE revoked_at IS NULL;
CREATE TABLE pw.guest_access (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  guest_id uuid NOT NULL REFERENCES pw.guest_sessions(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE, scopes text[] NOT NULL,
  expires_at timestamptz NOT NULL, revoked_at timestamptz
);
CREATE TABLE pw.worlds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_version text NOT NULL, seq bigint NOT NULL DEFAULT 0 CHECK (seq >= 0),
  max_players integer NOT NULL DEFAULT 50 CHECK (max_players > 0),
  last_active_at timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE pw.characters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid REFERENCES pw.accounts(id), guest_id uuid REFERENCES pw.guest_sessions(id),
  world_id uuid NOT NULL REFERENCES pw.worlds(id),
  kind text NOT NULL CHECK (kind IN ('PLAYER','NPC')),
  npc_role text, nickname text NOT NULL CHECK (char_length(nickname) BETWEEN 0 AND 24),
  appearance_id text NOT NULL, trait text NOT NULL CHECK (trait IN ('curious','social','quiet')),
  look_seed integer NOT NULL, locale text NOT NULL DEFAULT 'en' CHECK (locale IN ('zh','en')),
  location_id text NOT NULL CHECK (location_id IN ('home','square','cafe','garden','woods')),
  travel jsonb, activity jsonb,
  energy integer NOT NULL CHECK (energy BETWEEN 0 AND 100), energy_at timestamptz NOT NULL,
  mode text NOT NULL DEFAULT 'MANUAL' CHECK (mode IN ('MANUAL','RULE','AI')), paused boolean NOT NULL DEFAULT false,
  policy jsonb NOT NULL, gather_ready jsonb NOT NULL DEFAULT '{}'::jsonb,
  tick bigint NOT NULL DEFAULT 0, version bigint NOT NULL DEFAULT 1, control_epoch bigint NOT NULL DEFAULT 1,
  last_seen_at timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
  CONSTRAINT one_owner CHECK (
    (kind = 'NPC' AND account_id IS NULL AND guest_id IS NULL AND npc_role IS NOT NULL)
    OR (kind = 'PLAYER' AND npc_role IS NULL AND (deleted_at IS NOT NULL OR num_nonnulls(account_id, guest_id) = 1))),
  CONSTRAINT one_pending CHECK (travel IS NULL OR activity IS NULL)
);
CREATE UNIQUE INDEX one_character_per_guest ON pw.characters (guest_id) WHERE deleted_at IS NULL AND guest_id IS NOT NULL;
CREATE UNIQUE INDEX one_npc_per_role ON pw.characters (world_id, npc_role) WHERE kind = 'NPC';
CREATE INDEX characters_world ON pw.characters (world_id, last_seen_at) WHERE deleted_at IS NULL;
CREATE INDEX characters_account ON pw.characters (account_id) WHERE account_id IS NOT NULL;
