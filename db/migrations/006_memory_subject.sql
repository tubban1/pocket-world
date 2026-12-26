-- Lets a deleted character be removed from other people's diaries without scanning every row.
CREATE INDEX memories_subject ON pw.memories ((params->>'who_id')) WHERE params ? 'who_id';
-- Several facts can become true in one transaction; the diary still needs one stable order.
ALTER TABLE pw.memories ADD COLUMN ordinal bigint GENERATED ALWAYS AS IDENTITY;
-- Two failures in a row hand the character back to the free autopilot, so the outcome of each call must be known.
ALTER TABLE pw.ai_usage ADD COLUMN outcome text;
CREATE INDEX ai_usage_character ON pw.ai_usage (character_id, started_at DESC);
