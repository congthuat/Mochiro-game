// "Today": the daily gift with its seven-day streak, the three quests of the day, and what is on for a limited time. All of it
// is the player's real state (the same economy Mochi Run uses); nothing is made up to fill the space.
import { Check, Flame, Footprints, Gift, Car, Hourglass, Shirt, Trophy } from 'lucide-react'
import { GoldCoin } from '../components/runner/GoldCoin'
import { formatNumber, useT } from '../lib/i18n'
import type { ShopState } from '../lib/shopApi'
import { timeLeft, useNow, type Today } from '../player/useToday'
import { go } from './router'

const QUEST_ICON = (id: string) => (id.startsWith('speed_') ? Car : Footprints)
const questN = (id: string, target: number): string | number => (id === 'time' ? Math.round(target / 60) : formatNumber(target))

export function TodayPanel({ today, shop }: { today: Today; shop: ShopState | null }) {
  const t = useT()
  const now = useNow()
  const { economy, busy } = today
  if (!economy) return null
  const daily = economy.daily
  const resets = new Date(economy.resetsAt).getTime() - now
  const season = new Date(economy.season.endsAt).getTime() - now
  const limited = Object.entries(shop?.catalog.costumes ?? {})
    .filter(([, c]) => c.season?.open)
    .slice(0, 2)
  const claimGift = (): void => void today.claimGift()

  return (
    <>
      <section className="hb-panel hb-gift" aria-label={t('home.gift')}>
        <header>
          <Gift size={24} />
          <strong>{t('home.gift')}</strong>
          <span className="hb-streak">
            <Flame size={18} /> {daily.streak > 0 ? t('hub.streak', { n: daily.streak }) : t('hub.streakStart')}
          </span>
        </header>
        <ol className="hb-days" aria-label={t('hub.streakDays')}>
          {daily.rewards.map((reward, i) => {
            const day = i + 1
            const got = day < daily.nextDay || (!daily.claimable && day <= daily.nextDay)
            const next = daily.claimable && day === daily.nextDay
            return (
              <li key={day} className={`${got ? 'is-got' : ''}${next ? ' is-next' : ''}${day === 7 ? ' is-big' : ''}`}>
                <small>{day}</small>
                {got ? <Check size={16} strokeWidth={3.4} /> : <GoldCoin size={16} />}
                <b>{formatNumber(reward)}</b>
              </li>
            )
          })}
        </ol>
        {daily.claimable ? (
          today.signedIn ? (
            <button type="button" className="hb-btn is-buy" onClick={claimGift} disabled={busy === 'gift'}>
              <Gift size={22} /> {t('hub.claimGift', { n: formatNumber(daily.nextReward) })}
            </button>
          ) : (
            <button type="button" className="hb-btn" onClick={() => go('me')}>
              {t('hub.signinToClaim', { n: formatNumber(daily.nextReward) })}
            </button>
          )
        ) : (
          <p className="hb-soft">
            <Hourglass size={16} /> {t('hub.nextGift', { time: timeLeft(resets) })}
          </p>
        )}
      </section>

      <section className="hb-panel hb-quests" aria-label={t('quest.title')}>
        <header>
          <strong>{t('quest.title')}</strong>
          <small>{t('hub.resetsIn', { time: timeLeft(resets) })}</small>
        </header>
        {economy.quests.map((q) => {
          const Icon = QUEST_ICON(q.id)
          const done = q.progress >= q.target
          return (
            <div key={q.id} className={`hb-quest${done ? ' is-done' : ''}`}>
              <Icon size={22} />
              <div>
                <span>{t(`quest.${q.id}`, { n: questN(q.id, q.target) })}</span>
                <i className="hb-bar" aria-label={`${q.progress}/${q.target}`}>
                  <b style={{ width: `${Math.round((100 * Math.min(q.progress, q.target)) / q.target)}%` }} />
                </i>
              </div>
              {q.claimed ? (
                <span className="hb-got">
                  <Check size={18} strokeWidth={3.4} /> {t('quest.claimed')}
                </span>
              ) : done && today.signedIn ? (
                <button type="button" className="hb-btn is-buy is-small" onClick={() => void today.claimQuest(q.id)} disabled={busy === `quest:${q.id}`}>
                  +{formatNumber(q.reward)}
                </button>
              ) : (
                <span className="hb-reward">
                  <GoldCoin size={18} /> {formatNumber(q.reward)}
                </span>
              )}
            </div>
          )
        })}
      </section>

      <section className="hb-events" aria-label={t('hub.events')}>
        {economy.season.lastWeek.claimable && (
          <button type="button" className="hb-event is-prize" onClick={() => void today.claimSeason()} disabled={busy === 'season'}>
            <Trophy size={24} />
            <span>
              <small>{t('hub.lastWeek', { rank: economy.season.lastWeek.rank ?? 0 })}</small>
              <strong>+{formatNumber(economy.season.lastWeek.reward)}</strong>
            </span>
          </button>
        )}
        <button type="button" className="hb-event" onClick={() => go('rank')}>
          <Trophy size={24} />
          <span>
            <small>{t('hub.weekEnds')}</small>
            <strong>{timeLeft(season)}</strong>
          </span>
        </button>
        {limited.map(([id, c]) => (
          <button key={id} type="button" className="hb-event" onClick={() => go('runner', 'wardrobe')}>
            <Shirt size={24} />
            <span>
              <small>{t('hub.limited')}</small>
              <strong>{t(`shop.item.${id}`)}</strong>
              <em>{timeLeft((c.season?.to ?? 0) - now)}</em>
            </span>
          </button>
        ))}
      </section>
      {today.error && <p className="hb-note" role="alert">{t(`hub.err.${today.error}`) === `hub.err.${today.error}` ? t('hub.err.failed') : t(`hub.err.${today.error}`)}</p>}
    </>
  )
}
