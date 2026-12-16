// Progression: season experience and rewards, hero mastery, collections and the community goal.
// All state lives in a few small tables (db/ensure.js); every claim is a row in runner_claims, so
// a reward is paid at most once however often the request is repeated.
const { dbQuery } = require('../db/client')
const { BOOST_IDS, passId } = require('./catalog')
const { grantItems, payGold } = require('./inventory')
const S = require('./seasons')
const { takeDaily } = require('./limits')

/** A player can earn this much season and hero experience in a day (about 75 normal runs). */
const DAILY_XP_CAP = 3000

const isStack = (item) => BOOST_IDS.includes(item)
const HERO_IDS = new Set(['kai', 'mika', 'bjorn', 'nyx', 'rin', 'tim', 'ezgi', 'jeremy'])
const cleanHero = (value) => (HERO_IDS.has(String(value)) ? String(value) : null)

// The community total is the same for everybody, so one query a minute is plenty.
let communityCache = { key: '', at: 0, total: 0 }
async function communityTotal(week) {
  const now = Date.now()
  if (communityCache.key === week.key && now - communityCache.at < 60_000) return communityCache.total
  const { rows } = await dbQuery(
    `SELECT COALESCE(SUM(coins), 0)::bigint AS total FROM runner_runs WHERE verified = true AND created_at >= $1`,
    [new Date(week.start)]
  )
  communityCache = { key: week.key, at: now, total: Number(rows[0]?.total ?? 0) }
  return communityCache.total
}

/** Adds the experience of a verified run. Returns what changed so the game can show a level-up. */
async function awardXp(clientId, heroId, distanceM, coins) {
  const xp = await takeDaily(clientId, 'xp', S.runXp(distanceM, coins), DAILY_XP_CAP)
  if (xp <= 0) return null
  const season = S.seasonAt()
  const hero = cleanHero(heroId)
  const { rows } = await dbQuery(
    `INSERT INTO runner_season_xp (client_id, season_key, xp) VALUES ($1, $2, $3)
     ON CONFLICT (client_id, season_key) DO UPDATE SET xp = runner_season_xp.xp + $3 RETURNING xp`,
    [clientId, season.key, xp]
  )
  const seasonXp = Number(rows[0]?.xp ?? xp)
  let heroXp = null
  if (hero) {
    const r = await dbQuery(
      `INSERT INTO runner_hero_xp (client_id, hero, xp) VALUES ($1, $2, $3)
       ON CONFLICT (client_id, hero) DO UPDATE SET xp = runner_hero_xp.xp + $3 RETURNING xp`,
      [clientId, hero, xp]
    )
    heroXp = Number(r.rows[0]?.xp ?? xp)
  }
  return {
    xp,
    seasonLevel: S.seasonLevel(seasonXp),
    seasonLevelBefore: S.seasonLevel(seasonXp - xp),
    hero,
    heroLevel: heroXp === null ? null : S.heroLevel(heroXp),
    heroLevelBefore: heroXp === null ? null : S.heroLevel(heroXp - xp),
  }
}

/**
 * Season experience for something that is not a run of Mochi Run (a race in Mochi Speed). It shares the daily allowance of
 * runs, so the two games add up to the same level and neither is a faster way to it. Returns null when nothing was granted.
 */
async function awardFlatXp(clientId, amount) {
  const xp = await takeDaily(clientId, 'xp', amount, DAILY_XP_CAP)
  if (xp <= 0) return null
  const season = S.seasonAt()
  const { rows } = await dbQuery(
    `INSERT INTO runner_season_xp (client_id, season_key, xp) VALUES ($1, $2, $3)
     ON CONFLICT (client_id, season_key) DO UPDATE SET xp = runner_season_xp.xp + $3 RETURNING xp`,
    [clientId, season.key, xp]
  )
  const seasonXp = Number(rows[0]?.xp ?? xp)
  return { xp, seasonLevel: S.seasonLevel(seasonXp), seasonLevelBefore: S.seasonLevel(seasonXp - xp) }
}

async function loadState(clientId) {
  const season = S.seasonAt()
  const week = S.communityWeek()
  const [sx, hx, claims, inv, played, total] = await Promise.all([
    dbQuery('SELECT xp FROM runner_season_xp WHERE client_id = $1 AND season_key = $2', [clientId, season.key]),
    dbQuery('SELECT hero, xp FROM runner_hero_xp WHERE client_id = $1', [clientId]),
    dbQuery('SELECT claim_key FROM runner_claims WHERE client_id = $1', [clientId]),
    dbQuery('SELECT item_id FROM runner_inventory WHERE client_id = $1 AND qty > 0', [clientId]),
    dbQuery('SELECT 1 FROM runner_runs WHERE client_id = $1 AND verified = true AND created_at >= $2 LIMIT 1', [clientId, new Date(week.start)]),
    communityTotal(week),
  ])
  return {
    season,
    week,
    seasonXp: Number(sx.rows[0]?.xp ?? 0),
    heroXp: Object.fromEntries(hx.rows.map((r) => [r.hero, Number(r.xp)])),
    claimed: new Set(claims.rows.map((r) => r.claim_key)),
    owned: new Set(inv.rows.map((r) => r.item_id)),
    played: played.rows.length > 0,
    total,
  }
}

