// Who is fastest and who has gone furthest, for each game, in one place. Only real rows: nothing is invented to fill a list.
import { useEffect, useState } from 'react'
import { Footprints, Zap, Flag, type LucideIcon } from 'lucide-react'
import { formatNumber, useT } from '../../lib/i18n'
import { readSession } from '../../lib/auth'
import { fetchRunnerLeaderboard, getRunnerClientId } from '../../lib/runnerApi'
import { fetchSpeedBoard } from '../../lib/speedApi'

interface Row {
  rank: number
  name: string
  value: string
}

type Board = 'runner' | 'sakura' | 'neon'
const BOARDS: { id: Board; icon: LucideIcon }[] = [
  { id: 'runner', icon: Footprints },
  { id: 'sakura', icon: Flag },
  { id: 'neon', icon: Zap },
]

const time = (ms: number): string => {
  const s = ms / 1000
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`
}

export function RankPage() {
  const t = useT()
  const [board, setBoard] = useState<Board>('runner')
  const [rows, setRows] = useState<Row[] | 'loading' | 'failed'>('loading')
  const [mine, setMine] = useState<string | null>(null)

  useEffect(() => {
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
          <button key={id} type="button" role="tab" aria-selected={board === id} className={board === id ? 'is-on' : ''} onClick={() => setBoard(id)}>
            <Icon size={18} /> {t(`hub.rank.${id}`)}
          </button>
        ))}
      </div>
      {rows === 'loading' && <p className="hb-note">{t('speed.sending')}</p>}
      {rows === 'failed' && <p className="hb-note">{t('speed.sendFail')}</p>}
      {Array.isArray(rows) && rows.length === 0 && <p className="hb-note">{t('speed.boardEmpty')}</p>}
      {Array.isArray(rows) && rows.length > 0 && (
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
      {mine && (
        <p className="hb-mine">
          {t('speed.yours')}: {mine}
        </p>
      )}
    </div>
  )
}
