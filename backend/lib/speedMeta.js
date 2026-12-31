// Mochi Speed meta systems, pure rules with no database in sight: the
// official six-week season and its ranking, per-car mastery, the weekly
// challenge rotation, cup scoring and the Tet event. Routes own the SQL;
// everything that decides what a result is worth lives here so it can be
// tested without Postgres.
//
// Anti-farm lines, same as the Gold economy: online season points and online
// mastery only count a verified finish against at least one other distinct
// signed-in racer (guests and bots-only rooms earn nothing), the weekly
// reward pays once per week inside its own cap, cup season points count only
// a player's best finished cup per cup per season, and offline
// mastery/weekly/cup/Tet are judged from the server replay, never a claim.
// Guests never hold a race ticket at all (authorise() wants a signed-in
// account), so no season source can be farmed anonymously.

const { communityWeek, seasonAt } = require('./seasons')

// ------------------------------------------------------------------- season --
/**
 * The official season is six weeks (42 days), the same season Mochi Run
 * already runs on: season 1 opened 2026-12-01 UTC and the next follows the
 * instant one ends, so the whole arcade shares one calendar. The ranking
 * adds three server-judged sources: online finishes, cups and the weekly
 * challenge.
 */
const speedSeasonAt = (now = Date.now()) => seasonAt(now)

/** The season before / at / after `now`, for the lobby calendar. */
function seasonCalendar(now = Date.now()) {
  const cur = seasonAt(now)
  const span = cur.end - cur.start
  const at = (index) => ({
    index,
    key: `s${index}`,
    start: cur.start + (index - cur.index) * span,
    end: cur.start + (index - cur.index + 1) * span,
  })
  return {
    previous: cur.index > 1 ? at(cur.index - 1) : null,
    current: at(cur.index),
    next: at(cur.index + 1),
  }
}

/** Season points by finishing place (1..6) in a qualifying online race. */
const SEASON_POINTS = [25, 18, 15, 12, 10, 8]
/** Season points for completing the weekly challenge (once a week). */
const WEEKLY_SEASON_POINTS = 50

/**
 * End-of-season rewards by final rank, decided by the server from the
 * standings when the player claims. Gold is one-off pride money, in line
 * with a few days of racing; the badge is kept for good.
 */
const SEASON_REWARD_TIERS = [
  { maxRank: 1, gold: 15000, badge: 'champion' },
  { maxRank: 3, gold: 10000, badge: 'gold' },
  { maxRank: 10, gold: 6000, badge: 'gold' },
  { maxRank: 50, gold: 3000, badge: 'silver' },
  { maxRank: 100, gold: 1500, badge: 'bronze' },
  { maxRank: Infinity, gold: 500, badge: 'racer' },
]

/** The reward a final rank earns, or null when the player scored nothing. */
function seasonRewardFor(rank, totalPoints) {
  if (!(totalPoints > 0) || !(rank >= 1)) return null
  const tier = SEASON_REWARD_TIERS.find((t) => rank <= t.maxRank)
  return { gold: tier.gold, badge: tier.badge }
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
  { id: 'heritage-win', track: 'heritage', mode: 'speed', kind: 'win', reward: 600 },
  { id: 'phoco-podium', track: 'phoco', mode: 'items', kind: 'podium', reward: 500 },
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
/** The cups, three stages each. Mirrors the lobby list in SpeedApp. */
const CUPS = [
  { id: 'sunset', tracks: ['sakura', 'desert', 'saigon'] },
  { id: 'peak', tracks: ['neon', 'snow', 'sakura'] },
  { id: 'heritage', tracks: ['heritage', 'saigon', 'sakura'] },
  { id: 'oldquarter', tracks: ['phoco', 'heritage', 'saigon'] },
]
const cupDef = (id) => CUPS.find((c) => c.id === id) ?? null

/** Cup points by stage place (1..6); three stages, 30 points for a clean sweep. */
const CUP_POINTS = [10, 8, 6, 4, 2, 1]

/**
 * Season points a finished cup adds: only the best cup of the season counts
 * per cup, so re-running a cup can improve the score (at most 30 a cup, 60
 * across both) but never farm it.
 */
const cupSeasonDelta = (bestPoints, totalPoints) => Math.max(0, Math.floor(totalPoints) - Math.max(0, Math.floor(bestPoints)))
const cupPoints = (place) => CUP_POINTS[Math.min(Math.max(Math.floor(place) || 6, 1), CUP_POINTS.length) - 1]

/** The medal a finished cup earns: gold needs near-perfection, bronze a real effort. */
function cupMedal(totalPoints) {
  if (totalPoints >= 24) return 'gold'
  if (totalPoints >= 18) return 'silver'
  if (totalPoints >= 12) return 'bronze'
  return null
}

// ---------------------------------------------------------------------- Tet --
/**
 * Tet 2027 (Dinh Mui): mung 1 is Saturday 2027-02-06 in Vietnam (UTC+7), the
 * official break runs 04-10/02. The event opens a week before the holiday
 * rush and closes after mung 8: 30/01 00:00 to 14/02 24:00 Vietnam time.
 * Decor and the challenge card can be previewed any time (?tet=1); rewards
 * only ever pay inside the real window, judged by the server clock and the
 * race replay like the weekly challenge.
 */
const TET_EVENT = {
  key: 'tet2027',
  startsAt: Date.UTC(2027, 0, 29, 17), // 2027-01-30 00:00 UTC+7
  endsAt: Date.UTC(2027, 1, 14, 17), //   2027-02-15 00:00 UTC+7
  tetDayAt: Date.UTC(2027, 1, 5, 17), //  2027-02-06 00:00 UTC+7, mung 1
  completionGold: 888,
  completionItem: 'trail_lantern',
  challenges: [
    { id: 'tet-saigon-win', track: 'saigon', modes: ['speed', 'items'], kind: 'win', reward: 888 },
    { id: 'tet-saigon-drift', track: 'saigon', modes: ['drift'], kind: 'drift', target: 5000, reward: 688 },
    { id: 'tet-saigon-trial', track: 'saigon', modes: ['trial'], kind: 'trial', target: 118, reward: 688 },
  ],
}

const tetAt = (now = Date.now()) => ({ ...TET_EVENT, active: now >= TET_EVENT.startsAt && now < TET_EVENT.endsAt })

/** Whether a replayed finish completes a Tet challenge. Track and mode must match. */
function tetMet(challenge, { track, mode, place, timeS, driftScore }) {
  if (!challenge || track !== challenge.track || !challenge.modes.includes(mode)) return false
  switch (challenge.kind) {
    case 'win':
      return place === 1
    case 'drift':
      return Number(driftScore) >= challenge.target
    case 'trial':
      return Number(timeS) > 0 && Number(timeS) <= challenge.target
    default:
      return false
  }
}

module.exports = {
  SEASON_POINTS,
  WEEKLY_SEASON_POINTS,
  speedSeasonAt,
  seasonCalendar,
  SEASON_REWARD_TIERS,
  seasonRewardFor,
  seasonPoints,
  MASTERY_THRESHOLDS,
  masteryPoints,
  masteryLevel,
  WEEKLY_CHALLENGES,
  weeklyAt,
  weeklyMet,
  CUPS,
  cupDef,
  CUP_POINTS,
  cupPoints,
  cupMedal,
  cupSeasonDelta,
  TET_EVENT,
  tetAt,
  tetMet,
}
