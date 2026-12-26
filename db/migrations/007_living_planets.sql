-- v0.4: every player owns a small planet. Identity, OAuth, scheduler, budgets and rate limits from 001-006 are reused as they are.
-- The v0.3 story tables stay untouched as regression fixtures; nothing below reads or writes them.
CREATE TABLE pw.planets (
  id uuid PRIMARY KEY, kind text NOT NULL CHECK (kind IN ('home','arena')),
  owner_guest uuid REFERENCES pw.guest_sessions(id), owner_account uuid REFERENCES pw.accounts(id), house boolean NOT NULL DEFAULT false,
  name jsonb NOT NULL, biome text NOT NULL CHECK (biome IN ('ocean','crystal','volcanic','garden')),
  seed text NOT NULL, rule text NOT NULL, look integer NOT NULL, draws bigint NOT NULL CHECK (draws >= 1), skies bigint NOT NULL CHECK (skies >= 0),
  energy integer NOT NULL CHECK (energy BETWEEN 0 AND 10), energy_at timestamptz NOT NULL,
  climate jsonb NOT NULL, climate_at timestamptz NOT NULL, regions jsonb NOT NULL, bonds jsonb NOT NULL DEFAULT '{}', marks jsonb NOT NULL DEFAULT '[]',
  memory jsonb NOT NULL DEFAULT '{}', goal text NOT NULL DEFAULT '' CHECK (char_length(goal) <= 500),
  mode text NOT NULL CHECK (mode IN ('manual','external','rule','hosted')), version bigint NOT NULL DEFAULT 1, epoch bigint NOT NULL DEFAULT 1, seq bigint NOT NULL DEFAULT 0,
  moves integer CHECK (moves >= 0), arena jsonb, open boolean NOT NULL DEFAULT true, cohort text NOT NULL DEFAULT 'human' CHECK (cohort IN ('human','agent','house','test')),
  budget_micro_usd bigint NOT NULL DEFAULT 0 CHECK (budget_micro_usd >= 0), budget_spent bigint NOT NULL DEFAULT 0 CHECK (budget_spent >= 0), budget_reserved bigint NOT NULL DEFAULT 0 CHECK (budget_reserved >= 0),
  hosted_until timestamptz, mutated_at timestamptz NOT NULL, next_event_at timestamptz NOT NULL, ticked_at timestamptz NOT NULL, seen_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL, deleted_at timestamptz,
  CONSTRAINT one_owner CHECK (house OR deleted_at IS NOT NULL OR num_nonnulls(owner_guest, owner_account) = 1)
);
CREATE UNIQUE INDEX one_home_per_guest ON pw.planets (owner_guest) WHERE kind = 'home' AND deleted_at IS NULL AND owner_guest IS NOT NULL;
CREATE UNIQUE INDEX one_home_per_account ON pw.planets (owner_account) WHERE kind = 'home' AND deleted_at IS NULL AND owner_account IS NOT NULL;
CREATE UNIQUE INDEX one_house_per_biome ON pw.planets (biome) WHERE house AND kind = 'home' AND deleted_at IS NULL;
CREATE INDEX planets_open ON pw.planets (seen_at DESC) WHERE kind = 'home' AND open AND deleted_at IS NULL;

