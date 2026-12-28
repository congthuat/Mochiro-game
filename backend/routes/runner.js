// Mochiro — endless runner leaderboard + profile persistence.
//
// Anti-cheat model (the client is never trusted with the score):
//   1. POST /runs/start hands out a one-shot ticket stamped with the server's clock.
//   2. POST /runs spends that ticket. The claimed duration can never exceed the real
//      time that passed since the ticket, and score / distance / coins / speed must be
//      physically reachable in that time with the game's own tuning.
//   3. Only signed-in accounts may write at all. Runs that pass every check are
//      "verified" and reach the public board; a ticket-less run is still saved to the
//      player's own profile, so an honest run is never thrown away.
//   4. A score far beyond anything an honest run has reached is held for review: it is
//      kept (coins are banked, missions count) but stays off the public board and out of
//      season payouts until it is approved.
//   5. Tickets and ticket-less submissions are rate limited per player and per IP.
//
// A profile id is always "arc:" + the account's lower-case address, and only a session
// for that wallet may write it, so nobody can post as somebody else or split one wallet
// into several profiles.
const { Router } = require('express')
const crypto = require('node:crypto')
const { dbQuery } = require('../db/client')
const { authorise, sessionAccount, profileIdFor } = require('../db/session')
const { ensureShopSchema } = require('../db/ensure')
const { BOOST_IDS, MAX_LOADOUT } = require('../lib/catalog')
const { awardXp } = require('../lib/progress')
const { takeDailyDetailed } = require('../lib/limits')

/** The most Gold one player can bank from runs in a UTC day. */
const DAILY_GOLD_CAP = 60_000
const { saveGhost } = require('../lib/ghosts')
const { nameBlocked } = require('../lib/moderation')
const { consumeBoosts } = require('../lib/inventory')

const router = Router()
router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store')
  next()
})

const clampInt = (value, min, max) => {
  const n = Number.parseInt(value, 10)
  if (!Number.isFinite(n)) return min
  return Math.min(max, Math.max(min, n))
}

// ------------------------------------------------------------- limits --
/**
 * Hard upper bounds. Physical ones come from the game's tuning
 * (frontend/src/runner/config.ts): top speed 42 × hard 1.16 × boost 1.55 ≈ 75.5 m/s.
 * Rate ones come from every honest run on record (Nov 2026, all modes), expressed
 * before the mode's points multiplier: the best is ~3,000 pts/s, ~6 coins/s,
 * ~0.26 coins/m and ~4.4 combo/s. Each cap sits ~35–40% above that — room for a
 * better player, none for forged numbers. Anything inside the caps but beyond what
 * anyone has done is not rejected but held for review (see REVIEW).
 */
const LIMITS = {
  topSpeed: 80, // m/s
  metresPerSecond: 80,
  pointsPerSecond: 4_200, // before the mode multiplier
  coinsPerSecond: 8.5,
  coinsPerMetre: 0.4,
  comboPerSecond: 6.5,
  /**
   * Score is built from distance (≤ 8 pts/m at the top multiplier) and coins (≤ 400
   * each, doubled, at the top multiplier); obstacles, perfect lines and close calls add
   * the rest. Honest runs reach 1.3× those two parts; 2.5× leaves room for a run full
   * of close calls.
   */
  structuralFactor: 2.5,
  minDuration: 3, // s
  clockSlack: 3, // s of tolerance between the client's clock and ours
  ticketMaxAgeMs: 3 * 3600 * 1000,
}

/**
 * Game modes, mirrored from frontend/src/runner/config.ts (DIFFICULTIES + RUN).
 * speed: world speed multiplier · score: points multiplier · bank: wallet multiplier.
 */
const MODES = {
  easy: { speed: 0.86, score: 0.5, bank: 0.7 },
  normal: { speed: 1, score: 1, bank: 1 },
  hard: { speed: 1.16, score: 1.5, bank: 1.3 },
}
const RUN_SPEED = { start: 15, max: 42, ramp: 150, ease: 2.1, boost: 1.55 }

