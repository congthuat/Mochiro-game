// The game loop: reads the controls, runs the race in fixed steps, draws it, and tells the screen
// (through plain callbacks) what to show. React never sits inside the loop.
import { speedOf, TIER_TIMES, type CarStats } from './car'
import { Controls } from './input'
import type { ItemKind } from './items'
import { quantise, RunRecorder, simulate, trialRace } from './replay'
import { CARS, GLASS_TINTS, PREMIUM_PAINTS, STRIPES, loadGarage, paintColour, saveGarage, styleFinish, type Garage } from './cars'
import { Race, STEP_DT, type Racer, type RaceEvents, type RacerSpec } from './race'
import { SpeedAudio } from './audio'
import { Track, TRACKS, sakuraTrack } from './track'
import { SpeedWorld, type Quality } from './world'
import { loadCars, pickRivals } from './car-model'

export type Mode = 'speed' | 'items' | 'trial'

export interface Hud {
  mode: Mode
  track: string
  item: ItemKind | null
  /** A rocket is on its way to you (nearer than about 60 m). */
  threat: boolean
  phase: 'menu' | 'countdown' | 'racing' | 'finished'
  /** The race is frozen by the pause menu: no steps run and the clock does not move. */
  paused: boolean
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
  /** Boost chain links, 0..3. */
  chain: number
  time: number
  lapTime: number
  bestLap: number | null
  /** The time of the best time trial (the ghost you race), or null. */
  ghostTime: number | null
  /** A short message that flashes (e.g. the boost just earned), and a counter so the same one can flash twice. */
  flash: string
  /** An i18n key for the flash instead of `flash` ('' when the plain text is used). */
  flashKey: string
  flashId: number
  wrongWay: boolean
  results: { name: string; place: number; time: number; isPlayer: boolean; color: string; finished: boolean }[] | null
  /** Minimap: the track outline normalised to 0..100, and where every car is on it. */
  map: { path: string; dots: { x: number; y: number; color: string; isPlayer: boolean }[] }
}

const NAMES = ['Kiki', 'Sora', 'Bảo', 'Lina', 'Hugo', 'Mimi']
const COLOURS = ['#ff4d6d', '#4dabf7', '#ffd43b', '#69db7c', '#b197fc', '#ff922b']

export interface GameOptions {
  /** A race the player finished (for the quests and the level). */
  onRaceDone?: (race: { track: string; mode: string; place: number; total: number }) => void
  quality: Quality
  track?: string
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
  /** Dev: runs the race faster than real time (for checks that wait for a finish). */
  timeScale = 1
  private mode: 'menu' | 'race' = 'menu'
  private kind: Mode = 'speed'
  private lastEmit = 0
  private lapStart = 0
  private lastLap = 0
  private bestLap: number | null = null
  private flash = ''
  private flashKey = ''
  private flashId = 0
  private paused = false
  /** The "use your item first" reminder is shown once ever (localStorage), never spammed. */
  private itemFullHintShown = (() => {
    try {
      return localStorage.getItem('mochiro.speed.itemFullHint') === '1'
    } catch {
      return false
    }
  })()
  private lastCount = 99
  private lastTier = 0
  private finishedAt = 0
  private readonly onResize = () => this.world.resize()
  private bestKey: string
  /** The best time trial so far: ten samples a second of x, z and heading. */
  private ghost: { time: number; pts: number[] } | null = null
  /** The track being raced. */
  get trackId(): string {
    return this.track.def.id
  }

  private trace: number[] = []
  private recorder = new RunRecorder()
  private ghostKey: string
  private mapCache: { track: string; path: string; minX: number; minZ: number; scale: number } | null = null
  private disposed = false

  constructor(canvas: HTMLCanvasElement, options: GameOptions) {
    this.canvas = canvas
    this.options = options
    this.track = new Track(TRACKS[options.track ?? 'sakura']?.() ?? sakuraTrack())
    this.bestKey = `mochiro.speed.best.${this.track.def.id}`
    this.ghostKey = `mochiro.speed.ghost.${this.track.def.id}`
    this.loadRecords()
    this.world = new SpeedWorld(canvas, this.track, options.quality)
    this.controls.onPause = () => this.togglePause()
    if (import.meta.env.DEV) (window as unknown as { __speed?: SpeedGame }).__speed = this
    this.buildRace()
    window.addEventListener('resize', this.onResize)
    this.raf = requestAnimationFrame(this.frame)
  }

