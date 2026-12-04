// Runs held for a person to look at (see REVIEW in runner.js). A held run is saved and its Gold is
// banked, but it stays off the public board until someone approves it here.
//
//   GET  /api/review                     the held runs, newest first, with the current top for context
//   POST /api/review  { id, action }     'approve' puts the run on the board, 'reject' keeps it off for good
//
// Both need the owner's key (ANALYTICS_ADMIN_KEY): header `Authorization: Bearer <key>` or `?key=`.
const { Router } = require('express')
const { dbQuery } = require('../db/client')
const { requireAdmin } = require('../lib/admin')

const router = Router()

router.get('/', async (req, res) => {
  if (!requireAdmin(req, res)) return
  try {
    const held = await dbQuery(
      `SELECT id, client_id, name, score, distance_m, duration_s, top_speed, best_combo, difficulty, created_at
         FROM runner_runs WHERE flag = 'review' AND verified = false ORDER BY id DESC LIMIT 100`,
    )
    const top = await dbQuery('SELECT COALESCE(MAX(score), 0)::bigint AS top FROM runner_runs WHERE verified = true')
    res.json({ topVerified: Number(top.rows[0]?.top ?? 0), held: held.rows })
  } catch (error) {
    console.error('[review] list failed', error)
    res.status(500).json({ error: 'review_unavailable' })
  }
})

router.post('/', async (req, res) => {
  if (!requireAdmin(req, res)) return
  const id = Number.parseInt(req.body?.id, 10)
  const action = String(req.body?.action ?? '')
  if (!Number.isInteger(id) || id < 1 || !['approve', 'reject'].includes(action)) return res.status(400).json({ error: 'invalid_review' })
  try {
    const { rows } =
      action === 'approve'
        ? await dbQuery(
            `UPDATE runner_runs SET verified = true, flag = NULL WHERE id = $1 AND flag = 'review' AND verified = false
             RETURNING id, name, score`,
            [id],
          )
        : await dbQuery(`UPDATE runner_runs SET flag = 'rejected' WHERE id = $1 AND flag = 'review' AND verified = false RETURNING id, name, score`, [id])
    if (!rows[0]) return res.status(404).json({ error: 'not_held' })
    res.json({ done: action, run: rows[0] })
  } catch (error) {
    console.error('[review] action failed', error)
    res.status(500).json({ error: 'review_unavailable' })
  }
})

module.exports = router
