// A tiny hash router: "#/runner" is Mochi Run, "#/speed" is Mochi Speed, "#/rank" and "#/me" are lobby pages and no hash is
// the lobby. A game can take an argument ("#/runner/shop" opens Mochi Run on its shop). A hash needs no setting on
// the web host (no rewrite rule) and the Back button works.
import { useSyncExternalStore } from 'react'

export type GameId = 'runner' | 'speed' | 'blast'
export type Route = 'hub' | 'rank' | 'me' | GameId

const GAMES: GameId[] = ['runner', 'speed', 'blast']
const PAGES = ['rank', 'me'] as const
const LAST_KEY = 'mochiro.lastGame'

const parts = (): string[] => window.location.hash.replace(/^#\/?/, '').split('/').filter(Boolean)

export function routeFromLocation(): Route {
  const [head] = parts()
  const game = GAMES.find((id) => id === head)
  if (game) return game
  const page = PAGES.find((id) => id === head)
  if (page) return page
  // "#/friend/CODE": a friend's link, which lands on the friends board.
  if (head === 'friend') return 'rank'
  // An invite link (?invite=…) is for Mochi Run, so it skips the lobby, as it always did.
  if (!head && new URLSearchParams(window.location.search).has('invite')) return 'runner'
  return 'hub'
}

/** A code from a friend's link ("#/friend/CODE"), or null. */
export function friendCodeInLink(): string | null {
  const [head, code] = parts()
  return head === 'friend' && code && /^[0-9A-Za-z]{3,10}$/.test(code) ? code : null
}

/** The part after the game: "#/runner/shop" is "shop". */
export function routeArg(): string | null {
  return parts()[1] ?? null
}

function subscribe(listener: () => void): () => void {
  window.addEventListener('hashchange', listener)
  return () => window.removeEventListener('hashchange', listener)
}

export function useRoute(): Route {
  return useSyncExternalStore(subscribe, routeFromLocation, () => 'hub' as Route)
}

/** The game the player opened last, for the lobby's "Continue" button. */
export function lastGame(): GameId | null {
  try {
    const id = localStorage.getItem(LAST_KEY)
    return GAMES.find((game) => game === id) ?? null
  } catch {
    return null
  }
}

export function rememberRoute(route: Route): void {
  if (!GAMES.includes(route as GameId)) return
  try {
    localStorage.setItem(LAST_KEY, route)
  } catch {
    /* private mode: the lobby just has nothing to continue */
  }
}

export function go(route: Route, arg?: string): void {
  rememberRoute(route)
  window.location.hash = route === 'hub' ? '/' : `/${route}${arg ? `/${arg}` : ''}`
  window.scrollTo(0, 0)
}
