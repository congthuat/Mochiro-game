// Friends: the code you share is your invite code. See backend/routes/friends.js.
import { api } from './api'
import { inviteLink, writeHeaders } from './runnerApi'

export interface Friend {
  code: string
  name: string
  best_score: number
  best_distance: number
  speed: { sakura: number | null; neon: number | null; saigon: number | null }
}

export interface FriendList {
  code: string | null
  friends: Friend[]
}

export async function fetchFriends(clientId: string): Promise<FriendList | null> {
  try {
    const response = await fetch(api(`friends?client_id=${encodeURIComponent(clientId)}`), { cache: 'no-store' })
    if (!response.ok) return null
    return (await response.json()) as FriendList
  } catch {
    return null
  }
}

export type FriendResult = { ok: true; already: boolean; name: string } | { ok: false; error: string }

async function post(path: string, clientId: string, code: string): Promise<{ ok: boolean; body: { error?: string; already?: boolean; friend?: { name: string } } | null }> {
  try {
    const response = await fetch(api(path), { method: 'POST', headers: writeHeaders(), body: JSON.stringify({ client_id: clientId, code }) })
    const body = (await response.json().catch(() => null)) as { error?: string; already?: boolean; friend?: { name: string } } | null
    return { ok: response.ok && !body?.error, body }
  } catch {
    return { ok: false, body: { error: 'offline' } }
  }
}

export async function addFriend(clientId: string, code: string): Promise<FriendResult> {
  const { ok, body } = await post('friends/add', clientId, code.trim().toUpperCase())
  return ok ? { ok: true, already: !!body?.already, name: body?.friend?.name ?? '' } : { ok: false, error: body?.error ?? 'failed' }
}

export async function removeFriend(clientId: string, code: string): Promise<boolean> {
  return (await post('friends/remove', clientId, code)).ok
}

/** The link you send a friend: it pays the invite bonus when they join, and opens the "add friend" prompt. */
export function friendLink(code: string): string {
  return `${inviteLink(code)}#/friend/${encodeURIComponent(code)}`
}
