// The fitting room: the whole Wardrobe on one screen. A big hero on a podium (drag to turn, front, back
// or head close-up), and under it a shelf of pictures: costumes, accessories (head, back, face) and pets.
// Touching anything puts it on at once, and the three shelves stack: a costume, a hat and a pet can be
// tried together. Buying, wearing, taking off and gifting are in the bar at the bottom, so nobody has to
// leave the screen to try the next one.
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ChevronLeft, ChevronRight, Eye, Gift, Lock, PawPrint, Search, Shirt, Sparkles, X } from 'lucide-react'
import { GoldCoin } from './GoldCoin'
import { BankChip, type EcoNote } from './RushEconomy'
import { formatNumber, useT } from '../../lib/i18n'
import { CHARACTERS, CHARACTER_IDS, type CharacterId } from '../../runner/config'
import { COLLECTION_IDS, type CollectionId } from '../../runner/costumes'
import { PIECES, SLOT_IDS, piecesOf, type SlotId } from '../../runner/accessory-pieces'
import { ANIMAL_IDS, type PetId } from '../../runner/pets'
import { FittingStage } from '../../runner/fitting-stage'
import type { FitView } from '../../runner/fitting-scene'
import { bakedThumb, thumbnails } from '../../runner/thumbnails'
import type { LookId, LookSlot, ShopState } from '../../lib/shopApi'
import '../../runner/fitting.css'

type Tab = 'costumes' | 'pieces' | 'pets'
type Filter = 'all' | 'owned' | 'limited' | CollectionId | SlotId

/** One thing on a shelf, whatever its kind: a costume, an accessory or a pet. */
interface Item {
  id: string
  rarity: string | null
  /** Shown under the name in the bar: the collection, the slot, or "pet". */
  tag: string
  gold: number | null
  usdc: string | null
  limited: boolean
}

/** Where the player left off, so a trip to the wallet and back lands in the same place. */
let remembered: { hero: CharacterId | null; tab: Tab } = { hero: null, tab: 'costumes' }

const TABS: { id: Tab; icon: typeof Shirt }[] = [
  { id: 'costumes', icon: Shirt },
  { id: 'pieces', icon: Sparkles },
  { id: 'pets', icon: PawPrint },
]

