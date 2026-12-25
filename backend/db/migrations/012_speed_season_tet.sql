-- 012: Mochi Speed official season + Tet event. The six-week season ranking
-- sums online points (the existing points column), cup points and weekly
-- points; the old monthly board (2026-12 / 2027-01, both inside season 1)
-- folds into s1 exactly once. Cup progress is server-tracked so only the
-- best finished cup per cup per season scores. Season rewards and Tet
-- challenge claims are exactly-once by primary key. Idempotent. Generated
-- from db/ensure.js; keep them in step (backend/test/migrations.test.js
-- fails when they drift).

ALTER TABLE speed_online_season ADD COLUMN IF NOT EXISTS cup_points integer NOT NULL DEFAULT 0;

ALTER TABLE speed_online_season ADD COLUMN IF NOT EXISTS weekly_points integer NOT NULL DEFAULT 0;

INSERT INTO speed_online_season (season_key, client_id, name, points, races, wins)
     SELECT 's1', client_id, MAX(name), SUM(points), SUM(races), SUM(wins)
       FROM speed_online_season
      WHERE season_key IN ('2026-12', '2027-01')
      GROUP BY client_id
     ON CONFLICT (season_key, client_id) DO NOTHING;

CREATE INDEX IF NOT EXISTS speed_online_season_total_idx ON speed_online_season (season_key, (points + cup_points + weekly_points) DESC);

CREATE TABLE IF NOT EXISTS speed_cup_season (
     client_id text NOT NULL,
     season_key text NOT NULL,
     cup_id text NOT NULL,
     stage integer NOT NULL DEFAULT 0,
     run_points integer NOT NULL DEFAULT 0,
     best_points integer NOT NULL DEFAULT 0,
     updated_at timestamptz NOT NULL DEFAULT NOW(),
     PRIMARY KEY (client_id, season_key, cup_id)
   );

CREATE TABLE IF NOT EXISTS speed_season_rewards (
     season_key text NOT NULL,
     client_id text NOT NULL,
     rank integer NOT NULL,
     points integer NOT NULL DEFAULT 0,
     gold integer NOT NULL DEFAULT 0,
     badge text NOT NULL,
     created_at timestamptz NOT NULL DEFAULT NOW(),
     PRIMARY KEY (season_key, client_id)
   );

CREATE TABLE IF NOT EXISTS speed_event_claims (
     client_id text NOT NULL,
     event_key text NOT NULL,
     challenge_id text NOT NULL,
     gold integer NOT NULL DEFAULT 0,
     created_at timestamptz NOT NULL DEFAULT NOW(),
     PRIMARY KEY (client_id, event_key, challenge_id)
   );