/**
 * Metres a run covers in `seconds` at the mode's base speed with no boost — the speed
 * curve is deterministic, so this is exact up to a few hit-stop frames. It is what makes
 * the claimed mode checkable: an Easy run posted as Hard is ~25% too short.
 */
function baseDistance(seconds, speedMult) {
  const { start, max, ramp, ease } = RUN_SPEED
  const t = Math.min(seconds, ramp)
  const ramped = max * t - ((max - start) * ramp) / (ease + 1) * (1 - Math.pow(1 - t / ramp, ease + 1))
  return (ramped + Math.max(0, seconds - ramp) * max) * speedMult
}

/** Heroes whose coins count extra: the run reports the doubled figure, the caps are per pickup. */
const HERO_GOLD = { jeremy: 2 }
const goldMultiplier = (value) => (typeof value === 'string' && Object.hasOwn(HERO_GOLD, value) ? HERO_GOLD[value] : 1)
const cleanMode = (value) => (value === 'easy' || value === 'hard' ? value : 'normal')

/**
 * The mode a run was really played on. Live runs sit within ~2% of their mode's curve
 * (boosts add little), and the modes are 14–16% apart, so distance ÷ time identifies
 * the mode. The claimed mode is kept when it fits; otherwise the measured one wins.
 */
function resolveMode(claimed, distance, duration) {
  const base = baseDistance(duration, 1)
  if (base <= 0) return claimed
  const ratio = distance / base
  const fit = ratio / MODES[claimed].speed
  if (fit >= 0.9 && fit <= 1.1) return claimed
  return ratio >= 1.08 ? 'hard' : ratio >= 0.93 ? 'normal' : 'easy'
}

/**
 * A run inside the caps can still be a bot that plays perfectly. While the game is young, only a
 * score far past the best anyone has posted is held: kept and banked, but off the public board
 * until the owner approves it (GET/POST /api/review). Raise the bar down, towards 1.3, as the
 * board fills and the top becomes a trustworthy yardstick.
 */
const REVIEW = {
  /** Beating the all-time #1 by more than this factor. */
  overTop: 3,
  /** …but only once scores are big enough to matter. */
  minScore: 150_000,
}

const RATE = {
  windowSec: 600,
  ticketsPerClient: 60,
  ticketsPerIp: 200,
  untrackedPerClient: 30,
}

// --------------------------------------------------------------- names --
const NAME_MIN = 2
const NAME_MAX = 20

const trimName = (value) =>
  String(value ?? '')
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NAME_MAX)
const cleanName = (value) => trimName(value) || 'Runner'

/**
 * A name belongs to one player. The check ignores your own row, so keeping your name is
 * always allowed; only taking someone else's is not.
 */
async function nameTaken(name, clientId) {
  const { rows } = await dbQuery(
    `SELECT 1 FROM runner_profiles
      WHERE LOWER(name) = LOWER($1) AND client_id <> $2
      LIMIT 1`,
    [name, clientId]
  )
  return rows.length > 0
}

const cleanClientId = (value) => {
  const id = String(value ?? '').trim()
  return id.length >= 6 && id.length <= 80 ? id : null
}

// ------------------------------------------------------------ identity --
function clientIp(req) {
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()
  return (forwarded || req.socket?.remoteAddress || 'unknown').slice(0, 64)
}

// --------------------------------------------------------------- board --
const DAY_MS = 24 * 3600 * 1000

/** Monday 00:00 UTC of the week containing `ms` — the weekly season boundary. */
function weekStart(ms) {
  const d = new Date(ms)
  const midnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
  return midnight - ((d.getUTCDay() + 6) % 7) * DAY_MS
}

