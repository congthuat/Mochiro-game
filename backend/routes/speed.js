// Mochi Speed: the checked time-trial board, and race tickets for the offline rewards.
//
//   GET  /api/speed/board?track=sakura&client_id=…   → { track, top: [{ rank, name, hero, time_ms, best_lap_ms }], mine }
//   GET  /api/speed/ghost?track=sakura&rank=1        → { name, time_ms, runs }  (the inputs; the browser plays them as a ghost)
//   POST /api/speed/run    { client_id, track, car, hero, time, runs }        → the time the server got, and whether it is a best
//   POST /api/speed/start  { client_id, track, mode, total, car, difficulty? } → { ticket, seed, track, mode, total, difficulty, min_seconds, expires_at }
//   POST /api/speed/finish { client_id, ticket, car, runs, track?, mode?, total? } → a race finished: counts for the quests, season XP and Gold
//   GET  /api/speed/weekly?client_id=…             → this week's challenge and whether it is claimed
//   GET  /api/speed/mastery?client_id=…            → per-car mastery (races, wins, drift, badge level)
//   GET  /api/speed/season?client_id=…             → six-week season calendar, ranking (online + cup + weekly), rewards, badges
//   POST /api/speed/season/claim { client_id, season_key } → end-of-season Gold + badge, exactly once, server-ranked
//   GET  /api/speed/event?client_id=…&preview=1    → Tet event window, challenges and claims (preview shows, never pays)
//
// A run is only believed after the server has played its inputs again (see lib/speedRuns.js),
// in a car the player may actually drive, with inputs nobody else has already submitted.
// A race finish is only believed the same way: /start hands out a one-shot ticket bound to
// the track, mode, field size, car and a seed that fixes the rival grid; /finish replays
// the recording on that seed, takes the place from the replay (never the claim), spends
// the ticket exactly once, no sooner than the shortest believable race, and pays out in
// the same statement that spends it. Ticket + wait + claimed place pays nothing.
const { Router } = require('express')
const crypto = require('node:crypto')
const { dbQuery } = require('../db/client')
const { authorise } = require('../db/session')
const { ensureShopSchema } = require('../db/ensure')
const { hit } = require('../lib/limits')
const { checkRun, checkRace, HEROES, TRACK_IDS, LEGACY_CARS, SPECIAL_CARS, FREE_CARS } = require('../lib/speedRuns')
const { minTicketSeconds } = require('../lib/speedTracks')
const { seasonAt, seasonLevel } = require('../lib/seasons')
const { GOLD_PER_DAY, cleanDifficulty, offlinePrize } = require('../lib/speedRewards')
const { weeklyAt, weeklyMet, masteryLevel, WEEKLY_SEASON_POINTS, seasonCalendar, SEASON_REWARD_TIERS, seasonRewardFor, cupDef, cupPoints, cupSeasonDelta, tetAt, tetMet } = require('../lib/speedMeta')

const MODES = new Set(['speed', 'items', 'trial', 'drift'])
/** Races that count towards the quests in a day. A race against the machine proves little, so the allowance is modest. */
const RACES_PER_DAY = 20
const XP_PER_RACE = 15
const XP_PER_WIN = 15
/** Shared with Mochi Run (lib/progress.js): one daily season-XP allowance for both games. */
const DAILY_XP_CAP = 3000
/** A ticket lives long enough for a race and a slow results screen, not for stockpiling. */
const TICKET_TTL_MS = 30 * 60_000
const TICKET_RE = /^[0-9a-f]{64}$/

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
/** Field size by mode: a trial and drift practice are solo, a race is the six-car grid. */
const cleanTotal = (mode, value) => {
  const total = Math.floor(Number(value))
  if (mode === 'trial' || mode === 'drift') return total === 1 ? 1 : null
  return total >= 2 && total <= 6 ? total : null
}

async function ready(res) {
  if (await ensureShopSchema()) return true
  res.status(503).json({ error: 'speed_unavailable' })
  return false
}

