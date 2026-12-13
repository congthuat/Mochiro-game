import { Award, Gamepad2, Gift, HelpCircle, Settings as SettingsIcon, Smartphone, UserPlus, Wallet as WalletIcon } from 'lucide-react'
import { go } from '../../../hub/router'
import { formatNumber, useT } from '../../../lib/i18n'
import type { EconomyState } from '../../../lib/runnerApi'
import { achievementsDue, inviteDue } from '../RushEconomy'
import { Sheet } from './Sheet'

export type MorePanel = 'wallet' | 'achievements' | 'invite' | 'help' | 'settings'

/** Everything that is not needed every run: wallet, achievements, invites, help, settings, install. */
export function MoreSheet({
  economy,
  canInstall,
  inviteFrom,
  signedIn,
  onOpen,
  onInstall,
  onSignIn,
  giftCount,
  onGifts,
  onClose,
}: {
  economy: EconomyState | null
  canInstall: boolean
  inviteFrom: { name: string; welcome: number } | null
  signedIn: boolean
  onOpen: (panel: MorePanel) => void
  onInstall: () => void
  onSignIn: () => void
  /** Gifts waiting in the inbox. */
  giftCount: number
  onGifts: () => void
  onClose: () => void
}) {
  const t = useT()
  const due = achievementsDue(economy)
  const invite = inviteDue(economy)
  const open = (panel: MorePanel) => {
    onClose()
    onOpen(panel)
  }
  return (
    <Sheet title={t('home.more')} onClose={onClose}>
      {inviteFrom && !signedIn && (
        <button
          type="button"
          className="ar-home-banner ar-home-candy"
          onClick={() => {
            onClose()
            onSignIn()
          }}
        >
          <UserPlus size={22} />
          <span>{t('invite.banner', { name: inviteFrom.name, n: formatNumber(inviteFrom.welcome) })}</span>
        </button>
      )}
      <div className="ar-home-grid">
        <button type="button" className="ar-home-more ar-home-candy" onClick={() => go('hub')}>
          <Gamepad2 /> {t('hub.toLobby')}
        </button>
        <button type="button" className="ar-home-more ar-home-candy" onClick={() => open('wallet')}>
          <WalletIcon /> {t('menu.wallet')}
        </button>
        <button type="button" className="ar-home-more ar-home-candy" onClick={() => open('achievements')}>
          <Award /> {t('menu.achievements')}
          {due > 0 && <span className="ar-home-badge">{due > 9 ? '9+' : due}</span>}
        </button>
        <button type="button" className="ar-home-more ar-home-candy" onClick={() => open('invite')}>
          <UserPlus /> {t('menu.invite')}
          {invite > 0 && <span className="ar-home-badge">1</span>}
        </button>
        <button
          type="button"
          className="ar-home-more ar-home-candy"
          onClick={() => {
            onClose()
            onGifts()
          }}
        >
          <Gift /> {t('gift.inbox')}
          {giftCount > 0 && <span className="ar-home-badge">{giftCount > 9 ? '9+' : giftCount}</span>}
        </button>
        <button type="button" className="ar-home-more ar-home-candy" onClick={() => open('help')}>
          <HelpCircle /> {t('menu.howTo')}
        </button>
        <button type="button" className="ar-home-more ar-home-candy" onClick={() => open('settings')}>
          <SettingsIcon /> {t('menu.settings')}
        </button>
        {canInstall && (
          <button
            type="button"
            className="ar-home-more ar-home-candy"
            onClick={() => {
              onClose()
              onInstall()
            }}
          >
            <Smartphone /> {t('pwa.install')}
          </button>
        )}
      </div>
    </Sheet>
  )
}
