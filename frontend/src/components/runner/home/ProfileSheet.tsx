import { LogIn, LogOut } from 'lucide-react'
import { formatCompact, formatDistance, formatScore } from '../../../runner/utils'
import { loadRunnerName, type NameState } from '../../../lib/runnerApi'
import type { RunnerProfile } from '../../../runner/types'
import { useT } from '../../../lib/i18n'
import type { AuthAccount } from '../../../lib/auth'
import { Sheet } from './Sheet'

function formatStat(value: number): string {
  return value >= 10_000_000 ? formatCompact(value) : formatScore(value)
}

/** Who you are and how you are doing: the name field, the four lifetime numbers, sign in or out. */
export function ProfileSheet({
  account,
  name,
  nameState,
  profile,
  onNameChange,
  onSignOut,
  onSignIn,
  onClose,
}: {
  account: AuthAccount | null
  name: string
  nameState: NameState
  profile: RunnerProfile | null
  onNameChange: (value: string) => void
  onSignOut: () => void
  onSignIn: () => void
  onClose: () => void
}) {
  const t = useT()
  const played = (profile?.runs ?? 0) > 0 ? profile : null
  const notice =
    nameState === 'taken' ? t('name.taken') : nameState === 'short' ? t('name.short') : nameState === 'blocked' ? t('name.blocked') : null
  return (
    <Sheet title={t('home.profile')} onClose={onClose}>
      <label className="ar-home-name-field">
        <span>{t('menu.runnerName')}</span>
        <input
          value={name}
          maxLength={20}
          onChange={(event) => onNameChange(event.target.value)}
          onBlur={() => {
            // Cleared and left? The last stored name comes back, so the field is never empty.
            if (!name.trim()) onNameChange(loadRunnerName())
          }}
        />
        {notice && <p className="ar-home-name-error">{notice}</p>}
      </label>
      <div className="ar-home-stats">
        <div className="ar-home-stat">
          <b>{played ? formatScore(played.best_score) : '—'}</b>
          <span>{t('menu.best')}</span>
        </div>
        <div className="ar-home-stat">
          <b>{played ? formatStat(played.total_coins) : '—'}</b>
          <span>{t('menu.arcTotal')}</span>
        </div>
        <div className="ar-home-stat">
          <b>{played ? formatStat(played.runs) : '—'}</b>
          <span>{t('menu.sprints')}</span>
        </div>
        <div className="ar-home-stat">
          <b>{played ? formatDistance(played.best_distance) : '—'}</b>
          <span>{t('menu.farthest')}</span>
        </div>
      </div>
      <div style={{ marginTop: 14, display: 'flex', justifyContent: 'center' }}>
        {account ? (
          <button
            type="button"
            className="ar-home-race ar-home-candy"
            onClick={() => {
              if (window.confirm(t('auth.logoutConfirm'))) onSignOut()
            }}
          >
            <LogOut size={18} /> {t('auth.logout')}
          </button>
        ) : (
          <button type="button" className="ar-home-race ar-home-candy" onClick={onSignIn}>
            <LogIn size={18} /> {t('menu.signIn')}
          </button>
        )}
      </div>
    </Sheet>
  )
}
