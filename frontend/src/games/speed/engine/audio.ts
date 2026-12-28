// All sound is synthesised on the spot (WebAudio, no files, nothing borrowed): a small
// procedural music loop whose layers follow the race, an engine/tyre/wind bed driven by the
// car, and one cue per game event. Three buses — music, effects, interface — meet at a
// limiter, and important cues duck the music so they are heard first.
//
// Silence is a state, not a low volume: pause and the finished screen take every layer to
// a true zero, the menu keeps only its quiet music, and mute (persisted) zeroes the master.
// Browsers only allow sound after a gesture, and an online countdown can start from a poll
// with no gesture of its own, so the context is created/resumed on any pointer or key
// press and again when the tab comes back into view.

export const MUTE_KEY = 'mochiro.speed.muted'
export const VOLUME_KEY = 'mochiro.speed.volumes'

/** Persisted music/effects volumes (0..1 each), read before the game exists
 *  so the settings sliders start honest. Defaults keep the shipped mix. */
export function loadVolumes(storage?: Pick<Storage, 'getItem'> | null): { music: number; sfx: number } {
  try {
    const raw = JSON.parse((storage ?? (typeof localStorage !== 'undefined' ? localStorage : null))?.getItem(VOLUME_KEY) || 'null') as
      | { music?: unknown; sfx?: unknown }
      | null
    const clean = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1)
    return { music: clean(raw?.music), sfx: clean(raw?.sfx) }
  } catch {
    return { music: 1, sfx: 1 }
  }
}

/** The persisted mute choice, read before the game exists so the button starts honest. */
export function loadMuted(storage?: Pick<Storage, 'getItem'> | null): boolean {
  try {
    return (storage ?? (typeof localStorage !== 'undefined' ? localStorage : null))?.getItem(MUTE_KEY) === '1'
  } catch {
    return false
  }
}

export type AudioScene = 'menu' | 'countdown' | 'race' | 'final' | 'results' | 'paused'

export type CueName =
  | 'count' | 'go' | 'pickup' | 'full'
  | 'useBomb' | 'useSlick' | 'useShield' | 'useGas' | 'useRocket'
  | 'hit' | 'hitSlick' | 'blocked' | 'bump'
  | 'lap' | 'finalLap' | 'finish' | 'wrongWay' | 'threat' | 'reset'
  | 'tier' | 'boost' | 'nitro'
  | 'bank' | 'lost'
  | 'click' | 'ready' | 'join' | 'chat'

interface MusicLayers {
  /** Music-bus level for the scene (0 = the loop is not scheduled at all). */
  level: number
  pad: boolean
  pluck: boolean
  bass: boolean
  drums: boolean
  arp: boolean
  lead: boolean
  /** Final lap: denser hats and an octave sparkle on the arp. */
  drive: boolean
}

export const MUSIC_LAYERS: Record<AudioScene, MusicLayers> = {
  menu: { level: 0.11, pad: true, pluck: true, bass: false, drums: false, arp: false, lead: false, drive: false },
  countdown: { level: 0.13, pad: true, pluck: false, bass: true, drums: true, arp: false, lead: false, drive: false },
  race: { level: 0.15, pad: true, pluck: false, bass: true, drums: true, arp: true, lead: true, drive: false },
  final: { level: 0.17, pad: true, pluck: false, bass: true, drums: true, arp: true, lead: true, drive: true },
  results: { level: 0.1, pad: true, pluck: true, bass: false, drums: false, arp: false, lead: false, drive: false },
  paused: { level: 0, pad: false, pluck: false, bass: false, drums: false, arp: false, lead: false, drive: false },
}

/** Engine voice per driving character: a tank rumbles, a hyper screams. */
export const ENGINE_PITCH: Record<string, number> = {
  street: 1, grip: 1.08, drift: 0.94, power: 0.82, hyper: 1.18, tank: 0.72,
}

/** Engine pitch from road speed: an idle burble rising with revs, a lift while boosting. */
export function engineFrequency(speed01: number, boosting: boolean, style = 'street'): number {
  const s = Math.max(0, Math.min(1, speed01))
  return (55 + Math.pow(s, 1.15) * 165 + (boosting ? 18 : 0)) * (ENGINE_PITCH[style] ?? 1)
}

