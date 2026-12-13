// The game loop: reads the controls, runs the race in fixed steps, draws it, and tells the screen
// (through plain callbacks) what to show. React never sits inside the loop.
import { speedOf, DEFAULT_STATS, TIER_TIMES, type CarStats } from './car'
import { Controls } from './input'
import { Race, STEP_DT, type Racer, type RacerSpec } from './race'
import { SpeedAudio } from './audio'
import { Track, sakuraTrack } from './track'
import { SpeedWorld, type Quality } from './world'

export interface Hud {
  phase: 'menu' | 'countdown' | 'racing' | 'finished'
  /** "3", "2", "1", "GO" or "". */
  count: string
  place: number
  total: number
  lap: number
  laps: number
  kmh: number
  nitro: number
  /** 0 to 1 through the drift's three tiers, and the tier reached. */
  charge: number
  tier: number
  drifting: boolean
  boosting: boolean
  double: boolean
  time: number
  lapTime: number
  bestLap: number | null
  /** A short message that flashes (e.g. the boost just earned), and a counter so the same one can flash twice. */
  flash: string
  flashId: number
  wrongWay: boolean
  results: { name: string; place: number; time: number; isPlayer: boolean; color: string; finished: boolean }[] | null
}

const NAMES = ['Kiki', 'Sora', 'Bảo', 'Lina', 'Hugo', 'Mimi']
const COLOURS = ['#ff4d6d', '#4dabf7', '#ffd43b', '#69db7c', '#b197fc', '#ff922b']

export interface GameOptions {
  quality: Quality
  laps?: number
  playerColor?: string
  playerName?: string
  onHud: (hud: Hud) => void
}

export class SpeedGame {
  readonly controls = new Controls()
  private readonly canvas: HTMLCanvasElement
  private readonly options: GameOptions
  private readonly audio = new SpeedAudio()
  private track: Track
  private world: SpeedWorld
  private race!: Race
  private raf = 0
  private last = 0
  private acc = 0
  /** Dev: lets the AI drive the player's car. */
  autopilot = false
  private mode: 'menu' | 'race' = 'menu'
  private lastEmit = 0
  private lapStart = 0
  private lastLap = 0
  private bestLap: number | null = null
  private flash = ''
  private flashId = 0
  private lastCount = 99
  private lastTier = 0
  private finishedAt = 0
  private readonly onResize = () => this.world.resize()
  private readonly bestKey: string

  constructor(canvas: HTMLCanvasElement, options: GameOptions) {
    this.canvas = canvas
    this.options = options
    this.track = new Track(sakuraTrack())
    this.bestKey = `mochiro.speed.best.${this.track.def.id}`
    try {
      const saved = Number(localStorage.getItem(this.bestKey))
      this.bestLap = saved > 0 ? saved : null
    } catch {
      this.bestLap = null
    }
    this.world = new SpeedWorld(canvas, this.track, options.quality)
    if (import.meta.env.DEV) (window as unknown as { __speed?: SpeedGame }).__speed = this
    this.buildRace()
    window.addEventListener('resize', this.onResize)
    this.raf = requestAnimationFrame(this.frame)
  }

  private buildRace(): void {
    const laps = this.options.laps ?? 3
    const specs: RacerSpec[] = []
    for (let i = 0; i < 5; i += 1) {
      const stats: CarStats = { top: 44.5 + i * 0.65, accel: 15.5 + i * 0.5, grip: 1, nitroFill: 1 }
      specs.push({ name: NAMES[i], color: COLOURS[i], stats })
    }
    specs.splice(3, 0, { name: this.options.playerName || 'You', color: this.options.playerColor || '#ff5c9a', stats: { ...DEFAULT_STATS }, player: true })
    this.race = new Race(this.track, specs, laps, 20260101, {
      onLap: (r, lap) => {
        if (!r.isPlayer) return
        const t = this.race.time - this.lapStart
        this.lastLap = t
        this.lapStart = this.race.time
        if (this.bestLap === null || t < this.bestLap) {
          this.bestLap = t
          try {
            localStorage.setItem(this.bestKey, String(t))
          } catch {
            /* ignore */
          }
        }
        this.say(lap < laps ? `LAP ${lap + 1}` : '')
      },
      onFinish: (r) => {
        if (r.isPlayer) this.finishedAt = performance.now()
      },
    })
    this.lapStart = 0
    this.lastLap = 0
    this.lastCount = 99
    this.finishedAt = 0
  }

  private say(text: string): void {
    this.flash = text
    this.flashId += 1
  }

