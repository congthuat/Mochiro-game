// The strip at the top of the lobby: who you are and what you have. It is for reading, not for pressing (the hands are
// at the bottom of a phone), except the language switch.
import { GoldCoin } from '../components/runner/GoldCoin'
import { formatNumber, setLang, useLang, useT } from '../lib/i18n'
import { CHARACTERS } from '../runner/config'
import { heroColour, type Player } from '../player/usePlayer'

export function PlayerBar({ player }: { player: Player }) {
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
          <small>{player.signedIn ? spec.name : t('hub.guestNote')}</small>
        </span>
      </span>
      <span className="hb-tools">
        <span className="hb-gold" aria-label={t('eco.bank')}>
          <GoldCoin size={24} />
          <b>{player.bank === null ? '—' : formatNumber(player.bank)}</b>
        </span>
        <button type="button" className="hb-round" onClick={() => setLang(lang === 'vi' ? 'en' : 'vi')} aria-label={t('home.lang')} lang={lang}>
          {lang === 'vi' ? 'VI' : 'EN'}
        </button>
      </span>
    </header>
  )
}
