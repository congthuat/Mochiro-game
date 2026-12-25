// The game loop: reads the controls, runs the race in fixed steps, draws it, and tells the screen
// (through plain callbacks) what to show. React never sits inside the loop.
import { speedOf, TIER_TIMES, type CarStats } from './car'
import { Controls } from './input'
import type { ItemKind } from './items'
import { offlineRace, quantise, RunRecorder, simulate } from './replay'
import { CARS, GLASS_TINTS, PREMIUM_PAINTS, STRIPES, loadGarage, paintColour, saveGarage, styleFinish, type Garage } from './cars'
import { Race, STEP_DT, COUNTDOWN, type Difficulty, type Racer, type RaceEvents, type RacerControl, type RacerSpec } from './race'
import { SpeedAudio, type AudioScene, type CueName } from './audio'
import { Track, TRACKS, sakuraTrack } from './track'
import { SpeedWorld, CAMERA_MODES, type CameraMode, type PoseInterp, type Quality, type RenderPose } from './world'
import { DriftScore, DRIFT_GRACE, type DriftEvent } from './drift-score'
import { loadCars, loadGarageCar, modelState, modelsProgress, subscribeModels } from './car-model'
import type { CarSnapshot, ItemEvent, OnlineSyncState, RoomSnapshot, RoomStatus } from '../net/online'

export type Mode = 'speed' | 'items' | 'trial' | 'drift'
export type { Difficulty }
/** Drift practice runs against the clock, not the lap counter. */
export const DRIFT_PRACTICE_SECONDS = 120
export type { CameraMode }

export interface Hud {
  mode: Mode
  track: string
  item: ItemKind | null
  /** A rocket is on its way to you (nearer than about 60 m). */
  threat: boolean
  /** Seconds until that rocket reaches you at the current closing speed (null: none coming). */
  threatIn: number | null
  /** A bomb or slick sits in your lane just ahead (metres, null: clear). */
  hazardAhead: number | null
  /** Playtest meter: smoothed fps, median + p95 frame time (ms), render scale. */
  perf: { fps: number; frameMs: number; p95Ms: number; scale: number }
  phase: 'menu' | 'countdown' | 'racing' | 'finished'
  /** A vehicle model is still streaming in. `showcase`: the pedestal is
   *  empty under a loading silhouette. `switch`: the old car stays while the
   *  new one loads (small indicator). `race`: the pre-race loading gate —
   *  the countdown has not started. `online`: a small pill, the room's clock
   *  cannot wait. Null when everything on screen is the real model. */
  loading: { kind: 'showcase' | 'switch' | 'race' | 'online'; car: string; progress: number; failed: boolean } | null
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
  /** The online room this race belongs to, or null offline. Full standings live in the room snapshot. */
  online: { seat: string; isHost: boolean; status: RoomStatus } | null
  /** The race camera in use (C key / on-screen button cycles it). */
  camera: CameraMode
  /**
   * Drift score: the pending chain, the banked total, the boost-chain
   * multiplier paying right now, the grace left before the chain banks
   * (0..1), the last bank/loss popup, and this track's personal records.
   * Style points only — no Gold, never sent to the server.
   */
  drift: {
    pending: number
    total: number
    mult: number
    grace: number
    event: DriftEvent | null
    bestChain: number
    bestTotal: number | null
    newBest: boolean
  }
  /** Minimap: the track outline normalised to 0..100, and where every car is on it. */
  map: { path: string; dots: { x: number; y: number; color: string; isPlayer: boolean }[] }
}

export interface GameOptions {
  /** A race the player finished (for the quests and the level). */
  onRaceDone?: (race: { track: string; mode: string; place: number; total: number; car: string; runs: number[]; difficulty: Difficulty }) => void
  quality: Quality
  track?: string
  laps?: number
  playerColor?: string
  playerName?: string
  onHud: (hud: Hud) => void
}

/** One car on an online grid, in grid order. A bot's `seat` is its bot id, as in `room.botStates`. */
export interface OnlineRacerInit {
  seat: string | null
  name: string
  look: Garage
  control: RacerControl
}

export interface StartOnlineOptions {
  track: string
  mode: 'speed' | 'items'
  seed: number | null
  /** Server time (ms) the lights go out, from the room. */
  goAtServerMs: number
  /** The room client's server clock (`OnlineRoom.serverNow`, bound). */
  serverNow: () => number
  /** This machine simulates the bots. Kept current afterwards by `applyOnline` / `setOnlineHost`. */
  isHost: boolean
  laps?: number
  racers: OnlineRacerInit[]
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
  /**
   * Render interpolation: each car's pose before the last fixed step, and how far the
   * render clock sits between that step and the current one. The world draws cars
   * between the two, so a 120/144 Hz screen no longer shows alternate still frames.
   */
  private readonly prevPoses = new Map<number, RenderPose>()
  private alpha = 1
  /** Dev: lets the AI drive the player's car. */
  autopilot = false
  /** Dev: runs the race faster than real time (for checks that wait for a finish). */
  timeScale = 1
  private mode: 'menu' | 'loading' | 'race' = 'menu'
  /** The garage car being switched to while its model streams: the old car
   *  stays on the pedestal until the new one is really here. */
  private pendingShowcase: { garage: Garage; preview: boolean; token: number } | null = null
  private showcaseToken = 0
  /** The pre-race loading gate: countdown starts when the grid's models are
   *  in, or at the deadline (a failed rival then stands in plainly). */
  private gate: { token: number; ids: string[]; timer: number } | null = null
  private gateToken = 0
  private lastLoadEmit = 0
  private kind: Mode = 'speed'
  /** Rival strength for offline races (the ticket carries the same choice). */
  private difficulty: Difficulty = 'normal'
  /** Short-race override (onboarding first race, garage test drive): 1 lap.
   *  Null is the standard race. Such races never claim Gold. */
  private lapsOverride: number | null = null
  /** The offline race's seed: issued with the server ticket, or local for a guest race. */
  private raceSeed = 20260101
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
  /** Frame-time samples for dynamic resolution (see frame()). */
  private frameTimes: number[] = []
  private pixelScale = 1
  /** Ring of recent raw frame times (s) for the playtest meter; refreshed ~2x/s. */
  private perfSamples: number[] = []
  private perfCache = { fps: 0, frameMs: 0, p95Ms: 0, scale: 1 }
  private perfAt = 0
  /** Consecutive fast windows since the last scale change (see adaptResolution). */
  private fastWindows = 0
  /** One-lesson-at-a-time onboarding, retired forever once demonstrated. */
  private lessons = (() => {
    try {
      const raw = JSON.parse(localStorage.getItem('mochiro.speed.lessons') || '{}') as Record<string, boolean>
      return { drive: !!raw.drive, drift: !!raw.drift, nitro: !!raw.nitro, item: !!raw.item }
    } catch {
      return { drive: false, drift: false, nitro: false, item: false }
    }
  })()
  private lessonAt = 0
  private stuckFor = 0
  private stuckHintAt = -99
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