/** Best verified run per player inside [from, to), top `limit`, under their current name. */
function boardQuery(from, to, limit, pure = false) {
  return dbQuery(
    `SELECT b.id, COALESCE(p.name, b.name) AS name, b.score, b.coins, b.distance_m, b.top_speed,
            b.best_combo, b.duration_s, b.difficulty, b.created_at
       FROM (
         SELECT DISTINCT ON (client_id) *
           FROM runner_runs
          WHERE verified = true
            AND ($1::timestamp IS NULL OR created_at >= $1::timestamp)
            AND ($2::timestamp IS NULL OR created_at < $2::timestamp)
            ${pure ? 'AND boosted = false' : ''}
          ORDER BY client_id, score DESC, created_at ASC
       ) b
       LEFT JOIN runner_profiles p ON p.client_id = b.client_id
      ORDER BY b.score DESC, b.created_at ASC
      LIMIT ${Number(limit)}`,
    [from, to]
  )
}

async function fetchBoard(scope = 'all', mode = 'all') {
  // "pure" lists only runs that carried no boost from the shop. It needs the shop's column, which
  // is created on first use; if the database refuses that, the board stays as it always was.
  const pure = mode === 'pure' && (await ensureShopSchema())
  const now = Date.now()
  const thisWeek = weekStart(now)
  const iso = (ms) => new Date(ms).toISOString()
  const weekly = scope === 'week'
  const [top, stats, lastTop] = await Promise.all([
    weekly ? boardQuery(iso(thisWeek), null, 20, pure) : boardQuery(null, null, 20, pure),
    dbQuery(
      `SELECT COUNT(*)::int AS runs,
              COALESCE(SUM(coins), 0)::bigint AS coins,
              COALESCE(MAX(score) FILTER (WHERE verified), 0)::bigint AS best_score,
              COALESCE(MAX(distance_m) FILTER (WHERE verified), 0)::bigint AS best_distance
         FROM runner_runs`
    ),
    weekly ? boardQuery(iso(thisWeek - 7 * DAY_MS), iso(thisWeek), 3, pure) : Promise.resolve({ rows: [] }),
  ])
  return {
    scope: weekly ? 'week' : 'all',
    mode: pure ? 'pure' : 'all',
    entries: top.rows,
    stats: stats.rows[0] ?? { runs: 0, coins: 0, best_score: 0, best_distance: 0 },
    season: { startsAt: iso(thisWeek), endsAt: iso(thisWeek + 7 * DAY_MS), lastWeekTop: lastTop.rows },
  }
}

// GET /api/runner/leaderboard?scope=all|week&mode=all|pure
router.get('/leaderboard', async (req, res) => {
  try {
    const board = await fetchBoard(req.query.scope === 'week' ? 'week' : 'all', req.query.mode === 'pure' ? 'pure' : 'all')
    // The board is public and the same for everyone: let the CDN absorb the traffic.
    res.set('Cache-Control', 'public, max-age=0, s-maxage=10, stale-while-revalidate=30')
    res.json(board)
  } catch (error) {
    console.error('[runner] leaderboard failed', error)
    res.status(500).json({ error: 'leaderboard_unavailable' })
  }
})

// GET /api/runner/rival?client_id=...&best=... — the nearest player to chase, across every
// verified player (not just the top 20 the board shows). Signed in, your own best comes from
// your verified runs on the server, so it follows the account to a new device; a guest passes
// this device's best and only that number is used to pick the rival.
router.get('/rival', async (req, res) => {
  const clientId = cleanClientId(req.query.client_id)
  if (!clientId) return res.status(400).json({ error: 'invalid_client_id' })
  res.set('Cache-Control', 'no-store')
  try {
    const account = await sessionAccount(req).catch(() => null)
    const mine = profileIdFor(account)
    let myBest = clampInt(req.query.best, 0, 100_000_000)
    let serverBest = null
    if (mine) {
      const { rows } = await dbQuery(
        `SELECT COALESCE(MAX(score) FILTER (WHERE verified), 0)::bigint AS best FROM runner_runs WHERE client_id = $1`,
        [mine]
      )
      serverBest = Number(rows[0]?.best ?? 0)
      myBest = serverBest
    }
    let rival = null
    if (myBest > 0) {
      const { rows } = await dbQuery(
        `SELECT COALESCE(p.name, b.name) AS name, b.score
           FROM (
             SELECT DISTINCT ON (client_id) client_id, name, score
               FROM runner_runs
              WHERE verified = true AND score > $1 AND client_id <> $2
              ORDER BY client_id, score DESC, created_at ASC
           ) b
           LEFT JOIN runner_profiles p ON p.client_id = b.client_id
          ORDER BY b.score ASC
          LIMIT 1`,
        [myBest, mine ?? clientId]
      )
      if (rows[0]) rival = { name: rows[0].name, score: Number(rows[0].score) }
    }
    res.json({ myBest, serverBest, rival })
  } catch (error) {
    console.error('[runner] rival failed', error)
    res.status(500).json({ error: 'rival_unavailable' })
  }
})