// The loop: four bars at 128 BPM, Am–F–C–G. Roots in Hz; chord tones as semitones above
// the root. Everything is generated from these tables — no samples, no borrowed melody.
const BPM = 128
const STEP = 60 / BPM / 4 // one 16th note
const CHORDS: { root: number; tones: number[] }[] = [
  { root: 110, tones: [0, 3, 7, 12] }, // Am
  { root: 87.31, tones: [0, 4, 7, 12] }, // F
  { root: 130.81, tones: [0, 4, 7, 12] }, // C
  { root: 98, tones: [0, 4, 7, 12] }, // G
]
const ARP_PATTERN = [0, 1, 2, 3, 2, 1, 2, 3, 0, 1, 2, 3, 3, 2, 1, 2]
const LEAD_STEPS = [0, 3, 6, 10, 12]
const LEAD_TONES = [12, 15, 19, 15, 22] // semitones above the root, a pentatonic climb

const semi = (base: number, semitones: number): number => base * Math.pow(2, semitones / 12)
const clamp01 = (n: number): number => Math.max(0, Math.min(1, n))

/** Minimum gap between repeats of a cue, so stacked events never machine-gun. */
const CUE_GAP_MS: Partial<Record<CueName, number>> = {
  bump: 110,
  full: 500,
  wrongWay: 1100,
  threat: 800,
  tier: 120,
  click: 60,
  chat: 250,
  finish: 4000,
}

export interface CarSound {
  /** 0..1 of top speed. */
  speed01: number
  /** 0..1 how hard the tyres are sliding. */
  slide: number
  /** Drift tier reached, 0..3 (the hiss brightens per tier). */
  tier: number
  boosting: boolean
  nitro: boolean
  /** Driving character, for the engine voice. */
  style?: string
}

export interface AudioDeps {
  /** Test seam: build the context (a fake in the checks, the browser's by default). */
  createContext?: () => AudioContext
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null
  reducedMotion?: boolean
}

export class SpeedAudio {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private hiddenGain: GainNode | null = null
  private musicBus: GainNode | null = null
  private duckGain: GainNode | null = null
  private sfxBus: GainNode | null = null
  private uiBus: GainNode | null = null
  private engine: OscillatorNode | null = null
  private engineSub: OscillatorNode | null = null
  private engineFilter: BiquadFilterNode | null = null
  private engineGain: GainNode | null = null
  private tyreGain: GainNode | null = null
  private tyreFilter: BiquadFilterNode | null = null
  private windGain: GainNode | null = null
  private windFilter: BiquadFilterNode | null = null
  private noiseBuffer: AudioBuffer | null = null
  private muted: boolean
  private musicVolume: number
  private sfxVolume: number
  private scene: AudioScene = 'menu'
  private hidden = false
  private smoothSpeed = 0
  private stepIndex = 0
  private nextStepAt = 0
  private timer: ReturnType<typeof setInterval> | null = null
  private readonly lastCueAt = new Map<CueName, number>()
  private readonly deps: AudioDeps
  private reducedMotion: boolean
  private disposed = false

  private readonly onGesture = (): void => this.unlock()
  private readonly onVisibility = (): void => {
    this.hidden = typeof document !== 'undefined' && document.hidden
    if (!this.ctx || !this.hiddenGain) return
    const now = this.ctx.currentTime
    // A hidden tab goes quiet instead of playing to nobody; coming back resumes the
    // context (browsers suspend it) without stacking a second set of sources.
    this.hiddenGain.gain.setTargetAtTime(this.hidden ? 0 : 1, now, 0.05)
    if (!this.hidden) this.unlock()
  }