/** Null when the player may drive this car, else the refusal to send. Legacy cars replay but take no new races. */
async function carRefusal(clientId, car) {
  if (LEGACY_CARS.has(car)) return { status: 403, error: 'car_not_owned' }
  if (SPECIAL_CARS.has(car)) {
    // Lạc Hồng was replaced by the VF9: its owners keep the car under the new name.
    const owned = await dbQuery(
      'SELECT 1 FROM runner_inventory WHERE client_id = $1 AND item_id = ANY($2) AND qty > 0',
      [clientId, car === 'vf9' ? ['car_vf9', 'car_lachong', 'car_vinbus'] : [`car_${car}`]]
    )
    return owned.rows[0] ? null : { status: 403, error: 'car_not_owned' }
  }
  return FREE_CARS.has(car) ? null : { status: 422, error: 'unknown_car' }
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
  const car = String(req.body?.car ?? '')
  try {
    if (!(await ready(res))) return
    const { ok, error } = await authorise(req, clientId)
    if (!ok) return res.status(401).json({ error })
    // Only a car the player may drive enters the board.
    const refusal = await carRefusal(clientId, car)
    if (refusal) return res.status(refusal.status).json({ error: refusal.error })
    // Playing a run again costs the server a moment, so it is rationed.
    if (!(await hit(`speed:${clientId}`, 12, 60)).ok) return res.status(429).json({ error: 'slow_down' })
    const checked = checkRun({ track, car, runs: req.body?.runs, claimed: req.body?.time })
    if (!checked.ok) return res.status(422).json({ error: checked.error })
    const timeMs = Math.round(checked.time * 1000)
    const lapMs = checked.bestLap === null ? null : Math.round(checked.bestLap * 1000)
    const hero = HEROES.has(String(req.body?.hero)) ? String(req.body.hero) : null
    // The ghost of a board run is public inputs; submitting somebody else's inputs as
    // your own run is a copy, however well it replays. Identical inputs from another
    // player on this track are refused (your own resubmission is just not a new best).
    const runsJson = JSON.stringify(req.body.runs)
    const runsHash = crypto.createHash('sha256').update(runsJson).digest('hex')
    const copy = await dbQuery(
      `SELECT 1 FROM speed_bests
        WHERE track = $1 AND client_id <> $2
          AND (runs_hash = $3 OR (runs_hash IS NULL AND runs = $4::jsonb))
        LIMIT 1`,
      [track, clientId, runsHash, runsJson]
    )
    if (copy.rows[0]) return res.status(409).json({ error: 'duplicate_run' })
    await dbQuery(`INSERT INTO runner_profiles (client_id, name) VALUES ($1, 'Runner') ON CONFLICT (client_id) DO NOTHING`, [clientId])
    const prof = await dbQuery('SELECT name FROM runner_profiles WHERE client_id = $1', [clientId])
    let saved
    try {
      saved = await dbQuery(
        `INSERT INTO speed_bests (client_id, track, time_ms, best_lap_ms, name, hero, car, runs, runs_hash)
       SELECT $1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9
        WHERE NOT EXISTS (
          SELECT 1 FROM speed_bests
           WHERE track = $2 AND client_id <> $1
             AND (runs_hash = $9 OR (runs_hash IS NULL AND runs = $8::jsonb))
        )
       ON CONFLICT (client_id, track) DO UPDATE SET time_ms = EXCLUDED.time_ms, best_lap_ms = EXCLUDED.best_lap_ms, name = EXCLUDED.name,
         hero = EXCLUDED.hero, car = EXCLUDED.car, runs = EXCLUDED.runs, runs_hash = EXCLUDED.runs_hash, updated_at = NOW()
       WHERE speed_bests.time_ms > EXCLUDED.time_ms
       RETURNING time_ms`,
        [clientId, track, timeMs, lapMs, prof.rows[0]?.name ?? 'Racer', hero, car, runsJson, runsHash]
      )
    } catch (error) {
      // The unique (track, runs_hash) index is the last word on a copied ghost:
      // two copies submitted in the same instant cannot both land.
      if (error?.code === '23505' || /duplicate key|unique/i.test(String(error?.message ?? ''))) {
        return res.status(409).json({ error: 'duplicate_run' })
      }
      throw error
    }
    const best = await dbQuery('SELECT time_ms FROM speed_bests WHERE client_id = $1 AND track = $2', [clientId, track])
    if (!best.rows[0]) return res.status(409).json({ error: 'duplicate_run' })
    const ahead = await dbQuery('SELECT count(*)::int AS n FROM speed_bests WHERE track = $1 AND time_ms < $2', [track, best.rows[0].time_ms])
    res.json({ ok: true, time_ms: timeMs, new_best: saved.rows.length > 0, best_ms: Number(best.rows[0].time_ms), rank: ahead.rows[0].n + 1 })
  } catch (error) {
    console.error('[speed] run failed', error)
    res.status(500).json({ error: 'speed_write_failed' })
  }
})

// Gold lives in lib/speedRewards.js (shared with online): a win pays 450 at
// normal difficulty, trial pays on the replayed time, drift on banked points.

const hashTicket = (ticket) => crypto.createHash('sha256').update(ticket).digest('hex')

/** This week's challenge (track + mode + condition) and whether the caller claimed it. */
router.get('/weekly', async (req, res) => {
  try {
    if (!(await ready(res))) return
    const challenge = weeklyAt()
    const clientId = cleanClientId(req.query.client_id)
    let claimed = false
    if (clientId) {
      const { rows } = await dbQuery(
        'SELECT 1 FROM speed_weekly_claims WHERE client_id = $1 AND week_key = $2',
        [clientId, challenge.weekKey]
      )
      claimed = rows.length > 0
    }
    res.json({
      id: challenge.id,
      track: challenge.track,
      mode: challenge.mode,
      kind: challenge.kind,
      target: challenge.target ?? null,
      reward: challenge.reward,
      week_key: challenge.weekKey,
      ends_at: challenge.endsAt,
      claimed,
    })
  } catch (error) {
    console.error('[speed] weekly failed', error)
    res.status(500).json({ error: 'speed_unavailable' })
  }
})

