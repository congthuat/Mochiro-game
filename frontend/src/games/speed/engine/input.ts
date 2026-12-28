// One place that turns keyboard, touch and gamepad into what the car reads each step.
import type { CarInput } from './car'

const GAME_KEYS = ['arrowleft', 'arrowright', 'arrowup', 'arrowdown', ' ', 'a', 'd', 's', 'w', 'shift', 'x', 'z', 'e', 'c', 'r']

/** True while the player is typing (the room-code box, a name field…): game keys must not eat their letters. */
const typing = (event: KeyboardEvent): boolean => {
  const target = event.target as HTMLElement | null
  if (!target) return false
  return target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable
}

export class Controls {
  /** Called when the player presses Esc or P (the game decides what pausing means). */
  onPause: (() => void) | null = null
  /** Called when the player presses C (or the gamepad's view / d-pad-up button): next camera. */
  onCamera: (() => void) | null = null
  private cameraPadWas = false
  private keys = new Set<string>()
  /** Discrete presses (item, reset) are buffered briefly so a tap shorter than one
      simulation step still fires exactly once instead of vanishing between steps. */
  private buffered = { item: 0, reset: 0 }
  /** Touch state: set by the on-screen buttons. */
  touch = { left: false, right: false, drift: false, nitro: false, brake: false, item: false, reset: false, tilt: 0 }

  /** Every on-screen button let go at once (pause, finish, menu, unmount, blur):
      a thumb that never sent its pointerup must not steer the next race. */
  resetTouch(): void {
    this.touch.left = false
    this.touch.right = false
    this.touch.drift = false
    this.touch.nitro = false
    this.touch.brake = false
    this.touch.item = false
    this.touch.reset = false
    this.touch.tilt = 0
  }

  /** A touch tap on a discrete button (item/reset) gets the keyboard's buffer:
      a tap shorter than one simulation step still fires exactly once. */
  pressDiscrete(id: 'item' | 'reset'): void {
    this.buffered[id] = performance.now() + 160
  }

  /** Keys, buffered taps and touch all released. */
  resetAll(): void {
    this.keys.clear()
    this.buffered.item = 0
    this.buffered.reset = 0
    this.resetTouch()
  }

  private readonly onKeyDown = (event: KeyboardEvent) => {
    const k = event.key.toLowerCase()
    if (typing(event)) {
      // Escape leaves the field; every other key belongs to the text.
      if (k === 'escape') (event.target as HTMLElement).blur()
      return
    }
    // Browser/OS shortcuts (Ctrl/Cmd/Alt combos) are never the game's to swallow,
    // and a modified press must not latch a driving key either.
    if (event.ctrlKey || event.metaKey || event.altKey) {
      // The modifier itself landing mid-hold ends the hold: the shortcut that
      // follows must not leave a driving key latched behind it.
      if (k === 'control' || k === 'meta' || k === 'alt') this.keys.clear()
      return
    }
    if (!event.repeat && (k === 'escape' || k === 'p')) {
      event.preventDefault()
      this.onPause?.()
      return
    }
    if (!event.repeat && k === 'c') {
      event.preventDefault()
      this.onCamera?.()
      return
    }
    if (GAME_KEYS.includes(k)) event.preventDefault()
    if (!event.repeat && k === 'e') this.buffered.item = performance.now() + 160
    if (!event.repeat && k === 'r') this.buffered.reset = performance.now() + 160
    this.keys.add(k)
  }
  private readonly onKeyUp = (event: KeyboardEvent) => {
    // A release always releases — even inside a text field or with a modifier
    // held. (Press W, click the room-code box, let go: the car must not keep
    // nitroing on a key nobody is holding any more.)
    this.keys.delete(event.key.toLowerCase())
  }
  private readonly blur = () => this.resetAll()
  private readonly visibility = () => {
    if (document.hidden) this.resetAll()
  }
  /** Focus landing in a text field mid-hold: the held keys belong to the field now. */
  private readonly focusIn = (event: FocusEvent) => {
    const target = event.target as HTMLElement | null
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
      this.keys.clear()
      this.buffered.item = 0
      this.buffered.reset = 0
    }
  }

  constructor() {
    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
    window.addEventListener('blur', this.blur)
    window.addEventListener('focusin', this.focusIn)
    document.addEventListener('visibilitychange', this.visibility)
  }

  dispose(): void {
    this.onPause = null
    this.onCamera = null
    this.resetAll()
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('keyup', this.onKeyUp)
    window.removeEventListener('blur', this.blur)
    window.removeEventListener('focusin', this.focusIn)
    document.removeEventListener('visibilitychange', this.visibility)
  }

  read(): CarInput {
    const k = this.keys
    const now = performance.now()
    let steer = 0
    if (k.has('arrowleft') || k.has('a')) steer -= 1
    if (k.has('arrowright') || k.has('d')) steer += 1
    if (this.touch.left) steer -= 1
    if (this.touch.right) steer += 1
    steer += this.touch.tilt
    let drift = k.has(' ') || k.has('z') || this.touch.drift
    let nitro = k.has('shift') || k.has('x') || k.has('arrowup') || k.has('w') || this.touch.nitro
    let brake = k.has('arrowdown') || k.has('s') || this.touch.brake
    let item = k.has('e') || this.touch.item || now < this.buffered.item
    let reset = k.has('r') || this.touch.reset || now < this.buffered.reset
    // A gamepad: left stick steers, A/X drifts, B/R2 is nitro.
    const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : []
    for (const pad of pads) {
      if (!pad) continue
      const x = pad.axes[0] ?? 0
      // Radial-style dead zone with a soft curve: small deflections steer gently
      // instead of jumping from nothing to 0.15 of lock.
      if (Math.abs(x) > 0.12) {
        const scaled = ((Math.abs(x) - 0.12) / 0.88) * Math.sign(x)
        steer += scaled * Math.abs(scaled) * 0.6 + scaled * 0.4
      }
      drift = drift || !!pad.buttons[0]?.pressed || !!pad.buttons[4]?.pressed
      nitro = nitro || !!pad.buttons[1]?.pressed || !!pad.buttons[7]?.pressed
      brake = brake || !!pad.buttons[6]?.pressed
      item = item || !!pad.buttons[2]?.pressed || !!pad.buttons[5]?.pressed
      reset = reset || !!pad.buttons[3]?.pressed
    }
    // Camera on the view button or d-pad up, on the press only.
    let cameraPad = false
    for (const pad of pads) {
      if (!pad) continue
      cameraPad = cameraPad || !!pad.buttons[8]?.pressed || !!pad.buttons[12]?.pressed
    }
    if (cameraPad && !this.cameraPadWas) this.onCamera?.()
    this.cameraPadWas = cameraPad
    return { steer: Math.max(-1, Math.min(1, steer)), drift, nitro, brake, item, reset }
  }
}
