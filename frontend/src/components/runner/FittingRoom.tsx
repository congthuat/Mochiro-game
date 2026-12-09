// The fitting room: the whole Wardrobe on one screen. A big hero on a podium (drag to turn, front, back
// or head close-up), and under it a grid of pictures of every costume on that hero. Touching a costume
// puts it on at once; buying, wearing, taking off and gifting are in the bar at the bottom, so nobody
// has to leave the screen to try the next one.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ChevronLeft, ChevronRight, Eye, Gift, Lock, Search, Shirt, X } from 'lucide-react'
import { GoldCoin } from './GoldCoin'
import { BankChip, type EcoNote } from './RushEconomy'
import { formatNumber, useT } from '../../lib/i18n'
import { CHARACTERS, CHARACTER_IDS, type CharacterId } from '../../runner/config'
import { COLLECTION_IDS, type CollectionId } from '../../runner/costumes'
import { FittingStage } from '../../runner/fitting-stage'
import type { FitView } from '../../runner/fitting-scene'
import { bakedThumb, thumbnails } from '../../runner/thumbnails'
import type { CostumeEntry, ShopState } from '../../lib/shopApi'
import '../../runner/fitting.css'

type Filter = 'all' | 'owned' | 'limited' | CollectionId

/** Where the player left off, so a trip to the wallet and back lands in the same place. */
let remembered: { hero: CharacterId | null; filter: Filter } = { hero: null, filter: 'all' }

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
  onHero,
  onClose,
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
  /** The player stepped to another hero in the room. */
  onHero?: (hero: CharacterId) => void
  onClose: () => void
}) {
  const t = useT()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stageRef = useRef<FittingStage | null>(null)
  const [hero, setHero] = useState<CharacterId>(remembered.hero ?? startHero)
  const [filter, setFilter] = useState<Filter>(remembered.filter)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string | null>(null)
  const [view, setView] = useState<FitView>('front')
  const [compare, setCompare] = useState(false)
  const [loading, setLoading] = useState(true)

  const costumes = useMemo(() => shop.catalog.costumes ?? {}, [shop.catalog.costumes])
  const worn = shop.costumes ?? {}
  const owned = useCallback((id: string) => (shop.inventory[id] ?? 0) > 0, [shop.inventory])
  const featured = shop.catalog.featured
  const wornNow = worn[hero] ?? null
  const preview = compare ? wornNow : selected ?? wornNow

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
    // One stage per visit; the hero and the costume reach it through the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    remembered = { ...remembered, hero }
    setLoading(true)
    stageRef.current?.setHero(hero)
    setSelected(null)
    setCompare(false)
  }, [hero])
  useEffect(() => {
    remembered = { ...remembered, filter }
  }, [filter])
  useEffect(() => {
    stageRef.current?.setCostume(preview)
  }, [preview, loading])
  useEffect(() => {
    stageRef.current?.setView(view)
  }, [view])

  // Escape closes the room.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const ids = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return Object.keys(costumes).filter((id) => {
      const entry = costumes[id]
      // A limited costume is out of the shop between its windows, unless it is already owned.
      if (entry.season && !entry.season.open && !owned(id)) return false
      if (filter === 'owned' && !owned(id)) return false
      if (filter === 'limited' && !entry.season) return false
      if (COLLECTION_IDS.includes(filter as CollectionId) && entry.collection !== filter) return false
      if (needle && !t(`shop.item.${id}`).toLowerCase().includes(needle)) return false
      return true
    })
  }, [costumes, filter, query, owned, t])

  const step = (direction: 1 | -1) => {
    const next = CHARACTER_IDS[(CHARACTER_IDS.indexOf(hero) + direction + CHARACTER_IDS.length) % CHARACTER_IDS.length]
    setHero(next)
    onHero?.(next)
  }

  const entry: CostumeEntry | null = selected ? costumes[selected] ?? null : null
  const heroName = CHARACTERS[hero].name
  const price = (id: string, e: CostumeEntry): number | null => (featured?.id === id && e.gold !== null ? featured.gold : e.gold)
  const hoursLeft = featured ? Math.max(1, Math.ceil((featured.ends - Date.now()) / 3_600_000)) : 0

  return createPortal(
    <div className="ar-fit" role="dialog" aria-label={t('fit.title')}>
      <header className="ar-fit-top">
        <button type="button" className="ar-fit-back" onClick={onClose} aria-label={t('board.close')}>
          <ArrowLeft size={22} strokeWidth={3} />
        </button>
        <h2>{t('fit.title')}</h2>
        <BankChip bank={bank} />
      </header>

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
            <button type="button" className={compare ? 'is-on' : ''} aria-pressed={compare} onClick={() => setCompare((v) => !v)} disabled={!selected}>
              <Eye size={15} aria-hidden="true" /> {t('fit.compare')}
            </button>
          </div>
        </section>

        <section className="ar-fit-shelf">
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
              {(['all', 'owned', 'limited', ...COLLECTION_IDS] as Filter[]).map((id) => (
                <button key={id} type="button" role="tab" aria-selected={filter === id} className={filter === id ? 'is-on' : ''} onClick={() => setFilter(id)}>
                  {t(id === 'all' || id === 'owned' || id === 'limited' ? `fit.${id}` : `costume.col.${id}`)}
                </button>
              ))}
            </div>
          </div>

          {featured && costumes[featured.id] && !owned(featured.id) && (
            <p className="ar-fit-deal">
              <strong>{t('costume.featured')}</strong>: {t(`shop.item.${featured.id}`)} · {t('costume.featuredOff', { h: hoursLeft })}
            </p>
          )}

          <div className="ar-fit-grid">
            {ids.length === 0 && <p className="ar-fit-empty">{t('fit.none')}</p>}
            {ids.map((id) => (
              <CostumeCard
                key={id}
                id={id}
                entry={costumes[id]}
                hero={hero}
                owned={owned(id)}
                wearing={wornNow === id}
                selected={selected === id}
                price={price(id, costumes[id])}
                deal={featured?.id === id && !owned(id)}
                onPick={() => {
                  setSelected(id)
                  setCompare(false)
                }}
              />
            ))}
          </div>
        </section>
      </div>

      <footer className="ar-fit-bar">
        {note && <div className={`ar-fit-note ${note.tone === 'bad' ? 'is-bad' : ''}`}>{note.text}</div>}
        {!entry || !selected ? (
          <p className="ar-fit-hint">
            <Shirt size={18} aria-hidden="true" /> {wornNow ? t('fit.wearingNow', { name: t(`shop.item.${wornNow}`) }) : t('fit.tapHint')}
            {wornNow && (
              <button type="button" className="ar-fit-btn" onClick={() => onWear(hero, null)} disabled={busy !== null}>
                {t('costume.takeOff')}
              </button>
            )}
          </p>
        ) : (
          <div className="ar-fit-act">
            <div className="ar-fit-name">
              <strong>{t(`shop.item.${selected}`)}</strong>
              <span className={`ar-rarity is-${entry.rarity}`}>
                {t(`costume.rarity.${entry.rarity}`)} · {t(`costume.col.${entry.collection}`)}
              </span>
              {entry.season?.open && <span className="ar-limited">{t('costume.limited', { date: new Date(entry.season.to).toLocaleDateString() })}</span>}
            </div>
            <div className="ar-fit-buttons">
              {owned(selected) ? (
                <button type="button" className="ar-fit-btn is-main" disabled={busy !== null} onClick={() => onWear(hero, wornNow === selected ? null : selected)}>
                  {wornNow === selected ? t('costume.takeOff') : t('costume.wear', { hero: heroName })}
                </button>
              ) : (
                <>
                  {price(selected, entry) !== null && (
                    <button
                      type="button"
                      className="ar-fit-btn is-main"
                      disabled={busy !== null || bank < (price(selected, entry) as number)}
                      onClick={() => onBuyGold(selected)}
                    >
                      <GoldCoin size={20} />
                      {featured?.id === selected && entry.gold !== null && <s>{formatNumber(entry.gold)}</s>} {formatNumber(price(selected, entry) as number)}
                    </button>
                  )}
                  {entry.usdc !== null && (
                    <button type="button" className="ar-fit-btn is-usdc" disabled={busy !== null || guest} title={guest ? t('shop.needSignIn') : undefined} onClick={() => onBuyUsdc(selected, entry.usdc as string)}>
                      {t('shop.usdcPrice', { n: entry.usdc })}
                    </button>
                  )}
                </>
              )}
              <button type="button" className="ar-fit-btn is-icon" onClick={() => onGift(selected)} aria-label={t('gift.give')} title={t('gift.give')}>
                <Gift size={20} />
              </button>
            </div>
          </div>
        )}
        {entry && selected && !owned(selected) && price(selected, entry) !== null && bank < (price(selected, entry) as number) && (
          <p className="ar-fit-short">{t('menu.needMore', { n: formatNumber((price(selected, entry) as number) - bank) })}</p>
        )}
      </footer>
    </div>,
    document.body
  )
}

