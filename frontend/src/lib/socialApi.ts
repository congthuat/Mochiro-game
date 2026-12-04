// Social features: gifts between players, teams, and ghost runs. The server owns every rule;
// these are thin typed calls.
import { api } from './api'
import { writeHeaders } from './runnerApi'
import type { Reward } from './progressApi'

async function read<T>(path: string): Promise<T | null> {
  try {
    const response = await fetch(api(path), { cache: 'no-store' })
    return response.ok ? ((await response.json()) as T) : null
  } catch {
    return null
  }
}

async function write<T extends object>(path: string, body: Record<string, unknown>): Promise<T & { error?: string }> {
  try {
    const response = await fetch(api(path), { method: 'POST', headers: writeHeaders(), body: JSON.stringify(body) })
    const data = (await response.json().catch(() => null)) as (T & { error?: string }) | null
    if (!response.ok) return { ...(data ?? ({} as T)), error: data?.error ?? 'failed' }
    return data ?? ({ error: 'failed' } as T & { error?: string })
  } catch {
    return { error: 'network' } as T & { error?: string }
  }
}

// ------------------------------------------------------------------ gifts ----
export interface GiftEntry {
  id: number
  from: string
  item: string
  note: string
  at: string
}
export interface GiftInbox {
  inbox: GiftEntry[]
  sentToday: number
  limit: number
}

export const fetchGifts = (clientId: string) => read<GiftInbox>(`gifts?client_id=${encodeURIComponent(clientId)}`)
export const lookupPlayer = (name: string) => read<{ exists: boolean; name: string | null }>(`gifts/lookup?name=${encodeURIComponent(name)}`)
export const sendGift = (clientId: string, toName: string, item: string, note: string) =>
  write<{ sent?: string; to?: string; bank?: number }>('gifts/send', { client_id: clientId, to_name: toName, item, note })
export const claimGift = (clientId: string, id: number) =>
  write<{ claimed?: string; inbox?: GiftEntry[] }>('gifts/claim', { client_id: clientId, id })

// ------------------------------------------------------------------ teams ----
export interface TeamMember {
  name: string
  coins: number
  owner: boolean
  me: boolean
}
export interface TeamView {
  id: number
  name: string
  code: string
  members: TeamMember[]
  weekCoins: number
  reached: boolean
  joined: boolean
  claimed: boolean
  rank: number | null
}
export interface TeamsState {
  team: TeamView | null
  top: { rank: number; id: number; name: string; members: number; coins: number }[]
  goal: number
  reward: Reward
  week: string
}

export const fetchTeams = (clientId: string) => read<TeamsState>(`teams?client_id=${encodeURIComponent(clientId)}`)
type TeamResult = { state?: TeamsState; reward?: Reward }
export const createTeam = (clientId: string, name: string) => write<TeamResult>('teams/create', { client_id: clientId, name })
export const joinTeam = (clientId: string, code: string) => write<TeamResult>('teams/join', { client_id: clientId, code })
export const leaveTeam = (clientId: string) => write<TeamResult>('teams/leave', { client_id: clientId })
export const claimTeam = (clientId: string) => write<TeamResult>('teams/claim', { client_id: clientId })

// ----------------------------------------------------------------- ghosts ----
export interface GhostMeta {
  id: number
  name: string
  hero: string | null
  score: number
  distance: number
}
export interface GhostData extends GhostMeta {
  /** Flat [distance m, lane x, height y] triples, one every 0.25 s. */
  samples: number[]
}
export const fetchGhosts = (clientId: string) => read<{ mine: GhostMeta | null; top: GhostMeta[] }>(`ghosts?client_id=${encodeURIComponent(clientId)}`)
export const fetchGhostData = (id: number) => read<GhostData>(`ghosts/${id}`)

// ---------------------------------------------------------- reports, privacy ----
/** Flag a name, a team or a gift note for whoever moderates. */
export const reportTarget = (clientId: string, kind: 'player' | 'team' | 'gift', target: string, note = '') =>
  write<{ received?: boolean }>('reports', { client_id: clientId, kind, target, note })

/** Delete the signed-in player's data. The server removes progress, items, runs, ghosts and the sign-in itself. */
export const deleteAccount = (clientId: string) => write<{ deleted?: boolean }>('privacy/delete', { client_id: clientId, confirm: 'DELETE' })