CREATE TABLE pw.essences (
  id uuid PRIMARY KEY, planet_id uuid NOT NULL REFERENCES pw.planets(id), element text NOT NULL CHECK (element IN ('seed','tide','moon','wind','crystal','ember','bolt','echo')),
  origin text NOT NULL, made_at timestamptz NOT NULL, spent_at timestamptz, spent_by uuid
);
CREATE INDEX essences_held ON pw.essences (planet_id) WHERE spent_at IS NULL;
CREATE TABLE pw.lives (
  id uuid PRIMARY KEY, planet_id uuid NOT NULL REFERENCES pw.planets(id), kind text NOT NULL CHECK (kind IN ('life','object')),
  title jsonb NOT NULL, story jsonb NOT NULL, genome jsonb NOT NULL, trait_key text NOT NULL, region text NOT NULL, spot jsonb NOT NULL,
  comfort integer NOT NULL CHECK (comfort BETWEEN 0 AND 100), rarity text NOT NULL CHECK (rarity IN ('common','uncommon','rare','exceptional')),
  status text NOT NULL CHECK (status IN ('awake','dreaming')), origin text NOT NULL CHECK (origin IN ('made','egg','visitor','twin')), parents uuid[] NOT NULL DEFAULT '{}',
  fruit_at timestamptz, rest_until timestamptz NOT NULL, born_at timestamptz NOT NULL, version bigint NOT NULL
);
CREATE INDEX lives_planet ON pw.lives (planet_id);
CREATE TABLE pw.sky_events (
  id uuid PRIMARY KEY, planet_id uuid NOT NULL REFERENCES pw.planets(id), author text NOT NULL CHECK (author IN ('world','agent')), cause text NOT NULL, facts jsonb NOT NULL,
  sky text NOT NULL, region text NOT NULL, title jsonb NOT NULL, story jsonb NOT NULL, wish jsonb NOT NULL, met jsonb NOT NULL, missed jsonb NOT NULL,
  status text NOT NULL CHECK (status IN ('open','met','passed')), result jsonb NOT NULL DEFAULT '[]', opened_at timestamptz NOT NULL, deadline timestamptz NOT NULL, closed_at timestamptz
);
CREATE INDEX sky_events_planet ON pw.sky_events (planet_id, opened_at DESC);
CREATE UNIQUE INDEX one_open_cause ON pw.sky_events (planet_id, cause) WHERE status = 'open';
CREATE TABLE pw.chronicle (
  planet_id uuid NOT NULL REFERENCES pw.planets(id), seq bigint NOT NULL, kind text NOT NULL, refs uuid[] NOT NULL DEFAULT '{}', params jsonb NOT NULL DEFAULT '{}',
  receipt_id uuid, at timestamptz NOT NULL, PRIMARY KEY (planet_id, seq)
);
COMMENT ON TABLE pw.chronicle IS 'Facts the engine wrote when they happened. Nothing a player or model says is ever stored here as true.';
CREATE TABLE pw.receipts (
  id uuid PRIMARY KEY, scope text NOT NULL, idempotency_key text NOT NULL, tool text NOT NULL, payload_hash text NOT NULL, planet_id uuid,
  draw bigint, rule text, result jsonb, at timestamptz NOT NULL, UNIQUE (scope, idempotency_key)
);
CREATE INDEX receipts_age ON pw.receipts (at);

