// The player: name, hero, Gold, whether the progress is saved, and the language. Signing in lives in Mochi Run (the one
// place that holds the wallet flow), so the button takes you there.
import { LogIn } from 'lucide-react'
import { GoldCoin } from '../../components/runner/GoldCoin'
import { formatNumber, setLang, useLang, useT } from '../../lib/i18n'
import type { Player } from '../../player/usePlayer'
import { Avatar } from '../Avatar'
import { go } from '../router'

export function MePage({ player }: { player: Player }) {
  const t = useT()
  const lang = useLang()
  return (
    <div className="hb-page">
      <h1>{t('hub.nav.me')}</h1>
      <div className="hb-panel hb-profile">
        <Avatar label={player.name} size={76} />
        <div>
          <strong>{player.name || t('hub.guest')}</strong>
          <small>{player.signedIn ? t('hub.signedIn') : t('hub.guestNote')}</small>
          <span className="hb-gold">
            <GoldCoin size={22} />
            <b>{player.bank === null ? '—' : formatNumber(player.bank)}</b>
          </span>
        </div>
      </div>
      {!player.signedIn && (
        <div className="hb-panel">
          <p>{t('hub.signinNote')}</p>
          <button type="button" className="hb-btn is-primary" onClick={() => go('runner')}>
            <LogIn size={22} /> {t('hub.signin')}
          </button>
        </div>
      )}
      <div className="hb-panel hb-row">
        <span>{t('hub.language')}</span>
        <div className="hb-seg">
          {(['vi', 'en'] as const).map((id) => (
            <button key={id} type="button" className={lang === id ? 'is-on' : ''} onClick={() => setLang(id)}>
              {id === 'vi' ? 'Tiếng Việt' : 'English'}
            </button>
          ))}
        </div>
      </div>
      <p className="hb-note">{t('hub.fine')}</p>
    </div>
  )
}
