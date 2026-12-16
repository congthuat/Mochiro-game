// Who is playing: the name, the hero and what the hero wears, the Gold. The lobby shows it before any game has run, so it is
// read here (from the device and, when signed in, from the shop) and not from inside a game.
import { useEffect, useState } from 'react'
import { readSession } from '../lib/auth'
import { cachedEconomy, getRunnerClientId, loadRunnerName } from '../lib/runnerApi'
import { fetchShop, type ShopState } from '../lib/shopApi'
import { CHARACTER_IDS, HERO_COLORS, type CharacterId } from '../runner/config'

export interface Player {
  signedIn: boolean
  name: string
  hero: CharacterId
  costume: string | null
  pieces: Partial<Record<'head' | 'back' | 'face', string>>
  pet: string | null
  bank: number | null
  /** True once the shop answered (the worn costume is known); a guest is ready at once. */
  ready: boolean
}

function savedHero(): CharacterId {
  try {
    const saved = (JSON.parse(localStorage.getItem('arcrush.settings') || '{}') as { character?: string }).character
    return CHARACTER_IDS.find((id) => id === saved) ?? 'kai'
  } catch {
    return 'kai'
  }
}

let lastShop: { clientId: string; state: ShopState } | null = null

function read(shop: ShopState | null): Player {
  const signedIn = !!readSession()
  const clientId = getRunnerClientId()
  const hero = savedHero()
  const cached = shop ?? (lastShop?.clientId === clientId ? lastShop.state : null)
  return {
    signedIn,
    name: loadRunnerName() || (signedIn ? 'Runner' : ''),
    hero,
    costume: cached?.costumes?.[hero] ?? null,
    pieces: cached?.slots?.[hero] ?? {},
    pet: cached?.equipped?.pet ?? null,
    bank: cached?.bank ?? cachedEconomy(clientId)?.bank ?? null,
    ready: !signedIn || !!cached,
  }
}

export function usePlayer(): Player {
  const [player, setPlayer] = useState<Player>(() => read(null))
  useEffect(() => {
    let alive = true
    const refresh = (): void => {
      setPlayer(read(null))
      if (!readSession()) return
      const clientId = getRunnerClientId()
      void fetchShop(clientId).then((state) => {
        if (!alive || !state) return
        lastShop = { clientId, state }
        setPlayer(read(state))
      })
    }
    refresh()
    window.addEventListener('focus', refresh)
    return () => {
      alive = false
      window.removeEventListener('focus', refresh)
    }
  }, [])
  return player
}

/** A hero's colour as CSS. */
export const heroColour = (id: CharacterId): string => `#${HERO_COLORS[id].toString(16).padStart(6, '0')}`
