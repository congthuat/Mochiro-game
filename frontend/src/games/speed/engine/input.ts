// One place that turns keyboard, touch and gamepad into what the car reads each step.
import type { CarInput } from './car'

export class Controls {
  /** Called when the player presses Esc or P (the game decides what pausing means). */
  onPause: (() => void) | null = null
  /** Called when the player presses C (or the gamepad's view / d-pad-up button): next camera. */
  onCamera: (() => void) | null = null
  private cameraPadWas = false
  private keys = new Set<string>()
  /** Touch state: set by the on-screen buttons. */
  touch = { left: false, right: false, drift: false, nitro: false, brake: false, item: false, reset: false, tilt: 0 }
  private readonly onKey = (down: boolean) => (event: KeyboardEvent) => {
    const k = event.key.toLowerCase()
    if (down && !event.repeat && (k === 'escape' || k === 'p')) {
      event.preventDefault()
      this.onPause?.()
      return
    }
    if (down && !event.repeat && k === 'c') {
      const target = event.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return
      event.preventDefault()
      this.onCamera?.()
      return
    }
    if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', ' ', 'a', 'd', 's', 'w', 'shift', 'x', 'z', 'e', 'c', 'r'].includes(k)) event.preventDefault()
    if (down) this.keys.add(k)
    else this.keys.delete(k)
  }
  private readonly down = this.onKey(true)
  private readonly up = this.onKey(false)
  private readonly blur = () => this.keys.clear()

  constructor() {
    window.addEventListener('keydown', this.down)
    window.addEventListener('keyup', this.up)
    window.addEventListener('blur', this.blur)
  }

  dispose(): void {
    this.onPause = null
    this.onCamera = null
    window.removeEventListener('keydown', this.down)
    window.removeEventListener('keyup', this.up)
    window.removeEventListener('blur', this.blur)
  }

  read(): CarInput {
    const k = this.keys
    let steer = 0
    if (k.has('arrowleft') || k.has('a')) steer -= 1
    if (k.has('arrowright') || k.has('d')) steer += 1
    if (this.touch.left) steer -= 1
    if (this.touch.right) steer += 1
    steer += this.touch.tilt
    let drift = k.has(' ') || k.has('z') || this.touch.drift
    let nitro = k.has('shift') || k.has('x') || k.has('arrowup') || k.has('w') || this.touch.nitro
    let brake = k.has('arrowdown') || k.has('s') || this.touch.brake
    let item = k.has('e') || this.touch.item
    let reset = k.has('r') || this.touch.reset
    // A gamepad: left stick steers, A/X drifts, B/R2 is nitro.
    const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : []
    for (const pad of pads) {
      if (!pad) continue
      const x = pad.axes[0] ?? 0
      if (Math.abs(x) > 0.15) steer += x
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
