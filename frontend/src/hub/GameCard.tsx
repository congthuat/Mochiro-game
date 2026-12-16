// A game as a card: its own key art (captured from the game), the name, one line, what you did last time. Pressing it opens
// the launch sheet; the card itself has no Play button, because the lobby has one Play button and it is not here.
import { Sparkles } from 'lucide-react'
import { useT } from '../lib/i18n'
import type { GameDef } from './games'

export function GameCard({ game, stat, selected, onOpen }: { game: GameDef; stat: string | null; selected: boolean; onOpen: (game: GameDef) => void }) {
  const t = useT()
  const id = game.id
  return (
    <button
      type="button"
      className={`hb-card${selected ? ' is-sel' : ''}`}
      style={{ ['--c1' as string]: game.colors[0], ['--c2' as string]: game.colors[1], ['--accent' as string]: game.accent }}
      onPointerEnter={() => void game.load()}
      onFocus={() => void game.load()}
      onClick={() => onOpen(game)}
      aria-label={t(`hub.${id}.name`)}
      aria-pressed={selected}
    >
      <img className="hb-card-art" src={`${import.meta.env.BASE_URL}${game.cover}`} alt="" loading="lazy" decoding="async" width={640} height={640} />
      <span className="hb-card-shade" aria-hidden="true" />
      {game.status === 'new' && (
        <span className="hb-tag">
          <Sparkles size={13} /> {t('hub.tag.new')}
        </span>
      )}
      <span className="hb-card-body">
        <strong>{t(`hub.${id}.name`)}</strong>
        <span className="hb-card-line">{t(`hub.${id}.tag`)}</span>
        {stat && <span className="hb-card-stat">{stat}</span>}
      </span>
    </button>
  )
}
