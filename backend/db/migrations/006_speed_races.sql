-- 006: Mochi Speed races a player finished (for the daily quests and the shared level). Idempotent. Generated from
-- db/ensure.js; keep them in step (backend/test/migrations.test.js fails when they drift).

CREATE TABLE IF NOT EXISTS speed_races (
  id serial PRIMARY KEY,
  client_id text NOT NULL,
  track text NOT NULL,
  mode text NOT NULL,
  place integer NOT NULL,
  total integer NOT NULL,
  created_at timestamp DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS speed_races_client_idx ON speed_races (client_id, created_at DESC);
