// Progression: the season track, hero mastery, collections and the community goal.
//
//   GET  /api/progress?client_id=…   → everything the Progress sheet shows
//   POST /api/progress/claim         { client_id, kind, … }  (season | hero | collection | community)
const { Router } = require('express')
const { authorise } = require('../db/session')
const { ensureShopSchema } = require('../db/ensure')
const { progressState, claim } = require('../lib/progress')
const { hit } = require('../lib/limits')

const router = Router()
router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store')
  next()
})

const cleanClientId = (value) => {
  const id = String(value ?? '').trim()
  return id.length >= 6 && id.length <= 80 ? id : null
}

router.get('/', async (req, res) => {
  const clientId = cleanClientId(req.query.client_id)
  if (!clientId) return res.status(400).json({ error: 'invalid_client_id' })
  try {
    if (!(await ensureShopSchema())) return res.status(503).json({ error: 'progress_unavailable' })
    res.json(await progressState(clientId))
  } catch (error) {
    console.error('[progress] state failed', error)
    res.status(500).json({ error: 'progress_unavailable' })
  }
})

router.post('/claim', async (req, res) => {
  const clientId = cleanClientId(req.body?.client_id)
  if (!clientId) return res.status(400).json({ error: 'invalid_client_id' })
  try {
    if (!(await ensureShopSchema())) return res.status(503).json({ error: 'progress_unavailable' })
    const { ok, error } = await authorise(req, clientId)
    if (!ok) return res.status(401).json({ error })
    if (!(await hit(`claim:${clientId}`, 60, 60)).ok) return res.status(429).json({ error: 'slow_down' })
    const outcome = await claim(clientId, req.body ?? {})
    if (outcome.error) return res.status(outcome.status ?? 400).json({ error: outcome.error })
    res.json({ reward: outcome.reward, state: await progressState(clientId) })
  } catch (error) {
    console.error('[progress] claim failed', error)
    res.status(500).json({ error: 'claim_failed' })
  }
})

module.exports = router