  constructor(deps: AudioDeps = {}) {
    this.deps = deps
    this.muted = loadMuted(deps.storage)
    const volumes = loadVolumes(deps.storage)
    this.musicVolume = volumes.music
    this.sfxVolume = volumes.sfx
    this.reducedMotion =
      deps.reducedMotion ??
      (typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
        : false)
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', this.onGesture)
      window.addEventListener('keydown', this.onGesture)
      window.addEventListener('focus', this.onGesture)
      document.addEventListener('visibilitychange', this.onVisibility)
    }
  }

  get isMuted(): boolean {
    return this.muted
  }

  /** The settings screen's reduce-motion choice, live (not just the OS one). */
  setReduceMotion(on: boolean): void {
    this.reducedMotion = on
  }

  /** Creates the context on first use and resumes it whenever it is suspended. Safe to
   *  call from any gesture, from a race start, and when the tab returns to view — an
   *  online countdown that arrives by poll then still beeps. */
  unlock(): void {
    if (this.disposed) return
    let fresh = false
    if (!this.ctx) {
      const make =
        this.deps.createContext ??
        (typeof AudioContext !== 'undefined'
          ? () => new AudioContext()
          : typeof window !== 'undefined' && 'webkitAudioContext' in window
            ? () => new (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext()
            : null)
      if (!make) return
      this.build(make())
      fresh = true
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume()
      fresh = true
    }
    // Only a fresh or just-resumed context restarts the music schedule. A gesture
    // mid-race (touch buttons fire pointerdown constantly) must not shove the loop.
    if (fresh) this.applyScene(true)
  }

  private build(ctx: AudioContext): void {
    this.ctx = ctx
    // Master chain: buses → hidden-tab gain → mute gain → limiter → speakers. The
    // limiter is the last word, so stacked cues cannot clip however busy the race gets.
    const limiter = ctx.createDynamicsCompressor()
    limiter.threshold.value = -12
    limiter.knee.value = 6
    limiter.ratio.value = 12
    limiter.attack.value = 0.003
    limiter.release.value = 0.18
    limiter.connect(ctx.destination)
    this.master = ctx.createGain()
    this.master.gain.value = this.muted ? 0 : 0.9
    this.master.connect(limiter)
    this.hiddenGain = ctx.createGain()
    this.hiddenGain.gain.value = this.hidden ? 0 : 1
    this.hiddenGain.connect(this.master)

    // Music goes round the effects compressor, not through it; ducking is its own gain
    // so a cue can dip the loop without touching the scene level.
    this.duckGain = ctx.createGain()
    this.duckGain.connect(this.hiddenGain)
    this.musicBus = ctx.createGain()
    this.musicBus.gain.value = 0
    this.musicBus.connect(this.duckGain)

    const sfxComp = ctx.createDynamicsCompressor()
    sfxComp.threshold.value = -18
    sfxComp.knee.value = 12
    sfxComp.ratio.value = 6
    sfxComp.attack.value = 0.004
    sfxComp.release.value = 0.16
    sfxComp.connect(this.hiddenGain)
    this.sfxBus = ctx.createGain()
    this.sfxBus.gain.value = 0.9 * this.sfxVolume
    this.sfxBus.connect(sfxComp)
    this.uiBus = ctx.createGain()
    this.uiBus.gain.value = 0.7 * this.sfxVolume
    this.uiBus.connect(this.hiddenGain)

    // Shared white-noise buffer for tyres, wind, drums and cue bursts.
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1
    this.noiseBuffer = buffer

    // Engine: a saw plus a sub octave through a lowpass that opens with speed.
    this.engineFilter = ctx.createBiquadFilter()
    this.engineFilter.type = 'lowpass'
    this.engineFilter.frequency.value = 600
    this.engineGain = ctx.createGain()
    this.engineGain.gain.value = 0
    this.engineFilter.connect(this.engineGain).connect(this.sfxBus)
    this.engine = ctx.createOscillator()
    this.engine.type = 'sawtooth'
    this.engine.frequency.value = engineFrequency(0, false)
    this.engine.connect(this.engineFilter)
    this.engine.start()
    this.engineSub = ctx.createOscillator()
    this.engineSub.type = 'square'
    this.engineSub.frequency.value = engineFrequency(0, false) / 2
    const subGain = ctx.createGain()
    subGain.gain.value = 0.45
    this.engineSub.connect(subGain).connect(this.engineFilter)
    this.engineSub.start()

    // One looping noise source, split: bandpassed tyre hiss and low wind/nitro rush.
    const noise = ctx.createBufferSource()
    noise.buffer = buffer
    noise.loop = true
    this.tyreFilter = ctx.createBiquadFilter()
    this.tyreFilter.type = 'bandpass'
    this.tyreFilter.frequency.value = 1800
    this.tyreFilter.Q.value = 0.9
    this.tyreGain = ctx.createGain()
    this.tyreGain.gain.value = 0
    noise.connect(this.tyreFilter).connect(this.tyreGain).connect(this.sfxBus)
    this.windFilter = ctx.createBiquadFilter()
    this.windFilter.type = 'bandpass'
    this.windFilter.frequency.value = 600
    this.windFilter.Q.value = 0.6
    this.windGain = ctx.createGain()
    this.windGain.gain.value = 0
    noise.connect(this.windFilter).connect(this.windGain).connect(this.sfxBus)
    noise.start()

    if (typeof window !== 'undefined') {
      this.timer = setInterval(() => this.scheduleAhead(), 90)
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted
    try {
      const storage = this.deps.storage ?? (typeof localStorage !== 'undefined' ? localStorage : null)
      storage?.setItem(MUTE_KEY, muted ? '1' : '0')
    } catch {
      /* storage unavailable: the choice still holds for this session */
    }
    if (this.ctx && this.master) {
      const now = this.ctx.currentTime
      this.master.gain.cancelScheduledValues(now)
      this.master.gain.setValueAtTime(this.master.gain.value, now)
      this.master.gain.linearRampToValueAtTime(muted ? 0 : 0.9, now + 0.06)
    }
    if (!muted) this.applyScene(true)
  }

  get volumes(): { music: number; sfx: number } {
    return { music: this.musicVolume, sfx: this.sfxVolume }
  }

  /** Music and effects volume (0..1), persisted. Mute still zeroes the master. */
  setVolumes(music: number, sfx: number): void {
    const clean = (v: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1)
    this.musicVolume = clean(music)
    this.sfxVolume = clean(sfx)
    try {
      const storage = this.deps.storage ?? (typeof localStorage !== 'undefined' ? localStorage : null)
      storage?.setItem(VOLUME_KEY, JSON.stringify({ music: this.musicVolume, sfx: this.sfxVolume }))
    } catch {
      /* storage unavailable: the choice still holds for this session */
    }
    if (this.ctx && this.sfxBus && this.uiBus) {
      const now = this.ctx.currentTime
      this.sfxBus.gain.setTargetAtTime(0.9 * this.sfxVolume, now, 0.03)
      this.uiBus.gain.setTargetAtTime(0.7 * this.sfxVolume, now, 0.03)
    }
    this.applyScene(false)
  }

  /** Moves the soundscape to a scene. Idempotent — the game calls it every frame. */
  setScene(scene: AudioScene): void {
    if (scene === this.scene) return
    this.scene = scene
    if (scene === 'paused') this.update(null)
    this.applyScene(false)
  }

  private applyScene(restart: boolean): void {
    if (!this.ctx || !this.musicBus) return
    const layers = MUSIC_LAYERS[this.scene]
    const now = this.ctx.currentTime
    const level = layers.level * (this.reducedMotion ? 0.7 : 1) * this.musicVolume
    // Pause reaches a true zero quickly; other moves crossfade over about a second.
    this.musicBus.gain.setTargetAtTime(level, now, this.scene === 'paused' ? 0.04 : 0.45)
    if (level > 0 && (restart || this.nextStepAt < now)) {
      this.nextStepAt = now + 0.06
    }
  }

  /** The continuous bed: engine, tyres, wind. Null takes every layer to a true zero
   *  (menu, pause, results) — nothing idles underneath. */
  update(car: CarSound | null): void {
    if (!this.ctx || !this.engine || !this.engineSub || !this.engineFilter || !this.engineGain || !this.tyreGain || !this.tyreFilter || !this.windGain || !this.windFilter) return
    const now = this.ctx.currentTime
    if (!car) {
      this.smoothSpeed = 0
      for (const gain of [this.engineGain, this.tyreGain, this.windGain]) {
        gain.gain.cancelScheduledValues(now)
        gain.gain.setValueAtTime(gain.gain.value, now)
        gain.gain.linearRampToValueAtTime(0, now + 0.12)
      }
      return
    }
    // Smoothed revs: the pitch glides with the car instead of jumping per frame.
    this.smoothSpeed += (clamp01(car.speed01) - this.smoothSpeed) * 0.16
    const s = this.smoothSpeed
    const freq = engineFrequency(s, car.boosting || car.nitro, car.style)
    this.engine.frequency.setTargetAtTime(freq, now, 0.05)
    this.engineSub.frequency.setTargetAtTime(freq / 2, now, 0.05)
    this.engineFilter.frequency.setTargetAtTime(520 + s * 950 + (car.nitro ? 250 : 0), now, 0.08)
    this.engineGain.gain.setTargetAtTime(0.035 + s * 0.075, now, 0.09)
    // Tyre hiss exists only while sliding, and brightens with the drift tier.
    const slide = clamp01(car.slide)
    this.tyreFilter.frequency.setTargetAtTime(1500 + car.tier * 420 + slide * 300, now, 0.06)
    this.tyreGain.gain.setTargetAtTime(slide * (0.045 + car.tier * 0.018), now, 0.05)
    this.windFilter.frequency.setTargetAtTime(car.nitro ? 2400 : 480 + s * 520, now, 0.1)
    this.windGain.gain.setTargetAtTime(s * 0.028 + (car.nitro ? 0.055 : car.boosting ? 0.02 : 0), now, 0.08)
  }

  /** Garage listen button: a short rev sweep in this character's voice. */
  previewEngine(style: string): void {
    this.unlock()
    if (!this.ctx || !this.sfxBus) return
    const ctx = this.ctx
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    osc.type = 'sawtooth'
    const sub = ctx.createOscillator()
    sub.type = 'square'
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    const gain = ctx.createGain()
    const pitch = ENGINE_PITCH[style] ?? 1
    osc.frequency.setValueAtTime(55 * pitch, now)
    osc.frequency.exponentialRampToValueAtTime(220 * pitch, now + 0.85)
    osc.frequency.exponentialRampToValueAtTime(90 * pitch, now + 1.25)
    sub.frequency.setValueAtTime(27.5 * pitch, now)
    sub.frequency.exponentialRampToValueAtTime(110 * pitch, now + 0.85)
    sub.frequency.exponentialRampToValueAtTime(45 * pitch, now + 1.25)
    filter.frequency.setValueAtTime(500, now)
    filter.frequency.exponentialRampToValueAtTime(1600, now + 0.85)
    filter.frequency.exponentialRampToValueAtTime(700, now + 1.25)
    gain.gain.setValueAtTime(0, now)
    gain.gain.linearRampToValueAtTime(0.09, now + 0.08)
    gain.gain.setValueAtTime(0.09, now + 1.0)
    gain.gain.linearRampToValueAtTime(0, now + 1.3)
    osc.connect(filter)
    sub.connect(filter)
    filter.connect(gain).connect(this.sfxBus)
    osc.start(now)
    sub.start(now)
    osc.stop(now + 1.35)
    sub.stop(now + 1.35)
  }

  /** Dips the music under an important cue, then lets it back. Warnings are never ducked. */
  private duck(depth = 0.42, hold = 0.4): void {
    if (!this.ctx || !this.duckGain) return
    const now = this.ctx.currentTime
    const gain = this.duckGain.gain
    gain.cancelScheduledValues(now)
    gain.setValueAtTime(gain.value, now)
    gain.setTargetAtTime(depth, now, 0.03)
    gain.setTargetAtTime(1, now + hold, 0.28)
  }

  // --- One-shot voices -------------------------------------------------------

  private tone(opts: {
    freq: number
    freqEnd?: number
    type?: OscillatorType
    dur: number
    gain: number
    at?: number
    bus?: GainNode | null
  }): void {
    if (!this.ctx) return
    const ctx = this.ctx
    const at = opts.at ?? ctx.currentTime
    // A whisper of pitch variation so repeats do not sound mechanical.
    const vary = 1 + (Math.random() - 0.5) * 0.04
    const osc = ctx.createOscillator()
    osc.type = opts.type ?? 'sine'
    osc.frequency.setValueAtTime(opts.freq * vary, at)
    if (opts.freqEnd) osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.freqEnd * vary), at + opts.dur)
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(opts.gain, at + 0.008)
    gain.gain.exponentialRampToValueAtTime(0.0001, at + opts.dur)
    osc.connect(gain).connect(opts.bus ?? this.sfxBus ?? ctx.destination)
    osc.start(at)
    osc.stop(at + opts.dur + 0.05)
  }

  private burst(opts: {
    dur: number
    gain: number
    type?: BiquadFilterType
    freq: number
    freqEnd?: number
    at?: number
    bus?: GainNode | null
  }): void {
    if (!this.ctx || !this.noiseBuffer) return
    const ctx = this.ctx
    const at = opts.at ?? ctx.currentTime
    const src = ctx.createBufferSource()
    src.buffer = this.noiseBuffer
    src.loop = true
    const filter = ctx.createBiquadFilter()
    filter.type = opts.type ?? 'bandpass'
    filter.frequency.setValueAtTime(opts.freq, at)
    if (opts.freqEnd) filter.frequency.exponentialRampToValueAtTime(Math.max(30, opts.freqEnd), at + opts.dur)
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(opts.gain, at + 0.006)
    gain.gain.exponentialRampToValueAtTime(0.0001, at + opts.dur)
    src.connect(filter).connect(gain).connect(opts.bus ?? this.sfxBus ?? ctx.destination)
    src.start(at, Math.random() * 1.5)
    src.stop(at + opts.dur + 0.05)
  }

  /**
   * One game event, one sound. `value` carries the size where it matters: bump hardness
   * 0..1, drift/boost tier 1..3. Rewards share a bright two-note family; warnings are
   * lower, squarer and never ducked.
   */
  cue(name: CueName, value = 0): void {
    if (!this.ctx || this.muted || this.hidden) return
    const nowMs = performance.now()
    const gap = (CUE_GAP_MS[name] ?? 0) * (this.reducedMotion && (name === 'wrongWay' || name === 'threat') ? 1.6 : 1)
    if (gap > 0 && nowMs - (this.lastCueAt.get(name) ?? -Infinity) < gap) return
    this.lastCueAt.set(name, nowMs)
    const t = this.ctx.currentTime
    switch (name) {
      case 'count':
        this.tone({ freq: 440, type: 'square', dur: 0.2, gain: 0.07 })
        break
      case 'go':
        this.duck(0.35, 0.55)
        this.tone({ freq: 880, type: 'square', dur: 0.5, gain: 0.09 })
        this.tone({ freq: 1318, type: 'triangle', dur: 0.45, gain: 0.05, at: t + 0.02 })
        break
      case 'pickup':
        this.tone({ freq: 880, type: 'triangle', dur: 0.14, gain: 0.09 })
        this.tone({ freq: 1318, type: 'triangle', dur: 0.2, gain: 0.09, at: t + 0.07 })
        break
      case 'full':
        this.tone({ freq: 196, type: 'square', dur: 0.13, gain: 0.045 })
        break
      case 'useBomb':
        this.tone({ freq: 240, freqEnd: 58, dur: 0.32, gain: 0.14 })
        this.burst({ dur: 0.22, gain: 0.07, type: 'lowpass', freq: 900, freqEnd: 180 })
        break
      case 'useSlick':
        this.burst({ dur: 0.34, gain: 0.09, type: 'lowpass', freq: 1600, freqEnd: 320 })
        this.tone({ freq: 520, freqEnd: 260, type: 'triangle', dur: 0.3, gain: 0.04 })
        break
      case 'useShield':
        for (let i = 0; i < 3; i += 1) this.tone({ freq: semi(784, i * 4), type: 'sine', dur: 0.34, gain: 0.055, at: t + i * 0.06 })
        break
      case 'useGas':
        this.burst({ dur: 0.55, gain: 0.11, freq: 700, freqEnd: 2600 })
        this.tone({ freq: 392, freqEnd: 784, type: 'triangle', dur: 0.45, gain: 0.05 })
        break
      case 'useRocket':
        this.burst({ dur: 0.6, gain: 0.12, type: 'highpass', freq: 900, freqEnd: 3400 })
        this.tone({ freq: 330, freqEnd: 990, type: 'sawtooth', dur: 0.5, gain: 0.035 })
        break
      case 'hit':
        this.duck(0.4, 0.45)
        this.burst({ dur: 0.4, gain: 0.2, type: 'lowpass', freq: 2400, freqEnd: 160 })
        this.tone({ freq: 160, freqEnd: 48, dur: 0.42, gain: 0.2 })
        break
      case 'hitSlick':
        this.duck(0.45, 0.4)
        this.tone({ freq: 660, freqEnd: 220, type: 'triangle', dur: 0.5, gain: 0.1 })
        this.burst({ dur: 0.4, gain: 0.06, freq: 2000, freqEnd: 700 })
        break
      case 'blocked':
        this.duck(0.5, 0.35)
        this.tone({ freq: 1568, type: 'sine', dur: 0.3, gain: 0.08 })
        this.tone({ freq: 1175, type: 'sine', dur: 0.38, gain: 0.06, at: t + 0.05 })
        this.burst({ dur: 0.18, gain: 0.05, type: 'highpass', freq: 4200 })
        break
      case 'bump': {
        const hard = clamp01(value)
        this.burst({ dur: 0.16 + hard * 0.14, gain: 0.05 + hard * 0.16, type: 'lowpass', freq: 1100, freqEnd: 140 })
        this.tone({ freq: 130, freqEnd: 55, dur: 0.2, gain: 0.05 + hard * 0.12 })
        break
      }
      case 'lap':
        this.duck(0.55, 0.35)
        this.tone({ freq: 784, type: 'triangle', dur: 0.18, gain: 0.08 })
        this.tone({ freq: 1046, type: 'triangle', dur: 0.26, gain: 0.08, at: t + 0.1 })
        break
      case 'finalLap':
        this.duck(0.38, 0.6)
        ;[784, 988, 1318].forEach((freq, i) => this.tone({ freq, type: 'triangle', dur: 0.3, gain: 0.09, at: t + i * 0.11 }))
        break
      case 'finish':
        this.duck(0.3, 1.1)
        ;[523, 659, 784, 1046].forEach((freq, i) => this.tone({ freq, type: 'triangle', dur: 0.55, gain: 0.1, at: t + i * 0.13 }))
        this.tone({ freq: 1318, type: 'sine', dur: 0.8, gain: 0.06, at: t + 0.52 })
        break
      case 'wrongWay':
        this.tone({ freq: 520, type: 'square', dur: 0.16, gain: 0.05 })
        this.tone({ freq: 392, type: 'square', dur: 0.2, gain: 0.05, at: t + 0.18 })
        break
      case 'threat':
        this.tone({ freq: 1568, type: 'square', dur: 0.09, gain: 0.04 })
        this.tone({ freq: 1568, type: 'square', dur: 0.09, gain: 0.04, at: t + 0.13 })
        break
      case 'reset':
        this.burst({ dur: 0.3, gain: 0.07, freq: 500, freqEnd: 1800 })
        this.tone({ freq: 587, type: 'triangle', dur: 0.22, gain: 0.06, at: t + 0.08 })
        break
      case 'tier': {
        const tier = Math.max(1, Math.min(3, Math.round(value)))
        this.tone({ freq: [0, 660, 880, 1175][tier], type: 'triangle', dur: 0.16, gain: 0.05 + tier * 0.012 })
        break
      }
      case 'boost': {
        const tier = Math.max(1, Math.min(3, Math.round(value)))
        this.burst({ dur: 0.35 + tier * 0.12, gain: 0.08 + tier * 0.025, freq: 600, freqEnd: 2200 + tier * 500 })
        this.tone({ freq: 440, freqEnd: 660 + tier * 220, type: 'triangle', dur: 0.35, gain: 0.05 })
        break
      }
      case 'nitro':
        this.burst({ dur: 0.45, gain: 0.1, freq: 800, freqEnd: 3000 })
        this.tone({ freq: 523, freqEnd: 1046, type: 'triangle', dur: 0.4, gain: 0.045 })
        break
      case 'bank': {
        // A drift chain banked: a small coin-up arpeggio, brighter for a big chain.
        const big = clamp01(value / 1500)
        this.tone({ freq: 988, type: 'triangle', dur: 0.12, gain: 0.055 })
        this.tone({ freq: 1318, type: 'triangle', dur: 0.16, gain: 0.055, at: t + 0.06 })
        if (big > 0.35) this.tone({ freq: 1760, type: 'triangle', dur: 0.24, gain: 0.05, at: t + 0.12 })
        break
      }
      case 'lost':
        // The chain is gone: two notes falling away.
        this.tone({ freq: 587, type: 'triangle', dur: 0.16, gain: 0.05 })
        this.tone({ freq: 392, type: 'triangle', dur: 0.3, gain: 0.05, at: t + 0.11 })
        break
      case 'click':
        this.tone({ freq: 740, type: 'triangle', dur: 0.07, gain: 0.05, bus: this.uiBus })
        break
      case 'ready':
        this.tone({ freq: 784, type: 'triangle', dur: 0.12, gain: 0.06, bus: this.uiBus })
        this.tone({ freq: 1175, type: 'triangle', dur: 0.18, gain: 0.06, at: t + 0.07, bus: this.uiBus })
        break
      case 'join':
        this.tone({ freq: 659, type: 'triangle', dur: 0.14, gain: 0.06, bus: this.uiBus })
        this.tone({ freq: 988, type: 'triangle', dur: 0.2, gain: 0.06, at: t + 0.08, bus: this.uiBus })
        break
      case 'chat':
        this.tone({ freq: 988, type: 'sine', dur: 0.09, gain: 0.04, bus: this.uiBus })
        break
    }
  }

  // --- The procedural loop ---------------------------------------------------
  // A lookahead scheduler: every 90 ms it writes the next slice of 16th-note steps.
  // Layers come from the scene table, so intensity changes land on the next step while
  // the bus level crossfades — the loop itself never restarts or jumps.

  /** Schedules music up to a little ahead of now. Called by the timer; public for checks. */
  scheduleAhead(): void {
    if (!this.ctx || !this.musicBus || this.muted || this.hidden || this.disposed) return
    const layers = MUSIC_LAYERS[this.scene]
    if (layers.level <= 0) return
    const now = this.ctx.currentTime
    if (this.nextStepAt < now - 0.25) this.nextStepAt = now + 0.06 // tab slept: rejoin cleanly
    while (this.nextStepAt < now + 0.28) {
      this.scheduleStep(this.stepIndex, this.nextStepAt, layers)
      this.stepIndex = (this.stepIndex + 1) % (16 * CHORDS.length)
      this.nextStepAt += STEP
    }
  }

  private scheduleStep(step: number, at: number, layers: MusicLayers): void {
    const bar = Math.floor(step / 16)
    const inBar = step % 16
    const chord = CHORDS[bar]
    const bus = this.musicBus
    if (layers.pad && inBar === 0) {
      // A whole-bar pad: root, fifth and octave, soft triangles a touch detuned by the
      // tone helper's variation. This is the menu/results bed on its own.
      for (const tone of [12, 19, 24]) {
        this.tone({ freq: semi(chord.root, tone), type: 'triangle', dur: STEP * 16, gain: 0.16, at, bus })
      }
    }
    if (layers.pluck && (inBar === 0 || inBar === 8)) {
      const tone = chord.tones[inBar === 0 ? 2 : 1]
      this.tone({ freq: semi(chord.root, tone + 12), type: 'triangle', dur: 0.5, gain: 0.14, at, bus })
    }
    if (layers.bass && inBar % 2 === 0) {
      const hop = inBar === 14 ? 12 : 0
      this.tone({ freq: semi(chord.root, hop), type: 'triangle', dur: STEP * 1.8, gain: 0.34, at, bus })
    }
    if (layers.drums) {
      if (inBar % 4 === 0) this.tone({ freq: 150, freqEnd: 45, dur: 0.16, gain: 0.5, at, bus })
      if (inBar === 4 || inBar === 12) this.burst({ dur: 0.13, gain: 0.16, freq: 1800, at, bus })
      const hat = layers.drive ? inBar % 2 === 0 : inBar % 4 === 2
      if (hat) this.burst({ dur: 0.045, gain: layers.drive ? 0.07 : 0.09, type: 'highpass', freq: 7200, at, bus })
    }
    if (layers.arp) {
      const tone = chord.tones[ARP_PATTERN[inBar]]
      this.tone({ freq: semi(chord.root, tone + 24), type: 'square', dur: STEP * 0.95, gain: 0.055, at, bus })
      if (layers.drive && inBar % 4 === 0) {
        this.tone({ freq: semi(chord.root, tone + 36), type: 'triangle', dur: STEP * 1.6, gain: 0.05, at, bus })
      }
    }
    if (layers.lead && !this.reducedMotion && bar >= 2) {
      const idx = LEAD_STEPS.indexOf(inBar)
      if (idx >= 0) {
        this.tone({ freq: semi(chord.root, LEAD_TONES[idx] + 12), type: 'triangle', dur: STEP * 2.6, gain: 0.11, at, bus })
      }
    }
  }

  dispose(): void {
    this.disposed = true
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', this.onGesture)
      window.removeEventListener('keydown', this.onGesture)
      window.removeEventListener('focus', this.onGesture)
      document.removeEventListener('visibilitychange', this.onVisibility)
    }
    void this.ctx?.close()
    this.ctx = null
  }
}
