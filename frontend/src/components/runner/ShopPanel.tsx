// The shop: boosts, looks, bundles and the power-up upgrades. Everything is priced in Gold and in
// USDC (testnet USDC on Arc); the server decides prices and what the player owns, this only shows it.
import { useState, type ReactNode } from 'react'
import { Boxes, Check, Cpu, Gift, Ghost, HeartPulse, Lock, Magnet, Plus, Rocket, Shield, ShoppingBag, Sparkles, Zap, type LucideIcon } from 'lucide-react'
import { GoldCoin } from './GoldCoin'
import { Backdrop, BankChip, PanelHead, type EcoNote } from './RushEconomy'
import { formatNumber, useT } from '../../lib/i18n'
import type { EconomyState, UpgradeKind } from '../../lib/runnerApi'
import { BOOST_IDS, LOOK_IDS, type LookId, type LookSlot, type ShopState } from '../../lib/shopApi'
import { CostumeArt } from './CostumeArt'
import { FittingRoom } from './FittingRoom'
import type { CharacterId } from '../../runner/config'
import { isCostumeId } from '../../runner/costumes'

type Tab = 'boosts' | 'looks' | 'wardrobe' | 'bundles' | 'upgrades'

/** The tab the player was on, so coming back from the wallet lands in the same place. */
let rememberedTab: Tab = 'boosts'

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
  pet_coin: { icon: 'coin', color: '#ffc233' },
  pet_node: { icon: Cpu, color: '#2f8fff' },
  starter: { icon: Gift, color: '#ff6fa5' },
}

