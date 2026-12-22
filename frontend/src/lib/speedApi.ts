// Mochi Speed's board: the server plays a run's inputs again before it counts (backend/lib/speedRuns.js).
import { api } from './api'
import { writeHeaders } from './runnerApi'

export interface SpeedRow {
  rank: number
  name: string
  hero: string | null
  time_ms: number
  best_lap_ms: number | null
}

export interface SpeedBoard {
  top: SpeedRow[]
  mine: { rank: number; time_ms: number; best_lap_ms: number | null } | null
}

export async function fetchSpeedBoard(track: string, clientId?: string): Promise<SpeedBoard | null> {
  try {
    const query = `track=${encodeURIComponent(track)}${clientId ? `&client_id=${encodeURIComponent(clientId)}` : ''}`
    const response = await fetch(api(`speed/board?${query}`))
    if (!response.ok) return null
    return (await response.json()) as SpeedBoard
  } catch {
    return null
  }
}

/** The inputs of the run at `rank` on the board; the browser plays them to get a ghost. */
export async function fetchSpeedGhost(track: string, rank: number): Promise<{ name: string; time_ms: number; car: string; runs: number[] } | null> {
  try {
    const response = await fetch(api(`speed/ghost?track=${encodeURIComponent(track)}&rank=${rank}`))
    if (!response.ok) return null
    return (await response.json()) as { name: string; time_ms: number; car: string; runs: number[] }
  } catch {
    return null
  }
}

export type SpeedSubmit = { ok: true; rank: number; newBest: boolean; bestMs: number } | { ok: false; error: string }

export async function submitSpeedRun(clientId: string, run: { track: string; car: string; time: number; runs: number[] }, hero: string | null): Promise<SpeedSubmit> {
  try {
    const response = await fetch(api('speed/run'), {
      method: 'POST',
      headers: writeHeaders(),
      body: JSON.stringify({ client_id: clientId, track: run.track, car: run.car, hero, time: run.time, runs: run.runs }),
    })
    const body = (await response.json().catch(() => null)) as { error?: string; rank?: number; new_best?: boolean; best_ms?: number } | null
    if (!response.ok || !body || body.error) return { ok: false, error: body?.error ?? `http_${response.status}` }
    return { ok: true, rank: body.rank ?? 0, newBest: !!body.new_best, bestMs: body.best_ms ?? 0 }
  } catch {
    return { ok: false, error: 'offline' }
  }
}

/** Tells the server a race was finished: it counts for the daily quests, gives season XP and a little Gold (how much comes back). */
export interface SpeedFinish {
  counted: boolean
  /** Why it did not count ('daily_limit'), when counted is false. */
  reason?: string
  gold: number
  /** The full prize for the place, before the daily Gold cap trimmed it. */
  prize: number
}

export async function reportSpeedRace(clientId: string, race: { track: string; mode: string; place: number; total: number }): Promise<SpeedFinish | null> {
  try {
    const response = await fetch(api('speed/finish'), { method: 'POST', headers: writeHeaders(), body: JSON.stringify({ client_id: clientId, ...race }) })
    if (!response.ok) return null
    const data = (await response.json()) as { counted?: boolean; reason?: string; gold?: number; prize?: number }
    return { counted: !!data.counted, reason: data.reason, gold: Number(data.gold ?? 0), prize: Number(data.prize ?? data.gold ?? 0) }
  } catch {
    return null /* the race is not counted; nothing else depends on it */
  }
}