  /** True from the loading gate to the results; the lobby showcase stays off meanwhile. */
  get isRacing(): boolean {
    return this.mode !== 'menu'
  }

  private trace: number[] = []
  private recorder = new RunRecorder()
  /** The online race in progress, or null. While set: no pause, no recorder, no offline rewards. */
  private online: {
    seat: string
    isHost: boolean
    goAt: number
    serverNow: () => number
    status: RoomStatus
    results: RoomSnapshot['results']
    itemQueue: ItemEvent[]
  } | null = null
  /** Item events used here, counting up for the whole tab session (kept in
   *  sessionStorage, so a refresh mid-room does not restart the count and
   *  have every event dropped as a duplicate). The room client also
   *  renumbers above whatever the server last acknowledged for the seat. */
  private onlineItemSeq = (() => {
    try {
      // Seeded from the clock as well as the stored counter: even a tab
      // whose session storage was cleared cannot reissue an id the room
      // already saw from this seat (the server drops those as resends).
      return Math.max(Math.floor(Date.now() / 1000), Math.floor(Number(sessionStorage.getItem('mochiro.speed.itemSeq')) || 0))
    } catch {
      return 0
    }
  })()
  /** Item events already applied, keyed seat:clientId — the same event can
   *  arrive over the WebSocket relay and again in an HTTP snapshot. */
  private readonly seenItemEvents = new Set<string>()
  private ghostKey: string
  /** The local player's drift score this race, and this track's personal best. */
  private readonly driftScore = new DriftScore()
  private driftBest: { total: number; chain: number } | null = null
  private driftNewBest = false
  private lastDriftEventSeq = 0
  private mapCache: { track: string; path: string; minX: number; minZ: number; scale: number } | null = null
  private disposed = false

  constructor(canvas: HTMLCanvasElement, options: GameOptions) {
    this.canvas = canvas
    this.options = options
    this.track = new Track(TRACKS[options.track ?? 'sakura']?.() ?? sakuraTrack())
    this.bestKey = `mochiro.speed.best.${this.track.def.id}`
    // Physics retuned 2026-12-25 (drift/nitro/bots/items): a ghost recorded
    // before that still drives its recorded line, but its pace is no longer
    // comparable — and a board ghost replayed from inputs will finish at a
    // different time than the board shows. New trials overwrite it.
    this.ghostKey = `mochiro.speed.ghost.${this.track.def.id}`
    this.loadRecords()
    this.world = new SpeedWorld(canvas, this.track, options.quality)
    // The saved camera choice, applied before the first frame (no swoop on load).
    try {
      const saved = localStorage.getItem('mochiro.speed.camera')
      if (saved && (CAMERA_MODES as string[]).includes(saved)) this.world.setCameraMode(saved as CameraMode, true)
    } catch {
      /* the far chase camera it is */
    }
    this.controls.onPause = () => this.togglePause()
    this.controls.onCamera = () => this.cycleCamera()
    // Model loads move the loading UI; the views swap themselves in place.
    subscribeModels(() => {
      // The first load starts inside buildRace, before the race exists.
      if (this.disposed || !this.race) return
      const now = performance.now()
      if (now - this.lastLoadEmit < 120) return
      this.lastLoadEmit = now
      this.emit(true)
    })
    if (import.meta.env.DEV) (window as unknown as { __speed?: SpeedGame }).__speed = this
    this.buildRace()
    window.addEventListener('resize', this.onResize)
    this.raf = requestAnimationFrame(this.frame)
  }

  /** The car, paint and stripe the player has picked in the garage. */
  garage: Garage = loadGarage()


  /**
   * Changes the player's car (and so its stats and body) and puts it back on
   * the grid. A colour-only change repaints the existing view instead of
   * rebuilding the grid, and mid-race nothing rebuilds at all: the new
   * choice is saved and applies from the next race. `save: false` is the
   * ownership sanitiser applying a temporary free car without overwriting
   * the player's saved choice.
   */
  setGarage(next: Garage, save = true): void {
    const sameCar = next.car === this.garage.car
    // A previewed car sits in the grid while this.garage still holds the main
    // car, so "unchanged" must also mean the grid really shows the main car —
    // otherwise leaving the garage keeps the preview on the home showcase.
    const unchanged =
      JSON.stringify(next) === JSON.stringify(this.garage) && this.race?.player.body === next.car && !this.pendingShowcase?.preview
    this.garage = next
    if (save) saveGarage(next)
    if (unchanged) return
    if (this.online || this.mode !== 'menu') return
    // Choosing the main car cancels a preview still waiting on its model:
    // otherwise the preview lands later and the grid shows a car the label
    // no longer names.
    if (this.pendingShowcase?.preview) {
      this.pendingShowcase = null
      this.showcaseToken += 1
    }
    if (this.pendingShowcase && !this.pendingShowcase.preview && next.car === this.pendingShowcase.garage.car) {
      this.pendingShowcase.garage = next
      this.emit(true)
      return
    }
    if (sameCar && this.repaint(next)) {
      this.emit(true)
      return
    }
    // In the studio the old car stays on the pedestal until the new one's
    // model is really here — no empty plinth, no box car, just a small
    // "loading" pill naming the car on its way.
    if (this.deferShowcase(next, false)) return
    this.pendingShowcase = null
    this.showcaseToken += 1
    this.paused = false
    this.buildRace()
    if (this.world.orbit) this.world.showGarageCar(next.car)
    this.emit(true)
  }

  /** Waits for a showcase car's model before swapping it in. False when the
   *  swap can happen now (already loaded, failed for real, or not in the studio). */
  private deferShowcase(next: Garage, preview: boolean): boolean {
    if (!this.world.orbit || next.car === this.race?.player.body) return false
    const state = modelState(next.car, 'garage')
    if (state.status === 'ready' || state.status === 'failed') return false
    const token = ++this.showcaseToken
    this.pendingShowcase = { garage: next, preview, token }
    this.watchPending(token)
    this.emit(true)
    return true
  }

  private watchPending(token: number): void {
    const pending = this.pendingShowcase
    if (!pending || pending.token !== token) return
    const car = pending.garage.car
    const apply = (): void => {
      if (this.disposed || this.pendingShowcase?.token !== token) return
      if (modelState(car, 'garage').status !== 'ready') {
        this.emit(true)
        return
      }
      const next = this.pendingShowcase.garage
      const preview = this.pendingShowcase.preview
      this.pendingShowcase = null
      if (preview) {
        const chosen = this.garage
        this.garage = next
        this.buildRace()
        this.garage = chosen
      } else {
        this.buildRace()
      }
      if (this.world.orbit) this.world.showGarageCar(next.car)
      this.emit(true)
    }
    // The race-size model is enough to swap (the full-size one upgrades in
    // place after); if that size fails, the garage size may still land.
    void loadCars([car]).then(apply)
    void loadGarageCar(car).then(apply)
  }

