#!/usr/bin/env node
// Applies the SQL files in db/migrations, in order, once each.
//
//   DATABASE_URL=postgres://… node scripts/migrate.js            # apply what is missing
//   DATABASE_URL=postgres://… node scripts/migrate.js --status   # list what is applied
//
// Each file runs in its own transaction and is recorded in schema_migrations, so a failed file
// leaves nothing half-done and a finished one is never run twice. Run it against Neon before a
// deploy that needs new tables (the app also creates them on first use as a fallback, but a
// planned migration avoids ALTER TABLE locks while players are on).
const fs = require('node:fs')
const path = require('node:path')
const { Client } = require('pg')

const url = (process.env.DATABASE_URL || process.env.POSTGRES_URL || '').replace(/([?&])sslmode=require\b/, '$1sslmode=verify-full')
if (!url) {
  console.error('Set DATABASE_URL (or POSTGRES_URL) first.')
  process.exit(1)
}

const dir = path.join(__dirname, '..', 'db', 'migrations')
const files = fs.readdirSync(dir).filter((f) => /^\d+_.+\.sql$/.test(f)).sort()

;(async () => {
  const client = new Client({ connectionString: url })
  await client.connect()
  try {
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (id text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT NOW())')
    const done = new Set((await client.query('SELECT id FROM schema_migrations')).rows.map((r) => r.id))
    if (process.argv.includes('--status')) {
      for (const f of files) console.log(done.has(f) ? 'applied ' : 'PENDING ', f)
      return
    }
    for (const f of files) {
      if (done.has(f)) continue
      console.log('applying', f)
      await client.query('BEGIN')
      try {
        await client.query(fs.readFileSync(path.join(dir, f), 'utf8'))
        await client.query('INSERT INTO schema_migrations (id) VALUES ($1)', [f])
        await client.query('COMMIT')
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      }
    }
    console.log('up to date')
  } finally {
    await client.end()
  }
})().catch((error) => {
  console.error('migration failed:', error.message)
  process.exit(1)
})
