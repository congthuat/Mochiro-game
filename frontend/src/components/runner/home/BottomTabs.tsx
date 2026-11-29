import { Menu, Shirt, ShoppingBag, Target, Trophy, type LucideIcon } from 'lucide-react'
import { useT } from '../../../lib/i18n'

export type HomeTab = 'shop' | 'quests' | 'heroes' | 'ranks' | 'more'

const TABS: { id: HomeTab; icon: LucideIcon; label: string }[] = [
  { id: 'shop', icon: ShoppingBag, label: 'home.tab.shop' },
  { id: 'quests', icon: Target, label: 'home.tab.quests' },
  { id: 'heroes', icon: Shirt, label: 'home.tab.heroes' },
  { id: 'ranks', icon: Trophy, label: 'home.tab.ranks' },
  { id: 'more', icon: Menu, label: 'home.tab.more' },
]

/** The five doors out of the home screen. A red number says there is something to collect. */
export function BottomTabs({
  active,
  badges,
  onTab,
}: {
  active: HomeTab | null
  badges: Partial<Record<HomeTab, number>>
  onTab: (tab: HomeTab) => void
}) {
  const t = useT()
  return (
    <nav className="ar-home-tabs" aria-label={t('home.more')}>
      {TABS.map(({ id, icon: Icon, label }) => (
        <button
          key={id}
          type="button"
          className={`ar-home-tab${active === id ? ' is-active' : ''}`}
          onClick={() => onTab(id)}
        >
          <Icon aria-hidden="true" />
          <span>{t(label)}</span>
          {badges[id] ? <span className="ar-home-badge">{badges[id]}</span> : null}
        </button>
      ))}
    </nav>
  )
}
