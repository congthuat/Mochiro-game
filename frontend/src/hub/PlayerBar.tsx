// The top of the lobby. A sticky row with the Mochiro mark, the gift when one is waiting, your Gold and the language; and, below it,
// who you are (initials, name, level). The lobby belongs to the whole arcade, so nothing here belongs to one game.
import { Gift } from 'lucide-react'
import { GoldCoin } from '../components/runner/GoldCoin'
import { MochiroLogo } from '../components/runner/MochiroLogo'
import { formatNumber, setLang, useLang, useT } from '../lib/i18n'
import type { Player } from '../player/usePlayer'
import type { Today } from '../player/useToday'
import { Avatar } from './Avatar'
import { go } from './router'

export function PlayerBar({ player, today }: { player: Player; today: Today }) {
  const t = useT()
  const lang = useLang()
  const bank = today.economy?.bank ?? player.bank
  const gift = today.signedIn && today.economy?.daily.claimable ? today.economy.daily.nextReward : null
  return (
    <header className="hb-top">
      <span className="hb-brand">
        <MochiroLogo size={42} />
        <strong>Mochiro</strong>
      </span>
      <span className="hb-tools">
        {gift !== null && (
          <button type="button" className="hb-giftchip" onClick={() => void today.claimGift()} disabled={today.busy === 'gift'}>
            <Gift size={20} /> {t('hub.giftChip', { n: formatNumber(gift) })}
          </button>
        )}
        <span className="hb-gold" aria-label={t('eco.bank')}>
          <GoldCoin size={24} />
          <b>{bank === null ? '—' : formatNumber(bank)}</b>
        </span>
        <button type="button" className="hb-round" onClick={() => setLang(lang === 'vi' ? 'en' : 'vi')} aria-label={t('home.lang')} lang={lang}>
          {lang === 'vi' ? 'VI' : 'EN'}
        </button>
      </span>
    </header>
  )
}

/** Who you are: initials, name, level and its bar. A guest is invited to sign in. */
export function PlayerStrip({ player, today }: { player: Player; today: Today }) {
  const t = useT()
  const season = today.progress?.season
  // A guest has no name of their own: the device's default one is not shown as if it were theirs.
  const label = player.signedIn || (player.name && player.name !== 'Runner') ? player.name : t('hub.guest')
  return (
    <section className="hb-me" aria-label={t('hub.nav.me')}>
      <Avatar label={label} />
      <span className="hb-who">
        <strong>{label}</strong>
        {season ? (
          <small className="hb-level">
            {t('hub.level', { n: Math.max(1, season.level) })}
            <i aria-hidden="true">
              <b style={{ width: `${Math.round((100 * (season.xp % season.xpPerLevel)) / season.xpPerLevel)}%` }} />
            </i>
          </small>
        ) : (
          <small>{player.signedIn ? t('hub.signedIn') : t('hub.guestNote')}</small>
        )}
      </span>
      {!player.signedIn && (
        <button type="button" className="hb-btn is-small" onClick={() => go('me')}>
          {t('hub.signin')}
        </button>
      )}
    </section>
  )
}
