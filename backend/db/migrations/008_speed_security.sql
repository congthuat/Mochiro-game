-- 008: Mochi Speed race tickets (one-shot, issued at race start, spent at finish),
-- the atomic daily-allowance grant column, and the ghost-copy input hash. Idempotent.
-- Generated from db/ensure.js; keep them in step (backend/test/migrations.test.js
-- fails when they drift).

ALTER TABLE runner_rate ADD COLUMN IF NOT EXISTS last_grant integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS speed_race_tickets (
  ticket_hash text PRIMARY KEY,
  client_id text NOT NULL,
  track text NOT NULL,
  mode text NOT NULL,
  total integer NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT NOW(),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  place integer
);

CREATE INDEX IF NOT EXISTS speed_race_tickets_client_idx ON speed_race_tickets (client_id, issued_at DESC);

ALTER TABLE speed_bests ADD COLUMN IF NOT EXISTS runs_hash text;

CREATE INDEX IF NOT EXISTS speed_bests_runs_hash_idx ON speed_bests (track, runs_hash);
