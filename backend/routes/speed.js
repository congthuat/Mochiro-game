// Mochi Speed: the checked time-trial board.
//
//   GET  /api/speed/board?track=sakura&client_id=…   → { track, top: [{ rank, name, hero, time_ms, best_lap_ms }], mine }
//   GET  /api/speed/ghost?track=sakura&rank=1        → { name, time_ms, runs }  (the inputs; the browser plays them as a ghost)
//   POST /api/speed/run  { client_id, track, car, hero, time, runs }   → the time the server got, and whether it is a best
//   POST /api/speed/finish { client_id, track, mode, place, total }    → a race finished: counts for the quests and gives season XP
// A run is only believed after the server has played its inputs again (see lib/speedRuns.js).
const { Router } = require('express')
const { dbQuery } = require('../db/client')
const { authorise } = require('../db/session')
const { ensureShopSchema } = require('../db/ensure')
const { hit, takeDaily } = require('../lib/limits')
const { checkRun, HEROES, TRACK_IDS } = require('../lib/speedRuns')
const { awardFlatXp } = require('../lib/progress')
const { payGold } = require('../lib/inventory')

const MODES = new Set(['speed', 'items', 'trial', 'drift'])
/** Races that count towards the quests in a day. A race against the machine proves little, so the allowance is modest. */
const RACES_PER_DAY = 20
const XP_PER_RACE = 15
const XP_PER_WIN = 15

const router = Router()
router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store')
  next()
})

const cleanTrack = (value) => (TRACK_IDS.includes(String(value)) ? String(value) : null)
const cleanClientId = (value) => {
  const id = String(value ?? '').trim()
  return id.length >= 6 && id.length <= 80 ? id : null
}

async function ready(res) {
  if (await ensureShopSchema()) return true
  res.status(503).json({ error: 'speed_unavailable' })
  return false
}

const row = (r, i) => ({ rank: i + 1, name: r.name, hero: r.hero, time_ms: Number(r.time_ms), best_lap_ms: r.best_lap_ms === null ? null : Number(r.best_lap_ms), car: r.car })

router.get('/board', async (req, res) => {
  const track = cleanTrack(req.query.track)
  if (!track) return res.status(400).json({ error: 'unknown_track' })
  const clientId = cleanClientId(req.query.client_id)
  try {
    if (!(await ready(res))) return
    const top = await dbQuery('SELECT name, hero, time_ms, best_lap_ms, car FROM speed_bests WHERE track = $1 ORDER BY time_ms ASC, updated_at ASC LIMIT 20', [track])
    let mine = null
    if (clientId) {
      const own = await dbQuery('SELECT time_ms, best_lap_ms FROM speed_bests WHERE client_id = $1 AND track = $2', [clientId, track])
      if (own.rows[0]) {
        const ahead = await dbQuery('SELECT count(*)::int AS n FROM speed_bests WHERE track = $1 AND time_ms < $2', [track, own.rows[0].time_ms])
        mine = { rank: ahead.rows[0].n + 1, time_ms: Number(own.rows[0].time_ms), best_lap_ms: own.rows[0].best_lap_ms === null ? null : Number(own.rows[0].best_lap_ms) }
      }
    }
    res.json({ track, top: top.rows.map(row), mine })
  } catch (error) {
    console.error('[speed] board failed', error)
    res.status(500).json({ error: 'speed_unavailable' })
  }
})

router.get('/ghost', async (req, res) => {
  const track = cleanTrack(req.query.track)
  if (!track) return res.status(400).json({ error: 'unknown_track' })
  const rank = Math.min(20, Math.max(1, Math.floor(Number(req.query.rank) || 1)))
  try {
    if (!(await ready(res))) return
    const { rows } = await dbQuery('SELECT name, time_ms, car, runs FROM speed_bests WHERE track = $1 ORDER BY time_ms ASC, updated_at ASC OFFSET $2 LIMIT 1', [track, rank - 1])
    if (!rows[0]) return res.status(404).json({ error: 'no_ghost' })
    res.json({ name: rows[0].name, time_ms: Number(rows[0].time_ms), car: rows[0].car, runs: rows[0].runs })
  } catch (error) {
    console.error('[speed] ghost failed', error)
    res.status(500).json({ error: 'speed_unavailable' })
  }
})