export function FittingRoom({
  shop,
  bank,
  busy,
  guest,
  note,
  hero: startHero,
  onBuyGold,
  onBuyUsdc,
  onGift,
  onWear,
  onWearPiece,
  onEquip,
  onClose,
  embedded = false,
  focusItem = null,
  focusCollection = null,
}: {
  shop: ShopState
  bank: number
  busy: string | null
  guest: boolean
  note: EcoNote
  /** The hero on the home podium: where the room starts. */
  hero: CharacterId
  onBuyGold: (item: string) => void
  onBuyUsdc: (item: string, usdc: string) => void
  onGift: (item: string) => void
  onWear: (hero: string, costume: string | null) => void
  onWearPiece: (hero: string, slot: SlotId, item: string | null) => void
  onEquip: (slot: LookSlot, item: LookId | null) => void
  onClose: () => void
  /** Part of the store page rather than a screen of its own: no header, no portal. */
  embedded?: boolean
  /** Open with this item picked (a store tile took the player here). */
  focusItem?: string | null
  focusCollection?: string | null
}) {
  const t = useT()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stageRef = useRef<FittingStage | null>(null)
  const [hero, setHero] = useState<CharacterId>(remembered.hero ?? startHero)
  const [tab, setTabState] = useState<Tab>(focusItem ? (focusItem.startsWith('ac_') ? 'pieces' : focusItem.startsWith('pet_') ? 'pets' : 'costumes') : focusCollection ? 'costumes' : remembered.tab)
  const [filter, setFilter] = useState<Filter>((focusCollection as Filter | null) ?? 'all')
  const [query, setQuery] = useState('')
  // What is being tried on, one thing per shelf.
  const [picked, setPicked] = useState<Record<Tab, string | null>>({
    costumes: focusItem?.startsWith('cs_') ? focusItem : null,
    pieces: focusItem?.startsWith('ac_') ? focusItem : null,
    pets: focusItem?.startsWith('pet_') ? focusItem : null,
  })
  const [view, setView] = useState<FitView>('front')
  const [compare, setCompare] = useState(false)
  const [loading, setLoading] = useState(true)

  const catalog = shop.catalog
  const owned = (id: string) => (shop.inventory[id] ?? 0) > 0
  const featured = catalog.featured
  const wornCostume = shop.costumes?.[hero] ?? null
  const wornSlots = shop.slots?.[hero]
  const wornPet = shop.equipped.pet

  // Every item of every shelf, in the order the shelf shows them.
  const shelves = useMemo<Record<Tab, Item[]>>(() => {
    const costumes: Item[] = Object.entries(catalog.costumes ?? {}).map(([id, c]) => ({
      id,
      rarity: c.rarity,
      tag: t(`costume.col.${c.collection}`),
      gold: c.gold,
      usdc: c.usdc,
      limited: Boolean(c.season),
    }))
    const pieces: Item[] = Object.entries(catalog.accessories ?? {}).map(([id, a]) => ({ id, rarity: a.rarity, tag: t(`fit.slot.${a.slot}`), gold: a.gold, usdc: a.usdc, limited: false }))
    const pets: Item[] = Object.entries(catalog.looks)
      .filter(([, look]) => look.slot === 'pet' && !look.exclusive)
      .map(([id, look]) => ({ id, rarity: null, tag: t('fit.pet'), gold: look.gold, usdc: look.usdc, limited: false }))
      // The animals first, then the coin and the cube.
      .sort((a, b) => Number(ANIMAL_IDS.includes(b.id as never)) - Number(ANIMAL_IDS.includes(a.id as never)))
    return { costumes, pieces, pets }
  }, [catalog.costumes, catalog.accessories, catalog.looks, t])

  const selectedId = picked[tab]
  const selected = selectedId ? shelves[tab].find((item) => item.id === selectedId) ?? null : null

  const setTab = (next: Tab) => {
    remembered = { ...remembered, tab: next }
    setTabState(next)
    setFilter('all')
    setQuery('')
  }

  // The stage lives as long as the room does.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const stage = new FittingStage(canvas, hero, 'medium')
    stage.onReady = () => setLoading(false)
    stageRef.current = stage
    return () => {
      stage.dispose()
      stageRef.current = null
    }
    // One stage per visit; the hero and what they wear reach it through the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    remembered = { ...remembered, hero }
    setLoading(true)
    stageRef.current?.setHero(hero)
    setPicked({ costumes: null, pieces: null, pets: null })
    setCompare(false)
  }, [hero])

  // What the stage shows: the worn outfit with the three picks laid over it, or, while comparing, only what is worn.
  const previewCostume = compare ? wornCostume : picked.costumes ?? wornCostume
  const previewPieces = useMemo(() => {
    const slots: Partial<Record<SlotId, string>> = { ...wornSlots }
    const piece = !compare && picked.pieces ? PIECES[picked.pieces] : null
    if (piece) slots[piece.slot] = picked.pieces as string
    return piecesOf(slots)
  }, [wornSlots, picked.pieces, compare])
  const previewPet = (compare ? wornPet : picked.pets ?? wornPet) as PetId | null
  useEffect(() => {
    stageRef.current?.setCostume(previewCostume)
  }, [previewCostume, loading])
  useEffect(() => {
    stageRef.current?.setPieces(previewPieces)
  }, [previewPieces, loading])
  useEffect(() => {
    stageRef.current?.setPet(previewPet)
  }, [previewPet])
  useEffect(() => {
    stageRef.current?.setView(view)
  }, [view])

  // Escape closes the room.
  useEffect(() => {
    if (embedded) return
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, embedded])

  const wearing = (id: string): boolean => {
    if (tab === 'costumes') return wornCostume === id
    if (tab === 'pieces') return PIECES[id] ? wornSlots?.[PIECES[id].slot] === id : false
    return wornPet === id
  }

  const items = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return shelves[tab].filter((item) => {
      const season = tab === 'costumes' ? catalog.costumes?.[item.id]?.season : null
      // A limited costume is out of the shop between its windows, unless it is already owned.
      if (season && !season.open && !owned(item.id)) return false
      if (filter === 'owned' && !owned(item.id)) return false
      if (filter === 'limited' && !item.limited) return false
      if (COLLECTION_IDS.includes(filter as CollectionId) && catalog.costumes?.[item.id]?.collection !== filter) return false
      if (SLOT_IDS.includes(filter as SlotId) && catalog.accessories?.[item.id]?.slot !== filter) return false
      if (needle && !t(`shop.item.${item.id}`).toLowerCase().includes(needle)) return false
      return true
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shelves, tab, filter, query, shop.inventory, t])

  const filters: Filter[] = tab === 'costumes' ? ['all', 'owned', 'limited', ...COLLECTION_IDS] : tab === 'pieces' ? ['all', 'owned', ...SLOT_IDS] : ['all', 'owned']

  const step = (direction: 1 | -1) => setHero(CHARACTER_IDS[(CHARACTER_IDS.indexOf(hero) + direction + CHARACTER_IDS.length) % CHARACTER_IDS.length])

  const heroName = CHARACTERS[hero].name
  const priceOf = (item: Item): number | null => (featured?.id === item.id && item.gold !== null ? featured.gold : item.gold)
  const hoursLeft = featured ? Math.max(1, Math.ceil((featured.ends - Date.now()) / 3_600_000)) : 0
  const cost = selected ? priceOf(selected) : null
  const short = selected && cost !== null && !owned(selected.id) && bank < cost ? cost - bank : 0

  /** The button that puts the selected item on (or takes it off) for good. */
  const wearButton = (item: Item) => {
    const on = wearing(item.id)
    const label = on ? t('costume.takeOff') : tab === 'pets' ? t('fit.usePet') : tab === 'pieces' ? t('fit.wearPiece', { hero: heroName }) : t('costume.wear', { hero: heroName })
    const act = () => {
      if (tab === 'costumes') onWear(hero, on ? null : item.id)
      else if (tab === 'pieces') onWearPiece(hero, PIECES[item.id].slot, on ? null : item.id)
      else onEquip('pet', on ? null : (item.id as LookId))
    }
    return (
      <button type="button" className="ar-fit-btn is-main" disabled={busy !== null} onClick={act}>
        {label}
      </button>
    )
  }

  const room = (
    <div className={`ar-fit ${embedded ? 'is-embedded' : ''}`} role={embedded ? undefined : 'dialog'} aria-label={t('fit.title')}>
      {!embedded && (
        <header className="ar-fit-top">
          <button type="button" className="ar-fit-back" onClick={onClose} aria-label={t('board.close')}>
            <ArrowLeft size={22} strokeWidth={3} />
          </button>
          <h2>{t('fit.title')}</h2>
          <BankChip bank={bank} />
        </header>
      )}

      <div className="ar-fit-body">
        <section className="ar-fit-stage" aria-label={t('fit.preview')}>
          <canvas ref={canvasRef} />
          {loading && <div className="ar-fit-loading">{t('fit.loading')}</div>}
          <div className="ar-fit-hero">
            <button type="button" onClick={() => step(-1)} aria-label={t('home.prev')}>
              <ChevronLeft size={26} strokeWidth={3} />
            </button>
            <strong>{heroName}</strong>
            <button type="button" onClick={() => step(1)} aria-label={t('home.next')}>
              <ChevronRight size={26} strokeWidth={3} />
            </button>
          </div>
          <div className="ar-fit-views" role="group" aria-label={t('fit.view')}>
            {(['front', 'back', 'head'] as FitView[]).map((id) => (
              <button key={id} type="button" className={view === id ? 'is-on' : ''} aria-pressed={view === id} onClick={() => setView(id)}>
                {t(`fit.${id}`)}
              </button>
            ))}
            <button type="button" className={compare ? 'is-on' : ''} aria-pressed={compare} onClick={() => setCompare((v) => !v)} disabled={!picked.costumes && !picked.pieces && !picked.pets}>
              <Eye size={15} aria-hidden="true" /> {t('fit.compare')}
            </button>
          </div>
        </section>

        <section className="ar-fit-shelf">
          <div className="ar-fit-tabs" role="tablist">
            {TABS.map(({ id, icon: Icon }) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'is-on' : ''} onClick={() => setTab(id)}>
                <Icon size={17} aria-hidden="true" /> {t(`fit.tab.${id}`)}
              </button>
            ))}
          </div>
          <div className="ar-fit-tools">
            <label className="ar-fit-search">
              <Search size={16} aria-hidden="true" />
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('fit.search')} aria-label={t('fit.search')} />
              {query && (
                <button type="button" onClick={() => setQuery('')} aria-label={t('board.close')}>
                  <X size={14} />
                </button>
              )}
            </label>
            <div className="ar-fit-chips" role="tablist">
              {filters.map((id) => (
                <button key={id} type="button" role="tab" aria-selected={filter === id} className={filter === id ? 'is-on' : ''} onClick={() => setFilter(id)}>
                  {t(id === 'all' || id === 'owned' || id === 'limited' ? `fit.${id}` : COLLECTION_IDS.includes(id as CollectionId) ? `costume.col.${id}` : `fit.slot.${id}`)}
                </button>
              ))}
            </div>
          </div>

          {tab === 'costumes' && featured && catalog.costumes?.[featured.id] && !owned(featured.id) && (
            <p className="ar-fit-deal">
              <strong>{t('costume.featured')}</strong>: {t(`shop.item.${featured.id}`)} · {t('costume.featuredOff', { h: hoursLeft })}
            </p>
          )}

          <div className="ar-fit-grid">
            {items.length === 0 && <p className="ar-fit-empty">{t('fit.none')}</p>}
            {items.map((item) => (
              <ItemCard
                key={`${tab}:${item.id}:${hero}`}
                item={item}
                hero={hero}
                owned={owned(item.id)}
                wearing={wearing(item.id)}
                selected={selectedId === item.id}
                price={priceOf(item)}
                deal={tab === 'costumes' && featured?.id === item.id && !owned(item.id)}
                onPick={() => {
                  setPicked((prev) => ({ ...prev, [tab]: item.id }))
                  setCompare(false)
                }}
              />
            ))}
          </div>
        </section>
      </div>

      <footer className="ar-fit-bar">
        {note && <div className={`ar-fit-note ${note.tone === 'bad' ? 'is-bad' : ''}`}>{note.text}</div>}
        {!selected ? (
          <p className="ar-fit-hint">
            <Shirt size={18} aria-hidden="true" /> {tab === 'costumes' && wornCostume ? t('fit.wearingNow', { name: t(`shop.item.${wornCostume}`) }) : t(`fit.hint.${tab}`)}
            {tab === 'costumes' && wornCostume && (
              <button type="button" className="ar-fit-btn" onClick={() => onWear(hero, null)} disabled={busy !== null}>
                {t('costume.takeOff')}
              </button>
            )}
          </p>
        ) : (
          <div className="ar-fit-act">
            <div className="ar-fit-name">
              <strong>{t(`shop.item.${selected.id}`)}</strong>
              <span className={`ar-rarity is-${selected.rarity ?? 'rare'}`}>{selected.rarity ? `${t(`costume.rarity.${selected.rarity}`)} · ${selected.tag}` : selected.tag}</span>
              {tab === 'costumes' && catalog.costumes?.[selected.id]?.season?.open && (
                <span className="ar-limited">{t('costume.limited', { date: new Date(catalog.costumes[selected.id].season?.to ?? 0).toLocaleDateString() })}</span>
              )}
            </div>
            <div className="ar-fit-buttons">
              {owned(selected.id) ? (
                wearButton(selected)
              ) : (
                <>
                  {cost !== null && (
                    <button type="button" className="ar-fit-btn is-main" disabled={busy !== null || bank < cost} onClick={() => onBuyGold(selected.id)}>
                      <GoldCoin size={20} />
                      {featured?.id === selected.id && selected.gold !== null && <s>{formatNumber(selected.gold)}</s>} {formatNumber(cost)}
                    </button>
                  )}
                  {selected.usdc !== null && (
                    <button
                      type="button"
                      className="ar-fit-btn is-usdc"
                      disabled={busy !== null || guest}
                      title={guest ? t('shop.needSignIn') : undefined}
                      onClick={() => onBuyUsdc(selected.id, selected.usdc as string)}
                    >
                      {t('shop.usdcPrice', { n: selected.usdc })}
                    </button>
                  )}
                </>
              )}
              <button type="button" className="ar-fit-btn is-icon" onClick={() => onGift(selected.id)} aria-label={t('gift.give')} title={t('gift.give')}>
                <Gift size={20} />
              </button>
            </div>
          </div>
        )}
        {short > 0 && <p className="ar-fit-short">{t('menu.needMore', { n: formatNumber(short) })}</p>}
      </footer>
    </div>
  )
  return embedded ? room : createPortal(room, document.body)
}

