// Friends. You share your invite code (the one that already earns Gold when a friend joins); whoever types it
// is your friend, and you are theirs. Only accounts that signed in can have friends: a guest has no name to be found by.
//
//   GET  /api/friends?client_id=…            → { code, friends: [{ code, name, best_score, best_distance, speed: { sakura, neon, saigon } }] }
//   POST /api/friends/add    { client_id, code }   → { ok, already?, friend }
//   POST /api/friends/remove { client_id, code }   → { ok }
const { Router } = require('express')
const { dbQuery } = require('../db/client')
const { authorise } = require('../db/session')
const { ensureShopSchema } = require('../db/ensure')
const { hit } = require('../lib/limits')
const { inviteCode, profileIdFromCode } = require('../lib/inviteCode')

const MAX_FRIENDS = 100
const router = Router()
router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store')
  next()
})

const cleanClientId = (value) => {
  const id = String(value ?? '').trim()
  return id.startsWith('arc:') && id.length >= 6 && id.length <= 80 ? id : null
}

async function ready(res) {
  if (await ensureShopSchema()) return true
  res.status(503).json({ error: 'friends_unavailable' })
  return false
}

const view = (r) => ({
  code: inviteCode(r.id),
  name: r.name,
  best_score: Number(r.best_score),
  best_distance: Number(r.best_distance),
  speed: {
    sakura: r.sakura === null ? null : Number(r.sakura),
    neon: r.neon === null ? null : Number(r.neon),
    saigon: r.saigon === null || r.saigon === undefined ? null : Number(r.saigon),
  },
})

async function listFor(clientId) {
  const { rows } = await dbQuery(
    `SELECT p.id, p.name,
            COALESCE((SELECT MAX(score) FROM runner_runs r WHERE r.client_id = f.friend_id AND r.verified), 0) AS best_score,
            COALESCE((SELECT MAX(distance_m) FROM runner_runs r WHERE r.client_id = f.friend_id AND r.verified), 0) AS best_distance,
            (SELECT time_ms FROM speed_bests s WHERE s.client_id = f.friend_id AND s.track = 'sakura') AS sakura,
            (SELECT time_ms FROM speed_bests s WHERE s.client_id = f.friend_id AND s.track = 'neon') AS neon,
            (SELECT time_ms FROM speed_bests s WHERE s.client_id = f.friend_id AND s.track = 'saigon') AS saigon
       FROM friends f JOIN runner_profiles p ON p.client_id = f.friend_id
      WHERE f.client_id = $1
      ORDER BY f.created_at DESC
      LIMIT ${MAX_FRIENDS}`,
    [clientId]
  )
  return rows.map(view)
}

router.get('/', async (req, res) => {
  const clientId = cleanClientId(req.query.client_id)
  if (!clientId) return res.status(400).json({ error: 'sign_in_needed' })
  if (!(await ready(res))) return
  try {
    const mine = await dbQuery('SELECT id FROM runner_profiles WHERE client_id = $1', [clientId])
    res.json({ code: mine.rows[0] ? inviteCode(mine.rows[0].id) : null, friends: await listFor(clientId) })
  } catch (error) {
    console.error('friends list failed', error)
    res.status(500).json({ error: 'server_error' })
  }
})

router.post('/add', async (req, res) => {
  const clientId = cleanClientId(req.body?.client_id)
  if (!clientId) return res.status(400).json({ error: 'sign_in_needed' })
  const { ok, error } = await authorise(req, clientId)
  if (!ok) return res.status(401).json({ error })
  if (!(await hit(`friend:${clientId}`, 20, 60)).ok) return res.status(429).json({ error: 'slow_down' })
  if (!(await ready(res))) return
  const id = profileIdFromCode(req.body?.code)
  if (!id) return res.status(400).json({ error: 'bad_code' })
  try {
    const found = await dbQuery('SELECT id, client_id, name FROM runner_profiles WHERE id = $1', [id])
    const friend = found.rows[0]
    if (!friend || !friend.client_id.startsWith('arc:')) return res.status(404).json({ error: 'not_found' })
    if (friend.client_id === clientId) return res.status(400).json({ error: 'self' })
    const count = await dbQuery('SELECT COUNT(*)::int AS n FROM friends WHERE client_id = $1', [clientId])
    const already = await dbQuery('SELECT 1 FROM friends WHERE client_id = $1 AND friend_id = $2', [clientId, friend.client_id])
    if (already.rows[0]) return res.json({ ok: true, already: true, friend: { code: inviteCode(friend.id), name: friend.name } })
    if (count.rows[0].n >= MAX_FRIENDS) return res.status(409).json({ error: 'limit' })
    await dbQuery(
      `INSERT INTO friends (client_id, friend_id) VALUES ($1, $2), ($2, $1) ON CONFLICT DO NOTHING`,
      [clientId, friend.client_id]
    )
    res.json({ ok: true, already: false, friend: { code: inviteCode(friend.id), name: friend.name } })
  } catch (error) {
    console.error('friend add failed', error)
    res.status(500).json({ error: 'server_error' })
  }
})

router.post('/remove', async (req, res) => {
  const clientId = cleanClientId(req.body?.client_id)
  if (!clientId) return res.status(400).json({ error: 'sign_in_needed' })
  const { ok, error } = await authorise(req, clientId)
  if (!ok) return res.status(401).json({ error })
  if (!(await ready(res))) return
  const id = profileIdFromCode(req.body?.code)
  if (!id) return res.status(400).json({ error: 'bad_code' })
  try {
    const found = await dbQuery('SELECT client_id FROM runner_profiles WHERE id = $1', [id])
    if (found.rows[0]) {
      await dbQuery(
        `DELETE FROM friends WHERE (client_id = $1 AND friend_id = $2) OR (client_id = $2 AND friend_id = $1)`,
        [clientId, found.rows[0].client_id]
      )
    }
    res.json({ ok: true })
  } catch (error) {
    console.error('friend remove failed', error)
    res.status(500).json({ error: 'server_error' })
  }
})

module.exports = router