// GET /api/runner/pending?client_id=... — the best score of this player's runs waiting for review, or null.
router.get('/pending', async (req, res) => {
  const clientId = cleanClientId(req.query.client_id)
  if (!clientId) return res.status(400).json({ error: 'invalid_client_id' })
  res.set('Cache-Control', 'no-store')
  try {
    const { rows } = await dbQuery(
      `SELECT MAX(score)::bigint AS score FROM runner_runs WHERE client_id = $1 AND flag = 'review' AND verified = false`,
      [clientId],
    )
    res.json({ pending: rows[0]?.score != null ? Number(rows[0].score) : null })
  } catch (error) {
    console.error('[runner] pending failed', error)
    res.json({ pending: null })
  }
})

// GET /api/runner/profile?client_id=...
router.get('/profile', async (req, res) => {
  const clientId = cleanClientId(req.query.client_id)
  if (!clientId) return res.json({ profile: null })
  try {
    const { rows } = await dbQuery('SELECT * FROM runner_profiles WHERE client_id = $1', [clientId])
    const profile = rows[0] ?? null
    // Who invited whom is the owner's business only.
    if (profile) {
      const account = await sessionAccount(req).catch(() => null)
      if (profileIdFor(account) !== clientId) {
        delete profile.referred_by
        delete profile.ref_at
      }
    }
    res.json({ profile })
  } catch (error) {
    console.error('[runner] profile read failed', error)
    res.status(500).json({ error: 'profile_unavailable' })
  }
})

// GET /api/runner/name-available?name=...&client_id=...
router.get('/name-available', async (req, res) => {
  const name = trimName(req.query.name)
  const clientId = cleanClientId(req.query.client_id) ?? ''
  if (name.length < NAME_MIN) return res.json({ available: false, reason: 'short' })
  if (nameBlocked(name)) return res.json({ available: false, reason: 'blocked' })
  try {
    const taken = await nameTaken(name, clientId)
    res.json({ available: !taken, reason: taken ? 'taken' : null })
  } catch (error) {
    console.error('[runner] name check failed', error)
    res.status(500).json({ error: 'name_check_failed' })
  }
})

// POST /api/runner/profile  { client_id, name }
router.post('/profile', async (req, res) => {
  const clientId = cleanClientId(req.body?.client_id)
  if (!clientId) return res.status(400).json({ error: 'invalid_client_id' })
  const name = cleanName(req.body?.name)
  if (name.length < NAME_MIN) return res.status(400).json({ error: 'name_too_short' })
  if (nameBlocked(name)) return res.status(400).json({ error: 'name_blocked' })
  try {
    const { ok, error: denied } = await authorise(req, clientId)
    if (!ok) return res.status(401).json({ error: denied })
    if (await nameTaken(name, clientId)) return res.status(409).json({ error: 'name_taken' })
    const { rows } = await dbQuery(
      `INSERT INTO runner_profiles (client_id, name)
       VALUES ($1, $2)
       ON CONFLICT (client_id)
       DO UPDATE SET name = EXCLUDED.name, updated_at = NOW()
       RETURNING *`,
      [clientId, name]
    )
    res.json({ profile: rows[0] ?? null })
  } catch (error) {
    // Two players racing for one name: the unique index lets exactly one have it.
    if (error?.code === '23505') return res.status(409).json({ error: 'name_taken' })
    console.error('[runner] profile write failed', error)
    res.status(500).json({ error: 'profile_write_failed' })
  }
})

