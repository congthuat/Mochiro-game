// The player: name, hero, Gold, whether the progress is saved, and the language. Signing in lives in Mochi Run (the one
// place that holds the wallet flow), so the button takes you there.
import { useState } from 'react'
import { LogIn, UserPlus } from 'lucide-react'
import { GoldCoin } from '../../components/runner/GoldCoin'
import { formatNumber, setLang, useLang, useT } from '../../lib/i18n'
import type { Player } from '../../player/usePlayer'
import { Avatar } from '../Avatar'
import { go } from '../router'
import { setSfx, sfxOn } from '../sfx'

export function MePage({ player }: { player: Player }) {
  const t = useT()
  const lang = useLang()
  const [sound, setSound] = useState(sfxOn)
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
      <div className="hb-panel hb-row">
        <span>{t('hub.sound')}</span>
        <div className="hb-seg">
          {([true, false] as const).map((value) => (
            <button
              key={String(value)}
              type="button"
              className={sound === value ? 'is-on' : ''}
              onClick={() => {
                setSound(value)
                setSfx(value)
              }}
            >
              {t(value ? 'hub.soundOn' : 'hub.soundOff')}
            </button>
          ))}
        </div>
      </div>
      {player.signedIn && (
        <div className="hb-panel">
          <p>{t('hub.me.friends')}</p>
          <button type="button" className="hb-btn is-buy" onClick={() => go('rank')}>
            <UserPlus size={22} /> {t('hub.rank.friends')}
          </button>
        </div>
      )}
      <p className="hb-note">{t('hub.fine')}</p>
    </div>
  )
}
