-- 005: Mochi Speed. The best checked time trial of each player on each track, with the recorded inputs that prove it
-- (the server plays them again, see lib/speedRuns.js). Idempotent. Generated from db/ensure.js; keep them in step
-- (backend/test/migrations.test.js fails when they drift).

CREATE TABLE IF NOT EXISTS speed_bests (
  client_id text NOT NULL,
  track text NOT NULL,
  time_ms integer NOT NULL,
  best_lap_ms integer,
  name text NOT NULL DEFAULT 'Racer',
  hero text,
  car text NOT NULL DEFAULT 'mochi',
  runs jsonb NOT NULL,
  updated_at timestamp DEFAULT NOW(),
  PRIMARY KEY (client_id, track)
);

CREATE INDEX IF NOT EXISTS speed_bests_track_time_idx ON speed_bests (track, time_ms);
