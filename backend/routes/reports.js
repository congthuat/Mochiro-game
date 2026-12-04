// Reports: a player flags a name, a team or a gift note that should not be there.
//
//   POST /api/reports              { client_id, kind: 'player' | 'team' | 'gift', target, note? }
//   GET  /api/reports?key=…        the latest reports (needs ANALYTICS_ADMIN_KEY), for whoever moderates
const { Router } = require('express')
const { timingSafeEqual } = require('node:crypto')
const { dbQuery } = require('../db/client')
const { authorise } = require('../db/session')
const { ensureShopSchema } = require('../db/ensure')
const { hit } = require('../lib/limits')

const router = Router()
const KINDS = new Set(['player', 'team', 'gift'])
const PER_DAY = 8

const clean = (value, max) =>
  String(value ?? '')
    .replace(/[\u0000-\u001f<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)

router.post('/', async (req, res) => {
  const clientId = String(req.body?.client_id ?? '').trim()
  const kind = String(req.body?.kind ?? '')
  const target = clean(req.body?.target, 60)
  if (clientId.length < 6 || clientId.length > 80 || !KINDS.has(kind) || target.length < 1) return res.status(400).json({ error: 'invalid_report' })
  try {
    if (!(await ensureShopSchema())) return res.status(503).json({ error: 'reports_unavailable' })
    const { ok, error } = await authorise(req, clientId)
    if (!ok) return res.status(401).json({ error })
    if (!(await hit(`report:${clientId}`, PER_DAY, 86_400)).ok) return res.status(429).json({ error: 'slow_down' })
    await dbQuery('INSERT INTO runner_reports (reporter, kind, target, note) VALUES ($1, $2, $3, $4)', [clientId, kind, target, clean(req.body?.note, 200)])
    res.json({ received: true })
  } catch (error) {
    console.error('[reports] failed', error)
    res.status(500).json({ error: 'reports_unavailable' })
  }
})

router.get('/', async (req, res) => {
  const secret = process.env.ANALYTICS_ADMIN_KEY
  if (!secret) return res.status(404).json({ error: 'not_found' })
  const given = Buffer.from(String(req.query.key ?? ''))
  const want = Buffer.from(secret)
  if (given.length !== want.length || !timingSafeEqual(given, want)) return res.status(403).json({ error: 'forbidden' })
  try {
    if (!(await ensureShopSchema())) return res.status(503).json({ error: 'reports_unavailable' })
    const { rows } = await dbQuery('SELECT id, kind, target, note, created_at FROM runner_reports ORDER BY id DESC LIMIT 100')
    res.json({ reports: rows })
  } catch (error) {
    console.error('[reports] list failed', error)
    res.status(500).json({ error: 'reports_unavailable' })
  }
})

module.exports = router