  /** Starts these cars' race models coming (online lobby, quick-race screen). */
  preloadCars(ids: string[]): void {
    void loadCars(ids)
  }

  /** The whole current grid, rivals included (the quick-race screen). */
  preloadGrid(): void {
    void loadCars(this.race.racers.map((r) => r.body))
  }

  /** The loading screen's retry: re-ask for whatever is missing. */
  retryModels(): void {
    if (this.pendingShowcase) this.watchPending(this.pendingShowcase.token)
    if (this.gate) this.watchGate(this.gate.token)
    else if (this.world.orbit) this.world.showGarageCar(this.race.player.body)
    else void loadCars(this.race.racers.map((r) => r.body))
    this.emit(true)
  }

  /** Repaints the player's car in place and updates its spec; false = rebuild. */
  private repaint(next: Garage): boolean {
    const player = this.race?.player
    if (!player || player.body !== next.car) return false
    player.color = paintColour(next.paint)
    player.finish = PREMIUM_PAINTS[next.paint] ?? styleFinish(next.finishStyle, paintColour(next.paint))
    player.stripe = next.stripe
    player.livery = next.livery
    player.glass = GLASS_TINTS.find((g) => g.id === next.glass)
    player.underglow = next.underglow
    return this.world.recolourPlayer(
      { paint: player.color, rims: next.stripe, finish: player.finish, glass: player.glass, livery: next.livery },
      player.id,
    )
  }

  /** Shows a vehicle in the garage without choosing it: a locked vehicle can be
      looked at, painted and sat in, but it is never saved or raced until bought. */
  previewGarage(next: Garage): void {
    if (this.online || this.mode !== 'menu') return
    if (this.pendingShowcase?.preview && next.car === this.pendingShowcase.garage.car) {
      this.pendingShowcase.garage = next
      this.emit(true)
      return
    }
    if (next.car === this.race?.player.body && this.repaint(next)) {
      this.pendingShowcase = null
      this.showcaseToken += 1
      if (this.world.orbit) this.world.showGarageCar(next.car)
      this.emit(true)
      return
    }
    if (this.deferShowcase(next, true)) return
    this.pendingShowcase = null
    this.showcaseToken += 1
    const chosen = this.garage
    this.garage = next
    this.buildRace()
    this.garage = chosen
    if (this.world.orbit) this.world.showGarageCar(next.car)
    this.emit(true)
  }

  /** The settings screen's reduce-motion choice, into world and audio. */
  setReduceMotion(on: boolean): void {
    this.world.setReduceMotion(on)
    this.audio.setReduceMotion(on)
  }

  /** Next race camera (far chase / near chase / cockpit / hood), remembered for next time. */
  cycleCamera(): void {
    const mode = this.world.cycleCamera()
    try {
      localStorage.setItem('mochiro.speed.camera', mode)
    } catch {
      /* the choice still holds for this session */
    }
    this.audio.unlock()
    this.audio.cue('click')
    this.emit(true)
  }

  /** The garage view: the camera walks round the player's car. */
  setGarageView(on: boolean): void {
    this.world.setOrbit(on, this.garage.car)
  }

  /** The Speed home showcase: the player's car in the studio,
      turning slowly (spin 0 when reduced motion asks for stillness). */
  setShowcaseView(on: boolean, spin = 0.14): void {
    this.world.setOrbit(on, this.garage.car, 'home', spin)
  }

  /** Picks a race camera by name (the settings screen), remembered like the C key. */
  setCamera(mode: CameraMode): void {
    this.world.setCameraMode(mode)
    try {
      localStorage.setItem('mochiro.speed.camera', mode)
    } catch {
      /* the choice still holds for this session */
    }
    this.emit(true)
  }

  private buildRace(): void {
    const laps = this.kind === 'drift' ? 99 : (this.lapsOverride ?? 3)
    // Only the player's model loads now: in the lobby the rivals are not on
    // screen, and five rival GLBs (~4 MB) used to compete with the showcase car
    // for the same connection — that is why the box car sat on the pedestal for
    // seconds. Rivals load at the quick-race screen / the loading gate.
    void loadCars([this.garage.car])
    const mine = { name: this.options.playerName || 'You', color: paintColour(this.garage.paint), finish: PREMIUM_PAINTS[this.garage.paint] ?? styleFinish(this.garage.finishStyle, paintColour(this.garage.paint)), body: this.garage.car, stripe: this.garage.stripe, livery: this.garage.livery, glass: GLASS_TINTS.find((g) => g.id === this.garage.glass), underglow: this.garage.underglow }
    const events = this.makeEvents(laps)
    // Every offline mode is built by the code the server runs again to check the
    // recording: the seed (issued with the race ticket) fixes the rival grid,
    // their habits and the item boxes, so the replay learns the real place.
    this.race = offlineRace(this.track.def.id, this.kind, this.garage.car, this.raceSeed, events, mine, this.difficulty, laps) ?? new Race(this.track, [{ ...mine, stats: { ...CARS[this.garage.car] }, player: true }], laps, this.raceSeed, events, false)
    this.driftScore.reset()
    this.driftNewBest = false
    this.recorder = new RunRecorder()
    this.trace = []
    this.lapStart = 0
    this.lastLap = 0
    this.lastCount = 99
    this.finishedAt = 0
    this.world.reset()
  }

