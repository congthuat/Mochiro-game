// The shop: boosts, looks, bundles and the power-up upgrades. Everything is priced in Gold and in
// USDC (testnet USDC on Arc); the server decides prices and what the player owns, this only shows it.
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, Boxes, Check, Cpu, Gift, Ghost, HeartPulse, Lock, Magnet, Package, Plus, Rocket, Shield, ShoppingBag, Shirt, Sparkles, Star, TrendingUp, Zap, type LucideIcon } from 'lucide-react'
import { GoldCoin } from './GoldCoin'
import { BankChip, type EcoNote } from './RushEconomy'
import { formatNumber, useT } from '../../lib/i18n'
import type { EconomyState, UpgradeKind } from '../../lib/runnerApi'
import { BOOST_IDS, LOOK_IDS, type LookId, type LookSlot, type ShopState } from '../../lib/shopApi'
import { CostumeArt } from './CostumeArt'
import { FittingRoom } from './FittingRoom'
import type { CharacterId } from '../../runner/config'
import { COLLECTION_IDS, isCostumeId } from '../../runner/costumes'
import { bakedThumb } from '../../runner/thumbnails'
import '../../runner/store.css'

type Tab = 'featured' | 'wardrobe' | 'boosts' | 'looks' | 'bundles' | 'upgrades'

const TABS: { id: Tab; icon: LucideIcon }[] = [
  { id: 'featured', icon: Star },
  { id: 'wardrobe', icon: Shirt },
  { id: 'boosts', icon: Rocket },
  { id: 'looks', icon: Sparkles },
  { id: 'bundles', icon: Package },
  { id: 'upgrades', icon: TrendingUp },
]

/** The tab the player was on, so coming back from the wallet lands in the same place. */
let rememberedTab: Tab = 'featured'

/** The lobby opens the store on the wardrobe: the next time the store opens, it is on this tab. */
export function rememberShopTab(tab: 'featured' | 'wardrobe'): void {
  rememberedTab = tab
}

const ART: Record<string, { icon: LucideIcon | 'coin'; color: string }> = {
  head: { icon: Rocket, color: '#ff8a3d' },
  magnet: { icon: Magnet, color: '#8b5cf6' },
  shield: { icon: Shield, color: '#3b82f6' },
  double: { icon: 'coin', color: '#f5b400' },
  ghost: { icon: Ghost, color: '#8f9bff' },
  revive: { icon: HeartPulse, color: '#ff5c7a' },
  trail_blocks: { icon: Boxes, color: '#4da3ff' },
  trail_stable: { icon: Sparkles, color: '#2fcb70' },
  trail_gold: { icon: Sparkles, color: '#ffc233' },
  trail_neon: { icon: Sparkles, color: '#19e3ff' },
  trail_petals: { icon: Sparkles, color: '#ff7aa5' },
  trail_commits: { icon: Sparkles, color: '#2fcb70' },
  trail_peg: { icon: Sparkles, color: '#2775ca' },
  trail_lotus: { icon: Sparkles, color: '#ff7fa8' },
  trail_rings: { icon: Sparkles, color: '#2fb58a' },
  trail_chains: { icon: Sparkles, color: '#f5b400' },
  trail_bolts: { icon: Sparkles, color: '#e0b000' },
  trail_stardust: { icon: Sparkles, color: '#8a6fd1' },
  trail_embers: { icon: Sparkles, color: '#ff7a3d' },
  trail_neonsign: { icon: Sparkles, color: '#ff4fa5' },
  trail_lantern: { icon: Sparkles, color: '#e03a2f' },
  pet_coin: { icon: 'coin', color: '#ffc233' },
  pet_node: { icon: Cpu, color: '#2f8fff' },
  starter: { icon: Gift, color: '#ff6fa5' },
}

export function ItemArt({ id, size = 46 }: { id: string; size?: number }) {
  if (isCostumeId(id)) return <CostumeArt id={id} size={size} />
  // Accessories and animal pets have a picture of their own.
  if (id.startsWith('ac_') || (id.startsWith('pet_') && !ART[id])) {
    return (
      <span className="ar-store-img" style={{ width: size, height: size }} aria-hidden="true">
        <img src={bakedThumb(id)} alt="" draggable={false} />
      </span>
    )
  }
  const art = ART[id] ?? ART.head
  const Icon = art.icon
  return (
    <span className="ar-store-art" style={{ width: size, height: size, ['--art' as string]: art.color }} aria-hidden="true">
      {Icon === 'coin' ? <GoldCoin size={size * 0.62} /> : <Icon size={size * 0.52} strokeWidth={2.4} />}
    </span>
  )
}

