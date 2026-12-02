import { useEffect, useState } from 'react'
import { Ghost } from 'lucide-react'
import { CHARACTERS, heroColorCss, type CharacterId } from '../../../runner/config'
import { formatScore } from '../../../runner/utils'
import { useT } from '../../../lib/i18n'
import { getRunnerClientId } from '../../../lib/runnerApi'
import { fetchGhosts, type GhostMeta } from '../../../lib/socialApi'
import type { GhostChoice } from '../../../lib/ghostChoice'
import { Sheet } from './Sheet'

/** Pick who to race: nobody, your own best run, or one of the best runs of the week. */
export function GhostSheet({
  choice,
  guest,
  onPick,
  onClose,
}: {
  choice: GhostChoice | null
  guest: boolean
  onPick: (choice: GhostChoice | null) => void
  onClose: () => void
}) {
  const t = useT()
  const [list, setList] = useState<{ mine: GhostMeta | null; top: GhostMeta[] } | null>(null)
  useEffect(() => {
    void fetchGhosts(getRunnerClientId()).then((data) => setList(data ?? { mine: null, top: [] }))
  }, [])

  const pick = (ghost: GhostMeta | null) => {
    onPick(ghost ? { id: ghost.id, name: ghost.name } : null)
    onClose()
  }
  const row = (ghost: GhostMeta, label: string) => {
    const hero = ghost.hero && ghost.hero in CHARACTERS ? (ghost.hero as CharacterId) : null
    return (
      <button
        key={ghost.id}
        type="button"
        className={`ar-prog-item ar-ghost-row${choice?.id === ghost.id ? ' is-mine' : ''}`}
        style={{ ['--ar-accent' as string]: hero ? heroColorCss(hero) : '#1b2a5e' }}
        onClick={() => pick(ghost)}
      >
        <span className="ar-prog-herodot" />
        <span className="ar-prog-itembody">
          <strong>{label}</strong>
          <small className="ar-prog-next">
            {hero ? `${CHARACTERS[hero].name} · ` : ''}
            {formatScore(ghost.score)} · {ghost.distance} m
          </small>
        </span>
      </button>
    )
  }

  return (
    <Sheet title={t('ghost.title')} onClose={onClose}>
      <p className="ar-hint" style={{ marginTop: -4 }}>{t('ghost.body')}</p>
      <div className="ar-prog-list" style={{ marginTop: 10 }}>
        <button type="button" className={`ar-prog-item ar-ghost-row${choice === null ? ' is-mine' : ''}`} onClick={() => pick(null)}>
          <Ghost size={22} aria-hidden="true" />
          <span className="ar-prog-itembody">
            <strong>{t('ghost.off')}</strong>
          </span>
        </button>
        {list?.mine ? row(list.mine, t('ghost.mine')) : null}
        {list && list.top.length > 0 && <strong className="ar-prog-listtitle">{t('ghost.top')}</strong>}
        {list?.top.map((ghost) => row(ghost, ghost.name))}
        {list && !list.mine && list.top.length === 0 && <p className="ar-hint">{guest ? t('prog.guest') : t('ghost.none')}</p>}
        {!list && <p className="ar-hint">…</p>}
      </div>
    </Sheet>
  )
}
