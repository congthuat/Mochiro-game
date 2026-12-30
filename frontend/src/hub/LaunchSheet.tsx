// The page a game opens on: what it is, how you can play it, and a button that is ready when the game is. It also
// carries the wait while the game loads, so the wait is something to read and not a blank screen.
import { sfx } from './sfx'
import { useEffect, useState } from 'react'
import { Play, RotateCcw, X } from 'lucide-react'
import { useT } from '../lib/i18n'
import type { GameDef } from './games'
import { settleLoad, type LoadState } from './loadState'
import { go } from './router'

export function LaunchSheet({ game, onClose }: { game: GameDef; onClose: () => void }) {
  const t = useT()
  const [loadState, setLoadState] = useState<LoadState>('loading')
  const [attempt, setAttempt] = useState(0)
  const [mode, setMode] = useState<string>(() => {
    try {
      const saved = localStorage.getItem('mochiro.speed.mode') ?? ''
      return game.modes?.includes(saved) ? saved : (game.modes?.[0] ?? '')
    } catch {
      return game.modes?.[0] ?? ''
    }
  })

  useEffect(() => sfx.open(), [])

  useEffect(() => {
    let alive = true
    setLoadState('loading')
    void settleLoad(game.load).then((state) => {
      if (alive) setLoadState(state)
    })
    return () => {
      alive = false
    }
  }, [game, attempt])

  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])

  const enter = (): void => {
    if (game.modes && mode) {
      try {
        localStorage.setItem('mochiro.speed.mode', mode)
      } catch {
        /* the game opens on its default mode */
      }
    }
    go(game.id)
  }

  return (
    <div className="hb-sheet-back" onClick={onClose} role="presentation">
      <div className="hb-sheet" role="dialog" aria-modal="true" aria-label={t(`hub.${game.id}.name`)} onClick={(e) => e.stopPropagation()}>
        <div className="hb-sheet-cover" style={{ ['--c1' as string]: game.colors[0], ['--c2' as string]: game.colors[1] }}>
          <img src={`${import.meta.env.BASE_URL}${game.cover}`} alt="" width={640} height={640} />
          <button type="button" className="hb-sheet-x" onClick={onClose} aria-label={t('speed.close')}>
            <X size={22} strokeWidth={3} />
          </button>
        </div>
        <div className="hb-sheet-body">
          <h2>{t(`hub.${game.id}.name`)}</h2>
          <p>{t(`hub.${game.id}.about`)}</p>
          {game.modes && (
            <div className="hb-modes" role="radiogroup" aria-label={t('speed.mode')}>
              {game.modes.map((id) => (
                <button key={id} type="button" role="radio" aria-checked={mode === id} className={mode === id ? 'is-on' : ''} onClick={() => setMode(id)}>
                  <b>{t(`speed.mode.${id}`)}</b>
                  <small>{t(`speed.mode.${id}.tag`)}</small>
                </button>
              ))}
            </div>
          )}
          <div className={`hb-load is-${loadState}`} aria-live="polite">
            <span className="hb-load-bar" aria-hidden="true">
              <i />
            </span>
            <small>
              {loadState === 'ready'
                ? t('hub.ready')
                : loadState === 'failed'
                  ? t('hub.loadFailed')
                  : t('hub.loading', { game: t(`hub.${game.id}.name`) })}
            </small>
          </div>
          {loadState === 'failed' ? (
            <button
              type="button"
              className="hb-btn is-primary"
              onClick={() => {
                // Browsers cache a failed chunk import, so a second retry reloads the page for fresh code.
                if (attempt > 0) window.location.reload()
                else setAttempt((n) => n + 1)
              }}
            >
              <RotateCcw size={22} /> {t('hub.retryLoad')}
            </button>
          ) : (
            <button type="button" className="hb-btn is-primary" onClick={enter} disabled={loadState !== 'ready'}>
              <Play size={22} fill="currentColor" /> {t('hub.enter')}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
