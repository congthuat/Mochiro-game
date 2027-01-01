// The Mochiro lobby, Hub 2.0 (dark arcade, 2026-12-28): a big hero for the game you are about to play, both games as
// tabs under it, and "today" (gift, quests, deal, rival, top runners) in its own column. Same real state as before:
// usePlayer/useToday/shop/leaderboard, the launch sheet still picks the mode, guests still play without a wallet.
import { sfx } from './sfx'
import { useEffect, useState } from 'react'
import { Check, ChevronRight, Gift, Play, ShoppingBag, Sparkles, Swords, Trophy } from 'lucide-react'
import { prepareCoin } from '../runner/arc'
import { GoldCoin } from '../components/runner/GoldCoin'
import { MochiroLogo } from '../components/runner/MochiroLogo'
import { formatNumber, setLang, useLang, useT } from '../lib/i18n'
import { fetchRunnerLeaderboard, fetchRunnerRival, getRunnerClientId, type RunnerRival } from '../lib/runnerApi'
import { fetchShop, type ShopState } from '../lib/shopApi'
import { usePlayer, type Player } from '../player/usePlayer'
import { useToday, type Today } from '../player/useToday'
import { Avatar } from './Avatar'
import { BottomNav } from './BottomNav'
import { GAMES, gameById, type GameDef } from './games'
import { LaunchSheet } from './LaunchSheet'
import { RankPage } from './pages/RankPage'
import { MePage } from './pages/MePage'
import { go, lastGame, type GameId, type Route } from './router'
import { TodayPanel } from './Today'
import './hub.css'
import './premium/premium-hub.css'

