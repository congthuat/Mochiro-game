// Mochi Blast shell: the game itself is the static top-down shooter in public/blast; this wrapper
// keeps it inside the arcade — back to the lobby, and the shared account/Gold shown read-only.
// No Gold or server score is granted here yet: results stay on this device until verified server-side.
import { ArrowLeft } from 'lucide-react'
import { GoldCoin } from '../../components/runner/GoldCoin'
import { go } from '../../hub/router'
import { formatNumber, useT } from '../../lib/i18n'
import { usePlayer } from '../../player/usePlayer'
import './blast.css'

export default function BlastApp() {
  const t = useT()
  const player = usePlayer()
  const label = player.signedIn || (player.name && player.name !== 'Runner') ? player.name : t('hub.guest')
  return (
    <div className="blast-shell">
      <header className="blast-bar">
        <button type="button" className="blast-back" onClick={() => go('hub')}>
          <ArrowLeft size={20} strokeWidth={3} /> {t('hub.toLobby')}
        </button>
        <strong className="blast-title">{t('hub.blast.name')}</strong>
        <span className="blast-account">
          <span className="blast-who">{label}</span>
          <span className="blast-gold">
            <GoldCoin size={20} /> {player.bank === null ? '—' : formatNumber(player.bank)}
          </span>
        </span>
      </header>
      <iframe className="blast-frame" src={`${import.meta.env.BASE_URL}blast/index.html`} title={t('hub.blast.name')} allow="autoplay" />
    </div>
  )
}