// POST /api/runner/runs/start  { client_id, boosts? } → { ticket, boosts }
// `boosts` are shop consumables the player takes into the run (at most MAX_LOADOUT); the ones that
// were really in the inventory are used up here and come back as `boosts`.
router.post('/runs/start', async (req, res) => {
  const clientId = cleanClientId(req.body?.client_id)
  if (!clientId) return res.status(400).json({ error: 'invalid_client_id' })
  const ip = clientIp(req)
  try {
    const { ok, account, error: denied } = await authorise(req, clientId)
    if (!ok) return res.status(401).json({ error: denied })

    const { rows } = await dbQuery(
      `SELECT COUNT(*) FILTER (WHERE client_id = $1)::int AS by_client,
              COUNT(*) FILTER (WHERE ip = $2)::int AS by_ip
         FROM runner_tickets
        WHERE created_at > NOW() - make_interval(secs => $3)`,
      [clientId, ip, RATE.windowSec]
    )
    const recent = rows[0] ?? { by_client: 0, by_ip: 0 }
    if (recent.by_client >= RATE.ticketsPerClient || recent.by_ip >= RATE.ticketsPerIp) {
      return res.status(429).json({ error: 'slow_down' })
    }

    const wanted = Array.isArray(req.body?.boosts) ? [...new Set(req.body.boosts.map(String))].filter((id) => BOOST_IDS.includes(id)).slice(0, MAX_LOADOUT) : []
    const shopOk = wanted.length > 0 && (await ensureShopSchema())
    const boosts = shopOk ? await consumeBoosts(clientId, wanted) : []

    const token = crypto.randomBytes(24).toString('hex')
    if (boosts.length) {
      await dbQuery('INSERT INTO runner_tickets (token, client_id, account_id, ip, boosts) VALUES ($1, $2, $3, $4, $5)', [
        token,
        clientId,
        account?.id ?? null,
        ip,
        boosts.join(','),
      ])
    } else {
      await dbQuery('INSERT INTO runner_tickets (token, client_id, account_id, ip) VALUES ($1, $2, $3, $4)', [token, clientId, account?.id ?? null, ip])
    }
    // Housekeeping: old tickets are worthless; keep the table small.
    if (Math.random() < 0.05) {
      await dbQuery(`DELETE FROM runner_tickets WHERE created_at < NOW() - INTERVAL '1 day'`).catch(() => {})
    }
    res.json({ ticket: token, boosts })
  } catch (error) {
    console.error('[runner] ticket failed', error)
    res.status(500).json({ error: 'ticket_failed' })
  }
})

/** Returns null when the numbers are reachable in `duration` seconds, else the reason. */
function implausible({ score, coins, distance, topSpeed, bestCombo, duration, mode }) {
  const spec = MODES[mode]
  const base = baseDistance(duration, spec.speed)
  if (duration < LIMITS.minDuration) return 'too_short'
  if (topSpeed > LIMITS.topSpeed || topSpeed > RUN_SPEED.max * spec.speed * RUN_SPEED.boost + 2) return 'speed'
  if (distance > duration * LIMITS.metresPerSecond + 50) return 'distance'
  // Even boosting the whole way cannot beat the mode's curve by more than the boost.
  if (distance > base * RUN_SPEED.boost + 60) return 'distance'
  // …and nobody runs slower than the mode's own base speed: this is what catches an
  // easier run being posted as a harder mode.
  if (distance < base * 0.8 - 60) return 'mode'
  if (score > duration * LIMITS.pointsPerSecond * spec.score + 2_000) return 'score'
  if (coins > duration * LIMITS.coinsPerSecond + 40) return 'coins'
  if (coins > distance * LIMITS.coinsPerMetre + 40) return 'coins'
  if (bestCombo > duration * LIMITS.comboPerSecond + 20) return 'combo'
  if (score > spec.score * LIMITS.structuralFactor * (8 * distance + 400 * coins) + 5_000) return 'score'
  // Score always includes the distance points (≥ 1 point per metre, times the mode).
  if (score + 5 < distance * spec.score) return 'score_vs_distance'
  return null
}

