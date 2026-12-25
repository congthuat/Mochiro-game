-- 010: Mochi Speed stage 2. The race ticket carries the difficulty it was
-- issued at (the finish replay and the prize both follow it, so a hard-mode
-- prize cannot be claimed on an easy-mode grid), and an online finish claims
-- exactly once per room race (race_key = room code + goAt). Speed funnel
-- events reuse runner_events; no new table for them. Idempotent. Generated
-- from db/ensure.js; keep them in step (backend/test/migrations.test.js
-- fails when they drift).

ALTER TABLE speed_race_tickets ADD COLUMN IF NOT EXISTS difficulty text NOT NULL DEFAULT 'normal';

CREATE TABLE IF NOT EXISTS speed_online_claims (
     race_key text NOT NULL,
     client_id text NOT NULL,
     place integer NOT NULL,
     gold integer NOT NULL DEFAULT 0,
     created_at timestamptz NOT NULL DEFAULT NOW(),
     PRIMARY KEY (race_key, client_id)
   );