/** Per-car mastery for the garage badges: races, wins, drift points, level. */
router.get('/mastery', async (req, res) => {
  const clientId = cleanClientId(req.query.client_id)
  if (!clientId) return res.status(400).json({ error: 'invalid_client_id' })
  try {
    if (!(await ready(res))) return
    const { rows } = await dbQuery(
      'SELECT car, races, wins, drift_points FROM speed_car_mastery WHERE client_id = $1',
      [clientId]
    )
    res.json({
      cars: rows.map((r) => {
        const row = { races: Number(r.races), wins: Number(r.wins), driftPoints: Number(r.drift_points) }
        const { level, points, nextAt } = masteryLevel(row)
        return { car: r.car, ...row, level, points, next_at: nextAt }
      }),
    })
  } catch (error) {
    console.error('[speed] mastery failed', error)
    res.status(500).json({ error: 'speed_unavailable' })
  }
})

const TOTAL_SQL = '(points + cup_points + weekly_points)'
const standingRow = (r, i, clientId) => ({
  rank: i + 1,
  name: r.name,
  points: Number(r.total),
  online: Number(r.points),
  cup: Number(r.cup_points),
  weekly: Number(r.weekly_points),
  races: Number(r.races),
  wins: Number(r.wins),
  you: clientId !== null && r.client_id === clientId,
})

/** One player's standing in a season, with the rank the server gives it. */
async function standingFor(seasonKey, clientId) {
  const own = await dbQuery(
    `SELECT name, points, cup_points, weekly_points, races, wins, ${TOTAL_SQL} AS total
       FROM speed_online_season WHERE season_key = $1 AND client_id = $2`,
    [seasonKey, clientId]
  )
  if (!own.rows[0]) return null
  const r = own.rows[0]
  const ahead = await dbQuery(
    `SELECT count(*)::int AS n FROM speed_online_season
      WHERE season_key = $1 AND (${TOTAL_SQL} > $2 OR (${TOTAL_SQL} = $2 AND wins > $3))`,
    [seasonKey, Number(r.total), Number(r.wins)]
  )
  return {
    rank: ahead.rows[0].n + 1,
    points: Number(r.total),
    online: Number(r.points),
    cup: Number(r.cup_points),
    weekly: Number(r.weekly_points),
    races: Number(r.races),
    wins: Number(r.wins),
  }
}

/**
 * The official season: six weeks, one calendar for the whole arcade. The
 * ranking sums online points (verified finishes against another signed-in
 * racer), cup points (best finished cup per cup) and weekly points (50 a
 * completed weekly challenge). Also carries the reward tiers, the caller's
 * badges, and any unclaimed reward from the season that just ended.
 */
router.get('/season', async (req, res) => {
  try {
    if (!(await ready(res))) return
    const calendar = seasonCalendar()
    const clientId = cleanClientId(req.query.client_id)
    const top = await dbQuery(
      `SELECT client_id, name, points, cup_points, weekly_points, races, wins, ${TOTAL_SQL} AS total
         FROM speed_online_season WHERE season_key = $1
        ORDER BY total DESC, wins DESC, updated_at ASC LIMIT 20`,
      [calendar.current.key]
    )
    let mine = null
    let claimable = null
    let badges = []
    if (clientId) {
      mine = await standingFor(calendar.current.key, clientId)
      const won = await dbQuery(
        'SELECT season_key, rank, points, gold, badge FROM speed_season_rewards WHERE client_id = $1 ORDER BY season_key DESC LIMIT 12',
        [clientId]
      )
      badges = won.rows.map((r) => ({ season: r.season_key, rank: Number(r.rank), points: Number(r.points), gold: Number(r.gold), badge: r.badge }))
      if (calendar.previous) {
        const prev = await standingFor(calendar.previous.key, clientId)
        const reward = prev ? seasonRewardFor(prev.rank, prev.points) : null
        if (prev && reward && !badges.some((b) => b.season === calendar.previous.key)) {
          claimable = { season: calendar.previous.key, index: calendar.previous.index, rank: prev.rank, points: prev.points, gold: reward.gold, badge: reward.badge }
        }
      }
    }
    res.json({
      calendar,
      top: top.rows.map((r, i) => standingRow(r, i, clientId)),
      mine,
      rewards: SEASON_REWARD_TIERS.filter((t) => Number.isFinite(t.maxRank)).map((t) => ({ max_rank: t.maxRank, gold: t.gold, badge: t.badge })),
      participation: { gold: SEASON_REWARD_TIERS[SEASON_REWARD_TIERS.length - 1].gold, badge: SEASON_REWARD_TIERS[SEASON_REWARD_TIERS.length - 1].badge },
      claimable,
      badges,
    })
  } catch (error) {
    console.error('[speed] season failed', error)
    res.status(500).json({ error: 'speed_unavailable' })
  }
})

/**
 * Claims an ended season's reward. The server ranks the player from the
 * standings — the client only names the season — and the reward row's
 * primary key makes the Gold + badge land exactly once however often the
 * request repeats. A season still running, or a player who scored nothing,
 * pays nothing.
 */
