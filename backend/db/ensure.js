// Self-migrating schema for the shop.
//
// Production reads and writes its own Neon database and nothing syncs schema.js into it (see
// DEPLOY.md), so a new table or column would take the whole feature down until somebody ran SQL
// by hand. Everything the shop needs is created here instead, with IF NOT EXISTS, the first time
// it is used. Callers get `false` (not an exception) when the database refuses, and fall back to
// the behaviour they had before the shop existed.
const { dbQuery } = require('./client')

const STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS runner_inventory (
     client_id text NOT NULL,
     item_id text NOT NULL,
     qty integer NOT NULL DEFAULT 0,
     updated_at timestamp DEFAULT NOW(),
     PRIMARY KEY (client_id, item_id)
   )`,
  `CREATE TABLE IF NOT EXISTS runner_purchases (
     id serial PRIMARY KEY,
     client_id text NOT NULL,
     item_id text NOT NULL,
     qty integer NOT NULL DEFAULT 1,
     currency text NOT NULL,
     gold bigint NOT NULL DEFAULT 0,
     usdc text,
     tx_hash text UNIQUE,
     created_at timestamp DEFAULT NOW()
   )`,
  `CREATE INDEX IF NOT EXISTS runner_purchases_client_idx ON runner_purchases (client_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS runner_claims (
     client_id text NOT NULL,
     claim_key text NOT NULL,
     created_at timestamp DEFAULT NOW(),
     PRIMARY KEY (client_id, claim_key)
   )`,
  `CREATE TABLE IF NOT EXISTS runner_season_xp (
     client_id text NOT NULL,
     season_key text NOT NULL,
     xp integer NOT NULL DEFAULT 0,
     PRIMARY KEY (client_id, season_key)
   )`,
  `CREATE TABLE IF NOT EXISTS runner_hero_xp (
     client_id text NOT NULL,
     hero text NOT NULL,
     xp integer NOT NULL DEFAULT 0,
     PRIMARY KEY (client_id, hero)
   )`,
  `CREATE TABLE IF NOT EXISTS runner_gifts (
     id serial PRIMARY KEY,
     from_client text NOT NULL,
     from_name text NOT NULL,
     to_client text NOT NULL,
     item_id text NOT NULL,
     note text NOT NULL DEFAULT '',
     currency text NOT NULL,
     tx_hash text UNIQUE,
     created_at timestamp DEFAULT NOW(),
     claimed_at timestamp
   )`,
  `CREATE INDEX IF NOT EXISTS runner_gifts_to_idx ON runner_gifts (to_client, claimed_at)`,
  `CREATE INDEX IF NOT EXISTS runner_gifts_from_idx ON runner_gifts (from_client, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS runner_teams (
     id serial PRIMARY KEY,
     name text NOT NULL,
     code text NOT NULL UNIQUE,
     owner text NOT NULL,
     created_at timestamp DEFAULT NOW()
   )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS runner_teams_name_idx ON runner_teams (LOWER(name))`,
  `CREATE TABLE IF NOT EXISTS runner_team_members (
     client_id text PRIMARY KEY,
     team_id integer NOT NULL,
     joined_at timestamp DEFAULT NOW()
   )`,
  `CREATE INDEX IF NOT EXISTS runner_team_members_team_idx ON runner_team_members (team_id)`,
  `CREATE TABLE IF NOT EXISTS runner_ghosts (
     id serial PRIMARY KEY,
     client_id text NOT NULL UNIQUE,
     name text NOT NULL,
     hero text,
     score bigint NOT NULL DEFAULT 0,
     distance_m integer NOT NULL DEFAULT 0,
     samples text NOT NULL,
     updated_at timestamp DEFAULT NOW()
   )`,
  `CREATE INDEX IF NOT EXISTS runner_ghosts_score_idx ON runner_ghosts (score DESC)`,
  `CREATE TABLE IF NOT EXISTS runner_events (
     id bigserial PRIMARY KEY,
     name text NOT NULL,
     sid text NOT NULL,
     props text NOT NULL DEFAULT '{}',
     created_at timestamp DEFAULT NOW()
   )`,
  `CREATE INDEX IF NOT EXISTS runner_events_name_idx ON runner_events (name, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS runner_rate (
     key text PRIMARY KEY,
     window_start timestamptz NOT NULL DEFAULT NOW(),
     n integer NOT NULL DEFAULT 0
   )`,
  `CREATE TABLE IF NOT EXISTS runner_reports (
     id serial PRIMARY KEY,
     reporter text NOT NULL,
     kind text NOT NULL,
     target text NOT NULL,
     note text NOT NULL DEFAULT '',
     created_at timestamp DEFAULT NOW()
   )`,
  `CREATE INDEX IF NOT EXISTS runner_reports_created_idx ON runner_reports (created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS runner_hero_costume (
     client_id text NOT NULL,
     hero text NOT NULL,
     costume_id text NOT NULL,
     updated_at timestamp DEFAULT NOW(),
     PRIMARY KEY (client_id, hero)
   )`,
  `CREATE TABLE IF NOT EXISTS runner_hero_slots (
     client_id text NOT NULL,
     hero text NOT NULL,
     slot text NOT NULL,
     item_id text NOT NULL,
     updated_at timestamp DEFAULT NOW(),
     PRIMARY KEY (client_id, hero, slot)
   )`,
  `CREATE TABLE IF NOT EXISTS speed_bests (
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
   )`,
  `CREATE INDEX IF NOT EXISTS speed_bests_track_time_idx ON speed_bests (track, time_ms)`,
  `CREATE TABLE IF NOT EXISTS speed_races (
     id serial PRIMARY KEY,
     client_id text NOT NULL,
     track text NOT NULL,
     mode text NOT NULL,
     place integer NOT NULL,
     total integer NOT NULL,
     created_at timestamp DEFAULT NOW()
   )`,
  `CREATE INDEX IF NOT EXISTS speed_races_client_idx ON speed_races (client_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS friends (
     client_id text NOT NULL,
     friend_id text NOT NULL,
     created_at timestamp DEFAULT NOW(),
     PRIMARY KEY (client_id, friend_id)
   )`,
  `ALTER TABLE runner_rate ADD COLUMN IF NOT EXISTS last_grant integer NOT NULL DEFAULT 0`,
  `CREATE TABLE IF NOT EXISTS speed_race_tickets (
     ticket_hash text PRIMARY KEY,
     client_id text NOT NULL,
     track text NOT NULL,
     mode text NOT NULL,
     total integer NOT NULL,
     issued_at timestamptz NOT NULL DEFAULT NOW(),
     expires_at timestamptz NOT NULL,
     consumed_at timestamptz,
     place integer
   )`,
  `CREATE INDEX IF NOT EXISTS speed_race_tickets_client_idx ON speed_race_tickets (client_id, issued_at DESC)`,
  `ALTER TABLE speed_bests ADD COLUMN IF NOT EXISTS runs_hash text`,
  `CREATE INDEX IF NOT EXISTS speed_bests_runs_hash_idx ON speed_bests (track, runs_hash)`,
  // 009: the ticket carries the race seed and car, so the finish replay rebuilds
  // the exact grid. One live ticket per player and one board row per recording
  // are unique indexes, not hopes: the dedupes clear rows the old races left
  // behind (newest ticket wins; the earliest board row keeps the hash, later
  // copies fall back to the jsonb comparison) so the indexes can be created.
  `ALTER TABLE speed_race_tickets ADD COLUMN IF NOT EXISTS seed bigint`,
  `ALTER TABLE speed_race_tickets ADD COLUMN IF NOT EXISTS car text`,
  `DELETE FROM speed_race_tickets t USING speed_race_tickets o
    WHERE t.client_id = o.client_id AND t.consumed_at IS NULL AND o.consumed_at IS NULL
      AND (o.issued_at, o.ticket_hash) > (t.issued_at, t.ticket_hash)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS speed_race_tickets_live_uidx ON speed_race_tickets (client_id) WHERE consumed_at IS NULL`,
  `UPDATE speed_bests b SET runs_hash = NULL
    WHERE b.runs_hash IS NOT NULL AND EXISTS (
      SELECT 1 FROM speed_bests o
       WHERE o.track = b.track AND o.runs_hash = b.runs_hash
         AND (COALESCE(o.updated_at, 'epoch'::timestamp), o.client_id) < (COALESCE(b.updated_at, 'epoch'::timestamp), b.client_id)
    )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS speed_bests_runs_hash_uidx ON speed_bests (track, runs_hash) WHERE runs_hash IS NOT NULL`,
  // 010: the ticket carries the difficulty it was issued at (the replay and
  // the prize both follow it), online finishes claim exactly once per room
  // race, and Speed funnel events land in runner_events (no PII: session id
  // + small props, like the Run funnel).
  `ALTER TABLE speed_race_tickets ADD COLUMN IF NOT EXISTS difficulty text NOT NULL DEFAULT 'normal'`,
  `CREATE TABLE IF NOT EXISTS speed_online_claims (
     race_key text NOT NULL,
     client_id text NOT NULL,
     place integer NOT NULL,
     gold integer NOT NULL DEFAULT 0,
     created_at timestamptz NOT NULL DEFAULT NOW(),
     PRIMARY KEY (race_key, client_id)
   )`,
  // 011: stage 3 meta systems. The monthly online season board, per-car
  // mastery, and the once-a-week challenge claim (its primary key is the
  // reward cap). Public quick-join rooms are found through an expression
  // index on the room JSON, so matchmaking never scans every room.
  `CREATE TABLE IF NOT EXISTS speed_online_season (
     season_key text NOT NULL,
     client_id text NOT NULL,
     name text NOT NULL DEFAULT 'Racer',
     points integer NOT NULL DEFAULT 0,
     races integer NOT NULL DEFAULT 0,
     wins integer NOT NULL DEFAULT 0,
     updated_at timestamptz NOT NULL DEFAULT NOW(),
     PRIMARY KEY (season_key, client_id)
   )`,
  `CREATE INDEX IF NOT EXISTS speed_online_season_board_idx ON speed_online_season (season_key, points DESC)`,
  `CREATE TABLE IF NOT EXISTS speed_car_mastery (
     client_id text NOT NULL,
     car text NOT NULL,
     races integer NOT NULL DEFAULT 0,
     wins integer NOT NULL DEFAULT 0,
     drift_points bigint NOT NULL DEFAULT 0,
     updated_at timestamptz NOT NULL DEFAULT NOW(),
     PRIMARY KEY (client_id, car)
   )`,
  `CREATE TABLE IF NOT EXISTS speed_weekly_claims (
     client_id text NOT NULL,
     week_key text NOT NULL,
     gold integer NOT NULL DEFAULT 0,
     created_at timestamptz NOT NULL DEFAULT NOW(),
     PRIMARY KEY (client_id, week_key)
   )`,
  // 012: the official six-week season. Standings gain cup/weekly breakdown
  // columns (points stays the online part; the ranking sums all three), the
  // December/January monthly-board points fold into season 1 once, cup runs
  // are tracked server-side so only the best cup of a season scores, season
  // rewards claim exactly once by primary key, and Tet challenge claims are
  // capped the same way.
  `ALTER TABLE speed_online_season ADD COLUMN IF NOT EXISTS cup_points integer NOT NULL DEFAULT 0`,
  `ALTER TABLE speed_online_season ADD COLUMN IF NOT EXISTS weekly_points integer NOT NULL DEFAULT 0`,
  `INSERT INTO speed_online_season (season_key, client_id, name, points, races, wins)
     SELECT 's1', client_id, MAX(name), SUM(points), SUM(races), SUM(wins)
       FROM speed_online_season
      WHERE season_key IN ('2026-12', '2027-01')
      GROUP BY client_id
     ON CONFLICT (season_key, client_id) DO NOTHING`,
  `CREATE INDEX IF NOT EXISTS speed_online_season_total_idx ON speed_online_season (season_key, (points + cup_points + weekly_points) DESC)`,
  `CREATE TABLE IF NOT EXISTS speed_cup_season (
     client_id text NOT NULL,
     season_key text NOT NULL,
     cup_id text NOT NULL,
     stage integer NOT NULL DEFAULT 0,
     run_points integer NOT NULL DEFAULT 0,
     best_points integer NOT NULL DEFAULT 0,
     updated_at timestamptz NOT NULL DEFAULT NOW(),
     PRIMARY KEY (client_id, season_key, cup_id)
   )`,
  `CREATE TABLE IF NOT EXISTS speed_season_rewards (
     season_key text NOT NULL,
     client_id text NOT NULL,
     rank integer NOT NULL,
     points integer NOT NULL DEFAULT 0,
     gold integer NOT NULL DEFAULT 0,
     badge text NOT NULL,
     created_at timestamptz NOT NULL DEFAULT NOW(),
     PRIMARY KEY (season_key, client_id)
   )`,
  `CREATE TABLE IF NOT EXISTS speed_event_claims (
     client_id text NOT NULL,
     event_key text NOT NULL,
     challenge_id text NOT NULL,
     gold integer NOT NULL DEFAULT 0,
     created_at timestamptz NOT NULL DEFAULT NOW(),
     PRIMARY KEY (client_id, event_key, challenge_id)
   )`,
  `ALTER TABLE runner_profiles ADD COLUMN IF NOT EXISTS loadout text NOT NULL DEFAULT ','`,
  `ALTER TABLE runner_profiles ADD COLUMN IF NOT EXISTS eq_trail text`,
  `ALTER TABLE runner_profiles ADD COLUMN IF NOT EXISTS eq_pet text`,
  `ALTER TABLE runner_tickets ADD COLUMN IF NOT EXISTS boosts text NOT NULL DEFAULT ''`,
  `ALTER TABLE runner_runs ADD COLUMN IF NOT EXISTS boosted boolean NOT NULL DEFAULT false`,
  `CREATE TABLE IF NOT EXISTS payment_orders (
     order_id text PRIMARY KEY,
     client_id text NOT NULL,
     pack text NOT NULL,
     item text,
     gift text,
     usdc text NOT NULL,
     arc integer NOT NULL DEFAULT 0,
     season_key text NOT NULL,
     status text NOT NULL DEFAULT 'created',
     tx_hash text UNIQUE,
     expires_at timestamptz NOT NULL,
     created_at timestamptz NOT NULL DEFAULT NOW(),
     delivered_at timestamptz
   )`,
  `CREATE INDEX IF NOT EXISTS payment_orders_client_idx ON payment_orders (client_id, created_at DESC)`,
]

let pending = null

/** Resolves true once the shop schema exists, false if it could not be created. Memoised. */
function ensureShopSchema() {
  if (!pending) {
    pending = (async () => {
      for (const sql of STATEMENTS) await dbQuery(sql)
      return true
    })().catch((error) => {
      console.error('[shop] schema setup failed', error?.message ?? error)
      // Try again on a later request instead of staying broken until a restart.
      setTimeout(() => {
        pending = null
      }, 30_000).unref?.()
      return false
    })
  }
  return pending
}

module.exports = { ensureShopSchema, STATEMENTS }