  /** The race's feedback wiring. Online races share it, minus the records and the offline rewards. */
  private makeEvents(laps: number): RaceEvents {
    return {
      // No "ITEM!" flash: the big translucent E key on screen is the pickup signal.
      onPickup: (r) => {
        if (r.isPlayer) this.audio.cue('pickup')
      },
      onFull: (r) => {
        // One item at a time. The refusal buzz sounds every time; the written reminder
        // of how to use the held item shows only the first time ever, after which the
        // big E key stays as the quiet, permanent hint.
        if (!r.isPlayer) return
        this.audio.cue('full')
        if (this.itemFullHintShown) return
        this.itemFullHintShown = true
        try {
          localStorage.setItem('mochiro.speed.itemFullHint', '1')
        } catch {
          /* storage unavailable: the in-memory flag still stops repeats this session */
        }
        this.say('', 'speed.itemFull')
      },
      onReset: (r) => {
        if (!r.isPlayer) return
        this.driftScore.lose()
        this.audio.cue('reset')
        this.say('', 'flash:backOnRoad')
      },
      // A hard wall hit loses the pending drift chain — the same hit that
      // forfeits the drift boost. A light scrape keeps both.
      onWallHit: (r, hard) => {
        if (r.isPlayer && hard > 0.2) this.driftScore.lose()
      },
      onHit: (r, kind, blocked) => {
        if (!r.isPlayer) return
        if (!blocked) this.driftScore.lose()
        this.audio.cue(blocked ? 'blocked' : kind === 'slick' ? 'hitSlick' : 'hit')
        this.say('', blocked ? 'flash:blocked' : kind === 'slick' ? 'flash:slippery' : 'flash:hit')
      },
      onBump: (r, hard) => {
        if (r.isPlayer) this.audio.cue('bump', hard)
      },
      onLap: (r, lap) => {
        if (!r.isPlayer) return
        const t = this.race.time - this.lapStart
        this.lastLap = t
        this.lapStart = this.race.time
        // An online lap is not a record: other cars and their items are in it.
        if (!this.online && (this.bestLap === null || t < this.bestLap)) {
          this.bestLap = t
          try {
            localStorage.setItem(this.bestKey, String(t))
          } catch {
            /* ignore */
          }
        }
        if (lap < laps) {
          // Crossing into the last lap gets the bigger sting (and the music steps up).
          this.audio.cue(lap === laps - 1 && laps > 1 ? 'finalLap' : 'lap')
          this.say('', `flash:lap:${lap + 1}`)
        }
      },
      onFinish: (r) => {
        if (!r.isPlayer) return
        this.controls.resetTouch()
        // The finish line banks whatever chain is still pending, and the
        // race total is measured against this track's personal best.
        this.driftScore.bank()
        this.recordDriftBest()
        this.audio.cue('finish')
        this.finishedAt = performance.now()
        // No offline quests/level for an online race; the room's results are its record.
        if (!this.online) this.options.onRaceDone?.({ track: this.track.def.id, mode: this.kind, place: this.kind === 'trial' ? 1 : Math.max(1, r.place), total: this.kind === 'trial' ? 1 : this.race.racers.length, car: this.garage.car, runs: this.recorder.result(), difficulty: this.difficulty })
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
      // Online, a bomb/slick/rocket the local car uses is queued for the next sync, so every
      // other machine spawns it in its own simulation. Shield and gas stay on this machine.
      onFire: (r, kind) => {
        if (r.isPlayer) this.retireLesson('item')
        if (r.isPlayer) {
          const cue: CueName =
            kind === 'bomb' ? 'useBomb' : kind === 'slick' ? 'useSlick' : kind === 'shield' ? 'useShield' : kind === 'gas' ? 'useGas' : 'useRocket'
          this.audio.cue(cue)
        }
        if (!this.online || !r.isPlayer || (kind !== 'bomb' && kind !== 'slick' && kind !== 'rocket')) return
        const c = r.car
        const fx = Math.sin(c.heading)
        const fz = Math.cos(c.heading)
        const ahead = kind === 'rocket' ? 3 : -4.2
        this.onlineItemSeq += 1
        try {
          sessionStorage.setItem('mochiro.speed.itemSeq', String(this.onlineItemSeq))
        } catch {
          /* the room client's server-side renumbering still protects us */
        }
        this.online.itemQueue.push({
          id: this.onlineItemSeq,
          kind,
          x: Math.round((c.x + fx * ahead) * 100) / 100,
          z: Math.round((c.z + fz * ahead) * 100) / 100,
          h: Math.round(c.heading * 1000) / 1000,
          t: Math.round(this.race.time * 1000) / 1000,
        })
      },
    }
  }

  private say(text: string, key = ''): void {
    this.flash = text
    this.flashKey = key
    this.flashId += 1
  }

  /** Freezes or resumes the race. While paused no steps run, so the clock, the bots and the
      recording all stand still; resuming continues exactly where it stopped. */
  setPaused(on: boolean): void {
    // An online race cannot freeze: the room's clock keeps running for everyone else.
    if (on && this.online) return
    if (on && (this.mode !== 'race' || this.race.phase === 'finished' || this.race.player.finished)) return
    if (this.paused === on) return
    this.paused = on
    if (on) this.controls.resetTouch()
    this.acc = 0
    // Pause is silent, not quiet: music and engine both go to a true zero.
    if (on) this.audio.setScene('paused')
    else this.audio.unlock()
    this.emit(true)
  }

  togglePause(): void {
    this.setPaused(!this.paused)
  }

  /** Keeps the personal drift record for this track (local only, never sent up). */
  private recordDriftBest(): void {
    const total = this.driftScore.total
    const chain = this.driftScore.bestChain
    if (total <= 0) return
    this.driftNewBest = !this.driftBest || total > this.driftBest.total
    const next = {
      total: Math.max(total, this.driftBest?.total ?? 0),
      chain: Math.max(chain, this.driftBest?.chain ?? 0),
    }
    this.driftBest = next
    try {
      localStorage.setItem(`mochiro.speed.driftBest.${this.track.def.id}`, JSON.stringify(next))
    } catch {
      /* the record still shows for this session */
    }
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
    try {
      const raw = localStorage.getItem(`mochiro.speed.driftBest.${this.track.def.id}`)
      const parsed = raw ? (JSON.parse(raw) as { total: number; chain: number }) : null
      this.driftBest = parsed && parsed.total > 0 ? { total: parsed.total, chain: parsed.chain || 0 } : null
    } catch {
      this.driftBest = null
    }
  }

  /** Puts the cars on another track (the scenery behind the menu changes with it). */
  setTrack(id: string): void {
    if (this.online) return
    // Swapping tracks rebuilds the scene; do it outside the studio, or the
    // parked-away list and the kept sky would belong to the old track.
    if (this.world.orbit) this.world.setOrbit(false, this.garage.car)
    if (!this.switchTrack(id)) return
    this.buildRace()
    this.emit(true)
  }

  /** Moves the world to another track without building a race on it. False when already there/unknown. */
  private switchTrack(id: string): boolean {
    const make = TRACKS[id]
    if (!make || id === this.track.def.id) return false
    this.paused = false
    this.track = new Track(make())
    this.world.setTrack(this.track)
    this.loadRecords()
    return true
  }

  /**
   * Enters a race: the loading gate first (every grid model in), then the countdown.
   * `seed` is the ticket's seed when the server issued one; without it (guest, or the
   * ticket request failed) the race still runs on a local seed, it just cannot claim.
   */
  /** Rival strength for the next offline races (persisted by the lobby). */
  setDifficulty(difficulty: Difficulty): void {
    this.difficulty = difficulty
  }
  get currentDifficulty(): Difficulty {
    return this.difficulty
  }

  begin(kind: Mode = this.kind, seed?: number, opts: { laps?: number | null; difficulty?: Difficulty } = {}): void {
    if (opts.difficulty) this.difficulty = opts.difficulty
    this.lapsOverride = opts.laps ?? null
    this.raceSeed = seed !== undefined && Number.isFinite(seed) ? seed >>> 0 : Math.floor(Math.random() * 0xffffffff)
    this.controls.resetAll()
    this.online = null
    this.pendingShowcase = null
    this.showcaseToken += 1
    // Leaving the showcase/garage studio for the road.
    if (this.world.orbit) this.world.setOrbit(false, this.garage.car)
    this.paused = false
    this.acc = 0
    this.kind = kind
    this.audio.unlock()
    this.buildRace()
    const ids = this.race.racers.map((r) => r.body)
    const token = ++this.gateToken
    // Twenty seconds is the patience limit: after it the race starts with
    // whatever has arrived (a still-streaming rival is a faint ghost that
    // fills in; a failed one stands in plainly). A failed player car holds
    // the gate with a retry instead — your own car is never the box.
    const timer = window.setTimeout(() => {
      if (this.gate?.token !== token) return
      if (modelState(this.garage.car, 'race').status === 'failed') {
        this.emit(true)
        return
      }
      this.openGate(token)
    }, 20000)
    this.gate = { token, ids, timer }
    this.mode = 'loading'
    this.watchGate(token)
    this.emit(true)
  }

  private watchGate(token: number): void {
    const gate = this.gate
    if (!gate || gate.token !== token) return
    void loadCars(gate.ids).then(() => {
      if (this.disposed || this.gate?.token !== token) return
      const progress = modelsProgress(gate.ids)
      if (progress.ready === progress.total) this.openGate(token)
      else this.emit(true) // something failed: the gate shows retry / race anyway
    })
  }

  private openGate(token: number): void {
    if (this.gate?.token !== token) return
    window.clearTimeout(this.gate.timer)
    this.gate = null
    this.race.time = -COUNTDOWN
    this.race.phase = 'countdown'
    this.lastCount = 99
    this.acc = 0
    this.mode = 'race'
    this.emit(true)
  }

  /** The loading gate's "race anyway" (a rival's model failed; yours is here). */
  startAnyway(): void {
    if (this.gate) this.openGate(this.gate.token)
  }

  /** Back to the grid, before the lights. Also ends any online race on this machine. */
  toMenu(): void {
    this.lapsOverride = null
    this.controls.resetAll()
    this.online = null
    if (this.gate) window.clearTimeout(this.gate.timer)
    this.gate = null
    this.gateToken += 1
    this.paused = false
    this.acc = 0
    this.mode = 'menu'
    this.audio.setScene('menu')
    this.audio.update(null)
    this.buildRace()
    this.emit(true)
  }

  /**
   * Starts an online race from the room's grid. The race clock is anchored to `goAtServerMs`, so
   * the countdown is the same on every machine and joining late still lands at the right moment.
   * Call again for a rematch. Pair with `applyOnline` on every room snapshot and
   * `onlineSyncState` as the room client's `getState`.
   */
  startOnline(opts: StartOnlineOptions): void {
    this.controls.resetAll()
    if (this.gate) window.clearTimeout(this.gate.timer)
    this.gate = null
    this.gateToken += 1
    this.pendingShowcase = null
    this.showcaseToken += 1
    if (this.world.orbit) this.world.setOrbit(false, this.garage.car)
    this.switchTrack(opts.track)
    const laps = opts.laps ?? 3
    const local = opts.racers.find((r) => r.control === 'local')
    this.online = {
      seat: local?.seat ?? '',
      isHost: opts.isHost,
      goAt: opts.goAtServerMs,
      serverNow: opts.serverNow,
      status: 'countdown',
      results: null,
      itemQueue: [],
    }
    this.paused = false
    this.acc = 0
    this.kind = opts.mode
    // The countdown may arrive by poll with no fresh tap (invite link, hidden tab):
    // resume here, and the gesture listeners in the audio cover the first tap.
    this.audio.unlock()
    // The room's clock cannot wait for GLBs, so they were preloaded from the
    // lobby (preloadCars); anything still streaming is a faint ghost that
    // fills in place, never a box car and never a stuck room.
    void loadCars([...new Set(opts.racers.map((r) => r.look.car))])
    let botIndex = 0
    const specs: RacerSpec[] = opts.racers.map((r) => {
      const look = r.look
      // People drive their garage car; bots get the offline rivals' stats, a touch slower.
      const stats: CarStats =
        r.control === 'bot'
          ? { ...(CARS[look.car] ?? {}), top: 44 + botIndex * 0.55, accel: 15 + botIndex * 0.45, grip: CARS[look.car]?.grip ?? 1, nitroFill: 1 }
          : { ...(CARS[look.car] ?? CARS.hayate) }
      if (r.control === 'bot') botIndex += 1
      return {
        name: r.name,
        color: paintColour(look.paint),
        finish: PREMIUM_PAINTS[look.paint] ?? styleFinish(look.finishStyle, paintColour(look.paint)),
        body: look.car,
        stripe: look.stripe,
        livery: look.livery,
        glass: GLASS_TINTS.find((g) => g.id === look.glass),
        underglow: look.underglow,
        dressed: true,
        stats,
        control: r.control,
        seat: r.seat,
      }
    })
    this.race = new Race(this.track, specs, laps, opts.seed ?? 0, this.makeEvents(laps), opts.mode === 'items', { online: true, host: opts.isHost })
    // Anchor the clock to the room's start, however far through the countdown (or race) that is.
    this.race.time = (opts.serverNow() - opts.goAtServerMs) / 1000
    if (this.race.time >= 0) {
      this.race.phase = 'racing'
      this.online.status = 'racing'
    }
    this.driftScore.reset()
    this.driftNewBest = false
    this.recorder = new RunRecorder()
    this.trace = []
    this.lapStart = 0
    this.lastLap = 0
    this.lastCount = 99
    this.finishedAt = 0
    this.mode = 'race'
    this.world.reset()
    this.emit(true)
  }

  /** Whether this machine simulates the bots; flips when the host changes mid-race. */
  setOnlineHost(isHost: boolean): void {
    if (!this.online || this.online.isHost === isHost) return
    this.online.isHost = isHost
    this.race.onlineHost = isHost
    if (!isHost) {
      // Seed each bot's snapshot from where it is now, so it holds its pose until the new
      // host's bot states arrive (and the stale-snapshot fallback drives it if they never do).
      for (const r of this.race.racers) {
        if (r.control === 'bot') this.race.applySnapshot(r, this.race.snapshotOf(r))
      }
    } else {
      for (const r of this.race.racers) {
        if (r.control === 'bot') r.remote = null
      }
    }
  }

  get isOnline(): boolean {
    return !!this.online
  }

  /**
   * This car's state for the next sync, plus the bots' when this machine hosts.
   * Null when no online race is running.
   */
  onlineSnapshot(): { state: CarSnapshot; bots?: CarSnapshot[] } | null {
    if (!this.online) return null
    const state = this.race.snapshotOf(this.race.player)
    if (!this.online.isHost) return { state }
    const bots = this.race.racers.filter((r) => r.control === 'bot').map((r) => ({ ...this.race.snapshotOf(r), id: r.seat ?? r.id }))
    return { state, bots }
  }

  /** The next queued item event (bomb/slick/rocket the local car used), or null. Drained once. */
  drainOnlineItemEvent(): ItemEvent | null {
    return this.online?.itemQueue.shift() ?? null
  }

  /** Everything one sync sends up; pass straight to `OnlineRoom.startSync` as its `getState`. */
  onlineSyncState(): OnlineSyncState | null {
    const snapshot = this.onlineSnapshot()
    if (!snapshot) return null
    return { state: snapshot.state, bots: snapshot.bots, itemEvent: this.drainOnlineItemEvent() }
  }

  /**
   * Folds a room snapshot into the race: remote and bot poses, other players' item events
   * (each applied once), who hosts now, and the room's status/results for the HUD.
   */
  applyOnline(room: RoomSnapshot): void {
    if (!this.online) return
    this.online.status = room.status
    this.online.results = room.results
    const me = room.players.find((p) => String(p.seat) === this.online!.seat)
    if (me) this.setOnlineHost(!!me.host)
    for (const p of room.players) {
      const seat = String(p.seat)
      if (seat === this.online.seat) continue
      const racer = this.race.racers.find((r) => r.seat === seat)
      if (!racer) continue
      if (p.state) this.race.applySnapshot(racer, p.state)
      // The server relays a queue with its own sequence ids; apply every
      // event once (applyItemEvent dedupes), not just the head.
      if (p.itemEvents?.length) for (const event of p.itemEvents) this.applyItemEvent(racer, seat, event)
      else if (p.itemEvent) this.applyItemEvent(racer, seat, p.itemEvent)
    }
    // Bot states are the host's word; when this machine hosts, its own simulation is the word.
    if (!this.online.isHost) {
      for (const bot of room.botStates ?? []) {
        const racer = this.race.racers.find((r) => r.control === 'bot' && r.seat === String(bot.id))
        if (racer) this.race.applySnapshot(racer, bot)
      }
    }
  }

  /** Spawns another player's bomb/slick/rocket here, once per event id. */
  private applyItemEvent(owner: Racer, seat: string, event: ItemEvent): void {
    const key = `${seat}:${event.clientId ?? event.id}`
    if (this.seenItemEvents.has(key)) return
    this.seenItemEvents.add(key)
    const items = this.race.items
    if (!items) return
    const age = this.race.time - event.t
    if (event.kind === 'rocket') {
      // A rocket already a second into its flight would land in the wrong place; skip it.
      if (age > 1) return
      // At the nearest car ahead of the shooter — the local car when that is who it was aimed at.
      let target = -1
      let best = Infinity
      for (const o of this.race.racers) {
        if (o.id === owner.id) continue
        const gap = o.dist - owner.dist
        if (gap > 0 && gap < best) {
          best = gap
          target = o.id
        }
      }
      items.spawnMissile(event.x, event.z, event.h, owner.id, target)
    } else {
      // The hazard has been sitting there since it was dropped; give it only its remaining life.
      const life = (event.kind === 'bomb' ? 25 : 12) - Math.max(0, age)
      if (life <= 0) return
      items.spawnHazard(event.kind, event.x, event.z, owner.id, life)
    }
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

  /** Music / effects volume 0..1 (persisted by the audio engine). */
  setVolumes(music: number, sfx: number): void {
    this.audio.setVolumes(music, sfx)
  }
  get volumes(): { music: number; sfx: number } {
    return this.audio.volumes
  }

  get muted(): boolean {
    return this.audio.isMuted
  }

  /** Interface sounds for the screens around the race (lobby ready/join/chat, clicks). */
  uiCue(name: CueName): void {
    this.audio.unlock()
    this.audio.cue(name)
  }

  private frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame)
    const rawDt = (now - (this.last || now)) / 1000
    const dt = Math.min(0.05, rawDt)
    if (rawDt > 0.001 && rawDt < 0.5 && !document.hidden) {
      this.perfSamples.push(rawDt)
      if (this.perfSamples.length > 180) this.perfSamples.shift()
    }
    this.adaptResolution(rawDt)
    this.last = now
    if (this.paused) {
      // Frozen: draw the same moment, keep everything silent, record nothing.
      this.audio.setScene('paused')
      this.world.render(this.race, 0, this.ghostPose(), this.interp())
      this.emit(false)
      return
    }
    if (this.mode === 'race') {
      if (this.online) {
        // Keep the race clock on the room's: a gentle pull for clock-estimate drift, a snap
        // when this tab slept through part of the race (that time is simply lost).
        const target = (this.online.serverNow() - this.online.goAt) / 1000
        const diff = target - this.race.time
        if (Math.abs(diff) > 0.5) {
          this.race.time = target
          this.race.noteTimeJump()
          this.acc = 0
          this.prevPoses.clear()
          this.alpha = 1
        } else if (Math.abs(diff) > 0.02) {
          this.race.time += Math.max(-0.002, Math.min(0.002, diff * 0.15))
        }
      }
      this.acc += dt * this.timeScale
      let guard = 0
      while (this.acc >= STEP_DT && guard < 5 * Math.ceil(this.timeScale)) {
        // Remember where every car was before this step: the frame is drawn between
        // there and where the step leaves them (see PoseInterp in world.ts).
        for (const r of this.race.racers) this.prevPoses.set(r.id, { x: r.car.x, z: r.car.z, heading: r.car.heading })
        const input = quantise(this.autopilot ? this.race.autoDrive(this.race.player) : this.controls.read())
        if (!this.online && !this.race.player.finished) this.recorder.push(input)
        const before = this.race.player.car
        const tier = before.tier
        const boostWas = before.boostTime > 0
        const nitroWas = before.nitroOn
        this.race.step(input)
        const car = this.race.player.car
        // Drift score from the simulation state, one fixed step at a time:
        // the same inputs always score the same, online or off. Each driver
        // scores only their own car; nothing is sent anywhere.
        if (this.race.phase === 'racing' && !this.race.player.finished) {
          this.driftScore.step(STEP_DT, { drifting: car.drifting, slipAngle: car.slipAngle, speed: speedOf(car), chain: car.chain })
        }
        const driftEvent = this.driftScore.event
        if (driftEvent && driftEvent.seq !== this.lastDriftEventSeq) {
          this.lastDriftEventSeq = driftEvent.seq
          this.audio.cue(driftEvent.kind === 'banked' ? 'bank' : 'lost', driftEvent.points)
        }
        if (car.drifting && car.tier > tier) this.audio.cue('tier', car.tier)
        if (!nitroWas && car.nitroOn) this.audio.cue('nitro')
        if (tier > 0 && !car.drifting && car.boostTime > 0 && !boostWas) {
          this.audio.cue('boost', tier)
          this.say('', `flash:turbo:${tier}`)
        }
        if (car.nitroOn && car.double && this.flashKey !== 'flash:double') this.say('', 'flash:double')
        if (car.tier !== this.lastTier) this.lastTier = car.tier
        if (this.kind === 'trial' && this.race.phase === 'racing' && !this.race.player.finished && Math.round(this.race.time * 60) % 6 === 0) this.trace.push(car.x, car.z, car.heading)
        this.acc -= STEP_DT
        guard += 1
      }
      this.alpha = Math.max(0, Math.min(1, this.acc / STEP_DT))
      const count = Math.ceil(-this.race.time)
      if (this.race.phase === 'countdown' && count !== this.lastCount && count >= 1 && count <= 3) {
        this.lastCount = count
        this.audio.cue('count')
      }
      if (this.lastCount !== 0 && this.race.phase === 'racing' && this.race.time < 0.5) {
        this.lastCount = 0
        this.audio.cue('go')
      }
      if (this.kind === 'drift' && this.race.phase === 'racing' && this.race.time >= DRIFT_PRACTICE_SECONDS) this.finishDriftPractice()
      const car = this.race.player.car
      const scene = this.audioScene()
      this.audio.setScene(scene)
      if (scene === 'results') {
        this.audio.update(null)
      } else {
        this.audio.update({
          speed01: Math.min(1, speedOf(car) / 60),
          slide: car.drifting ? Math.min(1, Math.abs(car.slipAngle) / 0.55) : 0,
          tier: car.tier,
          boosting: car.boostTime > 0,
          nitro: car.nitroOn,
        })
      }
      // Warnings pair sound with the on-screen banner; the audio rate-limits repeats.
      if (this.race.phase === 'racing' && !this.race.player.finished) {
        if (this.race.player.wrongWay) this.audio.cue('wrongWay')
        const items = this.race.items
        if (items && items.threat(this.race.player.id, this.race.racers) < 75) this.audio.cue('threat')
        this.coach(dt)
      }
    } else {
      // Menu: only the quiet menu loop; the engine bed is a true zero. No steps run,
      // so there is nothing to interpolate between.
      this.prevPoses.clear()
      this.alpha = 1
      this.audio.setScene('menu')
      this.audio.update(null)
    }
    this.world.render(this.race, dt, this.ghostPose(), this.interp())
    this.emit(false)
  }

