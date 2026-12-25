-- 011: Mochi Speed stage 3 meta systems. The monthly online season board,
-- per-car mastery, and the once-a-week challenge claim (its primary key is
-- the reward cap). Idempotent. Generated from db/ensure.js; keep them in
-- step (backend/test/migrations.test.js fails when they drift). The public
-- room expression index lives with the room tables in routes/speedroom.js,
-- which creates them on first use like race_results.

CREATE TABLE IF NOT EXISTS speed_online_season (
     season_key text NOT NULL,
     client_id text NOT NULL,
     name text NOT NULL DEFAULT 'Racer',
     points integer NOT NULL DEFAULT 0,
     races integer NOT NULL DEFAULT 0,
     wins integer NOT NULL DEFAULT 0,
     updated_at timestamptz NOT NULL DEFAULT NOW(),
     PRIMARY KEY (season_key, client_id)
   );

CREATE INDEX IF NOT EXISTS speed_online_season_board_idx ON speed_online_season (season_key, points DESC);

CREATE TABLE IF NOT EXISTS speed_car_mastery (
     client_id text NOT NULL,
     car text NOT NULL,
     races integer NOT NULL DEFAULT 0,
     wins integer NOT NULL DEFAULT 0,
     drift_points bigint NOT NULL DEFAULT 0,
     updated_at timestamptz NOT NULL DEFAULT NOW(),
     PRIMARY KEY (client_id, car)
   );

CREATE TABLE IF NOT EXISTS speed_weekly_claims (
     client_id text NOT NULL,
     week_key text NOT NULL,
     gold integer NOT NULL DEFAULT 0,
     created_at timestamptz NOT NULL DEFAULT NOW(),
     PRIMARY KEY (client_id, week_key)
   );