/** Whether a run that passed every check should still be held for a person to review. */
async function needsReview({ score }) {
  if (score < REVIEW.minScore) return false
  const { rows } = await dbQuery('SELECT COALESCE(MAX(score), 0)::bigint AS top FROM runner_runs WHERE verified = true')
  const top = Number(rows[0]?.top ?? 0)
  return top > 0 && score > top * REVIEW.overTop
}

// POST /api/runner/runs — submit a finished sprint.
router.post('/runs', async (req, res) => {
  const clientId = cleanClientId(req.body?.client_id)
  if (!clientId) return res.status(400).json({ error: 'invalid_client_id' })

  let name = cleanName(req.body?.name)
  if (nameBlocked(name)) name = 'Runner'
  const score = clampInt(req.body?.score, 0, 100_000_000)
  const coins = clampInt(req.body?.coins, 0, 1_000_000)
  const distance = clampInt(req.body?.distance_m, 0, 10_000_000)
  const topSpeed = clampInt(req.body?.top_speed, 0, 1000)
  const bestCombo = clampInt(req.body?.best_combo, 0, 100_000)
  const duration = clampInt(req.body?.duration_s, 0, 86_400)
  let mode = cleanMode(req.body?.difficulty)
  const ticket = typeof req.body?.ticket === 'string' ? req.body.ticket.trim() : ''

  try {
    const { ok, account, error: denied } = await authorise(req, clientId)
    if (!ok) return res.status(401).json({ error: denied })

    // The shop's columns (boosts on the ticket, the boosted flag on the run) exist once the shop has
    // been used; if they cannot be made, runs are recorded exactly as before.
    const shopOk = await ensureShopSchema()

    // ---- verification ---------------------------------------------------
    let flag = null
    let boosted = false
    // Set when this result continues a run already on record (the player revived).
    let continued = null

    if (/^[0-9a-f]{48}$/.test(ticket)) {
      // Spend the ticket atomically. A run may post twice — once at the first crash and
      // once more after its single continue — and never more.
      const { rows } = await dbQuery(
        `UPDATE runner_tickets SET uses = COALESCE(uses, 0) + 1, used_at = NOW()
          WHERE token = $1 AND client_id = $2 AND COALESCE(uses, 0) < 2
          RETURNING uses, run_id, ${shopOk ? 'boosts,' : ''} EXTRACT(EPOCH FROM (NOW() - created_at)) * 1000 AS age_ms`,
        [ticket, clientId]
      )
      const spent = rows[0] ?? null
      boosted = Boolean(spent?.boosts)
      if (!spent) flag = flag ?? 'ticket_used'
      else {
        const ageMs = Number(spent.age_ms)
        if (ageMs > LIMITS.ticketMaxAgeMs) flag = flag ?? 'ticket_expired'
        else if (duration > ageMs / 1000 + LIMITS.clockSlack) flag = flag ?? 'clock'
        if (spent.uses >= 2) {
          if (!spent.run_id) flag = flag ?? 'ticket_used'
          else {
            const { rows: prev } = await dbQuery('SELECT * FROM runner_runs WHERE id = $1 AND client_id = $2', [
              spent.run_id,
              clientId,
            ])
            continued = prev[0] ?? null
            if (continued?.boosted) boosted = true
            // A continued run only ever grows.
            if (!continued || score < continued.score || duration < continued.duration_s) {
              continued = null
              flag = flag ?? 'ticket_used'
            }
          }
        }
      }
    } else {
      flag = flag ?? 'no_ticket'
      // Ticket-less posts can only ever reach the player's own profile, but still cap them.
      const { rows } = await dbQuery(
        `SELECT COUNT(*)::int AS n FROM runner_runs
          WHERE client_id = $1 AND flag = 'no_ticket'
            AND created_at > NOW() - make_interval(secs => $2)`,
        [clientId, RATE.windowSec]
      )
      if ((rows[0]?.n ?? 0) >= RATE.untrackedPerClient) return res.status(429).json({ error: 'slow_down' })
    }

    // A continued run keeps the mode it started on.
    if (continued) mode = cleanMode(continued.difficulty)
    else mode = resolveMode(mode, distance, duration)
    // A hero whose coins count extra reports the larger figure; the caps are per pickup.
    const pickups = Math.ceil(coins / goldMultiplier(req.body?.hero))
    const reason = implausible({ score, coins: pickups, distance, topSpeed, bestCombo, duration, mode })
    if (reason) {
      // Impossible numbers are not stored at all — not even on the cheater's profile.
      console.warn('[runner] rejected run', { clientId, reason, score, distance, duration })
      return res.status(422).json({ error: 'implausible_run', reason })
    }
    // A forged second post on a used ticket is dropped, not stored as a fresh run.
    if (flag === 'ticket_used') return res.status(409).json({ error: 'ticket_used' })
    // Held for review: kept, banked and counted, but off the public board for now.
    if (flag === null && (await needsReview({ score }))) {
      flag = 'review'
      console.warn('[runner] run held for review', { clientId, score, distance, duration, mode })
    }
    const verified = flag === null

    // A finished run must never be thrown away over a name clash. If the submitted name is
    // someone else's, the run is still recorded — under the name already on the profile.
    if (await nameTaken(name, clientId)) {
      const { rows } = await dbQuery('SELECT name FROM runner_profiles WHERE client_id = $1', [clientId])
      name = rows[0]?.name ?? 'Runner'
    }

    const RETURNING =
      'RETURNING id, name, score, coins, distance_m, top_speed, best_combo, duration_s, verified, difficulty, created_at'
    let entry
    if (continued) {
      const updated = await dbQuery(
        `UPDATE runner_runs SET name = $2, score = $3, coins = $4, distance_m = $5, top_speed = $6,
                best_combo = $7, duration_s = $8, verified = (verified AND $9), flag = COALESCE(flag, $10)
          WHERE id = $1 ${RETURNING}`,
        [continued.id, name, score, coins, distance, topSpeed, bestCombo, duration, verified, flag]
      )
      entry = updated.rows[0] ?? null
    } else {
      const inserted = await dbQuery(
        `INSERT INTO runner_runs
           (client_id, name, score, coins, distance_m, top_speed, best_combo, duration_s, account_id, verified, flag, difficulty${shopOk ? ', boosted' : ''})
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12${shopOk ? ', $13' : ''}) ${RETURNING}`,
        [clientId, name, score, coins, distance, topSpeed, bestCombo, duration, account?.id ?? null, verified, flag, mode, ...(shopOk ? [boosted] : [])]
      )
      entry = inserted.rows[0] ?? null
      if (entry && /^[0-9a-f]{48}$/.test(ticket)) {
        await dbQuery('UPDATE runner_tickets SET run_id = $1 WHERE token = $2', [entry.id, ticket])
      }
    }

    // Totals grow by what this post adds: the whole run, or only the part after a revive.
    const addScore = Math.max(0, continued ? score - Number(continued.score) : score)
    const addCoins = Math.max(0, continued ? coins - Number(continued.coins) : coins)
    // Coins only reach the spendable bank from runs the server handed a ticket for, scaled
    // by the mode (Easy ×0.7, Hard ×1.3). A continued run banks only what it added.
    const bankable = flag === null || flag === 'review'
    const bankMult = MODES[mode].bank
    const bankedTotal = bankable ? Math.round(coins * bankMult) : 0
    const wantedDelta = bankable
      ? Math.max(0, bankedTotal - (continued ? Math.round(Number(continued.coins) * bankMult) : 0))
      : 0
    // However the Gold was earned, one player banks at most this much in a day (a normal day is
    // about 5,000). Past it the run still counts for the board; the extra Gold is simply not paid.
    // Fails closed: if the allowance cannot be checked, no Gold is banked (the run still counts).
    const take = wantedDelta > 0 && shopOk
      ? await takeDailyDetailed(clientId, 'gold', wantedDelta, DAILY_GOLD_CAP)
      : { granted: 0, error: wantedDelta > 0 }
    const bankDelta = take.granted
    const writeProfile = (asName) => dbQuery(
      `INSERT INTO runner_profiles
         (client_id, name, best_score, total_score, total_coins, best_distance, best_combo, runs, bank)
       VALUES ($1, $2, $3, $7, GREATEST($8, 0), $5, $6, 1, GREATEST($9, 0))
       ON CONFLICT (client_id) DO UPDATE SET
         name = EXCLUDED.name,
         bank = GREATEST(runner_profiles.bank + $9, 0),
         best_score = GREATEST(runner_profiles.best_score, $3),
         total_score = runner_profiles.total_score + $7,
         total_coins = GREATEST(runner_profiles.total_coins + $8, 0),
         best_distance = GREATEST(runner_profiles.best_distance, EXCLUDED.best_distance),
         best_combo = GREATEST(runner_profiles.best_combo, EXCLUDED.best_combo),
         runs = runner_profiles.runs + $4,
         updated_at = NOW()
       RETURNING *`,
      [clientId, asName, score, continued ? 0 : 1, distance, bestCombo, addScore, addCoins, bankDelta]
    )
    let profileRows
    try {
      ;({ rows: profileRows } = await writeProfile(name))
    } catch (error) {
      if (error?.code !== '23505') throw error
      // Someone took the name a moment ago: keep the run, under the profile's own name.
      const { rows } = await dbQuery('SELECT name FROM runner_profiles WHERE client_id = $1', [clientId])
      ;({ rows: profileRows } = await writeProfile(rows[0]?.name ?? 'Runner'))
    }
    if (bankDelta !== 0 && profileRows[0]) {
      // Awaited: on serverless the process may freeze the moment the response is sent.
      await dbQuery('INSERT INTO runner_ledger (client_id, delta, reason, balance) VALUES ($1, $2, $3, $4)', [
        clientId,
        bankDelta,
        'run',
        profileRows[0].bank,
      ]).catch((error) => console.error('[runner] ledger write failed', error))
    }

    // Rank on the public board (one line per player). Unverified runs have no rank.
    let rank = null
    if (verified) {
      const { rows: rankRows } = await dbQuery(
        `SELECT COUNT(DISTINCT client_id)::int + 1 AS rank
           FROM runner_runs
          WHERE verified = true AND score > $1 AND client_id <> $2`,
        [score, clientId]
      )
      rank = rankRows[0]?.rank ?? null
    }

    // Experience for the season and the hero. Best effort: a hiccup here never loses the run.
    let progress = null
    if (verified && !continued && shopOk) {
      progress = await awardXp(clientId, req.body?.hero, distance, coins).catch((error) => {
        console.error('[runner] xp award failed', error)
        return null
      })
    }

    // The best clean run is kept as a ghost for others to race. Best effort, like the XP.
    if (verified && !continued && !boosted && shopOk && Array.isArray(req.body?.ghost)) {
      await saveGhost(clientId, profileRows[0]?.name ?? name, req.body?.hero, score, distance, req.body.ghost).catch((error) =>
        console.error('[runner] ghost save failed', error)
      )
    }

    res.json({
      entry,
      progress,
      profile: profileRows[0] ?? null,
      rank,
      verified,
      review: flag === 'review',
      reason: flag,
      // Credited for THIS post only (after the daily cap, revive part only) —
      // never the pre-cap whole-run figure the results screen used to show.
      banked: bankDelta,
      earned: wantedDelta,
      // A database hiccup grants 0 too, but it is not the cap: say which one it was.
      capReached: !take.error && bankDelta < wantedDelta,
      capError: take.error && wantedDelta > 0,
    })
  } catch (error) {
    console.error('[runner] run submit failed', error)
    res.status(500).json({ error: 'submit_failed' })
  }
})

router.__test = { needsReview, REVIEW }
module.exports = router