router.post('/run', async (req, res) => {
  const clientId = cleanClientId(req.body?.client_id)
  if (!clientId) return res.status(400).json({ error: 'invalid_client_id' })
  const track = cleanTrack(req.body?.track)
  if (!track) return res.status(400).json({ error: 'unknown_track' })
  try {
    if (!(await ready(res))) return
    const { ok, error } = await authorise(req, clientId)
    if (!ok) return res.status(401).json({ error })
    // Playing a run again costs the server a moment, so it is rationed.
    if (!(await hit(`speed:${clientId}`, 12, 60)).ok) return res.status(429).json({ error: 'slow_down' })
    const checked = checkRun({ track, car: String(req.body?.car ?? 'mochi'), runs: req.body?.runs, claimed: req.body?.time })
    if (!checked.ok) return res.status(422).json({ error: checked.error })
    const timeMs = Math.round(checked.time * 1000)
    const lapMs = checked.bestLap === null ? null : Math.round(checked.bestLap * 1000)
    const hero = HEROES.has(String(req.body?.hero)) ? String(req.body.hero) : null
    await dbQuery(`INSERT INTO runner_profiles (client_id, name) VALUES ($1, 'Runner') ON CONFLICT (client_id) DO NOTHING`, [clientId])
    const prof = await dbQuery('SELECT name FROM runner_profiles WHERE client_id = $1', [clientId])
    const saved = await dbQuery(
      `INSERT INTO speed_bests (client_id, track, time_ms, best_lap_ms, name, hero, car, runs)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
       ON CONFLICT (client_id, track) DO UPDATE SET time_ms = EXCLUDED.time_ms, best_lap_ms = EXCLUDED.best_lap_ms, name = EXCLUDED.name,
         hero = EXCLUDED.hero, car = EXCLUDED.car, runs = EXCLUDED.runs, updated_at = NOW()
       WHERE speed_bests.time_ms > EXCLUDED.time_ms
       RETURNING time_ms`,
      [clientId, track, timeMs, lapMs, prof.rows[0]?.name ?? 'Racer', hero, String(req.body?.car ?? 'mochi'), JSON.stringify(req.body.runs)]
    )
    const best = await dbQuery('SELECT time_ms FROM speed_bests WHERE client_id = $1 AND track = $2', [clientId, track])
    const ahead = await dbQuery('SELECT count(*)::int AS n FROM speed_bests WHERE track = $1 AND time_ms < $2', [track, best.rows[0].time_ms])
    res.json({ ok: true, time_ms: timeMs, new_best: saved.rows.length > 0, best_ms: Number(best.rows[0].time_ms), rank: ahead.rows[0].n + 1 })
  } catch (error) {
    console.error('[speed] run failed', error)
    res.status(500).json({ error: 'speed_write_failed' })
  }
})

/** Gold for finishing first, second ... a time trial pays the same small amount, and no more than GOLD_PER_DAY a day. */
const PRIZES = [150, 100, 70, 40, 20, 10]
const TRIAL_PRIZE = 20
/** Sài Gòn's lap runs about a fifth longer on the clock, so its prizes scale to match. */
const TRACK_PRIZE_SCALE = { saigon: 1.25 }
const GOLD_PER_DAY = 1000

router.post('/finish', async (req, res) => {
  const clientId = cleanClientId(req.body?.client_id)
  if (!clientId) return res.status(400).json({ error: 'invalid_client_id' })
  const track = cleanTrack(req.body?.track)
  const mode = String(req.body?.mode ?? '')
  const total = Math.floor(Number(req.body?.total))
  const place = Math.floor(Number(req.body?.place))
  if (!track || !MODES.has(mode) || !(total >= 1 && total <= 8) || !(place >= 1 && place <= total)) return res.status(400).json({ error: 'bad_race' })
  try {
    if (!(await ready(res))) return
    const { ok, error } = await authorise(req, clientId)
    if (!ok) return res.status(401).json({ error })
    if (!(await hit(`speedfin:${clientId}`, 30, 3600)).ok) return res.status(429).json({ error: 'slow_down' })
    const today = new Date().toISOString().slice(0, 10)
    const done = await dbQuery(`SELECT count(*)::int AS n FROM speed_races WHERE client_id = $1 AND created_at >= $2`, [clientId, `${today}T00:00:00Z`])
    if (done.rows[0].n >= RACES_PER_DAY) return res.json({ counted: false, reason: 'daily_limit' })
    await dbQuery('INSERT INTO speed_races (client_id, track, mode, place, total) VALUES ($1, $2, $3, $4, $5)', [clientId, track, mode, place, total])
    const win = place === 1 && total >= 2
    const gain = await awardFlatXp(clientId, XP_PER_RACE + (win ? XP_PER_WIN : 0))
    // Gold for the finish. The races against the AI are the player's own word, so the prizes are small and capped for the day.
    const prize = Math.round((mode === 'trial' || mode === 'drift' ? TRIAL_PRIZE : PRIZES[Math.min(place, PRIZES.length) - 1]) * (TRACK_PRIZE_SCALE[track] ?? 1))
    const gold = await takeDaily(clientId, 'speedgold', prize, GOLD_PER_DAY)
    const bank = gold > 0 ? await payGold(clientId, gold, `speed:${mode}:${place}`) : null
    res.json({ counted: true, win, xp: gain?.xp ?? 0, level: gain?.seasonLevel ?? null, levelBefore: gain?.seasonLevelBefore ?? null, gold, prize, bank })
  } catch (error) {
    console.error('[speed] finish failed', error)
    res.status(500).json({ error: 'speed_write_failed' })
  }
})

module.exports = router