  /** The practice clock ran out: bank the chain, keep the record, pay like a trial. */
  private finishDriftPractice(): void {
    this.controls.resetTouch()
    this.driftScore.bank()
    this.recordDriftBest()
    this.audio.cue('finish')
    this.finishedAt = performance.now()
    this.race.phase = 'finished'
    this.race.player.finished = true
    this.race.player.finishTime = DRIFT_PRACTICE_SECONDS
    this.options.onRaceDone?.({ track: this.track.def.id, mode: 'drift', place: 1, total: 1, car: this.garage.car, runs: this.recorder.result(), difficulty: this.difficulty })
    this.say('', 'speed.driftDone')
    this.emit(true)
  }

  /**
   * Dynamic resolution: if the median frame time while racing stays over
   * ~26 ms, render a little smaller (0.85 → 0.7 → 0.55) instead of letting
   * the whole race stutter; when several windows in a row are comfortably
   * fast again it steps back up the same ladder, so a heavy corner does
   * not leave the rest of the session blurry. One step per sample window,
   * several fast windows before stepping up, and never in the harness
   * (timeScale ≠ 1) or a hidden tab.
   */
  private adaptResolution(rawDt: number): void {
    if (this.mode !== 'race' || this.paused || this.timeScale !== 1 || document.hidden) return
    if (!(rawDt > 0.004 && rawDt < 0.25)) return
    this.frameTimes.push(rawDt)
    if (this.frameTimes.length < 150) return
    const sorted = [...this.frameTimes].sort((a, b) => a - b)
    const median = sorted[Math.floor(sorted.length / 2)]
    this.frameTimes = []
    if (median > 0.026) {
      this.fastWindows = 0
      if (this.pixelScale <= 0.55) return
      this.pixelScale = this.pixelScale > 0.8 ? 0.85 : this.pixelScale > 0.65 ? 0.7 : 0.55
      this.world.setPixelScale(this.pixelScale)
      this.say('', 'speed.qualityDown')
      return
    }
    if (median < 0.02 && this.pixelScale < 1) {
      this.fastWindows += 1
      if (this.fastWindows < 3) return
      this.fastWindows = 0
      this.pixelScale = this.pixelScale < 0.65 ? 0.7 : this.pixelScale < 0.8 ? 0.85 : 1
      this.world.setPixelScale(this.pixelScale)
    } else {
      this.fastWindows = 0
    }
  }

