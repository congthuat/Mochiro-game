// Mochi Speed stage 3 meta systems, pure rules with no database in sight:
// the monthly online season, per-car mastery, the weekly challenge rotation
// and cup scoring. Routes own the SQL; everything that decides what a result
// is worth lives here so it can be tested without Postgres.
//
// Anti-farm lines, same as the Gold economy: online season points and online
// mastery only count a verified finish against at least one other distinct
// signed-in racer (guests and bots-only rooms earn nothing), the weekly
// reward pays once per week inside its own cap, and offline mastery/weekly
// are judged from the server replay, never a claim.

const { communityWeek } = require('./seasons')

// ------------------------------------------------------------ online season --
/** Season points by finishing place (1..6) in a qualifying online race. */
const SEASON_POINTS = [25, 18, 15, 12, 10, 8]

/** The online season is the calendar month (UTC): `2026-12`. */
function seasonKeyAt(now = Date.now()) {
  const d = new Date(now)
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

/** When the current season ends (ms): the first instant of next month UTC. */
function seasonEndsAt(now = Date.now()) {
  const d = new Date(now)
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)
}

/**
 * Season points for one online finish: the place table, but only a verified
 * finisher in a field of at least two distinct signed-in owners earns.
 * `humans` is that distinct-owner count, as in onlinePrize.
 */
function seasonPoints({ place, humans, finished }) {
  if (!finished || humans < 2) return 0
  const p = Math.floor(place)
  if (!(p >= 1 && p <= SEASON_POINTS.length)) return 0
  return SEASON_POINTS[p - 1]
}

// ------------------------------------------------------------- car mastery --
/**
 * Mastery is earned by driving the car: races, wins and banked drift points
 * (drift from the server replay offline; online races add races/wins only,
 * since nobody else's drift score is ever relayed). Levels are badge tiers
 * for the garage — cosmetics and pride, never pace.
 */
const MASTERY_THRESHOLDS = [0, 60, 180, 420, 900, 1600]

function masteryPoints({ races = 0, wins = 0, driftPoints = 0 }) {
  return Math.max(0, Math.floor(races)) * 10 + Math.max(0, Math.floor(wins)) * 40 + Math.floor(Math.max(0, driftPoints) / 100)
}

/** Badge level 0..5 for a mastery row, plus the points and next threshold. */
function masteryLevel(row = {}) {
  const points = masteryPoints(row)
  let level = 0
  for (let i = 1; i < MASTERY_THRESHOLDS.length; i += 1) {
    if (points >= MASTERY_THRESHOLDS[i]) level = i
  }
  return {
    level,
    points,
    nextAt: level + 1 < MASTERY_THRESHOLDS.length ? MASTERY_THRESHOLDS[level + 1] : null,
  }
}

// ---------------------------------------------------------- weekly challenge --
/**
 * One challenge a week, rotating through every track and mode. The reward
 * pays once per player per week (that is its cap) on top of the daily Gold
 * allowance, judged from the replayed finish. `kind` says what the replay
 * must show: win the race, reach the podium, bank drift points, or beat a
 * trial time.
 */
const WEEKLY_CHALLENGES = [
  { id: 'desert-win', track: 'desert', mode: 'speed', kind: 'win', reward: 600 },
  { id: 'snow-podium', track: 'snow', mode: 'items', kind: 'podium', reward: 500 },
  { id: 'sakura-drift', track: 'sakura', mode: 'drift', kind: 'drift', target: 5000, reward: 500 },
  { id: 'neon-trial', track: 'neon', mode: 'trial', kind: 'trial', target: 128, reward: 500 },
  { id: 'saigon-win', track: 'saigon', mode: 'items', kind: 'win', reward: 600 },
  { id: 'desert-podium', track: 'desert', mode: 'items', kind: 'podium', reward: 500 },
  { id: 'snow-win', track: 'snow', mode: 'speed', kind: 'win', reward: 600 },
  { id: 'neon-drift', track: 'neon', mode: 'drift', kind: 'drift', target: 5000, reward: 500 },
]

/** This week's challenge: the community week (Monday UTC) picks the rotation slot. */
function weeklyAt(now = Date.now()) {
  const week = communityWeek(now)
  const index = Math.floor(week.start / (7 * 86_400_000)) % WEEKLY_CHALLENGES.length
  return { ...WEEKLY_CHALLENGES[index], weekKey: week.key, startsAt: week.start, endsAt: week.end }
}

/** Whether a replayed finish completes the challenge. Track and mode must match. */
function weeklyMet(challenge, { track, mode, place, timeS, driftScore }) {
  if (!challenge || track !== challenge.track || mode !== challenge.mode) return false
  switch (challenge.kind) {
    case 'win':
      return place === 1
    case 'podium':
      return place >= 1 && place <= 3
    case 'drift':
      return Number(driftScore) >= challenge.target
    case 'trial':
      return Number(timeS) > 0 && Number(timeS) <= challenge.target
    default:
      return false
  }
}

// -------------------------------------------------------------------- cups --
/** Cup points by stage place (1..6); three stages, 30 points for a clean sweep. */
const CUP_POINTS = [10, 8, 6, 4, 2, 1]
const cupPoints = (place) => CUP_POINTS[Math.min(Math.max(Math.floor(place) || 6, 1), CUP_POINTS.length) - 1]

/** The medal a finished cup earns: gold needs near-perfection, bronze a real effort. */
function cupMedal(totalPoints) {
  if (totalPoints >= 24) return 'gold'
  if (totalPoints >= 18) return 'silver'
  if (totalPoints >= 12) return 'bronze'
  return null
}

module.exports = {
  SEASON_POINTS,
  seasonKeyAt,
  seasonEndsAt,
  seasonPoints,
  MASTERY_THRESHOLDS,
  masteryPoints,
  masteryLevel,
  WEEKLY_CHALLENGES,
  weeklyAt,
  weeklyMet,
  CUP_POINTS,
  cupPoints,
  cupMedal,
}
