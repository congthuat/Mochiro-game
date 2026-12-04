import { ReportButton } from './ReportButton'
import { useCallback, useEffect, useState } from 'react'
import { Check, Copy, Crown, LogOut, Users } from 'lucide-react'
import { formatNumber, useT } from '../../../lib/i18n'
import { getRunnerClientId } from '../../../lib/runnerApi'
import { claimTeam, createTeam, fetchTeams, joinTeam, leaveTeam, type TeamsState } from '../../../lib/socialApi'
import { GoldCoin } from '../GoldCoin'
import { ItemArt } from '../ShopPanel'

function Bar({ value, label }: { value: number; label: string }) {
  return (
    <span className="ar-prog-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)}>
      <span style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
      <em>{label}</em>
    </span>
  )
}

/** Your crew: create or join one, see who is carrying the weekly goal, claim the team reward. */
export function TeamsPanel({ guest, onChanged }: { guest: boolean; onChanged: () => void }) {
  const t = useT()
  const [state, setState] = useState<TeamsState | null>(null)
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null)
  const [copied, setCopied] = useState(false)

  const load = useCallback(async () => setState(await fetchTeams(getRunnerClientId())), [])
  useEffect(() => {
    void load()
  }, [load])

  const run = async (action: () => ReturnType<typeof createTeam>, done?: string) => {
    setBusy(true)
    setNote(null)
    const result = await action()
    setBusy(false)
    if (result.state) setState(result.state)
    if (result.error) setNote({ tone: 'bad', text: t(`team.err.${result.error}`) === `team.err.${result.error}` ? t('team.err.failed') : t(`team.err.${result.error}`) })
    else {
      if (done) setNote({ tone: 'good', text: done })
      if (result.reward) onChanged()
    }
  }

  if (guest) return <p className="ar-hint" style={{ textAlign: 'center', padding: 24 }}>{t('prog.guest')}</p>
  if (!state) return <p className="ar-hint" style={{ textAlign: 'center', padding: 24 }}>{t('prog.empty')}</p>
  const team = state.team

  const topList = (
    <div className="ar-prog-list" style={{ marginTop: 14 }}>
      <strong className="ar-prog-listtitle">{t('team.top')}</strong>
      {state.top.length === 0 && <p className="ar-hint">{t('team.noTeams')}</p>}
      {state.top.map((row) => (
        <div key={row.id} className={`ar-prog-item${team && team.id === row.id ? ' is-mine' : ''}`}>
          <span className="ar-prog-rank">{row.rank}</span>
          <span className="ar-prog-itembody">
            <strong>{row.name}</strong>
            <small className="ar-prog-next">{t('team.members', { n: row.members })}</small>
          </span>
          <span className="ar-prog-chip">
            <GoldCoin size={16} /> {formatNumber(row.coins)}
          </span>
          {!(team && team.id === row.id) && <ReportButton kind="team" target={row.name} />}
        </div>
      ))}
    </div>
  )

  if (!team) {
    return (
      <div className="ar-prog-community">
        <h3>{t('team.title')}</h3>
        <p>{t('team.body', { goal: formatNumber(state.goal) })}</p>
        {note && <p className={`ar-prog-note is-${note.tone}`}>{note.text}</p>}
        <form
          className="ar-team-form"
          onSubmit={(event) => {
            event.preventDefault()
            void run(() => createTeam(getRunnerClientId(), name), t('team.created'))
          }}
        >
          <input className="ar-input" value={name} maxLength={20} placeholder={t('team.nameHint')} onChange={(event) => setName(event.target.value)} />
          <button type="submit" className="ar-prog-buy is-gold" disabled={busy || name.trim().length < 3}>
            {t('team.create')}
          </button>
        </form>
        <form
          className="ar-team-form"
          onSubmit={(event) => {
            event.preventDefault()
            void run(() => joinTeam(getRunnerClientId(), code), t('team.joined'))
          }}
        >
          <input className="ar-input" value={code} maxLength={6} placeholder={t('team.codeHint')} onChange={(event) => setCode(event.target.value.toUpperCase())} />
          <button type="submit" className="ar-prog-buy is-usdc" disabled={busy || code.trim().length !== 6}>
            {t('team.join')}
          </button>
        </form>
        {topList}
      </div>
    )
  }

  const top = Math.max(1, ...team.members.map((m) => m.coins))
  return (
    <div className="ar-prog-community">
      <h3>
        <Users size={20} style={{ verticalAlign: '-3px' }} /> {team.name}
        {team.rank ? <small className="ar-team-rank">#{team.rank}</small> : null}
      </h3>
      <button
        type="button"
        className="ar-team-code"
        onClick={() => {
          void navigator.clipboard?.writeText(team.code).then(() => {
            setCopied(true)
            window.setTimeout(() => setCopied(false), 1600)
          })
        }}
      >
        {t('team.code')}: <b>{team.code}</b> {copied ? <Check size={14} strokeWidth={3} /> : <Copy size={14} />}
      </button>
      <Bar value={team.weekCoins / state.goal} label={`${formatNumber(Math.min(team.weekCoins, state.goal))} / ${formatNumber(state.goal)}`} />
      <span className="ar-prog-reward">
        {state.reward.gold ? (
          <span className="ar-prog-chip">
            <GoldCoin size={18} /> {formatNumber(state.reward.gold)}
          </span>
        ) : null}
        {state.reward.items?.map(({ item, qty }) => (
          <span key={item} className="ar-prog-chip">
            <ItemArt id={item} size={22} />
            {qty > 1 ? <b>×{qty}</b> : null}
          </span>
        ))}
      </span>
      {note && <p className={`ar-prog-note is-${note.tone}`}>{note.text}</p>}
      {team.claimed ? (
        <p className="ar-prog-claimedline">
          <Check size={18} strokeWidth={3} /> {t('prog.claimed')}
        </p>
      ) : team.reached && team.joined ? (
        <button type="button" className="ar-prog-claim" disabled={busy} onClick={() => void run(() => claimTeam(getRunnerClientId()), t('prog.claimedNote'))}>
          {t('prog.claim')}
        </button>
      ) : (
        <p className="ar-hint">{team.reached ? t('prog.community.notJoined') : t('team.goalHint')}</p>
      )}
      <div className="ar-prog-list" style={{ width: '100%' }}>
        {team.members.map((member) => (
          <div key={member.name} className={`ar-prog-item${member.me ? ' is-mine' : ''}`}>
            <span className="ar-prog-itembody">
              <strong>
                {member.owner ? <Crown size={14} style={{ verticalAlign: '-2px' }} aria-label={t('team.owner')} /> : null} {member.name}
              </strong>
              <Bar value={member.coins / top} label={formatNumber(member.coins)} />
            </span>
          </div>
        ))}
      </div>
      <button type="button" className="ar-team-leave" disabled={busy} onClick={() => void run(() => leaveTeam(getRunnerClientId()), t('team.left'))}>
        <LogOut size={14} /> {t('team.leave')}
      </button>
      {topList}
    </div>
  )
}
