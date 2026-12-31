// Bộ ấn Di Sản — five lantern seals, one hidden in each of five heritage zones.
// Collect all five within one calendar week (they accumulate across runs, so a
// short run never wastes progress) to earn the keeper title and a cosmetic HUD
// frame. No Gold, no power: the frame only deepens (bronze → silver → gold) as
// the lifetime seal count grows across weeks — a slow mission that outlives any
// single run. Everything lives in localStorage on this device; nothing here is
// server-verified, so the title/frame are cosmetic only by design.

export interface SealDef {
  /** Zone (biome) id the seal hides in — see BIOMES in config.ts. */
  zone: string
  /** Lantern paper colour, so each seal reads as its zone's lantern from afar. */
  colour: string
}

/** The five seals, in the order the HUD dots fill. */
export const HERITAGE_SEALS: SealDef[] = [
  { zone: 'terraces', colour: '#ff4d3d' },
  { zone: 'halong', colour: '#2fd4c4' },
  { zone: 'floatmarket', colour: '#ffb02e' },
  { zone: 'temple', colour: '#57d977' },
  { zone: 'blossom', colour: '#ff7ab8' },
]

export const SEAL_BY_ZONE = new Map(HERITAGE_SEALS.map((seal) => [seal.zone, seal]))

/** Lifetime seals needed for each frame tier: 1 bronze, 2 silver, 3 gold. */
export const SEAL_TIER_TARGETS = [5, 15, 30]

export interface SealState {
  /** ISO week key the `got` list belongs to, e.g. "2026-W53". */
  week: string
  /** Zone ids collected this week. */
  got: string[]
  /** Seals collected across every week — drives the frame tier. */
  lifetime: number
  /** Whole weeks finished with all five seals. */
  weeksDone: number
}

const KEY = 'mochiro.heritageSeals.v1'

/** ISO-8601 week key in the player's local timezone (weeks start Monday). */
export function weekKey(now = new Date()): string {
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  // Shift to the Thursday of this week; its year is the ISO week-year.
  date.setDate(date.getDate() + 3 - ((date.getDay() + 6) % 7))
  const yearStart = new Date(date.getFullYear(), 0, 1)
  const week = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7)
  return `${date.getFullYear()}-W${String(week).padStart(2, '0')}`
}

let cache: SealState | null = null

function fresh(week: string, lifetime = 0, weeksDone = 0): SealState {
  return { week, got: [], lifetime, weeksDone }
}

function save(state: SealState): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(state))
  } catch {
    // Storage full or blocked: the set still works for this session.
  }
}

/** This week's progress, rolling the set over (lifetime kept) when the week turns. */
export function sealState(now = new Date()): SealState {
  const week = weekKey(now)
  if (cache && cache.week === week) return cache
  let stored: Partial<SealState> | null = null
  try {
    const raw = window.localStorage.getItem(KEY)
    stored = raw ? (JSON.parse(raw) as Partial<SealState>) : null
  } catch {
    stored = null
  }
  const lifetime = Math.max(0, Math.floor(stored?.lifetime ?? 0))
  const weeksDone = Math.max(0, Math.floor(stored?.weeksDone ?? 0))
  if (stored && stored.week === week && Array.isArray(stored.got)) {
    const got = HERITAGE_SEALS.map((seal) => seal.zone).filter((zone) => stored.got?.includes(zone))
    cache = { week, got, lifetime, weeksDone }
  } else {
    // A new week (or first visit): the five lanterns go back out on the road.
    cache = fresh(week, lifetime, weeksDone)
    if (stored) save(cache)
  }
  return cache
}

/** Frame tier from the lifetime count: 0 none, 1 bronze, 2 silver, 3 gold. */
export function sealTier(lifetime: number): number {
  let tier = 0
  for (const target of SEAL_TIER_TARGETS) if (lifetime >= target) tier += 1
  return tier
}

export interface SealCollect {
  state: SealState
  /** False when this week's seal for the zone was already banked. */
  added: boolean
  /** This pickup finished the week's set of five. */
  completedWeek: boolean
  /** New frame tier if this pickup raised it, else 0. */
  tierUp: number
}

/** Banks a seal. Idempotent per zone per week; lifetime only ever grows. */
export function collectSeal(zone: string, now = new Date()): SealCollect {
  const state = sealState(now)
  if (!SEAL_BY_ZONE.has(zone) || state.got.includes(zone)) {
    return { state, added: false, completedWeek: false, tierUp: 0 }
  }
  const tierBefore = sealTier(state.lifetime)
  state.got = HERITAGE_SEALS.map((seal) => seal.zone).filter(
    (name) => name === zone || state.got.includes(name)
  )
  state.lifetime += 1
  const completedWeek = state.got.length === HERITAGE_SEALS.length
  if (completedWeek) state.weeksDone += 1
  save(state)
  const tier = sealTier(state.lifetime)
  return { state, added: true, completedWeek, tierUp: tier > tierBefore ? tier : 0 }
}

/**
 * Which lane a zone's seal floats in this week. Stable all week (so a missed
 * seal can be hunted again next run in the same lane), reshuffled next week.
 */
export function sealLane(week: string, zone: string): number {
  let hash = 2166136261
  const text = `${week}:${zone}`
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0) % 3
}
