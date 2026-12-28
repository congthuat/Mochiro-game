// Progression content: the season track, hero mastery, collections and the weekly community goal.
// Pure data and small functions, shared by the progress routes and the pass price in the catalog.
// Nothing here touches the database.

const { COLLECTION_IDS } = require('./costumes')

const DAY = 86_400_000
/** Season 1 starts on this day (UTC); every season lasts SEASON_DAYS and the next one follows. */
const ANCHOR = Date.UTC(2026, 11, 1)
const SEASON_DAYS = 42
const SEASON_LEVELS = 30
// Season 1 launched at 120 XP/level and keeps it, so nobody drops a level
// mid-season; from season 2 the pass takes 240 XP/level (7,200 XP total),
// which a light player still finishes inside the 42 days.
const SEASON_XP_PER_LEVEL_BY_INDEX = { 1: 120 }
const SEASON_XP_PER_LEVEL_DEFAULT = 240
const HERO_XP_PER_LEVEL = 250
const HERO_MAX_LEVEL = 10
/** The season pass: one price in Gold or in USDC, valid for the season it was bought in. */
const PASS = { gold: 8000, usdc: '4' }

const BOOSTS = ['head', 'magnet', 'shield', 'double', 'ghost', 'revive']

function seasonAt(now = Date.now()) {
  const n = Math.max(0, Math.floor((now - ANCHOR) / (SEASON_DAYS * DAY)))
  const start = ANCHOR + n * SEASON_DAYS * DAY
  return { index: n + 1, key: `s${n + 1}`, start, end: start + SEASON_DAYS * DAY }
}

function seasonIndexOf(season) {
  if (season && typeof season === 'object') return season.index
  if (typeof season === 'number') return season
  const m = /^s(\d+)$/.exec(String(season ?? ''))
  return m ? Number(m[1]) : seasonAt().index
}

/** XP one season level costs in `season` (object, index or key; current season by default). */
function seasonXpPerLevel(season) {
  return SEASON_XP_PER_LEVEL_BY_INDEX[seasonIndexOf(season)] ?? SEASON_XP_PER_LEVEL_DEFAULT
}

/** What level `xp` season experience reaches (0 to SEASON_LEVELS) in `season`. */
const seasonLevel = (xp, season) => Math.min(SEASON_LEVELS, Math.floor(Math.max(0, xp) / seasonXpPerLevel(season)))
/** What mastery level `xp` hero experience reaches (1 to HERO_MAX_LEVEL). */
const heroLevel = (xp) => Math.min(HERO_MAX_LEVEL, 1 + Math.floor(Math.max(0, xp) / HERO_XP_PER_LEVEL))

/** A reward is { gold?: number, items?: [{ item, qty }] }. */
function seasonReward(track, level) {
  if (track === 'free') {
    if (level === SEASON_LEVELS) return { gold: 3000 }
    const gold = 100 + 25 * level
    const items = { 5: ['head', 2], 10: ['shield', 3], 15: ['revive', 2], 20: ['magnet', 3], 25: ['double', 3] }[level]
    return items ? { gold, items: [{ item: items[0], qty: items[1] }] } : { gold }
  }
  // The pass track is generous on looks (one is exclusive to the season) and boosts.
  const looks = { 8: 'trail_neon', 16: 'pet_coin', 24: 'pet_node', 30: 'trail_gold' }
  if (looks[level]) return { items: [{ item: looks[level], qty: 1 }] }
  if (level % 2 === 1) return { items: [{ item: BOOSTS[(level >> 1) % BOOSTS.length], qty: 2 }] }
  return { gold: 300 + 20 * level }
}

function seasonTrack() {
  return Array.from({ length: SEASON_LEVELS }, (_, i) => ({
    level: i + 1,
    free: seasonReward('free', i + 1),
    premium: seasonReward('premium', i + 1),
  }))
}

