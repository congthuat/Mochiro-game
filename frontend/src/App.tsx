// Mochiro arcade: the lobby, and the games it opens (each loaded only when it is opened).
import { lazy, Suspense, useEffect } from 'react'
import HubApp from './hub/HubApp'
import './hub/hub.css'
import { LaunchLoader } from './hub/LaunchLoader'
import { GAMES } from './hub/games'
import { rememberRoute, useRoute, type GameId } from './hub/router'

const LOADERS: Record<GameId, ReturnType<typeof lazy>> = {
  runner: lazy(() => GAMES.find((g) => g.id === 'runner')!.load!()),
  speed: lazy(() => GAMES.find((g) => g.id === 'speed')!.load!()),
  blast: lazy(() => GAMES.find((g) => g.id === 'blast')!.load!()),
}

export default function App() {
  const route = useRoute()
  useEffect(() => rememberRoute(route), [route])
  if (route === 'hub' || route === 'rank' || route === 'me') return <HubApp route={route} />
  const Game = LOADERS[route]
  return (
    <Suspense fallback={<LaunchLoader id={route} />}>
      <Game />
    </Suspense>
  )
}
