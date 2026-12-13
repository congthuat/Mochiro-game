// Mochiro arcade: the lobby, and the games it opens (each loaded only when it is opened).
import { lazy, Suspense, useEffect } from 'react'
import HubApp from './hub/HubApp'
import { GAMES } from './hub/games'
import { rememberRoute, useRoute, type GameId } from './hub/router'

const LOADERS: Record<GameId, ReturnType<typeof lazy>> = {
  runner: lazy(() => GAMES.find((g) => g.id === 'runner')!.load!()),
  speed: lazy(() => GAMES.find((g) => g.id === 'speed')!.load!()),
}

function Loading() {
  return <div style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', fontFamily: 'system-ui, sans-serif', color: '#1b2a5e', fontWeight: 600 }}>Loading…</div>
}

export default function App() {
  const route = useRoute()
  useEffect(() => rememberRoute(route), [route])
  if (route === 'hub') return <HubApp />
  const Game = LOADERS[route]
  return (
    <Suspense fallback={<Loading />}>
      <Game />
    </Suspense>
  )
}