/** The whole picture the Progress sheet draws. */
async function progressState(clientId) {
  const st = await loadState(clientId)
  const pass = st.owned.has(passId())
  const level = S.seasonLevel(st.seasonXp)
  const key = st.season.key
  return {
    season: {
      key,
      index: st.season.index,
      start: st.season.start,
      end: st.season.end,
      xp: st.seasonXp,
      xpPerLevel: S.SEASON_XP_PER_LEVEL,
      level,
      maxLevel: S.SEASON_LEVELS,
      pass,
      passPrice: { id: passId(), gold: S.PASS.gold, usdc: S.PASS.usdc },
      track: S.seasonTrack().map((row) => ({
        ...row,
        freeClaimed: st.claimed.has(`season:${key}:free:${row.level}`),
        premiumClaimed: st.claimed.has(`season:${key}:premium:${row.level}`),
      })),
    },
    heroes: Object.fromEntries(
      [...HERO_IDS].map((id) => {
        const xp = st.heroXp[id] ?? 0
        const lvl = S.heroLevel(xp)
        return [
          id,
          {
            xp,
            level: lvl,
            xpPerLevel: S.HERO_XP_PER_LEVEL,
            maxLevel: S.HERO_MAX_LEVEL,
            rewards: S.heroTrack().map((row) => ({ ...row, claimed: st.claimed.has(`hero:${id}:${row.level}`), reached: lvl >= row.level })),
          },
        ]
      })
    ),
    collections: Object.entries(S.COLLECTIONS).map(([id, c]) => ({
      id,
      items: c.items,
      owned: c.items.filter((item) => st.owned.has(item)),
      reward: c.reward,
      claimed: st.claimed.has(`collection:${id}`),
    })),
    community: {
      key: st.week.key,
      end: st.week.end,
      goal: S.COMMUNITY.goal,
      total: st.total,
      reached: st.total >= S.COMMUNITY.goal,
      joined: st.played,
      claimed: st.claimed.has(`community:${st.week.key}`),
      reward: S.COMMUNITY.reward,
    },
  }
}

async function payReward(clientId, reward, reason) {
  if (reward.items?.length) await grantItems(clientId, reward.items, isStack)
  if (reward.gold) await payGold(clientId, reward.gold, reason)
}

/**
 * Claims one reward. Returns { reward } or { error }. The claim row is written first and is the
 * lock: a repeated request finds it and pays nothing.
 */
async function claim(clientId, body) {
  const st = await loadState(clientId)
  const kind = String(body.kind ?? '')
  let key = null
  let reward = null
  if (kind === 'season') {
    const track = body.track === 'premium' ? 'premium' : 'free'
    const level = Math.floor(Number(body.level))
    if (!(level >= 1 && level <= S.SEASON_LEVELS)) return { error: 'invalid_level' }
    if (S.seasonLevel(st.seasonXp) < level) return { error: 'level_not_reached' }
    if (track === 'premium' && !st.owned.has(passId())) return { error: 'pass_required' }
    key = `season:${st.season.key}:${track}:${level}`
    reward = S.seasonReward(track, level)
  } else if (kind === 'hero') {
    const hero = cleanHero(body.hero)
    const level = Math.floor(Number(body.level))
    reward = hero && S.heroReward(level)
    if (!reward) return { error: 'invalid_level' }
    if (S.heroLevel(st.heroXp[hero] ?? 0) < level) return { error: 'level_not_reached' }
    key = `hero:${hero}:${level}`
  } else if (kind === 'collection') {
    const entry = S.COLLECTIONS[String(body.id)]
    if (!entry) return { error: 'unknown_collection' }
    if (!entry.items.every((item) => st.owned.has(item))) return { error: 'incomplete' }
    key = `collection:${body.id}`
    reward = entry.reward
  } else if (kind === 'community') {
    if (st.total < S.COMMUNITY.goal) return { error: 'goal_not_reached' }
    if (!st.played) return { error: 'not_joined' }
    key = `community:${st.week.key}`
    reward = S.COMMUNITY.reward
  } else {
    return { error: 'unknown_kind' }
  }
  const { rows } = await dbQuery(
    'INSERT INTO runner_claims (client_id, claim_key) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING claim_key',
    [clientId, key]
  )
  if (!rows[0]) return { error: 'already_claimed', status: 409 }
  await payReward(clientId, reward, `claim:${key}`)
  return { reward }
}

module.exports = { awardXp, awardFlatXp, progressState, claim }
