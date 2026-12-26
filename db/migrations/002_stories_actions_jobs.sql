CREATE TABLE pw.world_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  world_id uuid NOT NULL REFERENCES pw.worlds(id),
  template_id text NOT NULL, template_version text NOT NULL,
  state text NOT NULL CHECK (state IN ('OPEN','ACTIVE','RESOLVED','EXPIRED','CANCELLED')),
  seed bigint NOT NULL, hook integer NOT NULL DEFAULT 0,
  created_by uuid NOT NULL REFERENCES pw.characters(id),
  deadline timestamptz NOT NULL, round integer NOT NULL DEFAULT 1, version bigint NOT NULL DEFAULT 1,
  outcome_code text, ending_id text, decor text, echo jsonb,
  created_at timestamptz NOT NULL, resolved_at timestamptz,
  CONSTRAINT outcome_iff_resolved CHECK ((state = 'RESOLVED') = (outcome_code IS NOT NULL)),
  CONSTRAINT closed_iff_terminal CHECK ((state IN ('RESOLVED','EXPIRED','CANCELLED')) = (resolved_at IS NOT NULL))
);
CREATE INDEX world_events_open ON pw.world_events (world_id, created_at DESC);
CREATE INDEX world_events_creator ON pw.world_events (created_by, template_id, created_at DESC);
CREATE TABLE pw.participants (
  event_id uuid NOT NULL REFERENCES pw.world_events(id), character_id uuid NOT NULL REFERENCES pw.characters(id),
  slot_id text NOT NULL, status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','DONE','LEFT')),
  choice_id text, chosen_at timestamptz, share_name boolean NOT NULL DEFAULT false,
  joined_at timestamptz NOT NULL,
  PRIMARY KEY (event_id, character_id)
);
CREATE UNIQUE INDEX one_seat ON pw.participants (event_id, slot_id) WHERE status <> 'LEFT';
CREATE UNIQUE INDEX one_active_story ON pw.participants (character_id) WHERE status = 'ACTIVE';
CREATE INDEX participants_character ON pw.participants (character_id, joined_at DESC);
CREATE TABLE pw.event_outcomes (
  event_id uuid PRIMARY KEY REFERENCES pw.world_events(id),
  outcome_code text NOT NULL, frozen_choices jsonb NOT NULL, payload jsonb NOT NULL, created_at timestamptz NOT NULL
);
CREATE TABLE pw.event_stamps (
  event_id uuid NOT NULL REFERENCES pw.world_events(id), character_id uuid NOT NULL REFERENCES pw.characters(id),
  outcome_code text NOT NULL, ending_id text NOT NULL, created_at timestamptz NOT NULL,
  PRIMARY KEY (event_id, character_id)
);
CREATE INDEX stamps_character ON pw.event_stamps (character_id, created_at DESC);
CREATE TABLE pw.world_marks (
  world_id uuid NOT NULL REFERENCES pw.worlds(id), spot text NOT NULL,
  event_id uuid NOT NULL REFERENCES pw.world_events(id),
  outcome_code text NOT NULL, ending_id text NOT NULL, decor text, version bigint NOT NULL DEFAULT 1, placed_at timestamptz NOT NULL,
  PRIMARY KEY (world_id, spot)
);
CREATE TABLE pw.actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_scope text NOT NULL, idempotency_key text NOT NULL, tool text NOT NULL, payload_hash text NOT NULL,
  result jsonb, action_state text NOT NULL DEFAULT 'COMMITTED' CHECK (action_state IN ('COMMITTED','PENDING','COMPLETED','CANCELLED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (actor_scope, idempotency_key)
);
CREATE INDEX actions_age ON pw.actions (created_at);
CREATE TABLE pw.event_log (
  world_id uuid NOT NULL REFERENCES pw.worlds(id), seq bigint NOT NULL,
  type text NOT NULL, entity_id uuid NOT NULL, version bigint NOT NULL,
  owner_id uuid, payload jsonb, occurred_at timestamptz NOT NULL,
  PRIMARY KEY (world_id, seq)
);
CREATE INDEX event_log_age ON pw.event_log (occurred_at);
COMMENT ON COLUMN pw.event_log.owner_id IS 'When set, only this character may see the entry; others skip it but still advance their cursor.';
CREATE TABLE pw.jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL, world_id uuid, entity_id uuid NOT NULL,
  due_at timestamptz NOT NULL, lease_until timestamptz, lease_token uuid, attempt integer NOT NULL DEFAULT 0,
  epoch bigint, unique_key text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED','DEAD')), last_error text
);
CREATE INDEX jobs_due ON pw.jobs (due_at) WHERE status = 'QUEUED';
CREATE INDEX jobs_world_due ON pw.jobs (world_id, due_at) WHERE status = 'QUEUED';
CREATE TABLE pw.scheduler_runs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, worker text NOT NULL,
  at timestamptz NOT NULL, processed integer NOT NULL, failed integer NOT NULL, max_lag_ms integer NOT NULL
);
CREATE INDEX scheduler_runs_at ON pw.scheduler_runs (at DESC);
