CREATE TABLE pw.inventory (
  character_id uuid NOT NULL REFERENCES pw.characters(id), item_id text NOT NULL,
  quantity integer NOT NULL CHECK (quantity BETWEEN 0 AND 10),
  PRIMARY KEY (character_id, item_id)
);
CREATE TABLE pw.gift_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), world_id uuid NOT NULL REFERENCES pw.worlds(id),
  from_id uuid NOT NULL REFERENCES pw.characters(id), to_id uuid NOT NULL REFERENCES pw.characters(id),
  item_id text NOT NULL, status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','ACCEPTED','DECLINED','EXPIRED')),
  version bigint NOT NULL DEFAULT 1, expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL,
  CHECK (from_id <> to_id)
);
CREATE INDEX gifts_to ON pw.gift_offers (to_id) WHERE status = 'OPEN';
CREATE INDEX gifts_from ON pw.gift_offers (from_id, created_at DESC);
CREATE TABLE pw.relationships (
  a_id uuid NOT NULL REFERENCES pw.characters(id), b_id uuid NOT NULL REFERENCES pw.characters(id),
  affinity integer NOT NULL DEFAULT 0 CHECK (affinity >= 0), stories integer NOT NULL DEFAULT 0,
  last_chat_at timestamptz, updated_at timestamptz NOT NULL,
  PRIMARY KEY (a_id, b_id), CHECK (a_id < b_id)
);
CREATE INDEX relationships_b ON pw.relationships (b_id);
CREATE TABLE pw.blocks (
  blocker_id uuid NOT NULL REFERENCES pw.characters(id), blocked_id uuid NOT NULL REFERENCES pw.characters(id),
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (blocker_id, blocked_id), CHECK (blocker_id <> blocked_id)
);
CREATE TABLE pw.reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), reporter_id uuid NOT NULL REFERENCES pw.characters(id),
  target_id uuid NOT NULL REFERENCES pw.characters(id), category text NOT NULL,
  status text NOT NULL DEFAULT 'OPEN', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE pw.memories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), character_id uuid NOT NULL REFERENCES pw.characters(id),
  event_id uuid, kind text NOT NULL, params jsonb NOT NULL, seed integer NOT NULL, occurred_at timestamptz NOT NULL
);
CREATE INDEX memories_character ON pw.memories (character_id, occurred_at DESC);
COMMENT ON TABLE pw.memories IS 'Private to the owner. Rows are written only inside the transaction that made the fact true.';
CREATE TABLE pw.invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), public_id_hash text NOT NULL UNIQUE,
  event_id uuid NOT NULL REFERENCES pw.world_events(id), creator_id uuid NOT NULL REFERENCES pw.characters(id),
  expires_at timestamptz NOT NULL, revoked_at timestamptz, created_at timestamptz NOT NULL
);
CREATE UNIQUE INDEX one_live_invitation ON pw.invitations (event_id) WHERE revoked_at IS NULL;
CREATE INDEX invitations_creator ON pw.invitations (creator_id);
CREATE TABLE pw.story_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), public_id_hash text NOT NULL UNIQUE,
  event_id uuid NOT NULL REFERENCES pw.world_events(id), creator_id uuid NOT NULL REFERENCES pw.characters(id),
  consent_version text NOT NULL, expires_at timestamptz NOT NULL, revoked_at timestamptz, created_at timestamptz NOT NULL
);
CREATE UNIQUE INDEX one_live_share ON pw.story_shares (event_id, creator_id) WHERE revoked_at IS NULL;
