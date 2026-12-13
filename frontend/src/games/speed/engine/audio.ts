// Sound made on the spot (no files): an engine whose pitch follows the speed, a hiss for the drift,
// a rush for nitro. Browsers only allow sound after a tap, so this starts on the first one.
export class SpeedAudio {
  private ctx: AudioContext | null = null
  private engine: OscillatorNode | null = null
  private engineGain: GainNode | null = null
  private noiseGain: GainNode | null = null
  private noiseFilter: BiquadFilterNode | null = null
  private muted = false

  start(): void {
    if (this.ctx || typeof AudioContext === 'undefined') return
    const ctx = new AudioContext()
    this.ctx = ctx
    this.engine = ctx.createOscillator()
    this.engine.type = 'sawtooth'
    this.engineGain = ctx.createGain()
    this.engineGain.gain.value = 0
    const low = ctx.createBiquadFilter()
    low.type = 'lowpass'
    low.frequency.value = 700
    this.engine.connect(low).connect(this.engineGain).connect(ctx.destination)
    this.engine.start()
    // White noise for tyres and wind.
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1
    const noise = ctx.createBufferSource()
    noise.buffer = buffer
    noise.loop = true
    this.noiseFilter = ctx.createBiquadFilter()
    this.noiseFilter.type = 'bandpass'
    this.noiseFilter.frequency.value = 1800
    this.noiseGain = ctx.createGain()
    this.noiseGain.gain.value = 0
    noise.connect(this.noiseFilter).connect(this.noiseGain).connect(ctx.destination)
    noise.start()
  }

  setMuted(muted: boolean): void {
    this.muted = muted
    if (muted) this.update(0, 0, false, false)
  }

  /** speed01 0..1, slide 0..1 (drifting), boost on/off. */
  update(speed01: number, slide: number, boosting: boolean, nitro: boolean): void {
    if (!this.ctx || !this.engine || !this.engineGain || !this.noiseGain || !this.noiseFilter) return
    const now = this.ctx.currentTime
    const m = this.muted ? 0 : 1
    this.engine.frequency.setTargetAtTime(55 + speed01 * 150 + (boosting ? 25 : 0), now, 0.05)
    this.engineGain.gain.setTargetAtTime((0.05 + speed01 * 0.07) * m, now, 0.08)
    this.noiseFilter.frequency.setTargetAtTime(nitro ? 3200 : slide > 0 ? 2300 : 1200, now, 0.08)
    this.noiseGain.gain.setTargetAtTime((slide * 0.07 + speed01 * 0.02 + (nitro ? 0.07 : 0)) * m, now, 0.06)
  }

  /** A short beep for the countdown: higher on GO. */
  beep(go: boolean): void {
    if (!this.ctx || this.muted) return
    const osc = this.ctx.createOscillator()
    const gain = this.ctx.createGain()
    osc.type = 'square'
    osc.frequency.value = go ? 880 : 440
    gain.gain.setValueAtTime(0.08, this.ctx.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.0001, this.ctx.currentTime + (go ? 0.5 : 0.22))
    osc.connect(gain).connect(this.ctx.destination)
    osc.start()
    osc.stop(this.ctx.currentTime + (go ? 0.55 : 0.25))
  }

  dispose(): void {
    void this.ctx?.close()
    this.ctx = null
  }
}
