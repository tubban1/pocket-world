CREATE TABLE pw.budgets (
  account_id uuid NOT NULL REFERENCES pw.accounts(id), day date NOT NULL,
  limit_micro_usd bigint NOT NULL CHECK (limit_micro_usd >= 0),
  spent bigint NOT NULL DEFAULT 0 CHECK (spent >= 0), reserved bigint NOT NULL DEFAULT 0 CHECK (reserved >= 0),
  calls integer NOT NULL DEFAULT 0, frozen boolean NOT NULL DEFAULT false, version bigint NOT NULL DEFAULT 1,
  PRIMARY KEY (account_id, day)
);
CREATE TABLE pw.ai_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), account_id uuid NOT NULL REFERENCES pw.accounts(id),
  character_id uuid NOT NULL REFERENCES pw.characters(id), day date NOT NULL, request_key text NOT NULL UNIQUE,
  model text NOT NULL, reservation bigint NOT NULL CHECK (reservation >= 0), actual bigint CHECK (actual >= 0),
  provider_request_id text, status text NOT NULL CHECK (status IN ('RESERVED','SETTLED','RELEASED','UNKNOWN')),
  started_at timestamptz NOT NULL, settled_at timestamptz
);
CREATE INDEX ai_usage_open ON pw.ai_usage (status, started_at) WHERE status IN ('RESERVED','UNKNOWN');
CREATE TABLE pw.growth_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, cohort text NOT NULL, subject_hash text NOT NULL,
  event_id uuid, type text NOT NULL, occurred_at timestamptz NOT NULL
);
CREATE INDEX growth_type ON pw.growth_events (type, occurred_at);
CREATE TABLE pw.rate_counters (
  key text NOT NULL, window_start timestamptz NOT NULL, n integer NOT NULL DEFAULT 1, PRIMARY KEY (key, window_start)
);