  private retireLesson(name: 'drive' | 'drift' | 'nitro' | 'item'): void {
    if (this.lessons[name]) return
    this.lessons[name] = true
    try {
      localStorage.setItem('mochiro.speed.lessons', JSON.stringify(this.lessons))
    } catch {
      /* the in-memory flag still retires it this session */
    }
  }

  /**
   * Onboarding by doing: one short cue at the moment it applies — the first
   * real corner for drift, a full tank for nitro — retired permanently once
   * the player has done it. Plus a stuck detector: stopped mid-race for a
   * few seconds earns one reset reminder (never during countdown/danger).
   */
  private coach(dt: number): void {
    const car = this.race.player.car
    const speed = speedOf(car)
    if (speed > 16) this.retireLesson('drive')
    if (car.drifting && car.tier >= 1) this.retireLesson('drift')
    if (car.nitroOn) this.retireLesson('nitro')
    if (speed < 1.5 && this.race.time > 6) this.stuckFor += dt
    else this.stuckFor = 0
    const now = this.race.time
    if (now - this.lessonAt < 6) return
    if (this.stuckFor > 3.5 && now - this.stuckHintAt > 25) {
      this.stuckHintAt = now
      this.lessonAt = now
      this.say('', 'speed.lesson.stuck')
      return
    }
    // The lesson chain, one short cue at a time, in the order a first race
    // teaches them: drive, drift the corner, nitro the straight, use the item.
    if (!this.lessons.drive && now > 1.2) {
      this.lessonAt = now
      this.say('', 'speed.lesson.drive')
      return
    }
    if (!this.lessons.item && this.kind === 'items' && this.race.player.item) {
      this.lessonAt = now
      this.say('', 'speed.lesson.item')
      return
    }
    if (!this.lessons.drift && speed > 24) {
      const ahead = this.track.at(this.race.player.index, 14)
      if (Math.abs(ahead.curve) > 0.012) {
        this.lessonAt = now
        this.say('', 'speed.lesson.drift')
        return
      }
    }
    if (!this.lessons.nitro && car.nitro >= 0.99 && speed > 18) {
      this.lessonAt = now
      this.say('', 'speed.lesson.nitro')
    }
  }