const hasDesc = (id: string) => !id.startsWith('pet_') || id === 'pet_coin' || id === 'pet_node' || id in PET_DESC
/** The animals' one-liners are looked up by id; a missing one is simply left out. */
const PET_DESC: Record<string, true> = Object.fromEntries(['cat', 'dog', 'bunny', 'fox', 'panda', 'duck', 'penguin', 'dragon', 'whale', 'mochi'].map((n) => ['pet_' + n, true]))

export function RushStore({
  economy,
  shop,
  busy,
  note,
  guest,
  onBuyUpgrade,
  onBuyGold,
  onBuyUsdc,
  onEquip,
  onGift,
  onTopup,
  onClose,
  hero,
  onWear,
  onWearPiece,
}: {
  economy: EconomyState
  shop: ShopState | null
  busy: string | null
  note: EcoNote
  guest: boolean
  onBuyUpgrade: (item: string) => void
  onBuyGold: (item: string) => void
  onBuyUsdc: (item: string, usdc: string) => void
  onEquip: (slot: LookSlot, item: LookId | null) => void
  /** Open the gift dialog for this item. */
  onGift: (item: string) => void
  onTopup?: () => void
  onClose: () => void
  /** The hero on the home podium: costumes are worn per hero. */
  hero: CharacterId
  onWear: (hero: string, costume: string | null) => void
  onWearPiece: (hero: string, slot: 'head' | 'back' | 'face', item: string | null) => void
}) {
  const t = useT()
  const [tab, setTabState] = useState<Tab>(rememberedTab)
  /** Where a tile sent the player inside the wardrobe (an item or a collection). */
  const [focus, setFocus] = useState<{ item?: string; collection?: string; n: number } | null>(null)
  const setTab = (next: Tab) => {
    rememberedTab = next
    setTabState(next)
  }
  const openWardrobe = (to?: { item?: string; collection?: string }) => {
    setFocus(to ? { ...to, n: Date.now() } : null)
    setTab('wardrobe')
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  const bank = shop?.bank ?? economy.bank
  const catalog = shop?.catalog ?? null
  const inventory = useMemo(() => shop?.inventory ?? {}, [shop?.inventory])
  const owned = (id: string) => (inventory[id] ?? 0) > 0

  /** The two ways to pay, side by side: Gold from the bank, or USDC through the wallet. */
  const prices = (id: string, gold: number, usdc: string, isOwned = false) => {
    const short = Math.max(0, gold - bank)
    return (
      <div className="ar-shopx-buy">
        <button
          type="button"
          className="ar-shopx-btn is-main"
          disabled={isOwned || busy !== null || short > 0}
          title={short > 0 ? t('menu.needMore', { n: formatNumber(short) }) : undefined}
          onClick={() => onBuyGold(id)}
        >
          <GoldCoin size={20} /> {formatNumber(gold)}
        </button>
        <button
          type="button"
          className="ar-shopx-btn is-usdc"
          disabled={isOwned || busy !== null || guest}
          title={guest ? t('shop.needSignIn') : undefined}
          onClick={() => onBuyUsdc(id, usdc)}
        >
          {t('shop.usdcPrice', { n: usdc })}
        </button>
      </div>
    )
  }

  const card = (id: string, children: ReactNode, badge?: ReactNode) => (
    <div className="ar-shopx-card" key={id}>
      <div className="ar-shopx-card-head">
        <ItemArt id={id} size={64} />
        <div className="ar-shopx-card-title">
          <strong>{t(`shop.item.${id}`)}</strong>
          {badge}
        </div>
        {id !== 'pass' && !id.startsWith('pass_') && (
          <button type="button" className="ar-shopx-gift" onClick={() => onGift(id)} aria-label={t('gift.give')} title={t('gift.give')}>
            <Gift size={20} />
          </button>
        )}
      </div>
      {hasDesc(id) && <p>{t(`shop.desc.${id}`)}</p>}
      {children}
    </div>
  )

  const { costs, max, step, kinds } = economy.catalog.upgrades

  // Collections with how many of their ten pieces the player owns.
  const collections = useMemo(() => {
    const costumes = catalog?.costumes ?? {}
    return COLLECTION_IDS.map((id) => {
      const ids = Object.keys(costumes).filter((c) => costumes[c].collection === id)
      const cover = ids.find((c) => costumes[c].rarity === 'legendary') ?? ids[ids.length - 1]
      return { id, total: ids.length, have: ids.filter((c) => (inventory[c] ?? 0) > 0).length, cover }
    }).filter((c) => c.total > 0 && c.cover)
  }, [catalog, inventory])

  const featured = catalog?.featured
  const featuredEntry = featured ? catalog?.costumes?.[featured.id] : undefined
  const hoursLeft = featured ? Math.max(1, Math.ceil((featured.ends - Date.now()) / 3_600_000)) : 0
  const petPicks = Object.entries(catalog?.looks ?? {})
    .filter(([id, e]) => e.slot === 'pet' && id.startsWith('pet_') && !e.exclusive && !owned(id))
    .sort(([a], [b]) => Number(a === 'pet_coin' || a === 'pet_node') - Number(b === 'pet_coin' || b === 'pet_node'))
    .slice(0, 8)
  const piecePicks = Object.entries(catalog?.accessories ?? {})
    .filter(([id, e]) => e.rarity !== 'common' && !owned(id))
    .slice(0, 8)

  const tile = (id: string, sub: ReactNode, onOpen: () => void) => (
    <button type="button" className="ar-shopx-tile" key={id} onClick={onOpen}>
      <span className="ar-shopx-tile-img">
        <img src={bakedThumb(id)} alt="" loading="lazy" draggable={false} />
      </span>
      <strong>{t(`shop.item.${id}`)}</strong>
      <small>{sub}</small>
    </button>
  )

  const featuredTab = catalog && (
    <div className="ar-shopx-inner">
      {featured && featuredEntry && !owned(featured.id) ? (
        <section className={`ar-shopx-banner ${featuredEntry.rarity === 'legendary' ? 'is-legendary' : ''}`}>
          <div className="ar-shopx-banner-img">
            <img src={bakedThumb(featured.id)} alt={t(`shop.item.${featured.id}`)} draggable={false} />
          </div>
          <div>
            <span className="ar-shopx-eyebrow">{t('costume.featured')}</span>
            <h2>{t(`shop.item.${featured.id}`)}</h2>
            <p>
              {t(`costume.rarity.${featuredEntry.rarity}`)} · {t(`costume.col.${featuredEntry.collection}`)} · {t('costume.featuredOff', { h: hoursLeft })}
            </p>
            <div className="ar-shopx-price">
              <GoldCoin size={26} /> {formatNumber(featured.gold)} <s>{formatNumber(featured.was)}</s>
              <span className="ar-shopx-deal">-30%</span>
            </div>
            <div className="ar-shopx-actions">
              <button type="button" className="ar-shopx-btn is-main" disabled={busy !== null || bank < featured.gold} onClick={() => onBuyGold(featured.id)}>
                <GoldCoin size={20} /> {t('shop.buyNow')}
              </button>
              <button type="button" className="ar-shopx-btn" onClick={() => openWardrobe({ item: featured.id })}>
                <Shirt size={20} /> {t('shop.tryOn')}
              </button>
            </div>
          </div>
        </section>
      ) : (
        <section className="ar-shopx-banner">
          <div className="ar-shopx-banner-img">
            <img src={bakedThumb('cs_golden_mochi')} alt="" draggable={false} />
          </div>
          <div>
            <span className="ar-shopx-eyebrow">{t('shop.tab.wardrobe')}</span>
            <h2>{t('shop.heroTitle')}</h2>
            <p>{t('shop.heroSub')}</p>
            <div className="ar-shopx-actions">
              <button type="button" className="ar-shopx-btn is-main" onClick={() => openWardrobe()}>
                <Shirt size={20} /> {t('shop.openWardrobe')}
              </button>
            </div>
          </div>
        </section>
      )}

      <div className="ar-shopx-section">
        <h2>{t('shop.section.collections')}</h2>
        <button type="button" className="ar-shopx-link" onClick={() => openWardrobe()}>
          {t('shop.openWardrobe')}
        </button>
      </div>
      <div className="ar-shopx-tiles">
        {collections.map((c) => (
          <button type="button" className="ar-shopx-tile" key={c.id} onClick={() => openWardrobe({ collection: c.id })}>
            <span className="ar-shopx-tile-img">
              <img src={bakedThumb(c.cover)} alt="" loading="lazy" draggable={false} />
            </span>
            <strong>{t(`costume.col.${c.id}`)}</strong>
            <small>{t('shop.colCount', { n: c.have, max: c.total })}</small>
            <span className="ar-shopx-bar">
              <i style={{ width: `${Math.round((c.have / c.total) * 100)}%` }} />
            </span>
          </button>
        ))}
      </div>

      {petPicks.length > 0 && (
        <>
          <div className="ar-shopx-section">
            <h2>{t('shop.section.pets')}</h2>
          </div>
          <div className="ar-shopx-tiles">
            {petPicks.map(([id, e]) =>
              tile(
                id,
                <>
                  <GoldCoin size={15} /> {formatNumber(e.gold)}
                </>,
                () => openWardrobe({ item: id })
              )
            )}
          </div>
        </>
      )}

      {piecePicks.length > 0 && (
        <>
          <div className="ar-shopx-section">
            <h2>{t('shop.section.pieces')}</h2>
          </div>
          <div className="ar-shopx-tiles">
            {piecePicks.map(([id, e]) =>
              tile(
                id,
                <>
                  <GoldCoin size={15} /> {formatNumber(e.gold ?? 0)}
                </>,
                () => openWardrobe({ item: id })
              )
            )}
          </div>
        </>
      )}

      <div className="ar-shopx-section">
        <h2>{t('shop.section.bundles')}</h2>
        <button type="button" className="ar-shopx-link" onClick={() => setTab('bundles')}>
          {t('shop.seeAll')}
        </button>
      </div>
      <div className="ar-shopx-grid">
        {Object.entries(catalog.bundles)
          .slice(0, 3)
          .map(([id, entry]) =>
            card(
              id,
              <>
                <ul className="ar-shopx-list">
                  {Object.entries(entry.grants).map(([item, qty]) => (
                    <li key={item}>
                      <ItemArt id={item} size={30} /> {t(`shop.item.${item}`)}
                      {qty > 1 ? ` ×${qty}` : ''}
                    </li>
                  ))}
                </ul>
                {prices(id, entry.gold, entry.usdc)}
              </>,
              <span className="ar-shopx-sub">{t('shop.bestValue')}</span>
            )
          )}
      </div>
    </div>
  )

  const page = (
    <div className="ar-shopx" role="dialog" aria-label={t('shop.title')}>
      <header className="ar-shopx-top">
        <button type="button" className="ar-shopx-back" onClick={onClose} aria-label={t('board.close')}>
          <ArrowLeft size={24} strokeWidth={3} />
        </button>
        <h1>
          <ShoppingBag size={26} /> {t('shop.title')}
        </h1>
        <span className="ar-shopx-bank">
          <BankChip bank={bank} />
          {onTopup && (
            <button type="button" className="ar-shopx-topup" aria-label={t('shop.topup')} onClick={onTopup}>
              <Plus size={16} /> <span className="ar-shopx-topup-label">{t('shop.topup')}</span>
            </button>
          )}
        </span>
      </header>
      <nav className="ar-shopx-nav" role="tablist">
        {TABS.map(({ id, icon: Icon }) => (
          <button key={id} role="tab" aria-selected={tab === id} className={`ar-shopx-tab ${tab === id ? 'is-on' : ''}`} onClick={() => (id === 'wardrobe' ? openWardrobe() : setTab(id))}>
            <Icon size={20} strokeWidth={2.6} /> {t(`shop.tab.${id}`)}
          </button>
        ))}
      </nav>
      {note && <div className={`ar-eco-note ar-shopx-note ${note.tone === 'bad' ? 'is-bad' : ''}`}>{note.text}</div>}

      <main className={`ar-shopx-main ${tab === 'wardrobe' && shop && catalog ? 'is-fit' : ''}`}>
        {!catalog && tab !== 'upgrades' && <p className="ar-shopx-hint">{t('shop.unavailable')}</p>}

        {tab === 'featured' && featuredTab}

        {catalog && tab === 'boosts' && (
          <div className="ar-shopx-inner">
            <p className="ar-shopx-hint">{t('shop.boostsHint', { n: shop?.catalog.maxLoadout ?? 5 })}</p>
            <div className="ar-shopx-grid">
              {BOOST_IDS.map((id) => {
                const entry = catalog.boosts[id]
                if (!entry) return null
                const have = inventory[id] ?? 0
                return card(
                  id,
                  prices(id, entry.gold, entry.usdc),
                  <span className="ar-shopx-sub">
                    {t('shop.packOf', { n: entry.qty })}
                    {have > 0 && <b className="ar-shopx-have">{t('shop.have', { n: have })}</b>}
                  </span>
                )
              })}
            </div>
          </div>
        )}

        {catalog && tab === 'looks' && (
          <div className="ar-shopx-inner">
            <p className="ar-shopx-hint">{t('shop.looksHint')}</p>
            <div className="ar-shopx-grid">
              {LOOK_IDS.map((id) => {
                const entry = catalog.looks[id]
                if (!entry) return null
                const isOwned = owned(id)
                // A season reward is not for sale: it shows up once it has been won.
                if (entry.exclusive && !isOwned) return null
                const wearing = shop?.equipped[entry.slot] === id
                return card(
                  id,
                  isOwned ? (
                    <div className="ar-shopx-buy">
                      <button
                        type="button"
                        className={`ar-shopx-btn ${wearing ? '' : 'is-main'}`}
                        disabled={busy !== null}
                        onClick={() => onEquip(entry.slot, wearing ? null : id)}
                      >
                        {wearing ? (
                          <>
                            <Check size={18} /> {t('shop.wearing')}
                          </>
                        ) : (
                          t('shop.equip')
                        )}
                      </button>
                    </div>
                  ) : (
                    prices(id, entry.gold, entry.usdc)
                  ),
                  <span className="ar-shopx-sub">{t(`shop.slot.${entry.slot}`)}</span>
                )
              })}
            </div>
          </div>
        )}

        {shop && catalog && tab === 'wardrobe' && (
          <FittingRoom
            key={focus?.n ?? 0}
            embedded
            shop={shop}
            bank={bank}
            busy={busy}
            guest={guest}
            note={null}
            hero={hero}
            focusItem={focus?.item ?? null}
            focusCollection={focus?.collection ?? null}
            onBuyGold={onBuyGold}
            onBuyUsdc={onBuyUsdc}
            onGift={onGift}
            onWear={onWear}
            onWearPiece={onWearPiece}
            onEquip={onEquip}
            onClose={() => setTab('featured')}
          />
        )}

        {catalog && tab === 'bundles' && (
          <div className="ar-shopx-inner">
            <div className="ar-shopx-grid">
              {Object.entries(catalog.bundles).map(([id, entry]) =>
                card(
                  id,
                  <>
                    <ul className="ar-shopx-list">
                      {Object.entries(entry.grants).map(([item, qty]) => (
                        <li key={item}>
                          <ItemArt id={item} size={30} /> {t(`shop.item.${item}`)}
                          {qty > 1 ? ` ×${qty}` : ''}
                        </li>
                      ))}
                    </ul>
                    {prices(id, entry.gold, entry.usdc)}
                  </>,
                  <span className="ar-shopx-sub">{t('shop.bestValue')}</span>
                )
              )}
            </div>
          </div>
        )}

        {tab === 'upgrades' && (
          <div className="ar-shopx-inner">
            <div className="ar-shopx-rows">
              {kinds.map((kind: UpgradeKind) => {
                const level = economy.upgrades[kind] ?? 0
                const price = level < max ? costs[level] : null
                return (
                  <div key={kind} className="ar-shopx-row">
                    <div className="ar-shopx-row-body">
                      <strong>
                        <Zap size={18} className="mr-1 inline" />
                        {t(`shop.up.${kind}`)}
                      </strong>
                      <div className="ar-shopx-pips">
                        {Array.from({ length: max }, (_, i) => (
                          <span key={i} className={i < level ? 'is-on' : ''} />
                        ))}
                        <em>
                          {t('shop.level', { n: level, max })}
                          {level > 0 ? ` · ${t('shop.lasts', { pct: Math.round(level * step * 100) })}` : ''}
                        </em>
                      </div>
                    </div>
                    {price === null ? (
                      <span className="ar-shopx-max">{t('shop.max')}</span>
                    ) : (
                      <button
                        type="button"
                        className="ar-shopx-btn is-main"
                        disabled={busy !== null || bank < price}
                        title={bank < price ? t('menu.needMore', { n: formatNumber(price - bank) }) : undefined}
                        onClick={() => onBuyUpgrade(`up:${kind}`)}
                      >
                        <GoldCoin size={20} /> {formatNumber(price)}
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {tab !== 'wardrobe' && (
          <p className="ar-shopx-fine">
            <Lock size={14} aria-hidden="true" /> {t('shop.fine')}
          </p>
        )}
      </main>
    </div>
  )

  return createPortal(page, document.body)
}
