// The Wardrobe tab of the shop: costumes in collections, bought with Gold or USDC by rarity,
// worn per hero, and tried on over the hero on the home podium before buying.
import { useState } from 'react'
import { Check, Gift, Shirt, Sparkles } from 'lucide-react'
import { GoldCoin } from './GoldCoin'
import { formatNumber, useT } from '../../lib/i18n'
import { COLLECTION_IDS, RARITY_ORDER, costumeSwatch, type CollectionId } from '../../runner/costumes'
import type { ShopState } from '../../lib/shopApi'

type Filter = CollectionId | 'all'

export function WardrobeTab({
  shop,
  bank,
  busy,
  guest,
  hero,
  heroName,
  onBuyGold,
  onBuyUsdc,
  onGift,
  onWear,
  onTryOn,
}: {
  shop: ShopState
  bank: number
  busy: string | null
  guest: boolean
  /** The hero on the home podium, and the name shown for them. */
  hero: string
  heroName: string
  onBuyGold: (item: string) => void
  onBuyUsdc: (item: string, usdc: string) => void
  onGift: (item: string) => void
  onWear: (hero: string, costume: string | null) => void
  onTryOn: (costume: string) => void
}) {
  const t = useT()
  const [filter, setFilter] = useState<Filter>('all')
  const costumes = shop.catalog.costumes ?? {}
  const worn = shop.costumes ?? {}
  const ids = Object.keys(costumes)
    .filter((id) => filter === 'all' || costumes[id].collection === filter)
    // A limited costume is out of the shop between its windows, unless the player already owns it.
    .filter((id) => !costumes[id].season || costumes[id].season?.open || (shop.inventory[id] ?? 0) > 0)
    // Cheapest rarity first within a collection, in the catalogue's own order.
    .sort((a, b) => RARITY_ORDER.indexOf(costumes[a].rarity) - RARITY_ORDER.indexOf(costumes[b].rarity))
  const owned = (id: string) => (shop.inventory[id] ?? 0) > 0
  const featured = shop.catalog.featured
  const hoursLeft = featured ? Math.max(1, Math.ceil((featured.ends - Date.now()) / 3_600_000)) : 0
  const ownedCount = Object.keys(costumes).filter(owned).length

  return (
    <>
      <p className="ar-hint mt-2">{t('costume.hint')}</p>
      <p className="ar-hint">{t('costume.owned', { n: ownedCount, max: Object.keys(costumes).length })}</p>
      {featured && costumes[featured.id] && !owned(featured.id) && (
        <p className="ar-ward-featured">
          <Sparkles size={15} aria-hidden="true" /> <strong>{t('costume.featured')}</strong>: {t(`shop.item.${featured.id}`)} · {t('costume.featuredOff', { h: hoursLeft })}
        </p>
      )}
      <div className="ar-seg ar-ward-filter" role="tablist">
        {(['all', ...COLLECTION_IDS] as Filter[]).map((id) => (
          <button key={id} role="tab" aria-selected={filter === id} className={`ar-btn ar-btn-sm ${filter === id ? 'ar-seg-active' : ''}`} onClick={() => setFilter(id)}>
            {t(id === 'all' ? 'costume.all' : `costume.col.${id}`)}
          </button>
        ))}
      </div>
      <div className="ar-store-grid">
        {ids.map((id) => {
          const entry = costumes[id]
          const have = owned(id)
          const wearing = worn[hero] === id
          const wornBy = Object.values(worn).filter((c) => c === id).length
          // The costume of the day is cheaper in Gold: the server charges this same price.
          const price = featured?.id === id && entry.gold !== null ? featured.gold : entry.gold
          return (
            <div className={`ar-store-card ar-costume is-${entry.rarity}`} key={id}>
              <div className="ar-store-head">
                <CostumeArt id={id} />
                <div className="ar-store-title">
                  <strong>{t(`shop.item.${id}`)}</strong>
                  <span className={`ar-store-sub ar-rarity is-${entry.rarity}`}>
                    {t(`costume.rarity.${entry.rarity}`)} · {t(`costume.col.${entry.collection}`)}
                  </span>
                  {entry.season?.open && (
                    <span className="ar-store-sub ar-limited">{t('costume.limited', { date: new Date(entry.season.to).toLocaleDateString() })}</span>
                  )}
                </div>
                <button type="button" className="ar-store-gift" onClick={() => onGift(id)} aria-label={t('gift.give')} title={t('gift.give')}>
                  <Gift size={18} />
                </button>
              </div>
              {have ? (
                <>
                  {wornBy > 0 && <span className="ar-store-sub">{t('costume.worn', { n: wornBy })}</span>}
                  <div className="ar-store-buy">
                    <button
                      type="button"
                      className={`ar-btn ar-btn-sm ${wearing ? '' : 'ar-btn-primary'}`}
                      disabled={busy !== null}
                      onClick={() => onWear(hero, wearing ? null : id)}
                    >
                      {wearing ? (
                        <>
                          <Check size={15} /> {t('costume.takeOff')}
                        </>
                      ) : (
                        t('costume.wear', { hero: heroName })
                      )}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="ar-store-buy">
                    {price !== null && (
                      <button
                        type="button"
                        className="ar-btn ar-btn-sm ar-btn-primary"
                        disabled={busy !== null || bank < price}
                        title={bank < price ? t('menu.needMore', { n: formatNumber(price - bank) }) : undefined}
                        onClick={() => onBuyGold(id)}
                      >
                        <GoldCoin size={18} /> {price !== entry.gold && entry.gold !== null && <s className="ar-was">{formatNumber(entry.gold)}</s>} {formatNumber(price)}
                      </button>
                    )}
                    {entry.usdc !== null && (
                      <button
                        type="button"
                        className="ar-btn ar-btn-sm ar-store-usdc"
                        disabled={busy !== null || guest}
                        title={guest ? t('shop.needSignIn') : undefined}
                        onClick={() => onBuyUsdc(id, entry.usdc as string)}
                      >
                        {t('shop.usdcPrice', { n: entry.usdc })}
                      </button>
                    )}
                  </div>
                  {entry.gold === null && <span className="ar-store-sub">{t('costume.usdcOnly')}</span>}
                  {entry.usdc === null && <span className="ar-store-sub">{t('costume.goldOnly')}</span>}
                </>
              )}
              <button type="button" className="ar-btn ar-btn-sm" onClick={() => onTryOn(id)}>
                <Shirt size={15} /> {t('costume.tryOn')}
              </button>
            </div>
          )
        })}
      </div>
    </>
  )
}

/** A costume's art: its jacket and trousers as a swatch, so a card says what it looks like. */
export function CostumeArt({ id, size = 46 }: { id: string; size?: number }) {
  const swatch = costumeSwatch(id)
  return (
    <span
      className="ar-store-art ar-costume-art"
      style={{ width: size, height: size, ['--top' as string]: swatch.top, ['--trim' as string]: swatch.trim, ['--bottom' as string]: swatch.bottom }}
      aria-hidden="true"
    >
      <Sparkles size={size * 0.34} strokeWidth={2.6} />
    </span>
  )
}