  /** The car, paint and stripe the player has picked in the garage. */
  garage: Garage = loadGarage()

  /** Changes the player's car (and so its stats and body) and puts it back on the grid. */
  setGarage(next: Garage): void {
    this.paused = false
    this.garage = next
    saveGarage(next)
    this.buildRace()
    if (this.world.orbit) this.world.showGarageCar(next.car)
    this.emit(true)
  }

  /** The garage view: the camera walks round the player's car. */
  setGarageView(on: boolean): void {
    this.world.setOrbit(on, this.garage.car)
  }

  private buildRace(): void {
    const laps = this.options.laps ?? 3
    const specs: RacerSpec[] = []
    // Five other cars from the garage, a different five each race. Their models load now; the grid is drawn with plain cars until they are here.
    const rivals = this.kind === 'trial' ? [] : pickRivals(this.garage.car, 5)
    void loadCars([this.garage.car, ...rivals]).then(() => {
      if (!this.disposed) this.world.reset()
    })
    // A time trial is you alone on the road; the other modes have five rivals.
    for (let i = 0; i < (this.kind === 'trial' ? 0 : 5); i += 1) {
      // Rivals are a touch slower than the garage cars (44.2-46 top): the player wins by driving, not by stats.
      const stats: CarStats = { top: 44 + i * 0.55, accel: 15 + i * 0.45, grip: 1, nitroFill: 1 }
      specs.push({ name: NAMES[i], color: COLOURS[i], stats, body: rivals[i], stripe: STRIPES[(i * 2 + 1) % STRIPES.length] })
    }
    const mine = { name: this.options.playerName || 'You', color: paintColour(this.garage.paint), finish: PREMIUM_PAINTS[this.garage.paint] ?? styleFinish(this.garage.finishStyle, paintColour(this.garage.paint)), body: this.garage.car, stripe: this.garage.stripe, livery: this.garage.livery, glass: GLASS_TINTS.find((g) => g.id === this.garage.glass), underglow: this.garage.underglow }
    specs.splice(Math.min(3, specs.length), 0, { ...mine, stats: { ...CARS[this.garage.car] }, player: true })
    const events: RaceEvents = {
      // No "ITEM!" flash: the big translucent E key on screen is the pickup signal.
      onFull: (r) => {
        // One item at a time. Remind the player how to use the held item only the first
        // time ever; after that the big E key stays as the quiet, permanent hint.
        if (!r.isPlayer || this.itemFullHintShown) return
        this.itemFullHintShown = true
        try {
          localStorage.setItem('mochiro.speed.itemFullHint', '1')
        } catch {
          /* storage unavailable: the in-memory flag still stops repeats this session */
        }
        this.say('', 'speed.itemFull')
      },
      onReset: (r) => {
        if (r.isPlayer) this.say('BACK ON ROAD')
      },
      onHit: (r, kind, blocked) => {
        if (r.isPlayer) this.say(blocked ? 'BLOCKED!' : kind === 'slick' ? 'SLIPPERY!' : 'HIT!')
      },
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
        if (!r.isPlayer) return
        this.finishedAt = performance.now()
        this.options.onRaceDone?.({ track: this.track.def.id, mode: this.kind, place: this.kind === 'trial' ? 1 : Math.max(1, r.place), total: this.kind === 'trial' ? 1 : this.race.racers.length })
        // A time trial's best run is kept to race against next time.
        if (this.kind === 'trial' && (!this.ghost || r.finishTime < this.ghost.time)) {
          this.ghost = { time: r.finishTime, pts: this.trace.map((n) => Math.round(n * 100) / 100) }
          try {
            localStorage.setItem(this.ghostKey, JSON.stringify(this.ghost))
          } catch {
            /* too big or no storage: the best time is still shown */
          }
        }
      },
    }
    // A time trial is built by the code the server runs again to check it; the others are only for fun.
    const trial = this.kind === 'trial' ? trialRace(this.track.def.id, this.garage.car, events, mine) : null
    this.race = trial ?? new Race(this.track, specs, laps, 20260101, events, this.kind === 'items')
    this.recorder = new RunRecorder()
    this.trace = []
    this.lapStart = 0
    this.lastLap = 0
    this.lastCount = 99
    this.finishedAt = 0
    this.world.reset()
  }

  private say(text: string, key = ''): void {
    this.flash = text
    this.flashKey = key
    this.flashId += 1
  }

  /** Freezes or resumes the race. While paused no steps run, so the clock, the bots and the
      recording all stand still; resuming continues exactly where it stopped. */
  setPaused(on: boolean): void {
    if (on && (this.mode !== 'race' || this.race.phase === 'finished' || this.race.player.finished)) return
    if (this.paused === on) return
    this.paused = on
    this.acc = 0
    if (on) this.audio.update(0, 0, false, false)
    this.emit(true)
  }

  togglePause(): void {
    this.setPaused(!this.paused)
  }

  /** Reads the best lap and the best time trial of the current track. */
  private loadRecords(): void {
    this.bestKey = `mochiro.speed.best.${this.track.def.id}`
    this.ghostKey = `mochiro.speed.ghost.${this.track.def.id}`
    try {
      const raw = localStorage.getItem(this.ghostKey)
      const parsed = raw ? (JSON.parse(raw) as { time: number; pts: number[] }) : null
      this.ghost = parsed && Array.isArray(parsed.pts) && parsed.time > 0 ? parsed : null
    } catch {
      this.ghost = null
    }
    try {
      const saved = Number(localStorage.getItem(this.bestKey))
      this.bestLap = saved > 0 ? saved : null
    } catch {
      this.bestLap = null
    }
  }

  /** Puts the cars on another track (the scenery behind the menu changes with it). */
  setTrack(id: string): void {
    const make = TRACKS[id]
    if (!make || id === this.track.def.id) return
    this.paused = false
    this.track = new Track(make())
    this.world.setTrack(this.track)
    this.loadRecords()
    this.buildRace()
    this.emit(true)
  }

  /** Starts the countdown. */
  begin(kind: Mode = this.kind): void {
    this.paused = false
    this.acc = 0
    this.kind = kind
    this.audio.start()
    this.buildRace()
    this.mode = 'race'
    this.emit(true)
  }

  /** Back to the grid, before the lights. */
  toMenu(): void {
    this.paused = false
    this.acc = 0
    this.mode = 'menu'
    this.buildRace()
    this.emit(true)
  }

  /** Plays the recording of another driver's run (the board's) and shows it as the ghost of this track. Null when it cannot be played. */
  setGhostRun(runs: number[], car: string): number | null {
    const played = simulate(this.track.def.id, car, runs, true)
    if (!played?.finished || played.trace.length < 12) return null
    this.ghost = { time: played.time, pts: played.trace }
    this.emit(true)
    return played.time
  }

  /** The finished time trial, ready to send to the server: null until you cross the line in that mode. */
  getRun(): { track: string; car: string; time: number; bestLap: number | null; runs: number[] } | null {
    const p = this.race.player
    if (this.kind !== 'trial' || !p.finished) return null
    return { track: this.track.def.id, car: this.garage.car, time: p.finishTime, bestLap: this.bestLap, runs: this.recorder.result() }
  }

  setMuted(muted: boolean): void {
    this.audio.setMuted(muted)
  }

  private frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame)
    const dt = Math.min(0.05, (now - (this.last || now)) / 1000)
    this.last = now
    if (this.paused) {
      // Frozen: draw the same moment, keep the engine quiet, record nothing.
      this.audio.update(0, 0, false, false)
      this.world.render(this.race, 0, this.ghostPose())
      this.emit(false)
      return
    }
    if (this.mode === 'race') {
      this.acc += dt * this.timeScale
      let guard = 0
      while (this.acc >= STEP_DT && guard < 5 * Math.ceil(this.timeScale)) {
        const input = quantise(this.autopilot ? this.race.autoDrive(this.race.player) : this.controls.read())
        if (!this.race.player.finished) this.recorder.push(input)
        const before = this.race.player.car
        const tier = before.tier
        const boostWas = before.boostTime > 0
        this.race.step(input)
        const car = this.race.player.car
        if (tier > 0 && !car.drifting && car.boostTime > 0 && !boostWas) this.say(['', 'MINI TURBO', 'SUPER TURBO', 'ULTRA TURBO'][tier])
        if (car.nitroOn && car.double && this.flash !== 'DOUBLE BOOST') this.say('DOUBLE BOOST')
        if (car.tier !== this.lastTier) this.lastTier = car.tier
        if (this.kind === 'trial' && this.race.phase === 'racing' && !this.race.player.finished && Math.round(this.race.time * 60) % 6 === 0) this.trace.push(car.x, car.z, car.heading)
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
    this.world.render(this.race, dt, this.ghostPose())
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
    const items = this.race.items
    const hud: Hud = {
      mode: this.kind,
      track: this.track.def.id,
      item: p.item,
      threat: !!items && items.threat(p.id, this.race.racers) < 60,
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
      chain: c.chain,
      time: Math.max(0, this.race.time),
      lapTime: p.finished ? this.lastLap : Math.max(0, this.race.time - this.lapStart),
      bestLap: this.bestLap,
      ghostTime: this.ghost?.time ?? null,
      flash: this.flash,
      flashKey: this.flashKey,
      flashId: this.flashId,
      paused: this.paused,
      wrongWay: racing && this.race.phase === 'racing' && align < -0.2 && speedOf(c) > 6,
      results: phase === 'finished' ? this.results() : null,
      map: this.minimap(),
    }
    this.options.onHud(hud)
  }

  private minimap(): Hud['map'] {
    if (!this.mapCache || this.mapCache.track !== this.track.def.id) {
      const pts = this.track.samples.filter((_, i) => i % 4 === 0).map((s) => s.p)
      const minX = Math.min(...pts.map((p) => p.x))
      const maxX = Math.max(...pts.map((p) => p.x))
      const minZ = Math.min(...pts.map((p) => p.z))
      const maxZ = Math.max(...pts.map((p) => p.z))
      const scale = 92 / Math.max(maxX - minX, maxZ - minZ)
      const path = pts.map((p) => `${(4 + (p.x - minX) * scale).toFixed(1)},${(4 + (p.z - minZ) * scale).toFixed(1)}`).join(' ')
      this.mapCache = { track: this.track.def.id, path, minX, minZ, scale }
    }
    const c = this.mapCache
    return {
      path: c.path,
      dots: this.race.racers.map((r) => ({ x: 4 + (r.car.x - c.minX) * c.scale, y: 4 + (r.car.z - c.minZ) * c.scale, color: r.color, isPlayer: r.isPlayer })),
    }
  }

  /** Where the best run was at this moment of the race (null outside a time trial or before the start). */
  private ghostPose(): { x: number; z: number; heading: number } | null {
    if (this.kind !== 'trial' || this.mode !== 'race' || !this.ghost || this.race.time < 0) return null
    const f = this.race.time * 10
    const i = Math.floor(f)
    const pts = this.ghost.pts
    if ((i + 1) * 3 + 2 >= pts.length) return null
    const k = f - i
    const a = i * 3
    let dh = pts[a + 5] - pts[a + 2]
    while (dh > Math.PI) dh -= Math.PI * 2
    while (dh < -Math.PI) dh += Math.PI * 2
    return { x: pts[a] + (pts[a + 3] - pts[a]) * k, z: pts[a + 1] + (pts[a + 4] - pts[a + 1]) * k, heading: pts[a + 2] + dh * k }
  }

  private results(): NonNullable<Hud['results']> {
    return [...this.race.racers]
      .sort((a, b) => a.place - b.place)
      .map((r: Racer) => ({ name: r.name, place: r.place, time: r.finishTime, isPlayer: r.isPlayer, color: r.color, finished: r.finished }))
  }

  dispose(): void {
    this.disposed = true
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
