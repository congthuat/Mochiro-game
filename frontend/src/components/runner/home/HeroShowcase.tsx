import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react'
import { CHARACTERS, CHARACTER_IDS, heroColorCss, type CharacterId } from '../../../runner/config'
import { CharacterStage } from '../../../runner/stage'
import { useT } from '../../../lib/i18n'
import { PerkGlyph } from './perkIcon'
import type { SlotId } from '../../../runner/accessory-pieces'

/**
 * The hero in the middle of the home screen: one big 3D character on a podium, the next
 * and previous waiting off to the sides. Swipe, the arrows, the arrow keys or the dots change
 * the pick; tapping the hero makes them hop.
 */
export function HeroShowcase({
  character,
  onChange,
  quality,
  level = null,
  costumes,
  slots,
}: {
  character: CharacterId
  onChange: (id: CharacterId) => void
  quality: 'low' | 'medium' | 'high'
  /** The hero's mastery level, shown next to the name. */
  level?: number | null
  /** The costume each hero wears (hero id to costume id), with a try-on laid over the pick. */
  costumes?: Record<string, string>
  /** The accessory in each slot of each hero: { hero: { head, back, face } }. */
  slots?: Record<string, Partial<Record<SlotId, string>>>
}) {
  const t = useT()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stageInstance = useRef<CharacterStage | null>(null)
  const [ready, setReady] = useState(false)
  const swipe = useRef<{ x: number; y: number } | null>(null)
  const index = CHARACTER_IDS.indexOf(character)
  const spec = CHARACTERS[character]
  const accent = heroColorCss(character)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const stage = new CharacterStage({ canvas, quality, showcase: true, onReady: () => setReady(true), onSelect: onChange }, character)
    stageInstance.current = stage
    return () => {
      stage.dispose()
      stageInstance.current = null
    }
    // One stage per visit: it owns its render loop and follows the pick through `select`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quality])

  useEffect(() => {
    stageInstance.current?.select(character, false)
  }, [character])

  // Costumes are applied again whenever the stage is rebuilt (the quality changes) or they change.
  useEffect(() => {
    stageInstance.current?.setCostumes(costumes ?? {}, slots ?? {})
  }, [costumes, slots, quality])

  const step = useCallback(
    (direction: 1 | -1) => {
      const count = CHARACTER_IDS.length
      onChange(CHARACTER_IDS[(index + direction + count) % count])
    },
    [index, onChange]
  )

  // Arrow keys, unless the player is typing somewhere.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
      if (event.key === 'ArrowLeft') step(-1)
      else if (event.key === 'ArrowRight') step(1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [step])

  return (
    <>
      <div
        className="ar-home-stage"
        onPointerDown={(event) => {
          swipe.current = { x: event.clientX, y: event.clientY }
        }}
        onPointerUp={(event) => {
          const start = swipe.current
          swipe.current = null
          if (!start) return
          const dx = event.clientX - start.x
          const dy = event.clientY - start.y
          if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.2) step(dx < 0 ? 1 : -1)
          // A tap on a neighbour brings it to the middle.
          else if (Math.abs(dx) < 10 && Math.abs(dy) < 10) {
            const id = stageInstance.current?.pickAt(event.clientX, event.clientY)
            if (id && id !== character) onChange(id)
          }
        }}
        onPointerCancel={() => {
          swipe.current = null
        }}
      >
        <canvas ref={canvasRef} aria-label={spec.name} />
        {!ready && (
          <div className="ar-home-loading">
            <Loader2 size={18} className="ar-spin" /> {t('menu.chooseRunner')}
          </div>
        )}
      </div>

      <div className="ar-home-info" style={{ ['--ar-accent' as string]: accent }}>
        <div className="ar-home-namerow">
          <button type="button" className="ar-home-arrow ar-home-candy" onClick={() => step(-1)} aria-label={t('home.prev')}>
            <ChevronLeft size={28} strokeWidth={3} />
          </button>
          <div className="ar-home-namecard" key={character} aria-live="polite">
            <h2 className="ar-home-name">
              {spec.name}
              {level ? <span className="ar-home-lvl">{t('prog.level', { n: level })}</span> : null}
            </h2>
            <p className="ar-home-perk">
              <PerkGlyph id={spec.perk.id} />
              <span>{t(`perk.${spec.perk.id}`)}</span>
            </p>
          </div>
          <button type="button" className="ar-home-arrow ar-home-candy" onClick={() => step(1)} aria-label={t('home.next')}>
            <ChevronRight size={28} strokeWidth={3} />
          </button>
        </div>
        <div className="ar-home-dots" role="tablist" aria-label={t('home.heroes')}>
          {CHARACTER_IDS.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={id === character}
              aria-label={CHARACTERS[id].name}
              title={CHARACTERS[id].name}
              className={`ar-home-dot${id === character ? ' is-active' : ''}`}
              style={{ ['--ar-accent' as string]: heroColorCss(id) }}
              onClick={() => onChange(id)}
            />
          ))}
        </div>
      </div>
    </>
  )
}
