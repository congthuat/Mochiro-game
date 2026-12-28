// What is on today for this player: the daily gift and its streak, the three daily quests, the level. It is the same state
// Mochi Run's own screens show (one economy, one season), read here so the lobby can show it, and claim it, without opening a game.
import { sfx } from '../hub/sfx'
import { useCallback, useEffect, useState } from 'react'
import { readSession, SESSION_KEY } from '../lib/auth'
import { fetchProgress, type ProgressState } from '../lib/progressApi'
import { cachedEconomy, economyAction, fetchEconomy, getRunnerClientId, type EconomyState } from '../lib/runnerApi'

export interface Today {
  signedIn: boolean
  economy: EconomyState | null
  progress: ProgressState | null
  /** Something is waiting to be claimed: a daily gift, a finished quest, last week's prize. */
  alert: boolean
  busy: string | null
  /** The last thing that went wrong, as a short code (shown by the panel). */
  error: string | null
  claimGift: () => Promise<number | null>
  claimQuest: (id: string) => Promise<number | null>
  claimSeason: () => Promise<number | null>
}

export function useToday(): Today {
  // Another tab signing in/out changes the account under this hub: re-render so clientId is re-read.
  const [, setSessionTick] = useState(0)
  useEffect(() => {
    const onStorage = (e: StorageEvent): void => {
      if (e.key === SESSION_KEY || e.key === null) setSessionTick((n) => n + 1)
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])
  const clientId = getRunnerClientId()
  const signedIn = !!readSession()
  const [economy, setEconomy] = useState<EconomyState | null>(() => cachedEconomy(clientId))
  const [progress, setProgress] = useState<ProgressState | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    // Account changed: never show the previous account's Gold/quests/season while the new
    // one loads (or if its fetch fails). Start from the new account's own cache, if any.
    setEconomy(cachedEconomy(clientId))
    setProgress(null)
    setBusy(null)
    setError(null)
    const load = (): void => {
      void fetchEconomy(clientId).then((state) => alive && state && setEconomy(state))
      if (readSession()) void fetchProgress(clientId).then((state) => alive && state && setProgress(state))
    }
    load()
    window.addEventListener('focus', load)
    return () => {
      alive = false
      window.removeEventListener('focus', load)
    }
  }, [clientId])

  const act = useCallback(
    async (key: string, action: Parameters<typeof economyAction>[1]): Promise<number | null> => {
      if (getRunnerClientId() !== clientId) return null
      setBusy(key)
      setError(null)
      const result = await economyAction(clientId, action)
      // The account changed while the claim was in flight: its result belongs to the old
      // account, so it must not land in the new account's state.
      if (getRunnerClientId() !== clientId) return null
      setBusy(null)
      if (result.state) setEconomy(result.state)
      if (!result.ok) {
        setError(result.error ?? 'failed')
        sfx.no()
        return null
      }
      void fetchProgress(clientId).then((state) => state && getRunnerClientId() === clientId && setProgress(state))
      sfx.claim()
      return result.reward ?? 0
    },
    [clientId]
  )

  const alert =
    !!economy &&
    (economy.daily.claimable || economy.quests.some((q) => !q.claimed && q.progress >= q.target) || economy.season.lastWeek.claimable)

  return {
    signedIn,
    economy,
    progress,
    alert,
    busy,
    error,
    claimGift: () => act('gift', { kind: 'daily' }),
    claimQuest: (id) => act(`quest:${id}`, { kind: 'quest', quest: id }),
    claimSeason: () => act('season', { kind: 'season' }),
  }
}

/** "3d 4h", "5h 12m", "9m": the time left, for a countdown that is read, not watched. */
export function timeLeft(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / 60000))
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  if (days > 0) return `${days}d ${hours}h`
  if (hours > 0) return `${hours}h ${minutes % 60}m`
  return `${Math.max(1, minutes)}m`
}

/** A clock that ticks once a minute, to keep countdowns honest. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60000)
    return () => window.clearInterval(id)
  }, [])
  return now
}