  /** Starts the countdown. */
  begin(): void {
    this.audio.start()
    this.buildRace()
    this.mode = 'race'
    this.emit(true)
  }

  /** Back to the grid, before the lights. */
  toMenu(): void {
    this.mode = 'menu'
    this.buildRace()
    this.emit(true)
  }

  setMuted(muted: boolean): void {
    this.audio.setMuted(muted)
  }

  private frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame)
    const dt = Math.min(0.05, (now - (this.last || now)) / 1000)
    this.last = now
    if (this.mode === 'race') {
      this.acc += dt
      let guard = 0
      while (this.acc >= STEP_DT && guard < 5) {
        const input = this.autopilot ? this.race.autoDrive(this.race.player) : this.controls.read()
        const before = this.race.player.car
        const tier = before.tier
        const boostWas = before.boostTime > 0
        this.race.step(input)
        const car = this.race.player.car
        if (tier > 0 && !car.drifting && car.boostTime > 0 && !boostWas) this.say(['', 'MINI TURBO', 'SUPER TURBO', 'ULTRA TURBO'][tier])
        if (car.nitroOn && car.double && this.flash !== 'DOUBLE BOOST') this.say('DOUBLE BOOST')
        if (car.tier !== this.lastTier) this.lastTier = car.tier
        this.acc -= STEP_DT
        guard += 1
      }
      const count = Math.ceil(-this.race.time)
      if (this.race.phase === 'countdown' && count !== this.lastCount && count >= 1 && count <= 3) {
        this.lastCount = count
        this.audio.beep(false)
      }
      if (this.lastCount !== 0 && this.race.phase === 'racing' && this.race.time < 0.5) {
        this.lastCount = 0
        this.audio.beep(true)
      }
      const car = this.race.player.car
      this.audio.update(Math.min(1, speedOf(car) / 60), car.drifting ? 1 : 0, car.boostTime > 0, car.nitroOn)
    } else {
      this.audio.update(0, 0, false, false)
    }
    this.world.render(this.race, dt)
    this.emit(false)
  }

  private emit(force: boolean): void {
    const now = performance.now()
    if (!force && now - this.lastEmit < 70) return
    this.lastEmit = now
    const p = this.race.player
    const c = p.car
    const racing = this.mode === 'race'
    const phase: Hud['phase'] = !racing ? 'menu' : this.race.phase === 'countdown' ? 'countdown' : p.finished && now - this.finishedAt > 1400 ? 'finished' : this.race.phase === 'finished' ? 'finished' : 'racing'
    const secs = -this.race.time
    const count = this.race.phase === 'countdown' ? (secs > 3 ? '' : String(Math.max(1, Math.ceil(secs)))) : this.race.time < 0.8 && racing ? 'GO' : ''
    const lap = Math.max(1, Math.min(this.race.laps, p.crossings))
    const s = this.track.at(p.index)
    // Facing against the road: the heading differs from the road's direction by more than 100 degrees.
    const align = Math.sin(c.heading) * s.t.x + Math.cos(c.heading) * s.t.z
    const hud: Hud = {
      phase,
      count,
      place: p.place,
      total: this.race.racers.length,
      lap,
      laps: this.race.laps,
      kmh: Math.round(speedOf(c) * 3.6),
      nitro: c.nitro,
      charge: Math.min(1, c.charge / TIER_TIMES[2]),
      tier: c.tier,
      drifting: c.drifting,
      boosting: c.boostTime > 0 || c.nitroOn,
      double: c.double && c.nitroOn,
      time: Math.max(0, this.race.time),
      lapTime: p.finished ? this.lastLap : Math.max(0, this.race.time - this.lapStart),
      bestLap: this.bestLap,
      flash: this.flash,
      flashId: this.flashId,
      wrongWay: racing && this.race.phase === 'racing' && align < -0.2 && speedOf(c) > 6,
      results: phase === 'finished' ? this.results() : null,
    }
    this.options.onHud(hud)
  }

  private results(): NonNullable<Hud['results']> {
    return [...this.race.racers]
      .sort((a, b) => a.place - b.place)
      .map((r: Racer) => ({ name: r.name, place: r.place, time: r.finishTime, isPlayer: r.isPlayer, color: r.color, finished: r.finished }))
  }

  dispose(): void {
    cancelAnimationFrame(this.raf)
    window.removeEventListener('resize', this.onResize)
    this.controls.dispose()
    this.audio.dispose()
    this.world.dispose()
  }

  get element(): HTMLCanvasElement {
    return this.canvas
  }
}
