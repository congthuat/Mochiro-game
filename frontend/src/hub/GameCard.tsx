// A game as a card: its own key art (captured from the game), the name, one line, what you did last time. Pressing it opens
// the launch sheet; the card itself has no Play button, because the lobby has one Play button and it is not here.
import { useEffect, useRef, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { useT } from '../lib/i18n'
import type { GameDef } from './games'

export function GameCard({ game, stat, selected, onOpen }: { game: GameDef; stat: string | null; selected: boolean; onOpen: (game: GameDef) => void }) {
  const t = useT()
  const id = game.id
  const preview = game.preview
  const [frame, setFrame] = useState<number | null>(null)
  const timer = useRef<number | null>(null)

  // The loop plays only for a mouse resting on the card, and not for someone who asked for less data or less motion.
  const start = (event: React.PointerEvent): void => {
    void game.load()
    if (!preview || event.pointerType !== 'mouse') return
    const saving = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
    if (saving || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const sheet = new Image()
    sheet.onload = () => {
      let i = 0
      setFrame(0)
      timer.current = window.setInterval(() => {
        i = (i + 1) % preview.frames
        setFrame(i)
      }, 1000 / preview.fps)
    }
    sheet.src = `${import.meta.env.BASE_URL}${preview.sheet}`
  }
  const stop = (): void => {
    if (timer.current !== null) window.clearInterval(timer.current)
    timer.current = null
    setFrame(null)
  }
  useEffect(() => stop, [])

  return (
    <button
      type="button"
      className={`hb-card${selected ? ' is-sel' : ''}`}
      style={{ ['--c1' as string]: game.colors[0], ['--c2' as string]: game.colors[1], ['--accent' as string]: game.accent }}
      onPointerEnter={start}
      onPointerLeave={stop}
      onFocus={() => void game.load()}
      onClick={() => onOpen(game)}
      aria-label={t(`hub.${id}.name`)}
      aria-pressed={selected}
    >
      <img className="hb-card-art" src={`${import.meta.env.BASE_URL}${game.cover}`} alt="" loading="lazy" decoding="async" width={640} height={640} />
      {preview && (
        <span
          className={`hb-card-flip${frame === null ? '' : ' is-on'}`}
          aria-hidden="true"
          style={
            frame === null
              ? undefined
              : {
                  backgroundImage: `url(${import.meta.env.BASE_URL}${preview.sheet})`,
                  backgroundSize: `${preview.cols * 100}% ${preview.rows * 100}%`,
                  backgroundPosition: `${((frame % preview.cols) / (preview.cols - 1)) * 100}% ${(Math.floor(frame / preview.cols) / (preview.rows - 1)) * 100}%`,
                }
          }
        />
      )}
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
