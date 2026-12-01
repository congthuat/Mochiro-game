import type { ReactNode } from 'react'
import { BookOpen, Gift, Medal, Swords, Target, Trophy } from 'lucide-react'
import { BIOMES } from '../../../runner/config'
import { useT } from '../../../lib/i18n'
import type { EconomyState } from '../../../lib/runnerApi'
import { claimableRewards, type ProgressState } from '../../../lib/progressApi'
import { claimableCount } from '../RushEconomy'
import { visitedZones } from '../zoneBook'

function Tile({
  icon,
  label,
  onClick,
  badge,
  ring,
  ready,
}: {
  icon: ReactNode
  label: string
  onClick: () => void
  badge?: number | string | null
  /** 0..1: draws a progress ring round the tile. */
  ring?: number
  ready?: boolean
}) {
  return (
    <button type="button" className="ar-home-tilewrap" onClick={onClick} aria-label={label}>
      <span
        className={`ar-home-tile ar-home-candy${ring !== undefined ? ' has-ring' : ''}${ready ? ' is-ready' : ''}`}
        style={ring !== undefined ? ({ ['--p' as string]: String(Math.max(0, Math.min(1, ring))) } as React.CSSProperties) : undefined}
      >
        {icon}
        {badge ? <span className="ar-home-badge">{badge}</span> : null}
      </span>
      <span className="ar-home-tilelabel">{label}</span>
    </button>
  )
}

/** The icon strip across the very top: today's gift and quests, the race, badges and the atlas. */
export function HomeRails({
  economy,
  onOpen,
  onRace,
  raceWins,
  progress,
  onSeason,
}: {
  economy: EconomyState | null
  progress: ProgressState | null
  onSeason: () => void
  onOpen: (panel: 'daily' | 'quests' | 'badges' | 'book') => void
  onRace?: () => void
  raceWins: number | null
}) {
  const t = useT()
  const quests = economy?.quests ?? []
  const done = quests.reduce((sum, quest) => sum + Math.min(1, quest.progress / Math.max(1, quest.target)), 0)
  const questRing = quests.length ? done / quests.length : 0
  const claimable = claimableCount(economy)
  const found = BIOMES.filter((zone) => visitedZones().has(zone.name)).length
  const dailyReady = economy?.daily.claimable === true
  return (
    <nav className="ar-home-strip" aria-label={t('home.today')}>
      <Tile
        icon={<Gift />}
        label={t('home.gift')}
        onClick={() => onOpen('daily')}
        badge={dailyReady ? '!' : null}
        ready={dailyReady}
      />
      <Tile
        icon={<Trophy />}
        label={t('home.season')}
        onClick={onSeason}
        ring={progress ? (progress.season.xp % progress.season.xpPerLevel) / progress.season.xpPerLevel : undefined}
        badge={claimableRewards(progress) || null}
      />
      <Tile
        icon={<Target />}
        label={t('home.today')}
        onClick={() => onOpen('quests')}
        ring={questRing}
        badge={claimable > 0 ? claimable : null}
      />
      {onRace && <Tile icon={<Swords />} label={raceWins ? `${t('home.race')} · ${raceWins}` : t('home.race')} onClick={onRace} />}
      <Tile icon={<Medal />} label={t('home.badges')} onClick={() => onOpen('badges')} />
      <Tile
        icon={<BookOpen />}
        label={t('home.atlas')}
        onClick={() => onOpen('book')}
        ring={found / Math.max(1, BIOMES.length)}
      />
    </nav>
  )
}
