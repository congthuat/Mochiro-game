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
  `ALTER TABLE runner_profiles ADD COLUMN IF NOT EXISTS loadout text NOT NULL DEFAULT ','`,
  `ALTER TABLE runner_profiles ADD COLUMN IF NOT EXISTS eq_trail text`,
  `ALTER TABLE runner_profiles ADD COLUMN IF NOT EXISTS eq_pet text`,
  `ALTER TABLE runner_tickets ADD COLUMN IF NOT EXISTS boosts text NOT NULL DEFAULT ''`,
  `ALTER TABLE runner_runs ADD COLUMN IF NOT EXISTS boosted boolean NOT NULL DEFAULT false`,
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

module.exports = { ensureShopSchema }