router.post('/season/claim', async (req, res) => {
  const clientId = cleanClientId(req.body?.client_id)
  if (!clientId) return res.status(400).json({ error: 'invalid_client_id' })
  const match = /^s(\d{1,4})$/.exec(String(req.body?.season_key ?? ''))
  if (!match) return res.status(400).json({ error: 'unknown_season' })
  const index = Number(match[1])
  try {
    if (!(await ready(res))) return
    const { ok, error } = await authorise(req, clientId)
    if (!ok) return res.status(401).json({ error })
    if (!(await hit(`speedseasonclaim:${clientId}`, 10, 3600)).ok) return res.status(429).json({ error: 'slow_down' })
    const calendar = seasonCalendar()
    if (index < 1 || index >= calendar.current.index) return res.status(422).json({ error: 'season_not_ended' })
    const seasonKey = `s${index}`
    const prior = await dbQuery(
      'SELECT rank, points, gold, badge FROM speed_season_rewards WHERE season_key = $1 AND client_id = $2',
      [seasonKey, clientId]
    )
    if (prior.rows[0]) {
      const r = prior.rows[0]
      return res.json({ claimed: false, already: true, season: seasonKey, rank: Number(r.rank), points: Number(r.points), gold: Number(r.gold), badge: r.badge })
    }
    const mine = await standingFor(seasonKey, clientId)
    const reward = mine ? seasonRewardFor(mine.rank, mine.points) : null
    if (!mine || !reward) return res.status(422).json({ error: 'no_reward' })
    const { rows } = await dbQuery(
      `WITH reward AS (
         INSERT INTO speed_season_rewards (season_key, client_id, rank, points, gold, badge)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (season_key, client_id) DO NOTHING
         RETURNING gold
       ),
       paid AS (
         INSERT INTO runner_profiles (client_id, name, bank)
         SELECT $2, 'Runner', gold::bigint FROM reward WHERE gold > 0
         ON CONFLICT (client_id) DO UPDATE SET bank = runner_profiles.bank + EXCLUDED.bank, updated_at = NOW()
         RETURNING bank
       ),
       led AS (
         INSERT INTO runner_ledger (client_id, delta, reason, balance)
         SELECT $2, (SELECT gold FROM reward)::bigint, $7, bank FROM paid
         RETURNING id
       )
       SELECT EXISTS (SELECT 1 FROM reward) AS claimed, (SELECT bank FROM paid) AS bank`,
      [seasonKey, clientId, mine.rank, mine.points, reward.gold, reward.badge, `speed:season:${seasonKey}:${reward.badge}`]
    )
    const out = rows[0] || {}
    if (!out.claimed) return res.json({ claimed: false, already: true, season: seasonKey, rank: mine.rank, points: mine.points, gold: reward.gold, badge: reward.badge })
    res.json({
      claimed: true,
      season: seasonKey,
      rank: mine.rank,
      points: mine.points,
      gold: reward.gold,
      badge: reward.badge,
      bank: out.bank === null || out.bank === undefined ? null : Number(out.bank),
    })
  } catch (error) {
    console.error('[speed] season claim failed', error)
    res.status(500).json({ error: 'speed_write_failed' })
  }
})

/**
 * The Tet event: window, challenges and the caller's claims. Preview
 * (?preview=1, or the lobby's ?tet=1) shows the card and the decor out of
 * season; it never pays — /finish only honours challenges inside the real
 * window, by the server clock.
 */
router.get('/event', async (req, res) => {
  try {
    if (!(await ready(res))) return
    const tet = tetAt()
    const clientId = cleanClientId(req.query.client_id)
    let claimed = []
    if (clientId) {
      const { rows } = await dbQuery(
        'SELECT challenge_id FROM speed_event_claims WHERE client_id = $1 AND event_key = $2',
        [clientId, tet.key]
      )
      claimed = rows.map((r) => r.challenge_id)
    }
    res.json({
      key: tet.key,
      active: tet.active,
      preview: !tet.active && req.query.preview === '1',
      starts_at: tet.startsAt,
      ends_at: tet.endsAt,
      tet_day_at: tet.tetDayAt,
      completion_gold: tet.completionGold,
      completion_item: tet.completionItem,
      challenges: tet.challenges.map((c) => ({
        id: c.id,
        track: c.track,
        modes: c.modes,
        kind: c.kind,
        target: c.target ?? null,
        reward: c.reward,
        claimed: claimed.includes(c.id),
      })),
      completed: tet.challenges.every((c) => claimed.includes(c.id)),
    })
  } catch (error) {
    console.error('[speed] event failed', error)
    res.status(500).json({ error: 'speed_unavailable' })
  }
})

/**
 * Issues the one-shot ticket for a race about to start, with the seed that fixes
 * its rival grid. One outstanding ticket per player — a unique partial index says
 * so, and starting a new race voids the previous unspent ticket — so tickets
 * cannot be stockpiled and spent in parallel after one wait. The ticket itself is
 * a random secret; the database keeps only its SHA-256. The car is bound here too:
 * only a car the player may drive gets a ticket.
 */