const fmtTime = (s: number): string => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`

/** This device's best in a game: nothing is shown for a game never played. */
function bestOf(id: GameId): number {
  try {
    if (id === 'runner') return Number(localStorage.getItem('arcrush.best')) || 0
    if (id === 'blast') return Number(localStorage.getItem('mochi-blast-best')) || 0
    const laps = ['sakura', 'neon', 'saigon', 'desert', 'snow', 'heritage', 'phoco']
      .map((track) => Number(localStorage.getItem(`mochiro.speed.best.${track}`)))
      .filter((n) => n > 0)
    return laps.length ? Math.min(...laps) : 0
  } catch {
    return 0
  }
}

const TRACKS = ['sakura', 'neon', 'saigon', 'desert', 'snow', 'heritage', 'phoco'] as const

/** The fastest lap on this device, with the track it was set on (tracks differ in length). */
function bestLap(): { track: string; time: number } | null {
  try {
    let best: { track: string; time: number } | null = null
    for (const track of TRACKS) {
      const time = Number(localStorage.getItem(`mochiro.speed.best.${track}`))
      if (time > 0 && (!best || time < best.time)) best = { track, time }
    }
    return best
  } catch {
    return null
  }
}

function statOf(id: GameId, t: ReturnType<typeof useT>, serverBest: number | null, signedIn: boolean): string | null {
  // Signed in, the runner best is only the server's verified one (it follows the account):
  // while it loads or if the fetch failed, show nothing rather than another account's device best.
  // Guests keep the device best.
  if (id === 'runner' && signedIn && serverBest === null) return null
  if (id === 'blast') { const best = bestOf(id); return best > 0 ? t('hub.stat.best', { v: formatNumber(best) }) : null }
  if (id === 'speed') {
    const lap = bestLap()
    return lap ? t('hub.stat.lap', { track: t(`hub.track.${lap.track}`), v: fmtTime(lap.time) }) : null
  }
  const best = serverBest !== null ? serverBest : bestOf(id)
  if (!(best > 0)) return null
  return t('hub.stat.best', { v: formatNumber(best) })
}

/** The costume the player's hero wears, for the avatar; null until the shop loads. */
function wornCostume(shop: ShopState | null): string | null {
  const costumes = shop?.costumes
  if (!costumes) return null
  try {
    const settings = JSON.parse(localStorage.getItem('arcrush.settings') ?? '{}') as { character?: string }
    if (settings.character && costumes[settings.character]) return costumes[settings.character]
  } catch {
    /* fall through to any worn costume */
  }
  return Object.values(costumes)[0] ?? null
}

interface BoardRow {
  name: string
  score: number
}

function PlayPage({ player, today }: { player: Player; today: Today }) {
  const t = useT()
  const lang = useLang()
  const [sheet, setSheet] = useState<GameDef | null>(null)
  const [selectedId, setSelectedId] = useState<GameId>(() => lastGame() ?? 'runner')
  const [shop, setShop] = useState<ShopState | null>(null)
  const [board, setBoard] = useState<BoardRow[]>([])
  const [rivalInfo, setRivalInfo] = useState<RunnerRival | null>(null)
  const game = gameById(selectedId)
  const bank = today.economy?.bank ?? player.bank
  const gift = today.signedIn && today.economy?.daily.claimable ? today.economy.daily.nextReward : null
  const season = today.progress?.season
  const label = player.signedIn || (player.name && player.name !== 'Runner') ? player.name : t('hub.guest')
  const stat = statOf(selectedId, t, rivalInfo?.serverBest ?? null, player.signedIn)
  // Refetch the rival whenever the account identity changes (sign in/out, A→B on one device),
  // clearing the previous account's rival/best while the new one loads.
  const identity = `${player.signedIn ? 'in' : 'guest'}:${getRunnerClientId()}:${player.name}`

  useEffect(() => {
    let alive = true
    setRivalInfo(null)
    void fetchRunnerRival(getRunnerClientId(), bestOf('runner')).then((r) => alive && setRivalInfo(r))
    return () => {
      alive = false
    }
  }, [identity])

  // Shop inventory is per account: refetch on identity change, clearing the old account's
  // owned-state while it loads. The leaderboard is public and loads once.
  useEffect(() => {
    let alive = true
    setShop(null)
    void fetchShop(getRunnerClientId()).then((s) => alive && setShop(s))
    return () => {
      alive = false
    }
  }, [identity])

  useEffect(() => {
    let alive = true
    void fetchRunnerLeaderboard('all', 'all').then(
      ({ entries }) => alive && setBoard(entries.map((e) => ({ name: e.name, score: e.score }))),
      () => undefined
    )
    return () => {
      alive = false
    }
  }, [])

  const deal = shop?.catalog.featured
  const dealEntry = deal ? shop?.catalog.costumes?.[deal.id] : null
  const owned = deal ? (shop?.inventory?.[deal.id] ?? 0) > 0 : false
  const top = board.slice(0, 3)
  // The rival is real and nearest: the server picks the lowest verified best above yours across
  // every player. No best yet, or already on top: no card.
  const myBest = rivalInfo?.myBest ?? 0
  const rival = rivalInfo?.rival ?? undefined

  const openSheet = (): void => {
    sfx.play()
    setSheet(game)
  }

  return (
    <div className="mh-shell" data-game={selectedId}>
      <header className="mh-top">
        <div className="mh-brand">
          <span className="mh-logo">
            <MochiroLogo size={34} />
          </span>
          <span>
            <strong>MOCHIRO</strong>
            <small>{t('hub.arcade')}</small>
          </span>
        </div>
        <div className="mh-tools">
          {gift !== null && (
            <button type="button" className="mh-giftchip" aria-label={t('hub.giftChip', { n: formatNumber(gift) })} onClick={() => void today.claimGift()} disabled={today.busy === 'gift'}>
              <Gift size={20} /> <span>{t('hub.giftChip', { n: formatNumber(gift) })}</span><i className="mh-gift-dot" aria-hidden="true" />
            </button>
          )}
          <button type="button" className="mh-gold" onClick={() => go('runner', 'shop')} aria-label={t('eco.bank')}>
            <GoldCoin size={22} /> {bank === null ? '—' : formatNumber(bank)} <b aria-hidden="true">+</b>
          </button>
          <button type="button" className="mh-icon" onClick={() => setLang(lang === 'vi' ? 'en' : 'vi')} aria-label={t('home.lang')} lang={lang}>
            {lang === 'vi' ? 'VI' : 'EN'}
          </button>
        </div>
      </header>

      <div className="mh-layout">
        <section className="mh-main">
          <div className="mh-player">
            <Avatar label={label} size={56} costume={wornCostume(shop)} />
            <div className="mh-who">
              <div className="mh-name">
                <strong>{label}</strong>
                {season && (
                  <span className="mh-lv">
                    {season.level >= season.maxLevel ? t('hub.levelMax', { n: season.level }) : t('hub.level', { n: Math.max(1, season.level) })}
                  </span>
                )}
              </div>
              {season ? (
                <div className="mh-xp">
                  {season.level >= season.maxLevel ? (
                    <>
                      <span className="mh-bar" role="progressbar" aria-valuemin={0} aria-valuemax={season.xpPerLevel} aria-valuenow={season.xpPerLevel}>
                        <i style={{ width: '100%' }} />
                      </span>
                      <small>{t('hub.seasonDone')}</small>
                    </>
                  ) : (
                    <>
                      <span className="mh-bar" role="progressbar" aria-valuemin={0} aria-valuemax={season.xpPerLevel} aria-valuenow={season.xp % season.xpPerLevel}>
                        <i style={{ width: `${Math.round((100 * (season.xp % season.xpPerLevel)) / season.xpPerLevel)}%` }} />
                      </span>
                      <small>
                        {formatNumber(season.xp % season.xpPerLevel)}/{formatNumber(season.xpPerLevel)} XP
                      </small>
                    </>
                  )}
                </div>
              ) : (
                <small className="mh-soft">{player.signedIn ? t('hub.signedIn') : t('hub.guestNote')}</small>
              )}
            </div>
          </div>

          <article className="mh-hero">
            <picture key={game.id} className="mh-coverwrap">
              <source media="(max-width: 760px)" srcSet={`${import.meta.env.BASE_URL}${game.heroTall}`} />
              <img className={`mh-cover is-${game.id}`} src={`${import.meta.env.BASE_URL}${game.heroWide}`} alt="" fetchPriority="high" />
            </picture>
            <div className="mh-shade" />
            {season && (
              <span className="mh-season">
                <Sparkles size={16} /> {t('hub.seasonChip', { n: season.index, name: t(`season.name.${((season.index - 1) % 4) + 1}`) })}
              </span>
            )}
            <div className="mh-hero-body" key={game.id}>
              <small className="mh-type">{t(`hub.${game.id}.type`)}</small>
              <h1>{t(`hub.${game.id}.name`)}</h1>
              <p>{t(`hub.${game.id}.tag`)}</p>
              {stat && (
                <div className="mh-best">
                  <Trophy size={19} /> {stat}
                </div>
              )}
              <button type="button" className="mh-play" onClick={openSheet} onPointerEnter={() => void game.load().catch(() => undefined)} onPointerDown={() => void game.load().catch(() => undefined)} onFocus={() => void game.load().catch(() => undefined)}>
                <Play size={25} fill="currentColor" />
                {t(game.id === 'speed' ? 'hub.play.race' : game.id === 'blast' ? 'hub.play.blast' : 'hub.play.run')}
                <ChevronRight size={24} />
              </button>
              {game.modes && <small className="mh-modes-note">{t('hub.play.modes')}</small>}
            </div>
          </article>

          <div className="mh-tabs" aria-label={t('hub.games')}>
            {GAMES.map((g) => (
              <button
                key={g.id}
                type="button"
                aria-pressed={selectedId === g.id}
                className={selectedId === g.id ? 'is-on' : ''}
                onClick={() => {
                  sfx.tap()
                  setSelectedId(g.id)
                }}
                onPointerEnter={() => void g.load().catch(() => undefined)}
                onPointerDown={() => void g.load().catch(() => undefined)}
                onFocus={() => void g.load().catch(() => undefined)}
              >
                <img src={`${import.meta.env.BASE_URL}${g.cover}`} alt="" loading="lazy" />
                <span>
                  {t(`hub.${g.id}.name`)}
                  {g.status === 'new' && <em>{t('hub.tag.new')}</em>}
                </span>
                {selectedId === g.id && <Check size={18} strokeWidth={3} />}
              </button>
            ))}
          </div>
        </section>

        <aside className="mh-aside">
          <div className="mh-aside-head">
            <h2>{t('hub.today')}</h2>
          </div>
          <TodayPanel today={today} shop={shop} />
        </aside>

        <section className="mh-below">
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
          {rival && (
            <section className="mh-rival" aria-label={t('hub.rival.title')}>
              <div className="mh-rival-head">
                <Swords size={20} /> {t('hub.rival.title')}
              </div>
              <div className="mh-rival-row">
                <strong>{rival.name}</strong>
                <span>{formatNumber(rival.score)}</span>
              </div>
              <p>{t('hub.rival.gap', { n: formatNumber(rival.score - myBest + 1) })}</p>
              <button
                type="button"
                onClick={() => {
                  sfx.play()
                  setSelectedId('runner')
                  setSheet(gameById('runner'))
                }}
              >
                {t('hub.rival.cta')}
              </button>
            </section>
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
          <button type="button" className="mh-shop" onClick={() => go('runner', 'shop')}>
            <ShoppingBag size={21} />
            <span>
              <strong>{t('hub.shopExplore')}</strong>
              <small>{t('hub.shopExploreNote')}</small>
            </span>
            <ChevronRight size={19} />
          </button>
          <p className="hb-note">{t('hub.fine')}</p>
          <p className="hb-note">
            <a href="/about.html">{t('hub.about')}</a>
          </p>
        </section>
      </div>

      <footer className="mh-foot">MOCHIRO ARCADE · Arc Testnet</footer>
      {sheet && <LaunchSheet game={sheet} onClose={() => setSheet(null)} />}
    </div>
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
    <div className="hb mh">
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