/** One item: its picture, its name and what it takes to have it. */
function ItemCard({
  item,
  hero,
  owned,
  wearing,
  selected,
  price,
  deal,
  onPick,
}: {
  item: Item
  hero: CharacterId
  owned: boolean
  wearing: boolean
  selected: boolean
  price: number | null
  deal: boolean
  onPick: () => void
}) {
  const t = useT()
  const ref = useRef<HTMLButtonElement>(null)
  // A pet looks the same on every hero; a costume or a piece is drawn on this one.
  const shotHero: CharacterId = item.id.startsWith('pet_') ? 'kai' : hero
  // Sam's picture ships with the game; another hero's is drawn on this device, so it starts empty.
  const [src, setSrc] = useState<string | null>(() => thumbnails.peek(shotHero, item.id) ?? (shotHero === 'kai' ? bakedThumb(item.id) : null))
  const [bakedFailed, setBakedFailed] = useState(false)

  // The hero's own picture, drawn once the card is on screen.
  useEffect(() => {
    const cached = thumbnails.peek(shotHero, item.id)
    if (cached) {
      setSrc(cached)
      return
    }
    if (shotHero === 'kai' && !bakedFailed) {
      setSrc(bakedThumb(item.id))
      return
    }
    setSrc(null)
    const node = ref.current
    if (!node) return
    let alive = true
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return
        observer.disconnect()
        void thumbnails.request(shotHero, item.id, () => alive).then((url) => alive && url && setSrc(url))
      },
      { rootMargin: '240px' }
    )
    observer.observe(node)
    return () => {
      alive = false
      observer.disconnect()
    }
  }, [shotHero, item.id, bakedFailed])

  return (
    <button
      ref={ref}
      type="button"
      data-item={item.id}
      className={`ar-fit-card is-${item.rarity ?? 'pet'}${selected ? ' is-selected' : ''}${wearing ? ' is-worn' : ''}`}
      onClick={onPick}
      aria-pressed={selected}
    >
      <span className={`ar-fit-pic${src ? '' : ' is-empty'}`}>
        <img src={src ?? undefined} alt="" loading="lazy" draggable={false} onError={() => setBakedFailed(true)} />
        {wearing && <span className="ar-fit-tag is-worn">{t('fit.worn')}</span>}
        {!wearing && owned && <span className="ar-fit-tag is-own">{t('fit.own')}</span>}
        {deal && <span className="ar-fit-tag is-deal">-30%</span>}
        {item.limited && !owned && <Lock size={13} className="ar-fit-lim" aria-label={t('fit.limited')} />}
      </span>
      <span className="ar-fit-label">{t(`shop.item.${item.id}`)}</span>
      <span className="ar-fit-cost">
        {owned ? (
          <span className="ar-fit-have">{t('fit.own')}</span>
        ) : price !== null ? (
          <>
            <GoldCoin size={14} /> {formatNumber(price)}
          </>
        ) : (
          <span className="ar-fit-usdc">{t('shop.usdcPrice', { n: item.usdc ?? '' })}</span>
        )}
      </span>
    </button>
  )
}
