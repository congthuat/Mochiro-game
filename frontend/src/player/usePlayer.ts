// Who is playing, as the lobby needs it before any game has run: the name, whether they are signed in, the Gold. It is read
// from the device and the economy the games already keep; no game (and no game's character) is needed to show it.
import { useEffect, useState } from 'react'
import { readSession } from '../lib/auth'
import { cachedEconomy, getRunnerClientId, loadRunnerName } from '../lib/runnerApi'

export interface Player {
  signedIn: boolean
  name: string
  bank: number | null
}

function read(): Player {
  const signedIn = !!readSession()
  return {
    signedIn,
    name: loadRunnerName() || (signedIn ? 'Runner' : ''),
    bank: cachedEconomy(getRunnerClientId())?.bank ?? null,
  }
}

export function usePlayer(): Player {
  const [player, setPlayer] = useState<Player>(read)
  useEffect(() => {
    const refresh = (): void => setPlayer(read())
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [])
  return player
}
