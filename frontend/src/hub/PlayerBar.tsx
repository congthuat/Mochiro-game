// The strip at the top of the lobby: who you are and what you have. It is for reading, not for pressing (the hands are
// at the bottom of a phone), except the language switch.
import { GoldCoin } from '../components/runner/GoldCoin'
import { formatNumber, setLang, useLang, useT } from '../lib/i18n'
import { CHARACTERS } from '../runner/config'
import { heroColour, type Player } from '../player/usePlayer'
import type { Today } from '../player/useToday'

export function PlayerBar({ player, today }: { player: Player; today: Today }) {
  const t = useT()
  const lang = useLang()
  const spec = CHARACTERS[player.hero]
  return (
    <header className="hb-top">
      <span className="hb-me">
        <span className="hb-face" style={{ ['--hero' as string]: heroColour(player.hero) }} aria-hidden="true">
          {spec.name.slice(0, 1)}
        </span>
        <span className="hb-who">
          <strong>{player.name || t('hub.guest')}</strong>
          {today.progress ? (
            <small className="hb-level">
              {t('hub.level', { n: Math.max(1, today.progress.season.level) })}
              <i aria-hidden="true">
                <b style={{ width: `${Math.round((100 * (today.progress.season.xp % today.progress.season.xpPerLevel)) / today.progress.season.xpPerLevel)}%` }} />
              </i>
            </small>
          ) : (
            <small>{player.signedIn ? spec.name : t('hub.guestNote')}</small>
          )}
        </span>
      </span>
      <span className="hb-tools">
        <span className="hb-gold" aria-label={t('eco.bank')}>
          <GoldCoin size={24} />
          <b>{(today.economy?.bank ?? player.bank) === null ? '—' : formatNumber((today.economy?.bank ?? player.bank) as number)}</b>
        </span>
        <button type="button" className="hb-round" onClick={() => setLang(lang === 'vi' ? 'en' : 'vi')} aria-label={t('home.lang')} lang={lang}>
          {lang === 'vi' ? 'VI' : 'EN'}
        </button>
      </span>
    </header>
  )
}
