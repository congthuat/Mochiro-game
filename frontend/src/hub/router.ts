// A tiny hash router for the arcade: "#/runner" is Mochi Run, "#/speed" is Mochi Speed and no hash is
// the lobby. A hash needs no setting on the web host (no rewrite rule) and the Back button works.
import { useSyncExternalStore } from 'react'

export type GameId = 'runner' | 'speed'
export type Route = 'hub' | GameId

const GAMES: GameId[] = ['runner', 'speed']
const LAST_KEY = 'mochiro.lastGame'

export function routeFromLocation(): Route {
  const hash = window.location.hash.replace(/^#\/?/, '')
  const found = GAMES.find((id) => id === hash)
  if (found) return found
  // An invite link (?invite=…) is for Mochi Run, so it skips the lobby, as it always did.
  if (!hash && new URLSearchParams(window.location.search).has('invite')) return 'runner'
  return 'hub'
}

function subscribe(listener: () => void): () => void {
  window.addEventListener('hashchange', listener)
  return () => window.removeEventListener('hashchange', listener)
}

export function useRoute(): Route {
  return useSyncExternalStore(subscribe, routeFromLocation, () => 'hub' as Route)
}

/** The game the player opened last, for the lobby's "Continue" row. */
export function lastGame(): GameId | null {
  try {
    const id = localStorage.getItem(LAST_KEY)
    return GAMES.find((game) => game === id) ?? null
  } catch {
    return null
  }
}

export function go(route: Route): void {
  if (route !== 'hub') {
    try {
      localStorage.setItem(LAST_KEY, route)
    } catch {
      /* private mode: the lobby just has nothing to continue */
    }
  }
  window.location.hash = route === 'hub' ? '/' : `/${route}`
  window.scrollTo(0, 0)
}

/** Opening a game by invite also counts as playing it. */
export function rememberRoute(route: Route): void {
  if (route === 'hub') return
  try {
    localStorage.setItem(LAST_KEY, route)
  } catch {
    /* ignore */
  }
}