/** One costume: its picture on the hero, its name and what it takes to have it. */
function CostumeCard({
  id,
  entry,
  hero,
  owned,
  wearing,
  selected,
  price,
  deal,
  onPick,
}: {
  id: string
  entry: CostumeEntry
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
  // Sam's picture ships with the game; another hero's is drawn on this device, so it starts empty.
  const [src, setSrc] = useState<string | null>(() => thumbnails.peek(hero, id) ?? (hero === 'kai' ? bakedThumb(id) : null))
  const [bakedFailed, setBakedFailed] = useState(false)

  // The hero's own picture, drawn once the card is on screen.
  useEffect(() => {
    const cached = thumbnails.peek(hero, id)
    if (cached) {
      setSrc(cached)
      return
    }
    if (hero === 'kai' && !bakedFailed) {
      setSrc(bakedThumb(id))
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
        void thumbnails.request(hero, id, () => alive).then((url) => alive && url && setSrc(url))
      },
      { rootMargin: '240px' }
    )
    observer.observe(node)
    return () => {
      alive = false
      observer.disconnect()
    }
  }, [hero, id, bakedFailed])

  const limited = entry.season !== null && entry.season !== undefined
  return (
    <button ref={ref} type="button" className={`ar-fit-card is-${entry.rarity}${selected ? ' is-selected' : ''}${wearing ? ' is-worn' : ''}`} onClick={onPick} aria-pressed={selected}>
      <span className={`ar-fit-pic${src ? '' : ' is-empty'}`}>
        <img src={src ?? undefined} alt="" loading="lazy" draggable={false} onError={() => setBakedFailed(true)} />
        {wearing && <span className="ar-fit-tag is-worn">{t('fit.worn')}</span>}
        {!wearing && owned && <span className="ar-fit-tag is-own">{t('fit.own')}</span>}
        {deal && <span className="ar-fit-tag is-deal">-30%</span>}
        {limited && !owned && <Lock size={13} className="ar-fit-lim" aria-label={t('fit.limited')} />}
      </span>
      <span className="ar-fit-label">{t(`shop.item.${id}`)}</span>
      <span className="ar-fit-cost">
        {owned ? (
          <span className="ar-fit-have">{t('fit.own')}</span>
        ) : price !== null ? (
          <>
            <GoldCoin size={14} /> {formatNumber(price)}
          </>
        ) : (
          <span className="ar-fit-usdc">{t('shop.usdcPrice', { n: entry.usdc ?? '' })}</span>
        )}
      </span>
    </button>
  )
}