CREATE TABLE pw.eggs (
  id uuid PRIMARY KEY, planet_id uuid NOT NULL REFERENCES pw.planets(id), parent_id uuid NOT NULL REFERENCES pw.lives(id), seed text NOT NULL, look jsonb NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','hatched','revoked')), expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL,
  claimed_by uuid REFERENCES pw.planets(id), child_id uuid REFERENCES pw.lives(id), claimed_at timestamptz,
  CONSTRAINT hatched_once CHECK ((status = 'hatched') = (claimed_by IS NOT NULL AND child_id IS NOT NULL))
);
CREATE INDEX eggs_planet ON pw.eggs (planet_id, created_at DESC);
CREATE TABLE pw.trades (
  id uuid PRIMARY KEY, from_id uuid NOT NULL REFERENCES pw.planets(id), to_id uuid NOT NULL REFERENCES pw.planets(id), offered uuid[] NOT NULL, requested uuid[] NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','declined','broken')), expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL, closed_at timestamptz, CHECK (from_id <> to_id)
);
CREATE INDEX trades_to ON pw.trades (to_id) WHERE status = 'open';
CREATE INDEX trades_from ON pw.trades (from_id) WHERE status = 'open';
CREATE TABLE pw.challenges (
  id text PRIMARY KEY, seed text NOT NULL, fingerprint text NOT NULL, biome text NOT NULL, objective jsonb NOT NULL, title jsonb NOT NULL, ask jsonb NOT NULL,
  kind text NOT NULL CHECK (kind IN ('daily','duel')), opens_at timestamptz NOT NULL, closes_at timestamptz NOT NULL
);
CREATE TABLE pw.matches (
  id uuid PRIMARY KEY, challenge_id text NOT NULL REFERENCES pw.challenges(id), from_id uuid NOT NULL REFERENCES pw.planets(id), to_id uuid NOT NULL REFERENCES pw.planets(id),
  status text NOT NULL DEFAULT 'asked' CHECK (status IN ('asked','running','done','declined')), result jsonb, expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL, closed_at timestamptz, CHECK (from_id <> to_id)
);
CREATE INDEX matches_to ON pw.matches (to_id, created_at DESC); CREATE INDEX matches_from ON pw.matches (from_id, created_at DESC);
CREATE TABLE pw.scores (
  challenge_id text NOT NULL REFERENCES pw.challenges(id), home_id uuid NOT NULL REFERENCES pw.planets(id), arena_id uuid NOT NULL REFERENCES pw.planets(id), match_id uuid REFERENCES pw.matches(id),
  cohort text NOT NULL, score jsonb, moves jsonb NOT NULL DEFAULT '[]', finished_at timestamptz, created_at timestamptz NOT NULL, PRIMARY KEY (challenge_id, home_id)
);
CREATE TABLE pw.encounters (
  id uuid PRIMARY KEY, from_id uuid NOT NULL REFERENCES pw.planets(id), to_id uuid NOT NULL REFERENCES pw.planets(id), from_life uuid NOT NULL REFERENCES pw.lives(id), to_life uuid REFERENCES pw.lives(id),
  proposal text NOT NULL CHECK (char_length(proposal) <= 500), status text NOT NULL DEFAULT 'asked' CHECK (status IN ('asked','met','declined')), children uuid[] NOT NULL DEFAULT '{}', ends_at timestamptz,
  expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL, closed_at timestamptz, CHECK (from_id <> to_id)
);
CREATE INDEX encounters_to ON pw.encounters (to_id, created_at DESC); CREATE INDEX encounters_from ON pw.encounters (from_id, created_at DESC);
CREATE TABLE pw.neighbours (planet_id uuid NOT NULL REFERENCES pw.planets(id), other_id uuid NOT NULL REFERENCES pw.planets(id), via text NOT NULL, at timestamptz NOT NULL, PRIMARY KEY (planet_id, other_id));
CREATE TABLE pw.discoveries (trait_key text PRIMARY KEY, life_id uuid, planet_id uuid, title jsonb NOT NULL, seen bigint NOT NULL DEFAULT 1, first_at timestamptz NOT NULL);
CREATE TABLE pw.shares (
  id uuid PRIMARY KEY, planet_id uuid NOT NULL REFERENCES pw.planets(id), life_id uuid NOT NULL REFERENCES pw.lives(id), visibility text NOT NULL CHECK (visibility IN ('public','unlisted')),
  expires_at timestamptz NOT NULL, revoked_at timestamptz, created_at timestamptz NOT NULL
);
CREATE UNIQUE INDEX one_live_share_per_life ON pw.shares (life_id) WHERE revoked_at IS NULL;
CREATE TABLE pw.model_calls (
  id uuid PRIMARY KEY, planet_id uuid NOT NULL REFERENCES pw.planets(id), epoch bigint NOT NULL, model text NOT NULL, reservation bigint NOT NULL CHECK (reservation >= 0), actual bigint CHECK (actual >= 0),
  status text NOT NULL CHECK (status IN ('reserved','settled','unknown')), outcome text, provider_request_id text, started_at timestamptz NOT NULL, settled_at timestamptz
);
CREATE INDEX model_calls_planet ON pw.model_calls (planet_id, started_at DESC);
-- Claim codes prove control of a guest world the same way they proved control of a guest character.
ALTER TABLE pw.claim_codes ALTER COLUMN character_id DROP NOT NULL;
ALTER TABLE pw.claim_codes ADD COLUMN planet_id uuid REFERENCES pw.planets(id);