router.post('/start', async (req, res) => {
  const clientId = cleanClientId(req.body?.client_id)
  if (!clientId) return res.status(400).json({ error: 'invalid_client_id' })
  const track = cleanTrack(req.body?.track)
  const mode = String(req.body?.mode ?? '')
  const total = MODES.has(mode) ? cleanTotal(mode, req.body?.total) : null
  const car = String(req.body?.car ?? '')
  const difficulty = cleanDifficulty(req.body?.difficulty)
  if (!track || !MODES.has(mode) || total === null || !car) return res.status(400).json({ error: 'bad_race' })
  try {
    if (!(await ready(res))) return
    const { ok, error } = await authorise(req, clientId)
    if (!ok) return res.status(401).json({ error })
    const refusal = await carRefusal(clientId, car)
    if (refusal) return res.status(refusal.status).json({ error: refusal.error })
    if (!(await hit(`speedstart:${clientId}`, 40, 3600)).ok) return res.status(429).json({ error: 'slow_down' })
    const ticket = crypto.randomBytes(32).toString('hex')
    const seed = crypto.randomBytes(4).readUInt32BE(0)
    const expiresAt = new Date(Date.now() + TICKET_TTL_MS)
    // Void then issue, as two statements: in one statement the deleted row
    // still blocks the unique live-ticket index. Two starts in the same instant
    // race here — the index lets one land, the other voids it and issues its
    // own: last start wins, exactly one ticket live.
    const issue = async () => {
      await dbQuery('DELETE FROM speed_race_tickets WHERE client_id = $1 AND consumed_at IS NULL', [clientId])
      await dbQuery(
        `INSERT INTO speed_race_tickets (ticket_hash, client_id, track, mode, total, expires_at, seed, car, difficulty)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [hashTicket(ticket), clientId, track, mode, total, expiresAt.toISOString(), seed, car, difficulty]
      )
    }
    for (let attempt = 0; ; attempt += 1) {
      try {
        await issue()
        break
      } catch (error) {
        const conflict = error?.code === '23505' || /duplicate key|unique/i.test(String(error?.message ?? ''))
        if (!conflict || attempt >= 2) throw error
      }
    }
    // Housekeeping: spent and expired tickets are worthless after a day.
    if (Math.random() < 0.02) {
      await dbQuery(`DELETE FROM speed_race_tickets WHERE issued_at < NOW() - INTERVAL '1 day'`).catch(() => undefined)
    }
    res.json({
      ticket,
      seed,
      car,
      track,
      mode,
      total,
      difficulty,
      min_seconds: minTicketSeconds(track, mode),
      expires_at: expiresAt.toISOString(),
    })
  } catch (error) {
    console.error('[speed] start failed', error)
    res.status(500).json({ error: 'speed_write_failed' })
  }
})

/**
 * Replays the recording on the ticket's seed, then spends the ticket and pays the
 * finish in one statement: the ticket is consumed, the race counted (inside the
 * daily allowance, taken with an atomic counter), the daily Gold and XP caps
 * taken, the bank and its ledger line written, and the season XP added — all of
 * it or none of it, exactly once however often the request is repeated. The place
 * paid is the replay's; a claimed place is ignored. A recording that does not
 * finish in the replay is refused with the ticket unspent. A ticket spent on a
 * day whose race allowance is already full is still spent; the race simply does
 * not count.
 */
router.post('/finish', async (req, res) => {
  const clientId = cleanClientId(req.body?.client_id)
  if (!clientId) return res.status(400).json({ error: 'invalid_client_id' })
  const ticket = typeof req.body?.ticket === 'string' ? req.body.ticket.trim() : ''
  if (!ticket) return res.status(400).json({ error: 'ticket_required' })
  if (!TICKET_RE.test(ticket)) return res.status(403).json({ error: 'ticket_invalid' })
  try {
    if (!(await ready(res))) return
    const { ok, error } = await authorise(req, clientId)
    if (!ok) return res.status(401).json({ error })
    if (!(await hit(`speedfin:${clientId}`, 30, 3600)).ok) return res.status(429).json({ error: 'slow_down' })

    const found = await dbQuery(
      `SELECT track, mode, total, seed, car, difficulty, issued_at, expires_at, consumed_at,
              EXTRACT(EPOCH FROM (NOW() - issued_at)) AS age_s
         FROM speed_race_tickets WHERE ticket_hash = $1 AND client_id = $2`,
      [hashTicket(ticket), clientId]
    )
    const t = found.rows[0]
    if (!t) return res.status(403).json({ error: 'ticket_invalid' })
    if (t.consumed_at) return res.status(409).json({ error: 'ticket_used' })
    if (new Date(t.expires_at).getTime() <= Date.now()) return res.status(410).json({ error: 'ticket_expired' })
    // The ticket is the race: anything the finish claims about it must agree with it.
    const track = req.body?.track === undefined ? t.track : cleanTrack(req.body.track)
    const mode = req.body?.mode === undefined ? t.mode : String(req.body.mode)
    const total = req.body?.total === undefined ? Number(t.total) : Math.floor(Number(req.body.total))
    const car = req.body?.car === undefined ? t.car : String(req.body.car)
    const difficulty = cleanDifficulty(t.difficulty)
    if (req.body?.difficulty !== undefined && cleanDifficulty(req.body.difficulty) !== difficulty) {
      return res.status(400).json({ error: 'ticket_mismatch' })
    }
    if (track !== t.track || mode !== t.mode || total !== Number(t.total) || car !== t.car) {
      return res.status(400).json({ error: 'ticket_mismatch' })
    }
    // A ticket from before the replay landed has no seed to replay on: it cannot
    // claim (tickets live thirty minutes, so this window closes itself).
    if (t.seed === null || t.seed === undefined || !t.car) return res.status(422).json({ error: 'replay_required' })
    if (!Array.isArray(req.body?.runs)) return res.status(422).json({ error: 'replay_required' })
    const minSeconds = minTicketSeconds(t.track, t.mode)
    const ageS = Number(t.age_s)
    if (ageS < minSeconds) {
      return res.status(422).json({ error: 'ticket_too_early', retry_after_seconds: Math.ceil(minSeconds - ageS) })
    }
    // The place is the replay's. Replaying costs the server a moment, rationed
    // like the board check; the finish ration above bounds it too.
    if (!(await hit(`speedreplay:${clientId}`, 12, 60)).ok) return res.status(429).json({ error: 'slow_down' })
    const checked = checkRace({ track: t.track, mode: t.mode, car: t.car, seed: Number(t.seed), runs: req.body.runs, difficulty })
    if (!checked.ok) return res.status(422).json({ error: checked.error })
    const place = checked.place

    const win = place === 1 && total >= 2
    const xpWanted = XP_PER_RACE + (win ? XP_PER_WIN : 0)
    const prize = offlinePrize({
      track: t.track, mode: t.mode, place, difficulty,
      timeS: checked.time, driftScore: checked.driftScore,
    })
    const today = new Date().toISOString().slice(0, 10)
    const season = seasonAt()
    // The weekly challenge, judged from the same replay. Its reward pays
    // once per week on top of the daily cap (the claim row is the cap); a
    // prior claim zeroes it here, and the one-live-ticket rule means two
    // finishes cannot both pass this check for the same week.
    const challenge = weeklyAt()
    let weeklyReward = 0
    if (weeklyMet(challenge, { track: t.track, mode: t.mode, place, timeS: checked.time, driftScore: checked.driftScore })) {
      const prior = await dbQuery(
        'SELECT 1 FROM speed_weekly_claims WHERE client_id = $1 AND week_key = $2',
        [clientId, challenge.weekKey]
      )
      if (!prior.rows[0]) weeklyReward = challenge.reward
    }
    // The Tet challenges, judged from the same replay, only inside the real
    // event window (preview decor never pays). One claim per challenge; the
    // third distinct claim also pays the completion Gold and the lantern
    // trail. The one-live-ticket rule means two finishes cannot both pass
    // these checks in the same instant, same as the weekly claim.
    const tet = tetAt()
    let tetChallenge = null
    let tetReward = 0
    let tetCompletes = false
    if (tet.active) {
      const met = tet.challenges.find((c) => tetMet(c, { track: t.track, mode: t.mode, place, timeS: checked.time, driftScore: checked.driftScore }))
      if (met) {
        const { rows: claims } = await dbQuery(
          'SELECT challenge_id FROM speed_event_claims WHERE client_id = $1 AND event_key = $2',
          [clientId, tet.key]
        )
        const have = new Set(claims.map((r) => r.challenge_id))
        if (!have.has(met.id)) {
          tetChallenge = met
          tetCompletes = tet.challenges.every((c) => c.id === met.id || have.has(c.id))
          tetReward = met.reward + (tetCompletes ? tet.completionGold : 0)
        }
      }
    }
    // A cup stage, when the client names one: the server keeps the run, so
    // stages must land in order on the cup's tracks (stage 0 restarts a run),
    // the place is the replay's, and only improving on the season's best cup
    // adds season points. A stage that does not line up is ignored, never a
    // reason to refuse the race itself.
    let cup = null
    const cupClaim = req.body?.cup
    if (cupClaim && typeof cupClaim === 'object') {
      const def = cupDef(String(cupClaim.id ?? ''))
      const stage = Math.floor(Number(cupClaim.stage))
      if (def && stage >= 0 && stage < 3 && t.mode === 'speed' && def.tracks[stage] === t.track) {
        const { rows: stateRows } = await dbQuery(
          'SELECT stage, run_points, best_points FROM speed_cup_season WHERE client_id = $1 AND season_key = $2 AND cup_id = $3',
          [clientId, season.key, def.id]
        )
        const row = stateRows[0]
        const expected = row ? Number(row.stage) : 0
        if (stage === 0 || stage === expected) {
          const runPoints = (stage === 0 ? 0 : Number(row.run_points)) + cupPoints(place)
          const best = row ? Number(row.best_points) : 0
          const done = stage === 2
          cup = {
            id: def.id,
            stage,
            nextStage: done ? 0 : stage + 1,
            runPoints: done ? 0 : runPoints,
            bestPoints: done ? Math.max(best, runPoints) : best,
            total: done ? runPoints : null,
            seasonDelta: done ? cupSeasonDelta(best, runPoints) : 0,
          }
        }
      }
    }
    // The standings name for a player whose first season points come from
    // offline play (online claims carry the room name instead).
    let profileName = 'Racer'
    if (weeklyReward > 0 || (cup && cup.seasonDelta > 0)) {
      const prof = await dbQuery('SELECT name FROM runner_profiles WHERE client_id = $1', [clientId])
      if (prof.rows[0]?.name) profileName = String(prof.rows[0].name).slice(0, 24)
    }
    const extraGold = weeklyReward + tetReward
    const { rows } = await dbQuery(
      `WITH spent AS (
         UPDATE speed_race_tickets SET consumed_at = NOW(), place = $3
          WHERE ticket_hash = $1 AND client_id = $2 AND consumed_at IS NULL AND expires_at > NOW()
            AND issued_at <= NOW() - make_interval(secs => $4)
          RETURNING track, mode, total
       ),
       racecap AS (
         -- The daily race allowance, taken atomically like the Gold/XP caps: a
         -- count(*) here let two finishes in the same instant both see room.
         -- The counter seeds itself from today's races on first use, so players
         -- mid-day when this landed keep the allowance they already spent.
         INSERT INTO runner_rate AS r (key, window_start, n, last_grant)
         SELECT $15, NOW(),
                LEAST(prior.n + 1, $6::int),
                CASE WHEN prior.n < $6::int THEN 1 ELSE 0 END
           FROM spent,
                (SELECT count(*)::int AS n FROM speed_races
                  WHERE client_id = $2 AND created_at >= $5::timestamp) AS prior
         ON CONFLICT (key) DO UPDATE SET
           last_grant = CASE WHEN r.n < $6::int THEN 1 ELSE 0 END,
           n = LEAST(r.n + 1, $6::int)
         RETURNING last_grant
       ),
       counted AS (
         SELECT EXISTS (SELECT 1 FROM spent)
           AND COALESCE((SELECT last_grant FROM racecap), 0) > 0 AS ok
       ),
       race AS (
         INSERT INTO speed_races (client_id, track, mode, place, total)
         SELECT $2, track, mode, $3, total FROM spent, counted WHERE counted.ok
         RETURNING id
       ),
       goldcap AS (
         -- The counter tracks RACE Gold only. Weekly/Tet extras pay outside the
         -- daily cap (below, from their own claim rows), so claiming an extra
         -- early can no longer eat the day's race allowance, and the grant can
         -- never go negative (legacy counters inflated past the cap clamp to 0).
         INSERT INTO runner_rate AS r (key, window_start, n, last_grant)
         SELECT $7, NOW(), LEAST($8::int, $9::int), LEAST($8::int, $9::int) FROM counted WHERE counted.ok
         ON CONFLICT (key) DO UPDATE SET
           last_grant = GREATEST(LEAST(r.n + $8::int, $9::int) - r.n, 0),
           n = GREATEST(r.n, LEAST(r.n + $8::int, $9::int))
         RETURNING last_grant
       ),
       weeklyclaim AS (
         INSERT INTO speed_weekly_claims (client_id, week_key, gold)
         SELECT $2, $19, $20::int FROM counted WHERE counted.ok AND $20::int > 0
         ON CONFLICT (client_id, week_key) DO NOTHING
         RETURNING gold
       ),
       tetclaim AS (
         INSERT INTO speed_event_claims (client_id, event_key, challenge_id, gold)
         SELECT $2, $22, $23::text, $24::int FROM counted WHERE counted.ok AND $23::text IS NOT NULL
         ON CONFLICT (client_id, event_key, challenge_id) DO NOTHING
         RETURNING gold
       ),
       granttotal AS (
         SELECT GREATEST(COALESCE((SELECT last_grant FROM goldcap), 0), 0)
              + COALESCE((SELECT gold FROM weeklyclaim), 0)
              + COALESCE((SELECT gold FROM tetclaim), 0) AS gold
       ),
       paid AS (
         INSERT INTO runner_profiles (client_id, name, bank)
         SELECT $2, 'Runner', gold::bigint FROM granttotal WHERE gold > 0
         ON CONFLICT (client_id) DO UPDATE SET bank = runner_profiles.bank + EXCLUDED.bank, updated_at = NOW()
         RETURNING bank
       ),
       led AS (
         INSERT INTO runner_ledger (client_id, delta, reason, balance)
         SELECT $2, (SELECT gold FROM granttotal)::bigint, $10, bank FROM paid
         RETURNING id
       ),
       xpcap AS (
         INSERT INTO runner_rate AS r (key, window_start, n, last_grant)
         SELECT $11, NOW(), LEAST($12::int, $13::int), LEAST($12::int, $13::int) FROM counted WHERE counted.ok
         ON CONFLICT (key) DO UPDATE SET
           last_grant = LEAST(r.n + $12::int, $13::int) - r.n,
           n = LEAST(r.n + $12::int, $13::int)
         RETURNING last_grant
       ),
       seasonxp AS (
         INSERT INTO runner_season_xp (client_id, season_key, xp)
         SELECT $2, $14, last_grant FROM xpcap WHERE last_grant > 0
         ON CONFLICT (client_id, season_key) DO UPDATE SET xp = runner_season_xp.xp + EXCLUDED.xp
         RETURNING xp
       ),
       mastery AS (
         INSERT INTO speed_car_mastery (client_id, car, races, wins, drift_points)
         SELECT $2, $16, 1, $17::int, $18::bigint FROM counted WHERE counted.ok
         ON CONFLICT (client_id, car) DO UPDATE SET
           races = speed_car_mastery.races + 1,
           wins = speed_car_mastery.wins + EXCLUDED.wins,
           drift_points = speed_car_mastery.drift_points + EXCLUDED.drift_points,
           updated_at = NOW()
         RETURNING races
       ),
       tetitem AS (
         -- The completion cosmetic, granted only when this finish's claim is
         -- the one that completed the set.
         INSERT INTO runner_inventory (client_id, item_id, qty)
         SELECT $2, $25, 1 FROM tetclaim WHERE $26::int > 0
         ON CONFLICT (client_id, item_id) DO UPDATE SET qty = GREATEST(runner_inventory.qty, 1), updated_at = NOW()
         RETURNING item_id
       ),
       cupstate AS (
         INSERT INTO speed_cup_season (client_id, season_key, cup_id, stage, run_points, best_points)
         SELECT $2, $14, $27::text, $28::int, $29::int, $30::int FROM counted WHERE counted.ok AND $27::text IS NOT NULL
         ON CONFLICT (client_id, season_key, cup_id) DO UPDATE SET
           stage = EXCLUDED.stage,
           run_points = EXCLUDED.run_points,
           best_points = GREATEST(speed_cup_season.best_points, EXCLUDED.best_points),
           updated_at = NOW()
         RETURNING best_points
       ),
       seasonpts AS (
         -- Weekly and cup season points in one upsert: two upserts into the
         -- same standings row in one statement would collide with each other.
         INSERT INTO speed_online_season (season_key, client_id, name, points, cup_points, weekly_points, races, wins)
         SELECT $14, $2, $31, 0, $32::int,
                CASE WHEN EXISTS (SELECT 1 FROM weeklyclaim) THEN $33::int ELSE 0 END, 0, 0
           FROM counted
          WHERE counted.ok AND ($32::int > 0 OR EXISTS (SELECT 1 FROM weeklyclaim))
         ON CONFLICT (season_key, client_id) DO UPDATE SET
           cup_points = speed_online_season.cup_points + EXCLUDED.cup_points,
           weekly_points = speed_online_season.weekly_points + EXCLUDED.weekly_points,
           updated_at = NOW()
         RETURNING cup_points, weekly_points
       )
       SELECT EXISTS (SELECT 1 FROM spent) AS spent,
              (SELECT ok FROM counted) AS counted,
              COALESCE((SELECT gold FROM granttotal), 0) AS gold,
              COALESCE((SELECT last_grant FROM xpcap), 0) AS xp,
              (SELECT xp FROM seasonxp) AS season_xp,
              (SELECT bank FROM paid) AS bank,
              COALESCE((SELECT gold FROM weeklyclaim), 0) AS weekly_gold,
              COALESCE((SELECT gold FROM tetclaim), 0) AS tet_gold,
              EXISTS (SELECT 1 FROM tetitem) AS tet_item,
              EXISTS (SELECT 1 FROM cupstate) AS cup_counted`,
      [
        hashTicket(ticket), clientId, place, minSeconds, `${today} 00:00:00`, RACES_PER_DAY,
        `speedgold:${clientId}:${today}`, prize, GOLD_PER_DAY,
        `speed:${t.mode}:${difficulty}:${place}${weeklyReward ? ':weekly' : ''}${tetChallenge ? ':tet' : ''}`,
        `xp:${clientId}:${today}`, xpWanted, DAILY_XP_CAP, season.key,
        `speedraces:${clientId}:${today}`,
        t.car, win ? 1 : 0, Math.max(0, Math.floor(checked.driftScore || 0)),
        challenge.weekKey, weeklyReward, extraGold,
        tet.key, tetChallenge ? tetChallenge.id : null, tetReward,
        tet.completionItem, tetCompletes ? 1 : 0,
        cup ? cup.id : null, cup ? cup.nextStage : 0, cup ? cup.runPoints : 0,
        cup ? cup.bestPoints : 0, profileName, cup ? cup.seasonDelta : 0,
        WEEKLY_SEASON_POINTS,
      ]
    )
    const out = rows[0] || {}
    if (!out.spent) return res.status(409).json({ error: 'ticket_used' })
    if (!out.counted) return res.json({ counted: false, reason: 'daily_limit', win, place, difficulty, xp: 0, gold: 0, prize, weeklyGold: 0, tetGold: 0, seasonPoints: 0 })
    const xp = Number(out.xp ?? 0)
    const seasonXp = out.season_xp === null || out.season_xp === undefined ? null : Number(out.season_xp)
    res.json({
      counted: true,
      win,
      place,
      difficulty,
      xp,
      level: seasonXp === null ? null : seasonLevel(seasonXp),
      levelBefore: seasonXp === null ? null : seasonLevel(seasonXp - xp),
      gold: Number(out.gold ?? 0),
      prize,
      weeklyGold: Number(out.weekly_gold ?? 0),
      weeklyChallenge: weeklyReward ? challenge.id : null,
      tetGold: Number(out.tet_gold ?? 0),
      tetChallenge: out.tet_gold > 0 && tetChallenge ? tetChallenge.id : null,
      tetItem: out.tet_item === true ? tet.completionItem : null,
      cup: cup && out.cup_counted ? { id: cup.id, stage: cup.stage, total: cup.total, seasonDelta: cup.seasonDelta } : null,
      seasonPoints: (Number(out.weekly_gold ?? 0) > 0 ? WEEKLY_SEASON_POINTS : 0) + (cup && out.cup_counted ? cup.seasonDelta : 0),
      bank: out.bank === null || out.bank === undefined ? null : Number(out.bank),
    })
  } catch (error) {
    console.error('[speed] finish failed', error)
    res.status(500).json({ error: 'speed_write_failed' })
  }
})

module.exports = router
