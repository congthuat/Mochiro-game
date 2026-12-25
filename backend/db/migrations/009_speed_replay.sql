-- 009: Mochi Speed race replay. The ticket carries the race seed and car so the
-- finish can be replayed on the exact grid, one live ticket per player is a
-- unique partial index (not a delete-then-insert hope), and one board row per
-- recording likewise. The dedupes clear rows the old races left behind — newest
-- ticket wins; the earliest board row keeps the hash, later copies fall back to
-- the jsonb comparison — so the indexes can be created. Idempotent. Generated
-- from db/ensure.js; keep them in step (backend/test/migrations.test.js fails
-- when they drift).

ALTER TABLE speed_race_tickets ADD COLUMN IF NOT EXISTS seed bigint;

ALTER TABLE speed_race_tickets ADD COLUMN IF NOT EXISTS car text;

DELETE FROM speed_race_tickets t USING speed_race_tickets o
    WHERE t.client_id = o.client_id AND t.consumed_at IS NULL AND o.consumed_at IS NULL
      AND (o.issued_at, o.ticket_hash) > (t.issued_at, t.ticket_hash);

CREATE UNIQUE INDEX IF NOT EXISTS speed_race_tickets_live_uidx ON speed_race_tickets (client_id) WHERE consumed_at IS NULL;

UPDATE speed_bests b SET runs_hash = NULL
    WHERE b.runs_hash IS NOT NULL AND EXISTS (
      SELECT 1 FROM speed_bests o
       WHERE o.track = b.track AND o.runs_hash = b.runs_hash
         AND (COALESCE(o.updated_at, 'epoch'::timestamp), o.client_id) < (COALESCE(b.updated_at, 'epoch'::timestamp), b.client_id)
    );

CREATE UNIQUE INDEX IF NOT EXISTS speed_bests_runs_hash_uidx ON speed_bests (track, runs_hash) WHERE runs_hash IS NOT NULL;