export function ItemArt({ id, size = 46 }: { id: string; size?: number }) {
  if (isCostumeId(id)) return <CostumeArt id={id} size={size} />
  const art = ART[id] ?? ART.head
  const Icon = art.icon
  return (
    <span className="ar-store-art" style={{ width: size, height: size, ['--art' as string]: art.color }} aria-hidden="true">
      {Icon === 'coin' ? <GoldCoin size={size * 0.62} /> : <Icon size={size * 0.52} strokeWidth={2.4} />}
    </span>
  )
}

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
  const setTab = (next: Tab) => {
    rememberedTab = next
    setTabState(next)
  }
  const bank = shop?.bank ?? economy.bank
  const catalog = shop?.catalog ?? null
  const inventory = shop?.inventory ?? {}

  /** The two ways to pay, side by side: Gold from the bank, or USDC through the wallet. */
  const prices = (id: string, gold: number, usdc: string, owned = false) => {
    const short = Math.max(0, gold - bank)
    return (
      <div className="ar-store-buy">
        <button
          type="button"
          className="ar-btn ar-btn-sm ar-btn-primary"
          disabled={owned || busy !== null || short > 0}
          title={short > 0 ? t('menu.needMore', { n: formatNumber(short) }) : undefined}
          onClick={() => onBuyGold(id)}
        >
          <GoldCoin size={18} /> {formatNumber(gold)}
        </button>
        <button
          type="button"
          className="ar-btn ar-btn-sm ar-store-usdc"
          disabled={owned || busy !== null || guest}
          title={guest ? t('shop.needSignIn') : undefined}
          onClick={() => onBuyUsdc(id, usdc)}
        >
          {t('shop.usdcPrice', { n: usdc })}
        </button>
      </div>
    )
  }

  const card = (id: string, children: ReactNode, badge?: ReactNode) => (
    <div className="ar-store-card" key={id}>
      <div className="ar-store-head">
        <ItemArt id={id} />
        <div className="ar-store-title">
          <strong>{t(`shop.item.${id}`)}</strong>
          {badge}
        </div>
        {id !== 'pass' && !id.startsWith('pass_') && (
          <button type="button" className="ar-store-gift" onClick={() => onGift(id)} aria-label={t('gift.give')} title={t('gift.give')}>
            <Gift size={18} />
          </button>
        )}
      </div>
      <p className="ar-store-desc">{t(`shop.desc.${id}`)}</p>
      {children}
    </div>
  )

  const { costs, max, step, kinds } = economy.catalog.upgrades

  return (
    <Backdrop onClose={onClose}>
      <div className="ar-panel ar-modal ar-shop ar-store">
        <PanelHead icon={<ShoppingBag size={18} className="mr-2 inline" />} title={t('shop.title')} onClose={onClose} />
        <div className="ar-shop-top">
          <span className="ar-shop-bank">
            <BankChip bank={bank} />
            {onTopup && (
              <button type="button" className="ar-btn ar-btn-sm ar-shop-topup" onClick={onTopup}>
                <Plus size={14} /> {t('shop.topup')}
              </button>
            )}
          </span>
        </div>
        <div className="ar-seg ar-store-tabs" role="tablist">
          {(['boosts', 'looks', 'wardrobe', 'bundles', 'upgrades'] as Tab[]).map((id) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              className={`ar-btn ar-btn-sm ${tab === id ? 'ar-seg-active' : ''}`}
              onClick={() => setTab(id)}
            >
              {t(`shop.tab.${id}`)}
            </button>
          ))}
        </div>
        {note && <div className={`ar-eco-note ${note.tone === 'bad' ? 'is-bad' : ''}`}>{note.text}</div>}
        {!catalog && tab !== 'upgrades' && <p className="ar-hint mt-3">{t('shop.unavailable')}</p>}

        {catalog && tab === 'boosts' && (
          <>
            <p className="ar-hint mt-2">{t('shop.boostsHint', { n: shop?.catalog.maxLoadout ?? 5 })}</p>
            <div className="ar-store-grid">
              {BOOST_IDS.map((id) => {
                const entry = catalog.boosts[id]
                if (!entry) return null
                const have = inventory[id] ?? 0
                return card(
                  id,
                  prices(id, entry.gold, entry.usdc),
                  <span className="ar-store-sub">
                    {t('shop.packOf', { n: entry.qty })}
                    {have > 0 && <b className="ar-store-have">{t('shop.have', { n: have })}</b>}
                  </span>
                )
              })}
            </div>
          </>
        )}

        {catalog && tab === 'looks' && (
          <>
            <p className="ar-hint mt-2">{t('shop.looksHint')}</p>
            <div className="ar-store-grid">
              {LOOK_IDS.map((id) => {
                const entry = catalog.looks[id]
                if (!entry) return null
                const owned = (inventory[id] ?? 0) > 0
                // A season reward is not for sale: it shows up once it has been won.
                if (entry.exclusive && !owned) return null
                const wearing = shop?.equipped[entry.slot] === id
                return card(
                  id,
                  owned ? (
                    <div className="ar-store-buy">
                      <button
                        type="button"
                        className={`ar-btn ar-btn-sm ${wearing ? '' : 'ar-btn-primary'}`}
                        disabled={busy !== null}
                        onClick={() => onEquip(entry.slot, wearing ? null : id)}
                      >
                        {wearing ? (
                          <>
                            <Check size={15} /> {t('shop.wearing')}
                          </>
                        ) : (
                          t('shop.equip')
                        )}
                      </button>
                    </div>
                  ) : (
                    prices(id, entry.gold, entry.usdc)
                  ),
                  <span className="ar-store-sub">{t(`shop.slot.${entry.slot}`)}</span>
                )
              })}
            </div>
          </>
        )}

        {shop && catalog && tab === 'wardrobe' && (
          <FittingRoom
            shop={shop}
            bank={bank}
            busy={busy}
            guest={guest}
            note={note}
            hero={hero}
            onBuyGold={onBuyGold}
            onBuyUsdc={onBuyUsdc}
            onGift={onGift}
            onWear={onWear}
            onWearPiece={onWearPiece}
            onEquip={onEquip}
            onClose={() => setTab('boosts')}
          />
        )}

        {catalog && tab === 'bundles' && (
          <div className="ar-store-grid">
            {Object.entries(catalog.bundles).map(([id, entry]) =>
              card(
                id,
                <>
                  <ul className="ar-store-list">
                    {Object.entries(entry.grants).map(([item, qty]) => (
                      <li key={item}>
                        <ItemArt id={item} size={26} /> {t(`shop.item.${item}`)}
                        {qty > 1 ? ` ×${qty}` : ''}
                      </li>
                    ))}
                  </ul>
                  {prices(id, entry.gold, entry.usdc)}
                </>,
                <span className="ar-store-sub">{t('shop.bestValue')}</span>
              )
            )}
          </div>
        )}

        {tab === 'upgrades' && (
          <div className="ar-rows">
            {kinds.map((kind: UpgradeKind) => {
              const level = economy.upgrades[kind] ?? 0
              const price = level < max ? costs[level] : null
              return (
                <div key={kind} className="ar-row ar-up-row">
                  <div className="flex-1 overflow-hidden">
                    <div className="ar-row-name">
                      <Zap size={14} className="mr-1 inline" />
                      {t(`shop.up.${kind}`)}
                    </div>
                    <div className="ar-up-pips">
                      {Array.from({ length: max }, (_, i) => (
                        <span key={i} className={i < level ? 'is-on' : ''} />
                      ))}
                      <span className="ar-row-sub">
                        {t('shop.level', { n: level, max })}
                        {level > 0 ? ` · ${t('shop.lasts', { pct: Math.round(level * step * 100) })}` : ''}
                      </span>
                    </div>
                  </div>
                  {price === null ? (
                    <span className="ar-up-max">{t('shop.max')}</span>
                  ) : (
                    <button
                      className="ar-btn ar-btn-sm ar-btn-primary"
                      disabled={busy !== null || bank < price}
                      title={bank < price ? t('menu.needMore', { n: formatNumber(price - bank) }) : undefined}
                      onClick={() => onBuyUpgrade(`up:${kind}`)}
                    >
                      <GoldCoin size={18} /> {formatNumber(price)}
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        )}

        <p className="ar-store-fine">
          <Lock size={12} aria-hidden="true" /> {t('shop.fine')}
        </p>
      </div>
    </Backdrop>
  )
}
