// The five places of the lobby, always in reach of the thumb. Play is the lobby itself; the wardrobe and the shop open on
// the same screens Mochi Run has (one set of purchases, one set of looks), ranking and profile are lobby pages.
import { sfx } from './sfx'
import { Home, Shirt, ShoppingBag, Trophy, User, type LucideIcon } from 'lucide-react'
import { useT } from '../lib/i18n'
import { go, type Route } from './router'

const TABS: { id: string; icon: LucideIcon; open: () => void; route?: Route }[] = [
  { id: 'play', icon: Home, open: () => go('hub'), route: 'hub' },
  { id: 'wardrobe', icon: Shirt, open: () => go('runner', 'wardrobe') },
  { id: 'shop', icon: ShoppingBag, open: () => go('runner', 'shop') },
  { id: 'rank', icon: Trophy, open: () => go('rank'), route: 'rank' },
  { id: 'me', icon: User, open: () => go('me'), route: 'me' },
]

export function BottomNav({ route, alert = false }: { route: Route; alert?: boolean }) {
  const t = useT()
  return (
    <nav className="hb-nav" aria-label={t('hub.nav')}>
      {TABS.map(({ id, icon: Icon, open, route: own }) => (
        <button key={id} type="button" className={own === route ? 'is-on' : ''} aria-current={own === route ? 'page' : undefined} onClick={() => {
            sfx.tap()
            open()
          }}>
          <span className="hb-nav-icon">
            <Icon size={26} strokeWidth={2.4} />
            {id === 'play' && alert && <i className="hb-dot" aria-label={t('hub.alert')} />}
          </span>
          <span>{t(`hub.nav.${id}`)}</span>
        </button>
      ))}
    </nav>
  )
}