  /** Which soundscape the race is in right now (music layers + bed follow this). */
  private audioScene(): AudioScene {
    if (this.mode !== 'race') return 'menu'
    if (this.race.phase === 'countdown') return 'countdown'
    const p = this.race.player
    const onlineDone = !!this.online && (this.online.status === 'done' || this.race.phase === 'finished')
    if (onlineDone || this.race.phase === 'finished' || (p.finished && performance.now() - this.finishedAt > 1400)) return 'results'
    const lap = Math.max(1, Math.min(this.race.laps, p.crossings))
    if (this.race.laps > 1 && lap >= this.race.laps) return 'final'
    return 'race'
  }

  private emit(force: boolean): void {
    const now = performance.now()
    if (!force && now - this.lastEmit < 34) return
    this.lastEmit = now
    const p = this.race.player
    const c = p.car
    const racing = this.mode === 'race'
    // Online, finishing first does not end the screen: the room's `done` (or everyone home) does.
    const onlineDone = !!this.online && (this.online.status === 'done' || this.race.phase === 'finished')
    const phase: Hud['phase'] = !racing
      ? 'menu'
      : this.race.phase === 'countdown'
        ? 'countdown'
        : this.online
          ? onlineDone
            ? 'finished'
            : 'racing'
          : p.finished && now - this.finishedAt > 1400
            ? 'finished'
            : this.race.phase === 'finished'
              ? 'finished'
              : 'racing'
    const secs = -this.race.time
    const count = this.mode !== 'race' ? '' : this.race.phase === 'countdown' ? (secs > 3 || secs <= 0 ? '' : String(Math.min(3, Math.ceil(secs)))) : this.race.time >= 0 && this.race.time < 0.8 ? 'GO' : ''
    const loading: Hud['loading'] = (() => {
      if (this.mode === 'loading' && this.gate) {
        const progress = modelsProgress(this.gate.ids)
        return { kind: 'race' as const, car: this.garage.car, progress: progress.progress, failed: progress.failed }
      }
      if (this.pendingShowcase) {
        const car = this.pendingShowcase.garage.car
        const state = modelState(car, 'garage')
        return { kind: 'switch' as const, car, progress: state.progress, failed: state.status === 'failed' }
      }
      if (this.mode === 'menu' && this.world.orbit) {
        const car = p.body
        const state = modelState(car, 'garage')
        if (state.status !== 'ready') return { kind: 'showcase' as const, car, progress: state.progress, failed: state.status === 'failed' }
      }
      if (this.online && this.race.phase === 'countdown') {
        const progress = modelsProgress(this.race.racers.map((r) => r.body))
        if (progress.ready < progress.total) return { kind: 'online' as const, car: p.body, progress: progress.progress, failed: progress.failed }
      }
      return null
    })()
    const lap = Math.max(1, Math.min(this.race.laps, p.crossings))
    const items = this.race.items
    if (now - this.perfAt > 500 && this.perfSamples.length >= 10) {
      this.perfAt = now
      const sorted = [...this.perfSamples].sort((a, b) => a - b)
      const median = sorted[Math.floor(sorted.length / 2)]
      const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]
      this.perfCache = {
        fps: Math.round(1 / Math.max(0.001, median)),
        frameMs: Math.round(median * 1000 * 10) / 10,
        p95Ms: Math.round(p95 * 1000 * 10) / 10,
        scale: this.pixelScale,
      }
    }
    const threatDist = items ? items.threat(p.id, this.race.racers) : Infinity
    const hud: Hud = {
      mode: this.kind,
      track: this.track.def.id,
      item: p.item,
      threat: threatDist < 75,
      threatIn: threatDist < 75 ? Math.max(0, threatDist / 24) : null,
      hazardAhead: items ? items.hazardAhead(p) : null,
      perf: this.perfCache,
      phase,
      loading,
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
      wrongWay: racing && this.race.phase === 'racing' && p.wrongWay,
      results: phase === 'finished' ? (this.online?.results ? this.onlineResults() : this.results()) : null,
      online: this.online ? { seat: this.online.seat, isHost: this.online.isHost, status: this.online.status } : null,
      camera: this.world.cameraMode,
      drift: {
        pending: Math.round(this.driftScore.pending),
        total: this.driftScore.total,
        mult: this.driftScore.multiplier,
        grace: Math.max(0, Math.min(1, this.driftScore.grace / DRIFT_GRACE)),
        event: this.driftScore.event,
        bestChain: this.driftScore.bestChain,
        bestTotal: this.driftBest?.total ?? null,
        newBest: this.driftNewBest,
      },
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

  private interp(): PoseInterp {
    return { alpha: this.alpha, prev: this.prevPoses }
  }

  /** Where the best run was at this moment of the race (null outside a time trial or before the start). */
  private ghostPose(): { x: number; z: number; heading: number } | null {
    if (this.kind !== 'trial' || this.mode !== 'race' || !this.ghost || this.race.time < 0) return null
    // The same render clock the player's car is drawn on, so ghost and player stay in step.
    const f = (this.race.time - (1 - this.alpha) * STEP_DT) * 10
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

  /** The room's official results, dressed in the HUD's shape (colours from the cars on the grid). */
  private onlineResults(): NonNullable<Hud['results']> {
    const online = this.online!
    return [...(online.results ?? [])]
      .sort((a, b) => a.place - b.place)
      .map((r) => ({
        name: r.name,
        place: r.place,
        time: r.time ?? 0,
        isPlayer: String(r.seat) === online.seat,
        color: this.race.racers.find((x) => x.seat === String(r.seat))?.color ?? '#868e96',
        finished: r.finished,
      }))
  }

  private results(): NonNullable<Hud['results']> {
    return [...this.race.racers]
      .sort((a, b) => a.place - b.place)
      .map((r: Racer) => ({ name: r.name, place: r.place, time: r.finishTime, isPlayer: r.isPlayer, color: r.color, finished: r.finished }))
  }

  dispose(): void {
    this.disposed = true
    if (this.gate) window.clearTimeout(this.gate.timer)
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