const HERO_GOLD = { 2: 400, 3: 600, 4: 800, 5: 1000, 6: 1400, 7: 1800, 8: 2200, 9: 2600, 10: 3500 }
function heroReward(level) {
  const gold = HERO_GOLD[level]
  if (!gold) return null
  return level === HERO_MAX_LEVEL ? { gold, items: [{ item: 'revive', qty: 5 }] } : { gold }
}
function heroTrack() {
  return Array.from({ length: HERO_MAX_LEVEL - 1 }, (_, i) => ({ level: i + 2, reward: heroReward(i + 2) }))
}

/** Sets of looks; owning all of a set pays a reward once. */
const COLLECTIONS = {
  builder: { items: ['trail_blocks', 'pet_node'], reward: { gold: 2500 } },
  stable: { items: ['trail_stable', 'pet_coin'], reward: { gold: 3000 } },
  shine: { items: ['trail_gold', 'trail_neon'], reward: { gold: 3500, items: [{ item: 'head', qty: 5 }] } },
  // Costume sets: own every costume of a collection and it pays a trail and some Gold.
  cos_mochiro: { items: COLLECTION_IDS.mochiro, reward: { gold: 6000, items: [{ item: 'trail_petals', qty: 1 }] } },
  cos_builder: { items: COLLECTION_IDS.builder, reward: { gold: 6000, items: [{ item: 'trail_commits', qty: 1 }] } },
  cos_stable: { items: COLLECTION_IDS.stable, reward: { gold: 6000, items: [{ item: 'trail_peg', qty: 1 }] } },
  cos_viet: { items: COLLECTION_IDS.viet, reward: { gold: 6000, items: [{ item: 'trail_lotus', qty: 1 }] } },
  cos_circle: { items: COLLECTION_IDS.circle, reward: { gold: 6000, items: [{ item: 'trail_rings', qty: 1 }] } },
  cos_chain: { items: COLLECTION_IDS.chain, reward: { gold: 6000, items: [{ item: 'trail_chains', qty: 1 }] } },
  cos_speed: { items: COLLECTION_IDS.speed, reward: { gold: 6000, items: [{ item: 'trail_bolts', qty: 1 }] } },
  cos_cosmos: { items: COLLECTION_IDS.cosmos, reward: { gold: 6000, items: [{ item: 'trail_stardust', qty: 1 }] } },
  cos_myth: { items: COLLECTION_IDS.myth, reward: { gold: 6000, items: [{ item: 'trail_embers', qty: 1 }] } },
  cos_city: { items: COLLECTION_IDS.city, reward: { gold: 6000, items: [{ item: 'trail_neonsign', qty: 1 }] } },
  master: {
    items: ['trail_blocks', 'trail_stable', 'trail_gold', 'trail_neon', 'pet_coin', 'pet_node'],
    reward: { gold: 10000, items: [{ item: 'revive', qty: 5 }] },
  },
}

/** The whole community plays toward one number a week; reaching it pays every player who joined in. */
const COMMUNITY = { goal: 3_000_000, reward: { gold: 1500, items: [{ item: 'revive', qty: 2 }] } }
function communityWeek(now = Date.now()) {
  const d = new Date(now)
  const sinceMonday = (d.getUTCDay() + 6) % 7
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - sinceMonday)
  return { key: `w${new Date(start).toISOString().slice(0, 10)}`, start, end: start + 7 * DAY }
}

/** Experience one verified run is worth, for the season and for the hero that ran it. */
const runXp = (distanceM, coins) => Math.max(10, Math.min(150, 10 + Math.floor(distanceM / 50) + Math.floor(coins / 10)))

module.exports = {
  PASS, SEASON_LEVELS, SEASON_XP_PER_LEVEL_BY_INDEX, SEASON_XP_PER_LEVEL_DEFAULT, HERO_XP_PER_LEVEL, HERO_MAX_LEVEL, COLLECTIONS, COMMUNITY,
  seasonAt, seasonXpPerLevel, seasonLevel, heroLevel, seasonReward, seasonTrack, heroReward, heroTrack, communityWeek, runXp,
}
