// Ghosts: the best run of a player, replayed as a see-through runner in someone else's run.
//
//   GET /api/ghosts?client_id=…   → { mine, top }   (your ghost, and the best ones of the week)
//   GET /api/ghosts/:id           → { id, name, hero, score, samples }
// The run itself is stored by routes/runner.js when a verified, boost-free run beats the old one.
const { Router } = require('express')
const { dbQuery } = require('../db/client')
const { ensureShopSchema } = require('../db/ensure')
const { communityWeek } = require('../lib/seasons')

const router = Router()
router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store')
  next()
})

const meta = (r) => ({ id: Number(r.id), name: r.name, hero: r.hero, score: Number(r.score), distance: Number(r.distance_m) })

router.get('/', async (req, res) => {
  const clientId = String(req.query.client_id ?? '').trim()
  try {
    if (!(await ensureShopSchema())) return res.json({ mine: null, top: [] })
    const week = communityWeek()
    const [mine, top] = await Promise.all([
      clientId
        ? dbQuery('SELECT id, name, hero, score, distance_m FROM runner_ghosts WHERE client_id = $1', [clientId])
        : { rows: [] },
      dbQuery(
        `SELECT id, name, hero, score, distance_m FROM runner_ghosts WHERE updated_at >= $1 AND client_id <> $2 ORDER BY score DESC LIMIT 8`,
        [new Date(week.start), clientId || '-']
      ),
    ])
    res.json({ mine: mine.rows[0] ? meta(mine.rows[0]) : null, top: top.rows.map(meta) })
  } catch (error) {
    console.error('[ghosts] list failed', error)
    res.status(500).json({ error: 'ghosts_unavailable' })
  }
})

router.get('/:id', async (req, res) => {
  const id = Number(req.params.id)
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'invalid_id' })
  try {
    if (!(await ensureShopSchema())) return res.status(503).json({ error: 'ghosts_unavailable' })
    const { rows } = await dbQuery('SELECT id, name, hero, score, distance_m, samples FROM runner_ghosts WHERE id = $1', [id])
    if (!rows[0]) return res.status(404).json({ error: 'no_such_ghost' })
    res.set('Cache-Control', 'public, max-age=300')
    res.json({ ...meta(rows[0]), samples: JSON.parse(rows[0].samples) })
  } catch (error) {
    console.error('[ghosts] load failed', error)
    res.status(500).json({ error: 'ghosts_unavailable' })
  }
})

module.exports = router
