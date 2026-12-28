// The on-screen controls: two arrows on the left thumb, Drift and Nitro on the right. The car
// accelerates by itself, so a thumb is only ever steering or drifting.
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Flame, Gift, OctagonPause, RotateCcw, Wind } from 'lucide-react'
import type { Controls } from '../engine/input'
import { useT } from '../../../lib/i18n'

type Key = 'left' | 'right' | 'drift' | 'nitro' | 'item' | 'reset' | 'brake'

function Button({ id, controls, className, children, label }: { id: Key; controls: Controls; className: string; children: ReactNode; label: string }) {
  const held = useRef(new Set<number>())
  const [pressed, setPressed] = useState(false)
  const sync = () => {
    const on = held.current.size > 0
    controls.touch[id] = on
    setPressed(on)
  }
  const down = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault()
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      /* the pointer is already gone; the up/cancel below still settles it */
    }
    held.current.add(event.pointerId)
    if (id === 'item' || id === 'reset') controls.pressDiscrete(id)
    sync()
  }
  const up = (event: ReactPointerEvent<HTMLButtonElement>) => {
    held.current.delete(event.pointerId)
    sync()
  }
  // Unmounting mid-hold (pause, finish, menu) must let go: no pointerup is
  // coming for a button that no longer exists.
  useEffect(
    () => () => {
      held.current.clear()
      controls.touch[id] = false
    },
    [controls, id],
  )
  return (
    <button
      type="button"
      className={className}
      data-pressed={pressed ? '1' : '0'}
      aria-label={label}
      aria-pressed={pressed}
      onPointerDown={down}
      onPointerUp={up}
      onPointerCancel={up}
      onLostPointerCapture={up}
      onContextMenu={(e) => e.preventDefault()}
    >
      {children}
    </button>
  )
}

export function TouchPad({ controls, withItem, itemReady }: { controls: Controls; withItem?: boolean; itemReady?: boolean }) {
  const t = useT()
  // The whole pad leaving the screen releases everything, belt and braces
  // alongside each button's own cleanup.
  useEffect(() => () => controls.resetTouch(), [controls])
  return (
    <div className="ar-sp-pad" role="group" aria-label={t('speed.controls')}>
      <div className="ar-sp-pad-left">
        <Button id="left" controls={controls} className="ar-sp-key is-steer is-left" label={t('speed.left')}>
          <ChevronLeft size={52} strokeWidth={3.2} />
        </Button>
        <Button id="right" controls={controls} className="ar-sp-key is-steer is-right" label={t('speed.right')}>
          <ChevronRight size={52} strokeWidth={3.2} />
        </Button>
        <Button id="reset" controls={controls} className="ar-sp-key is-reset" label={t('speed.reset')}>
          <RotateCcw size={26} strokeWidth={2.8} />
        </Button>
      </div>
      <div className="ar-sp-pad-right">
        {withItem && (
          <Button id="item" controls={controls} className={`ar-sp-key is-item${itemReady ? ' is-ready' : ''}`} label={t('speed.item')}>
            <Gift size={30} strokeWidth={2.6} />
            <span>{t('speed.item')}</span>
          </Button>
        )}
        <Button id="brake" controls={controls} className="ar-sp-key is-brake" label={t('speed.brake')}>
          <OctagonPause size={30} strokeWidth={2.6} />
          <span>{t('speed.brake')}</span>
        </Button>
        <Button id="nitro" controls={controls} className="ar-sp-key is-nitro" label={t('speed.nitro')}>
          <Flame size={34} strokeWidth={2.6} />
          <span>{t('speed.nitro')}</span>
        </Button>
        <Button id="drift" controls={controls} className="ar-sp-key is-drift" label={t('speed.drift')}>
          <Wind size={40} strokeWidth={2.6} />
          <span>{t('speed.drift')}</span>
        </Button>
      </div>
    </div>
  )
}
