import { useState } from 'react'
import { Flag } from 'lucide-react'
import { getRunnerClientId } from '../../../lib/runnerApi'
import { reportTarget } from '../../../lib/socialApi'
import { useT } from '../../../lib/i18n'

/** A small flag next to a player-made name or note. One tap sends it for review. */
export function ReportButton({ kind, target, note }: { kind: 'player' | 'team' | 'gift'; target: string; note?: string }) {
  const t = useT()
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle')
  const send = async () => {
    if (state !== 'idle') return
    setState('sending')
    const result = await reportTarget(getRunnerClientId(), kind, target, note)
    setState(result.error ? 'idle' : 'sent')
  }
  return (
    <button
      type="button"
      className="ar-report"
      onClick={() => void send()}
      disabled={state === 'sending'}
      aria-label={t('report.label', { name: target })}
      title={state === 'sent' ? t('report.sent') : t('report.label', { name: target })}
    >
      <Flag size={13} aria-hidden="true" />
      {state === 'sent' ? <span>{t('report.sent')}</span> : null}
    </button>
  )
}
