import { useState } from 'react'
import { Check, Plus, Zap } from 'lucide-react'
import { useT } from '../../../lib/i18n'
import { BOOST_IDS, type BoostId, type ShopState } from '../../../lib/shopApi'
import { ItemArt } from '../ShopPanel'
import { Sheet } from './Sheet'

/**
 * The boosts the player takes into the next run: a tray of slots on the home screen, filled from what
 * they own. A boost is used up when the run starts, so an empty slot costs nothing.
 */
export function LoadoutBar({
  shop,
  onChange,
  onShop,
}: {
  shop: ShopState | null
  onChange: (ids: BoostId[]) => void
  onShop: () => void
}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  if (!shop) return null
  const max = shop.catalog.maxLoadout
  const chosen = shop.loadout
  const slots = Array.from({ length: max }, (_, i) => chosen[i] ?? null)

  const toggle = (id: BoostId) => {
    if (chosen.includes(id)) onChange(chosen.filter((x) => x !== id))
    else if (chosen.length < max) onChange([...chosen, id])
  }

  return (
    <>
      <div className="ar-home-loadout" role="group" aria-label={t('load.title')}>
        <span className="ar-home-loadout-tag" title={t('load.title')} aria-hidden="true">
          <Zap size={16} strokeWidth={3} />
        </span>
        {slots.map((id, index) => (
          <button
            key={index}
            type="button"
            className={`ar-home-slot ar-home-candy${id ? ' is-filled' : ''}`}
            onClick={() => setOpen(true)}
            aria-label={id ? t(`shop.item.${id}`) : t('load.empty')}
          >
            {id ? (
              <>
                <ItemArt id={id} size={34} />
                <span className="ar-home-slot-qty">{shop.inventory[id] ?? 0}</span>
              </>
            ) : (
              <Plus size={22} strokeWidth={3} />
            )}
          </button>
        ))}
      </div>
      {open && (
        <Sheet title={t('load.title')} onClose={() => setOpen(false)}>
          <p className="ar-hint" style={{ marginTop: -4, marginBottom: 12 }}>
            {t('load.hint', { n: max })}
          </p>
          <div className="ar-home-heroes">
            {BOOST_IDS.map((id) => {
              const have = shop.inventory[id] ?? 0
              const on = chosen.includes(id)
              return (
                <button
                  key={id}
                  type="button"
                  className={`ar-home-herocard ar-home-candy${on ? ' is-active' : ''}`}
                  disabled={have === 0 && !on}
                  onClick={() => toggle(id)}
                >
                  <ItemArt id={id} size={44} />
                  <span className="ar-home-heroname">{t(`shop.item.${id}`)}</span>
                  <span className="ar-home-heroperk">
                    <span>{t(`shop.desc.${id}`)}</span>
                  </span>
                  <span className={`ar-home-herostatus${have === 0 ? ' is-price' : ''}`}>
                    {on ? <Check size={13} strokeWidth={3} aria-hidden="true" /> : null} {t('shop.have', { n: have })}
                  </span>
                </button>
              )
            })}
          </div>
          <div style={{ marginTop: 14, display: 'flex', justifyContent: 'center' }}>
            <button
              type="button"
              className="ar-home-race ar-home-candy"
              onClick={() => {
                setOpen(false)
                onShop()
              }}
            >
              {t('load.get')}
            </button>
          </div>
        </Sheet>
      )}
    </>
  )
}
