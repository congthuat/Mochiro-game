// Mochi Speed: the screen around the race. The race itself runs in engine/ and talks to this
// through one callback, a few times a second.
import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Flag, Gauge, RotateCcw, Trophy, Volume2, VolumeX } from 'lucide-react'
import { useT } from '../../lib/i18n'
import { go } from '../../hub/router'
import { SpeedGame, type Hud } from './engine/game'
import type { Quality } from './engine/world'
import { TouchPad } from './ui/TouchPad'
import './speed.css'

function quality(): Quality {
  try {
    const saved = JSON.parse(localStorage.getItem('arcrush.settings') || '{}') as { quality?: Quality }
    if (saved.quality === 'low' || saved.quality === 'medium' || saved.quality === 'high') return saved.quality
  } catch {
    /* use the default */
  }
  return /Mobi|Android/i.test(navigator.userAgent) ? 'medium' : 'high'
}

const fmt = (seconds: number): string => {
  const s = Math.max(0, seconds)
  const m = Math.floor(s / 60)
  return `${m}:${(s % 60).toFixed(2).padStart(5, '0')}`
}

const ORDINAL = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th']

export default function SpeedApp() {
  const t = useT()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const gameRef = useRef<SpeedGame | null>(null)
  const [hud, setHud] = useState<Hud | null>(null)
  const [muted, setMuted] = useState(false)
  const [touch] = useState(() => typeof window !== 'undefined' && ('ontouchstart' in window || navigator.maxTouchPoints > 0))

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const game = new SpeedGame(canvas, { quality: quality(), onHud: setHud })
    gameRef.current = game
    return () => {
      game.dispose()
      gameRef.current = null
    }
  }, [])

  const game = gameRef.current
  const phase = hud?.phase ?? 'menu'
  const racing = phase === 'countdown' || phase === 'racing'
  const speedFx = hud ? Math.max(0, Math.min(1, (hud.kmh - 110) / 110)) + (hud.boosting ? 0.35 : 0) : 0
  const tierName = ['', 'MINI', 'SUPER', 'ULTRA'][hud?.tier ?? 0]

  return (
    <div className="ar-sp" data-phase={phase}>
      <canvas ref={canvasRef} className="ar-sp-canvas" />
      <div className="ar-sp-lines" style={{ opacity: Math.min(1, speedFx) }} aria-hidden="true" />
      {hud?.drifting && <div className="ar-sp-vignette" style={{ ['--tier' as string]: String(hud.tier) }} aria-hidden="true" />}

      <div className="ar-sp-top">
        <button type="button" className="ar-sp-round" onClick={() => go('hub')} aria-label={t('hub.toLobby')} title={t('hub.toLobby')}>
          <ArrowLeft size={26} strokeWidth={3} />
        </button>
        {racing && hud && (
          <>
            <div className="ar-sp-place">
              <b>{hud.place}</b>
              <span>/{hud.total}</span>
            </div>
            <div className="ar-sp-lap">
              <div>
                <Flag size={16} /> {t('speed.lap', { n: hud.lap, max: hud.laps })}
              </div>
              <small>{fmt(hud.lapTime)}</small>
            </div>
          </>
        )}
        <span className="ar-sp-grow" />
        <button
          type="button"
          className="ar-sp-round"
          onClick={() => {
            setMuted(!muted)
            gameRef.current?.setMuted(!muted)
          }}
          aria-label={t('speed.sound')}
        >
          {muted ? <VolumeX size={24} /> : <Volume2 size={24} />}
        </button>
      </div>

      {racing && hud && (
        <>
          {hud.count && (
            <div className="ar-sp-count" key={hud.count}>
              {hud.count}
            </div>
          )}
          {hud.flash && (
            <div className="ar-sp-flash" key={hud.flashId} data-big={hud.flash.includes('TURBO') || hud.flash.includes('DOUBLE') ? '1' : '0'}>
              {hud.flash}
            </div>
          )}
          {hud.wrongWay && <div className="ar-sp-wrong">{t('speed.wrongWay')}</div>}
          <div className="ar-sp-dash">
            <div className="ar-sp-speed">
              <Gauge size={20} />
              <b>{hud.kmh}</b>
              <small>km/h</small>
            </div>
            <div className="ar-sp-meters">
              <div className="ar-sp-meter is-drift" data-tier={hud.tier} data-on={hud.drifting ? '1' : '0'}>
                <i style={{ width: `${hud.drifting ? hud.charge * 100 : 0}%` }} />
                <em style={{ left: '28%' }} />
                <em style={{ left: '59%' }} />
                {hud.drifting && tierName && <span>{tierName}</span>}
              </div>
              <div className="ar-sp-meter is-nitro" data-on={hud.boosting ? '1' : '0'}>
                <i style={{ width: `${hud.nitro * 100}%` }} />
                <span>{t('speed.nitro')}</span>
              </div>
            </div>
          </div>
          {touch && gameRef.current && <TouchPad controls={gameRef.current.controls} />}
        </>
      )}

      {phase === 'menu' && (
        <div className="ar-sp-menu">
          <div className="ar-sp-card">
            <h1>Mochi Speed</h1>
            <p className="ar-sp-sub">{t('speed.tagline')}</p>
            <div className="ar-sp-track">
              <span>{t('speed.track.sakura')}</span>
              <small>{t('speed.laps', { n: 3 })}</small>
              {hud?.bestLap && (
                <small>
                  <Trophy size={13} /> {t('speed.best')}: {fmt(hud.bestLap)}
                </small>
              )}
            </div>
            <ul className="ar-sp-tips">
              <li>{t(touch ? 'speed.tip.touch' : 'speed.tip.keys')}</li>
              <li>{t('speed.tip.drift')}</li>
              <li>{t('speed.tip.nitro')}</li>
            </ul>
            <button type="button" className="ar-sp-go" onClick={() => game?.begin()} disabled={!game}>
              {t('speed.race')}
            </button>
            <button type="button" className="ar-sp-ghost" onClick={() => go('hub')}>
              {t('hub.toLobby')}
            </button>
          </div>
        </div>
      )}

      {phase === 'finished' && hud?.results && (
        <div className="ar-sp-menu">
          <div className="ar-sp-card">
            <h1>{hud.place === 1 ? t('speed.win') : t('speed.finish', { place: ORDINAL[hud.place] ?? `${hud.place}` })}</h1>
            <ol className="ar-sp-results">
              {hud.results.map((r) => (
                <li key={r.name} className={r.isPlayer ? 'is-you' : ''}>
                  <b>{r.place}</b>
                  <i style={{ background: r.color }} />
                  <span>{r.isPlayer ? t('speed.you') : r.name}</span>
                  <small>{r.finished ? fmt(r.time) : '—'}</small>
                </li>
              ))}
            </ol>
            {hud.bestLap && (
              <p className="ar-sp-sub">
                {t('speed.best')}: {fmt(hud.bestLap)}
              </p>
            )}
            <button type="button" className="ar-sp-go" onClick={() => game?.begin()}>
              <RotateCcw size={22} /> {t('speed.again')}
            </button>
            <button type="button" className="ar-sp-ghost" onClick={() => game?.toMenu()}>
              {t('speed.menu')}
            </button>
            <button type="button" className="ar-sp-ghost" onClick={() => go('hub')}>
              {t('hub.toLobby')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
