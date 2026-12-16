// The lobby's sounds: short notes made with Web Audio when they are played, so there is nothing to download and no
// licence to carry. One switch (Me page) turns them off, and a player who asked their device for less motion gets silence
// too: they asked for calm.
const KEY = 'mochiro.sfx'

let ctx: AudioContext | null = null
let on: boolean | null = null

export function sfxOn(): boolean {
  if (on === null) {
    try {
      const saved = localStorage.getItem(KEY)
      on = saved === null ? !window.matchMedia('(prefers-reduced-motion: reduce)').matches : saved === '1'
    } catch {
      on = true
    }
  }
  return on
}

export function setSfx(value: boolean): void {
  on = value
  try {
    localStorage.setItem(KEY, value ? '1' : '0')
  } catch {
    /* storage unavailable */
  }
  if (value) sfx.tap()
}

function note(freq: number, start: number, length: number, shape: OscillatorType, volume: number): void {
  if (!ctx) return
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = shape
  osc.frequency.setValueAtTime(freq, ctx.currentTime + start)
  gain.gain.setValueAtTime(0.0001, ctx.currentTime + start)
  gain.gain.exponentialRampToValueAtTime(volume, ctx.currentTime + start + 0.012)
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + length)
  osc.connect(gain).connect(ctx.destination)
  osc.start(ctx.currentTime + start)
  osc.stop(ctx.currentTime + start + length + 0.03)
}

function play(notes: [freq: number, at: number, length: number, shape?: OscillatorType, volume?: number][]): void {
  if (!sfxOn() || typeof window === 'undefined') return
  try {
    ctx ??= new (window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)()
    if (ctx.state === 'suspended') void ctx.resume()
    for (const [freq, at, length, shape = 'triangle', volume = 0.12] of notes) note(freq, at, length, shape, volume)
  } catch {
    /* no audio on this device */
  }
}

export const sfx = {
  /** A button: a soft tick. */
  tap: () => play([[660, 0, 0.07]]),
  /** A card or tab chosen. */
  select: () => play([[520, 0, 0.06], [780, 0.05, 0.09]]),
  /** A sheet opening. */
  open: () => play([[392, 0, 0.08], [587, 0.07, 0.12]]),
  /** A reward claimed: the little rising run of a coin. */
  claim: () => play([[880, 0, 0.09, 'square', 0.07], [1175, 0.08, 0.09, 'square', 0.07], [1568, 0.16, 0.2, 'square', 0.07]]),
  /** Play: a firm two-note start. */
  play: () => play([[330, 0, 0.1], [494, 0.09, 0.1], [659, 0.18, 0.18]]),
  /** Something went wrong. */
  no: () => play([[220, 0, 0.14, 'sawtooth', 0.06], [165, 0.1, 0.18, 'sawtooth', 0.06]]),
}
