// What is on the screen while a game's code arrives (the Suspense fallback): the game's own picture and a moving bar, never a blank page.
import { useT } from '../lib/i18n'
import { gameById } from './games'
import type { GameId } from './router'

export function LaunchLoader({ id }: { id: GameId }) {
  const t = useT()
  const game = gameById(id)
  return (
    <div className="hb-loader" style={{ ['--c1' as string]: game.colors[0], ['--c2' as string]: game.colors[1] }} role="status">
      <img src={`${import.meta.env.BASE_URL}${game.cover}`} alt="" width={320} height={320} />
      <strong>{t(`hub.${id}.name`)}</strong>
      <span className="hb-load-bar" aria-hidden="true">
        <i />
      </span>
      <small>{t('hub.loading', { game: t(`hub.${id}.name`) })}</small>
    </div>
  )
}
