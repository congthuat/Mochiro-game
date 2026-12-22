// Who is fastest and who has gone furthest, for each game, in one place. Only real rows: nothing is invented to fill a list.
import { useEffect, useState } from 'react'
import { Footprints, Moon, Zap, Flag, Users, type LucideIcon } from 'lucide-react'
import { formatNumber, useT } from '../../lib/i18n'
import { readSession } from '../../lib/auth'
import { fetchRunnerLeaderboard, getRunnerClientId } from '../../lib/runnerApi'
import { fetchSpeedBoard } from '../../lib/speedApi'
import { friendCodeInLink } from '../router'
import { sfx } from '../sfx'
import { FriendsPanel } from './FriendsPanel'

interface Row {
  rank: number
  name: string
  value: string
}

type Board = 'runner' | 'sakura' | 'neon' | 'saigon' | 'friends'
const BOARDS: { id: Board; icon: LucideIcon }[] = [
  { id: 'runner', icon: Footprints },
  { id: 'sakura', icon: Flag },
  { id: 'neon', icon: Zap },
  { id: 'saigon', icon: Moon },
  { id: 'friends', icon: Users },
]

const time = (ms: number): string => {
  const s = ms / 1000
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`
}

export function RankPage({ signedIn }: { signedIn: boolean }) {
  const t = useT()
  const incoming = friendCodeInLink()
  const [board, setBoard] = useState<Board>(incoming ? 'friends' : 'runner')
  const [rows, setRows] = useState<Row[] | 'loading' | 'failed'>('loading')
  const [mine, setMine] = useState<string | null>(null)

  useEffect(() => {
    if (board === 'friends') return
    let alive = true
    setRows('loading')
    setMine(null)
    if (board === 'runner') {
      void fetchRunnerLeaderboard('all', 'all').then(
        ({ entries }) => alive && setRows(entries.slice(0, 20).map((e, i) => ({ rank: i + 1, name: e.name, value: formatNumber(e.score) }))),
        () => alive && setRows('failed')
      )
    } else {
      const clientId = readSession() ? getRunnerClientId() : undefined
      void fetchSpeedBoard(board, clientId).then((b) => {
        if (!alive) return
        if (!b) return setRows('failed')
        setRows(b.top.slice(0, 20).map((r) => ({ rank: r.rank, name: r.name, value: time(r.time_ms) })))
        if (b.mine) setMine(`#${b.mine.rank} · ${time(b.mine.time_ms)}`)
      })
    }
    return () => {
      alive = false
    }
  }, [board])

  return (
    <div className="hb-page">
      <h1>{t('hub.nav.rank')}</h1>
      <div className="hb-seg" role="tablist">
        {BOARDS.map(({ id, icon: Icon }) => (
          <button key={id} type="button" role="tab" aria-selected={board === id} className={board === id ? 'is-on' : ''} onClick={() => {
              sfx.select()
              setBoard(id)
            }}>
            <Icon size={18} /> {t(`hub.rank.${id}`)}
          </button>
        ))}
      </div>
      {board === 'friends' && <FriendsPanel signedIn={signedIn} incoming={incoming} />}
      {board !== 'friends' && rows === 'loading' && <p className="hb-note">{t('speed.sending')}</p>}
      {board !== 'friends' && rows === 'failed' && <p className="hb-note">{t('speed.sendFail')}</p>}
      {board !== 'friends' && Array.isArray(rows) && rows.length === 0 && <p className="hb-note">{t('speed.boardEmpty')}</p>}
      {board !== 'friends' && Array.isArray(rows) && rows.length > 0 && (
        <ol className="hb-rows">
          {rows.map((r) => (
            <li key={r.rank} className={r.rank <= 3 ? `is-top is-${r.rank}` : ''}>
              <b>{r.rank}</b>
              <span>{r.name}</span>
              <small>{r.value}</small>
            </li>
          ))}
        </ol>
      )}
      {board !== 'friends' && mine && (
        <p className="hb-mine">
          {t('speed.yours')}: {mine}
        </p>
      )}
    </div>
  )
}
