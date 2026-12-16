import type { ReactNode } from 'react'
import { House, LogIn, Settings as SettingsIcon } from 'lucide-react'
import { GoldCoin } from '../GoldCoin'
import { formatNumber, setLang, useLang, useT } from '../../../lib/i18n'
import type { AuthAccount } from '../../../lib/auth'
import type { NameState } from '../../../lib/runnerApi'
import { monogram } from '../AuthGate'
import { go } from '../../../hub/router'

function shortAddress(address: string): string {
  return address.length > 12 ? `${address.slice(0, 6)}…${address.slice(-4)}` : address
}

/** One header row: the player on the left, the icon strip in the middle, balance and settings on the right. */
export function HomeTopBar({
  account,
  name,
  nameState,
  bank,
  onProfile,
  onShop,
  onSettings,
  onSignIn,
  children,
}: {
  account: AuthAccount | null
  name: string
  nameState: NameState
  bank: number | null
  onProfile: () => void
  onShop: () => void
  onSettings: () => void
  onSignIn: () => void
  /** The icon strip: it sits between the player and the tools, in the same row on a wide screen. */
  children?: ReactNode
}) {
  const t = useT()
  const lang = useLang()
  const nameOk = nameState === 'ok'
  const label =
    (account && nameOk ? name.trim() : '') ||
    account?.displayName?.trim() ||
    (account ? account.email || shortAddress(account.address) : '') ||
    name.trim() ||
    t('home.guest')
  const mark = monogram(label)
  return (
    <header className="ar-home-top">
      <div className="ar-home-id">
        <button type="button" className="ar-home-round ar-home-candy ar-home-lobby" onClick={() => go('hub')} aria-label={t('hub.toLobby')} title={t('hub.toLobby')}>
          <House size={24} />
        </button>
      <button type="button" className="ar-home-me ar-home-candy" onClick={onProfile} aria-label={t('home.profile')}>
        <span className="ar-home-me-avatar" style={{ ['--ar-hue' as string]: String(mark.hue) }} aria-hidden="true">
          {mark.text}
        </span>
        <span className="ar-home-me-name">{label}</span>
        {/* A name the server refused needs the player's attention. */}
        {!nameOk && nameState !== 'checking' && <span className="ar-home-badge" aria-hidden="true">!</span>}
      </button>
      </div>
      {children}
      <div className="ar-home-tools">
      <button type="button" className="ar-home-gold ar-home-candy" onClick={onShop} aria-label={t('menu.shop')}>
        <GoldCoin size={34} className="ar-home-gold-coin" />
        <span>{bank === null ? '—' : formatNumber(bank)}</span>
        <small>{t('eco.coins')}</small>
      </button>
      {!account && (
        <button type="button" className="ar-home-signin ar-home-candy" onClick={onSignIn}>
          <LogIn size={18} /> {t('menu.signIn')}
        </button>
      )}
      <button
        type="button"
        className="ar-home-round ar-home-candy"
        onClick={() => setLang(lang === 'vi' ? 'en' : 'vi')}
        aria-label={t('home.lang')}
        title={t('home.lang')}
        lang={lang}
      >
        {lang === 'vi' ? 'VI' : 'EN'}
      </button>
      <button type="button" className="ar-home-round ar-home-candy" onClick={onSettings} aria-label={t('menu.settings')}>
        <SettingsIcon size={24} />
      </button>
      </div>
    </header>
  )
}
