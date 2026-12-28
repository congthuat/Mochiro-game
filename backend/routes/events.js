// Anonymous usage events: how many sessions open the game, start a run, open the shop, buy.
// There is no player id, no wallet and no name in an event: only a random id that lives for one
// browser session, the event name and a few small numbers. Players can switch it off in Settings
// (and a browser sending Do Not Track never sends anything).
//
//   POST /api/events              { sid, events: [{ name, props? }] }
//   GET  /api/events/summary?key  counts, the session funnel and the top errors (needs ANALYTICS_ADMIN_KEY)
const { Router } = require('express')
const { dbQuery } = require('../db/client')
const { ensureShopSchema } = require('../db/ensure')
const { clientIp, hit } = require('../lib/limits')
const { requireAdmin } = require('../lib/admin')

const router = Router()

const ALLOWED = new Set([
  'app_open', 'run_start', 'run_end', 'panel_open', 'purchase', 'claim', 'gift_sent', 'ghost_pick', 'team_action', 'client_error',
  // Mochi Speed funnel: lobby in, race started, race finished. Props are
  // track/mode/difficulty/place only — no player id, wallet or name.
  'speed_lobby', 'speed_start', 'speed_finish', 'speed_cup_start', 'speed_cup_finish',
])
const MAX_EVENTS = 20
const MAX_PROPS = 400
const RETENTION_DAYS = 60
const PER_MINUTE = 120

router.post('/', async (req, res) => {
  const sid = String(req.body?.sid ?? '')
  const events = Array.isArray(req.body?.events) ? req.body.events.slice(0, MAX_EVENTS) : []
  if (!/^[a-z0-9]{8,40}$/i.test(sid) || events.length === 0) return res.status(400).json({ error: 'invalid_events' })
  // The allowance is kept in the database: it has to hold across every serverless instance.
  if (!(await hit(`events:${clientIp(req)}`, PER_MINUTE, 60)).ok) return res.status(429).json({ error: 'rate_limited' })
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

router.get('/summary', async (req, res) => {
  // Without a configured key the endpoint does not exist.
  if (!requireAdmin(req, res)) return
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
        WHERE created_at > NOW() - INTERVAL '7 days' AND name IN ('app_open', 'run_start', 'run_end', 'panel_open', 'purchase', 'speed_lobby', 'speed_start', 'speed_finish', 'speed_cup_start', 'speed_cup_finish')
        GROUP BY name`
    )
    const { rows: errors } = await dbQuery(
      `SELECT props::jsonb ->> 'msg' AS msg, COUNT(*)::int AS n, COUNT(DISTINCT sid)::int AS sessions
         FROM runner_events WHERE name = 'client_error' AND created_at > NOW() - INTERVAL '7 days'
        GROUP BY 1 ORDER BY n DESC LIMIT 10`
    )
    // Cohort retention from gameplay itself: a player's cohort day is their first
    // recorded run/race (client_id, no wallet), and D<n> is the share of matured
    // cohorts active again exactly n days later. Aggregate only — no ids leave.
    const { rows: retentionRows } = await dbQuery(
      `WITH activity AS (
         SELECT client_id, (created_at AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS day FROM runner_runs
         UNION
         SELECT client_id, (created_at AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS day FROM speed_races
       ), firsts AS (
         SELECT client_id, MIN(day) AS cohort FROM activity GROUP BY client_id
       )
       SELECT offset_days,
              COUNT(*) FILTER (WHERE cohort + offset_days <= (NOW() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)::int AS eligible,
              COUNT(*) FILTER (WHERE cohort + offset_days <= (NOW() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AND EXISTS (
                SELECT 1 FROM activity a WHERE a.client_id = firsts.client_id AND a.day = firsts.cohort + offset_days
              ))::int AS retained
         FROM firsts, unnest(ARRAY[1, 7, 30]) AS offset_days
        WHERE cohort >= (NOW() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - 120
        GROUP BY offset_days ORDER BY offset_days`
    )
    const retention = {}
    for (const r of retentionRows) {
      retention[`d${r.offset_days}`] = {
        eligible: r.eligible,
        retained: r.retained,
        rate: r.eligible ? Math.round((r.retained / r.eligible) * 1000) / 1000 : null,
      }
    }
    res.json({ counts, funnel: Object.fromEntries(funnel.map((r) => [r.name, r.sessions])), errors, retention })
  } catch (error) {
    console.error('[events] summary failed', error)
    res.status(500).json({ error: 'events_unavailable' })
  }
})

module.exports = router
module.exports.ALLOWED = ALLOWED
