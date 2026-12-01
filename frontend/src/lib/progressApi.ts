// Progression API: the season track, hero mastery, collections and the community goal.
// The server owns all of it; the client reads one snapshot and asks to claim.
import { api } from './api'
import { writeHeaders } from './runnerApi'

export interface Reward {
  gold?: number
  items?: { item: string; qty: number }[]
}

export interface SeasonRow {
  level: number
  free: Reward
  premium: Reward
  freeClaimed: boolean
  premiumClaimed: boolean
}

export interface HeroRewardRow {
  level: number
  reward: Reward
  claimed: boolean
  reached: boolean
}

export interface ProgressState {
  season: {
    key: string
    index: number
    start: number
    end: number
    xp: number
    xpPerLevel: number
    level: number
    maxLevel: number
    pass: boolean
    passPrice: { id: string; gold: number; usdc: string }
    track: SeasonRow[]
  }
  heroes: Record<string, { xp: number; level: number; xpPerLevel: number; maxLevel: number; rewards: HeroRewardRow[] }>
  collections: { id: string; items: string[]; owned: string[]; reward: Reward; claimed: boolean }[]
  community: {
    key: string
    end: number
    goal: number
    total: number
    reached: boolean
    joined: boolean
    claimed: boolean
    reward: Reward
  }
}

/** What a finished run earned, as the run submit reports it. */
export interface ProgressGain {
  xp: number
  seasonLevel: number
  seasonLevelBefore: number
  hero: string | null
  heroLevel: number | null
  heroLevelBefore: number | null
}

export async function fetchProgress(clientId: string): Promise<ProgressState | null> {
  try {
    const response = await fetch(api(`progress?client_id=${encodeURIComponent(clientId)}`), { cache: 'no-store' })
    if (!response.ok) return null
    return (await response.json()) as ProgressState
  } catch {
    return null
  }
}

export type ClaimRequest =
  | { kind: 'season'; track: 'free' | 'premium'; level: number }
  | { kind: 'hero'; hero: string; level: number }
  | { kind: 'collection'; id: string }
  | { kind: 'community' }

export async function claimReward(
  clientId: string,
  request: ClaimRequest
): Promise<{ reward?: Reward; state?: ProgressState; error?: string }> {
  try {
    const response = await fetch(api('progress/claim'), {
      method: 'POST',
      headers: writeHeaders(),
      body: JSON.stringify({ client_id: clientId, ...request }),
    })
    const data = (await response.json().catch(() => null)) as { reward?: Reward; state?: ProgressState; error?: string } | null
    if (!response.ok) return { error: data?.error ?? 'claim_failed' }
    return data ?? { error: 'claim_failed' }
  } catch {
    return { error: 'network' }
  }
}

/** How many rewards are waiting to be claimed (the badge on the season tile). */
export function claimableRewards(progress: ProgressState | null): number {
  if (!progress) return 0
  let n = 0
  for (const row of progress.season.track) {
    if (row.level > progress.season.level) break
    if (!row.freeClaimed) n += 1
    if (progress.season.pass && !row.premiumClaimed) n += 1
  }
  for (const hero of Object.values(progress.heroes)) n += hero.rewards.filter((r) => r.reached && !r.claimed).length
  n += progress.collections.filter((c) => c.owned.length === c.items.length && !c.claimed).length
  if (progress.community.reached && progress.community.joined && !progress.community.claimed) n += 1
  return n
}
