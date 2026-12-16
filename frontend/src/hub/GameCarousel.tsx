// The games, as big cards of their own key art: the centred one is the one the Play button starts. On a phone the cards slide and
// snap; on a wide screen they sit side by side and a click picks one. A card you have not picked yet is picked by a tap; the picked
// card opens its sheet (modes, what it is).
import { sfx } from './sfx'
import { useEffect, useRef } from 'react'
import type { GameDef } from './games'
import type { GameId } from './router'
import { GameCard } from './GameCard'

export function GameCarousel({ games, selected, onSelect, onOpen, stat }: { games: GameDef[]; selected: GameId; onSelect: (id: GameId) => void; onOpen: (game: GameDef) => void; stat: (game: GameDef) => string | null }) {
  const rail = useRef<HTMLDivElement>(null)
  const raf = useRef(0)
  const programmatic = useRef(false)

  // Start with the selected card in the middle.
  useEffect(() => {
    const el = rail.current?.children[games.findIndex((g) => g.id === selected)] as HTMLElement | undefined
    if (!el || !rail.current) return
    programmatic.current = true
    rail.current.scrollTo({ left: el.offsetLeft - (rail.current.clientWidth - el.clientWidth) / 2, behavior: 'auto' })
    window.setTimeout(() => (programmatic.current = false), 120)
    // Only on arrival: a later change of selection comes from the scroll itself or from a tap (handled below).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const onScroll = (): void => {
    if (programmatic.current) return
    cancelAnimationFrame(raf.current)
    raf.current = requestAnimationFrame(() => {
      const el = rail.current
      if (!el || el.scrollWidth <= el.clientWidth + 4) return
      const mid = el.scrollLeft + el.clientWidth / 2
      let best = 0
      let gap = Infinity
      Array.from(el.children).forEach((child, i) => {
        const c = child as HTMLElement
        const d = Math.abs(c.offsetLeft + c.clientWidth / 2 - mid)
        if (d < gap) {
          gap = d
          best = i
        }
      })
      if (games[best] && games[best].id !== selected) onSelect(games[best].id)
    })
  }

  const tap = (game: GameDef): void => {
    const wide = rail.current ? rail.current.scrollWidth <= rail.current.clientWidth + 4 : true
    sfx.select()
    if (wide || game.id === selected) {
      onSelect(game.id)
      onOpen(game)
      return
    }
    onSelect(game.id)
    const el = rail.current?.children[games.findIndex((g) => g.id === game.id)] as HTMLElement | undefined
    if (el && rail.current) rail.current.scrollTo({ left: el.offsetLeft - (rail.current.clientWidth - el.clientWidth) / 2, behavior: 'smooth' })
  }

  return (
    <>
      <div className="hb-rail" ref={rail} onScroll={onScroll}>
        {games.map((game) => (
          <GameCard key={game.id} game={game} stat={stat(game)} selected={game.id === selected} onOpen={tap} />
        ))}
      </div>
      <div className="hb-dots" aria-hidden="true">
        {games.map((game) => (
          <span key={game.id} className={game.id === selected ? 'is-on' : ''} />
        ))}
      </div>
    </>
  )
}
