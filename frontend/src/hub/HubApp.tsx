// The Mochiro arcade lobby: every game is a card, and a tap on a card opens that game.
import { useEffect, useRef, useState } from 'react'
import { ChevronRight, Lock, Play, Sparkles } from 'lucide-react'
import { GoldCoin } from '../components/runner/GoldCoin'
import { MochiroLogo } from '../components/runner/MochiroLogo'
import { formatNumber, setLang, useLang, useT } from '../lib/i18n'
import { cachedEconomy, getRunnerClientId } from '../lib/runnerApi'
import { GAMES, type GameDef } from './games'
import { go, lastGame, type GameId } from './router'
import './hub.css'

const isGame = (id: string): id is GameId => id === 'runner' || id === 'speed'

function Card({ game, large = false, onOpen }: { game: GameDef; large?: boolean; onOpen: (id: GameId) => void }) {
  const t = useT()
  const Icon = game.icon
  const soon = game.status === 'soon'
  const id = game.id
  return (
    <button
      type="button"
      className={`ar-hub-card${large ? ' is-large' : ''}${soon ? ' is-soon' : ''}`}
      style={{ ['--c1' as string]: game.colors[0], ['--c2' as string]: game.colors[1], ['--accent' as string]: game.accent }}
      disabled={soon}
      onPointerEnter={() => void game.load?.()}
      onFocus={() => void game.load?.()}
      onClick={() => isGame(id) && onOpen(id)}
      aria-label={t(`hub.${id}.name`)}
    >
      <span className="ar-hub-art" aria-hidden="true">
        <span className="ar-hub-streaks" />
        <Icon className="ar-hub-icon" strokeWidth={2.2} />
      </span>
      {game.status !== 'live' && (
        <span className={`ar-hub-tag is-${game.status}`}>{soon ? <Lock size={13} /> : <Sparkles size={13} />} {t(`hub.tag.${game.status}`)}</span>
      )}
      <span className="ar-hub-body">
        <strong>{t(`hub.${id}.name`)}</strong>
        <span className="ar-hub-line">{t(`hub.${id}.tag`)}</span>
        <span className="ar-hub-chips">
          {game.chips.map((chip) => (
            <span key={chip}>{t(chip)}</span>
          ))}
        </span>
      </span>
      {!soon && (
        <span className="ar-hub-play">
          <Play size={18} fill="currentColor" /> {t('hub.play')}
        </span>
      )}
    </button>
  )
}

export default function HubApp() {
  const t = useT()
  const lang = useLang()
  const [bank, setBank] = useState<number | null>(() => cachedEconomy(getRunnerClientId())?.bank ?? null)
  const rail = useRef<HTMLDivElement>(null)
  const [slide, setSlide] = useState(0)
  const last = lastGame()
  const continueGame = GAMES.find((game) => game.id === last)
  const featured = GAMES.filter((game) => game.status !== 'soon')

  useEffect(() => {
    // The balance on the lobby is the one Mochi Run last saw; it refreshes when you come back from a game.
    const refresh = () => setBank(cachedEconomy(getRunnerClientId())?.bank ?? null)
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [])

  const onScroll = () => {
    const el = rail.current
    if (!el) return
    setSlide(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)))
  }

  return (
    <div className="ar-hub">
      <header className="ar-hub-top">
        <span className="ar-hub-brand">
          <MochiroLogo size={44} />
          <span>
            <strong>Mochiro</strong>
            <small>{t('hub.arcade')}</small>
          </span>
        </span>
        <span className="ar-hub-tools">
          <span className="ar-hub-gold" aria-label={t('eco.bank')}>
            <GoldCoin size={26} />
            <b>{bank === null ? '—' : formatNumber(bank)}</b>
          </span>
          <button type="button" className="ar-hub-round" onClick={() => setLang(lang === 'vi' ? 'en' : 'vi')} aria-label={t('home.lang')} lang={lang}>
            {lang === 'vi' ? 'VI' : 'EN'}
          </button>
        </span>
      </header>

      <main className="ar-hub-main">
        <section aria-label={t('hub.featured')}>
          <div className="ar-hub-rail" ref={rail} onScroll={onScroll}>
            {featured.map((game) => (
              <div className="ar-hub-slide" key={game.id}>
                <Card game={game} large onOpen={go} />
              </div>
            ))}
          </div>
          <div className="ar-hub-dots" aria-hidden="true">
            {featured.map((game, i) => (
              <span key={game.id} className={i === slide ? 'is-on' : ''} />
            ))}
          </div>
        </section>

        {continueGame && continueGame.load && (
          <button type="button" className="ar-hub-continue" onClick={() => isGame(continueGame.id) && go(continueGame.id)}>
            <continueGame.icon size={26} />
            <span>
              <small>{t('hub.continue')}</small>
              <strong>{t(`hub.${continueGame.id}.name`)}</strong>
            </span>
            <ChevronRight size={22} />
          </button>
        )}

        <h2 className="ar-hub-h">{t('hub.games')}</h2>
        <div className="ar-hub-grid">
          {GAMES.map((game) => (
            <Card key={game.id} game={game} onOpen={go} />
          ))}
        </div>
        <p className="ar-hub-fine">{t('hub.fine')}</p>
      </main>
    </div>
  )
}
