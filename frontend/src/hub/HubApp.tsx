// The Mochiro lobby. One Play button (the last game you played, or the first one you should try), your hero on a podium,
// the games as cards with their own art, what is on today, and five places in reach of the thumb at the bottom.
import { sfx } from './sfx'
import { useEffect, useState } from 'react'
import { prepareCoin } from '../runner/arc'
import { ChevronRight, Play } from 'lucide-react'
import { GoldCoin } from '../components/runner/GoldCoin'
import { formatNumber, useT } from '../lib/i18n'
import { fetchRunnerLeaderboard, getRunnerClientId } from '../lib/runnerApi'
import { fetchShop, type ShopState } from '../lib/shopApi'
import { usePlayer, type Player } from '../player/usePlayer'
import { useToday, type Today } from '../player/useToday'
import { BottomNav } from './BottomNav'
import { GameCarousel } from './GameCarousel'
import { GAMES, gameById, type GameDef } from './games'
import { LaunchSheet } from './LaunchSheet'
import { PlayerBar, PlayerStrip } from './PlayerBar'
import { RankPage } from './pages/RankPage'
import { MePage } from './pages/MePage'
import { go, lastGame, type GameId, type Route } from './router'
import { TodayPanel } from './Today'
import './hub.css'

const fmtTime = (s: number): string => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`

/** What the player did last time in a game, from this device: nothing is shown for a game never played. */
function statOf(id: GameDef['id'], t: ReturnType<typeof useT>): string | null {
  try {
    if (id === 'runner') {
      const best = Number(localStorage.getItem('arcrush.best'))
      return best > 0 ? t('hub.stat.best', { v: formatNumber(best) }) : null
    }
    const laps = ['sakura', 'neon', 'saigon'].map((track) => Number(localStorage.getItem(`mochiro.speed.best.${track}`))).filter((n) => n > 0)
    return laps.length ? t('hub.stat.lap', { v: fmtTime(Math.min(...laps)) }) : null
  } catch {
    return null
  }
}

function PlayPage({ player, today }: { player: Player; today: Today }) {
  const t = useT()
  const [sheet, setSheet] = useState<GameDef | null>(null)
  const [selectedId, setSelectedId] = useState<GameId>(() => lastGame() ?? 'runner')
  const [shop, setShop] = useState<ShopState | null>(null)
  const [top, setTop] = useState<{ name: string; score: number }[]>([])
  const next = gameById(selectedId)
  const resumed = lastGame() === selectedId

  useEffect(() => {
    let alive = true
    void fetchShop(getRunnerClientId()).then((s) => alive && setShop(s))
    void fetchRunnerLeaderboard('all', 'all').then(({ entries }) => alive && setTop(entries.slice(0, 3).map((e) => ({ name: e.name, score: e.score }))), () => undefined)
    return () => {
      alive = false
    }
  }, [])

  const deal = shop?.catalog.featured
  const dealEntry = deal ? shop?.catalog.costumes?.[deal.id] : null
  const owned = deal ? (shop?.inventory?.[deal.id] ?? 0) > 0 : false

  return (
    <>
      <PlayerBar player={player} today={today} />
      <main className="hb-main">
        <PlayerStrip player={player} today={today} />

        <GameCarousel games={GAMES} selected={selectedId} onSelect={setSelectedId} onOpen={setSheet} stat={(game) => statOf(game.id, t)} />

        <button type="button" className="hb-btn is-primary is-play" onClick={() => {
            sfx.play()
            go(next.id)
          }} onPointerEnter={() => void next.load()}>
          <Play size={30} fill="currentColor" />
          <span>
            <b>{resumed ? t('hub.play.continue', { game: t(`hub.${next.id}.name`) }) : t('hub.play.first', { game: t(`hub.${next.id}.name`) })}</b>
            {(statOf(next.id, t) || next.modes) && <small>{statOf(next.id, t) ?? t('hub.play.modes')}</small>}
          </span>
        </button>

        <h2 className="hb-h">{t('hub.today')}</h2>
        <TodayPanel today={today} shop={shop} />
        {deal && dealEntry && !owned && (
          <button type="button" className="hb-deal" onClick={() => go('runner', 'wardrobe')}>
            <img src={`${import.meta.env.BASE_URL}costumes/${deal.id}.webp`} alt="" width={96} height={120} loading="lazy" />
            <span>
              <small>{t('hub.deal')}</small>
              <strong>{t(`shop.item.${deal.id}`)}</strong>
              <span className="hb-deal-price">
                <GoldCoin size={20} /> <b>{formatNumber(deal.gold)}</b> <s>{formatNumber(deal.was)}</s> <em>-30%</em>
              </span>
            </span>
            <ChevronRight size={22} />
          </button>
        )}
        {top.length > 0 && (
          <button type="button" className="hb-panel hb-top3" onClick={() => go('rank')}>
            <small>{t('hub.topRunners')}</small>
            {top.map((row, i) => (
              <span key={row.name + i}>
                <b>{i + 1}</b> {row.name} <i>{formatNumber(row.score)}</i>
              </span>
            ))}
          </button>
        )}
        <p className="hb-note">{t('hub.fine')}</p>
        <p className="hb-note"><a href="/about.html">{t('hub.about')}</a></p>
      </main>
      {sheet && <LaunchSheet game={sheet} onClose={() => setSheet(null)} />}
    </>
  )
}

export default function HubApp({ route = 'hub' }: { route?: Route }) {
  const player = usePlayer()
  const today = useToday()
  // The Gold coin carries the Arc mark; it is drawn once here, so every page of the lobby shows the real coin.
  useEffect(() => {
    void prepareCoin()
  }, [])
  return (
    <div className="hb">
      {route === 'rank' && (
        <main className="hb-main">
          <RankPage signedIn={player.signedIn} />
        </main>
      )}
      {route === 'me' && (
        <main className="hb-main">
          <MePage player={{ ...player, bank: today.economy?.bank ?? player.bank }} />
        </main>
      )}
      {route === 'hub' && <PlayPage player={player} today={today} />}
      <BottomNav route={route} alert={today.alert} />
    </div>
  )
}
