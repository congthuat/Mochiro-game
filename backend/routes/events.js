// Anonymous usage events: how many sessions open the game, start a run, open the shop, buy.
// There is no player id, no wallet and no name in an event: only a random id that lives for one
// browser session, the event name and a few small numbers. Players can switch it off in Settings
// (and a browser sending Do Not Track never sends anything).
//
//   POST /api/events              { sid, events: [{ name, props? }] }
//   GET  /api/events/summary?key  counts, the session funnel and the top errors (needs ANALYTICS_ADMIN_KEY)
const { Router } = require('express')
const { timingSafeEqual } = require('node:crypto')
const { dbQuery } = require('../db/client')
const { ensureShopSchema } = require('../db/ensure')

const router = Router()

const ALLOWED = new Set(['app_open', 'run_start', 'run_end', 'panel_open', 'purchase', 'claim', 'gift_sent', 'ghost_pick', 'team_action', 'client_error'])
const MAX_EVENTS = 20
const MAX_PROPS = 400
const RETENTION_DAYS = 60
const PER_MINUTE = 120

// A small per-address allowance so one browser cannot flood the table.
const buckets = new Map()
function allowed(ip) {
  const minute = Math.floor(Date.now() / 60_000)
  const entry = buckets.get(ip)
  if (!entry || entry.minute !== minute) {
    if (buckets.size > 5000) buckets.clear()
    buckets.set(ip, { minute, n: 1 })
    return true
  }
  entry.n += 1
  return entry.n <= PER_MINUTE
}

router.post('/', async (req, res) => {
  const sid = String(req.body?.sid ?? '')
  const events = Array.isArray(req.body?.events) ? req.body.events.slice(0, MAX_EVENTS) : []
  if (!/^[a-z0-9]{8,40}$/i.test(sid) || events.length === 0) return res.status(400).json({ error: 'invalid_events' })
  if (!allowed(req.ip ?? 'unknown')) return res.status(429).json({ error: 'rate_limited' })
  const rows = []
  for (const event of events) {
    const name = String(event?.name ?? '')
    if (!ALLOWED.has(name)) continue
    let props = '{}'
    try {
      const text = JSON.stringify(event.props && typeof event.props === 'object' ? event.props : {})
      if (text.length <= MAX_PROPS) props = text
    } catch {
      // Unserialisable props are dropped; the event still counts.
    }
    rows.push([name, sid, props])
  }
  if (rows.length === 0) return res.json({ stored: 0 })
  try {
    if (!(await ensureShopSchema())) return res.json({ stored: 0 })
    const values = rows.map((_, i) => `($${i * 3 + 1}, $${i * 3 + 2}, $${i * 3 + 3})`).join(', ')
    await dbQuery(`INSERT INTO runner_events (name, sid, props) VALUES ${values}`, rows.flat())
    // Old events leave on their own: one request in a hundred sweeps.
    if (Math.random() < 0.01) await dbQuery(`DELETE FROM runner_events WHERE created_at < NOW() - INTERVAL '${RETENTION_DAYS} days'`)
    res.json({ stored: rows.length })
  } catch (error) {
    console.error('[events] store failed', error)
    res.status(500).json({ error: 'events_unavailable' })
  }
})

function keyOk(given) {
  const secret = process.env.ANALYTICS_ADMIN_KEY
  if (!secret || typeof given !== 'string') return false
  const a = Buffer.from(given)
  const b = Buffer.from(secret)
  return a.length === b.length && timingSafeEqual(a, b)
}

router.get('/summary', async (req, res) => {
  // Without a configured key the endpoint does not exist.
  if (!process.env.ANALYTICS_ADMIN_KEY) return res.status(404).json({ error: 'not_found' })
  if (!keyOk(req.query.key)) return res.status(403).json({ error: 'forbidden' })
  try {
    if (!(await ensureShopSchema())) return res.status(503).json({ error: 'events_unavailable' })
    const counts = {}
    for (const days of [1, 7, 30]) {
      const { rows } = await dbQuery(
        `SELECT name, COUNT(*)::int AS n FROM runner_events WHERE created_at > NOW() - ($1 || ' days')::interval GROUP BY name ORDER BY n DESC`,
        [String(days)]
      )
      counts[`${days}d`] = Object.fromEntries(rows.map((r) => [r.name, r.n]))
    }
    // The funnel is in sessions: how many reached each step in the last week.
    const { rows: funnel } = await dbQuery(
      `SELECT name, COUNT(DISTINCT sid)::int AS sessions FROM runner_events
        WHERE created_at > NOW() - INTERVAL '7 days' AND name IN ('app_open', 'run_start', 'run_end', 'panel_open', 'purchase')
        GROUP BY name`
    )
    const { rows: errors } = await dbQuery(
      `SELECT props::jsonb ->> 'msg' AS msg, COUNT(*)::int AS n, COUNT(DISTINCT sid)::int AS sessions
         FROM runner_events WHERE name = 'client_error' AND created_at > NOW() - INTERVAL '7 days'
        GROUP BY 1 ORDER BY n DESC LIMIT 10`
    )
    res.json({ counts, funnel: Object.fromEntries(funnel.map((r) => [r.name, r.sessions])), errors })
  } catch (error) {
    console.error('[events] summary failed', error)
    res.status(500).json({ error: 'events_unavailable' })
  }
})

module.exports = router
