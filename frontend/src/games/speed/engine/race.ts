// A race: the cars, the rules (countdown, laps, places, walls, bumps) and the rival drivers.
// Everything advances in fixed steps and uses only the seeded generator, so a recorded set of
// inputs plays out the same way again.
import { capsuleOf, capsuleSegments, endDrift, forwardSpeed, newCar, speedOf, stepCar, TIER_TIMES, type CarInput, type CarState, type CarStats } from './car'
import type { Livery, PaintFinish } from './cars'
import { Items, type ItemEvents, type ItemKind } from './items'
import { makeRng } from './rng'
import { STEP, type Track } from './track'

/** How far past the road's edge a barrier's face stands: its centre at half + 5.3 minus half its thickness (the world draws it there). */
const BARRIER_FACE = 4.94

export const STEP_DT = 1 / 60
export const COUNTDOWN = 3.2

/**
 * Who drives a car. `local` is this machine's player, `remote` is another player's car (its pose
 * arrives as snapshots, see `Race.applySnapshot`), and `bot` is an AI car: simulated here when this
 * machine hosts the online race (or offline), treated like a remote car when it does not.
 */
export type RacerControl = 'local' | 'remote' | 'bot'

/** One car's state as sent over the wire in an online race. `t` is race time in seconds (0 = lights out), `h` the heading, `lap` the start-line crossings. */
export interface RacerSnapshot {
  t: number
  x: number
  z: number
  h: number
  vx: number
  vz: number
  dist: number
  lap: number
  drift: boolean
  tier: number
  boost: boolean
  nitroOn: boolean
  shield: boolean
  item: ItemKind | null
  finished: boolean
  /** Seconds; null in a relayed snapshot of a car that has not finished. */
  finishTime: number | null
}

export interface Racer {
  id: number
  name: string
  isPlayer: boolean
  control: RacerControl
  /** Online seat (a player seat, or a bot's id); null offline. */
  seat: string | null
  /** The last snapshot received for a remote car, and the race times it arrived / last advanced. */
  remote: { snap: RacerSnapshot; at: number; tChangedAt: number } | null
  /** A remote car whose snapshots went stale, so the local AI is driving it until they return. */
  fallback: boolean
  color: string
  stats: CarStats
  /** The look of the car: its body and the colour of its stripe. */
  body: string
  stripe: string
  /** Stripes and a door number: only for looks. */
  livery?: Livery
  finish?: PaintFinish
  glass?: { colour: string; opacity: number }
  underglow?: string
  /** Paint this car in its chosen colours (the player, and everyone online). Offline rivals keep their model's own. */
  dressed: boolean
  car: CarState
  /** Nearest sample of the road. */
  index: number
  /** How many times the start line has been crossed (the first crossing starts lap 1). */
  crossings: number
  /** Metres along the race: negative on the grid, the lap length times the laps done plus the way round. */
  dist: number
  lateral: number
  place: number
  finished: boolean
  finishTime: number
  /** The AI's habits; the player has none. */
  ai: {
    lane: number
    skill: number
    nerve: number
    drifting: boolean
    /** Deterministic steering wobble, so a rival is not a perfect line-following machine. */
    wobblePhase: number
    wobbleRate: number
    /** Smoothed steering actually applied (reaction delay). */
    steer: number
  } | null
  launched: boolean
  /** Drift button last step of the countdown, so a held button cannot launch. */
  launchPrev: boolean
  /** Seconds spent nearly stopped while racing (stuck detection). */
  stuckTime: number
  /** Pinned detection for AI cars: where/when progress last proved the car is really racing. */
  pinnedAnchorDist: number
  pinnedAnchorTime: number
  /** Continuous seconds spent out by the barrier (wall-riding pairs creep faster). */
  pinnedWallTime: number
  /** How many times the pinned detector has put this car back on the road. */
  pinnedRespawns: number
  resetPrev: boolean
  /** Seconds until a manual reset is allowed again. */
  resetCooldown: number
  /** Driving against the road's direction, judged by velocity, not nose. */
  wrongWay: boolean
  /** Fractional sample position last step, so `dist` moves smoothly between samples. */
  distFrac: number
  /** Position at the start of the step, for swept car-to-car collision. */
  prevX: number
  prevZ: number
  /** The brake was held this step (a deliberate stop is not being stuck). */
  braking: boolean
  /** The item in hand, and how long it has been there. */
  item: ItemKind | null
  itemHeld: number
  usePrev: boolean
}

export type RacePhase = 'countdown' | 'racing' | 'finished'

/** Rival strength for an offline race. `normal` is the pace the game shipped
 *  with; easy rivals are slower, wander more and barely rubber-band, hard
 *  rivals run near the player's own pace, hold a cleaner line and chase
 *  harder. The server replays the same difficulty the ticket was issued at,
 *  so the place it pays is the place that was raced. */
export type Difficulty = 'easy' | 'normal' | 'hard'
export const DIFFICULTIES: Difficulty[] = ['easy', 'normal', 'hard']
export const DIFFICULTY_TUNING: Record<Difficulty, { skill: number; wobble: number; rubber: number; nerve: number }> = {
  // Measured 2026-12-25 (scripts/speed-feel.ts, 3 driver profiles x 5 tracks):
  // the old curve was too flat — a novice won 80% on easy and 30% on hard,
  // an expert 70% on hard. Easy now genuinely lets a new driver learn,
  // normal asks for clean laps, hard has to be earned.
  easy: { skill: -0.13, wobble: 1.6, rubber: 0.3, nerve: -0.22 },
  normal: { skill: -0.02, wobble: 0.85, rubber: 1, nerve: 0.05 },
  hard: { skill: 0.05, wobble: 0.35, rubber: 2.6, nerve: 0.3 },
}

export interface RaceEvents extends ItemEvents {
  onLap?: (racer: Racer, lap: number) => void
  onFinish?: (racer: Racer) => void
  onBump?: (racer: Racer, hard: number) => void
  /** A wall impact (not a car-to-car bump), hard 0..1: the drift score is lost on a hard one. */
  onWallHit?: (racer: Racer, hard: number) => void
  onReset?: (racer: Racer) => void
}

const wrapPi = (a: number): number => {
  let x = a
  while (x > Math.PI) x -= Math.PI * 2
  while (x < -Math.PI) x += Math.PI * 2
  return x
}
const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n))

/** Closest points of two segments (a capsule spine each): [ax, az, bx, bz]. */
function segmentClosest(a: [number, number, number, number], b: [number, number, number, number]): [number, number, number, number] {
  const pointSeg = (px: number, pz: number, s: [number, number, number, number]): [number, number] => {
    const vx = s[2] - s[0]
    const vz = s[3] - s[1]
    const len2 = vx * vx + vz * vz || 1
    const t = clamp(((px - s[0]) * vx + (pz - s[1]) * vz) / len2, 0, 1)
    return [s[0] + vx * t, s[1] + vz * t]
  }
  let best: [number, number, number, number] = [a[0], a[1], b[0], b[1]]
  let bestD = Infinity
  const consider = (ax: number, az: number, bx: number, bz: number): void => {
    const d = (bx - ax) * (bx - ax) + (bz - az) * (bz - az)
    if (d < bestD) {
      bestD = d
      best = [ax, az, bx, bz]
    }
  }
  for (const [px, pz] of [[a[0], a[1]], [a[2], a[3]]]) {
    const [qx, qz] = pointSeg(px, pz, b)
    consider(px, pz, qx, qz)
  }
  for (const [px, pz] of [[b[0], b[1]], [b[2], b[3]]]) {
    const [qx, qz] = pointSeg(px, pz, a)
    consider(qx, qz, px, pz)
  }
  return best
}

export interface RacerSpec {
  name: string
  color: string
  body?: string
  stripe?: string
  livery?: Livery
  finish?: PaintFinish
  glass?: { colour: string; opacity: number }
  underglow?: string
  dressed?: boolean
  stats: CarStats
  player?: boolean
  /** Defaults to `local` for the player and `bot` for everyone else, which is the offline race. */
  control?: RacerControl
  seat?: string | null
}

export class Race {
  readonly track: Track
  readonly racers: Racer[]
  readonly laps: number
  phase: RacePhase = 'countdown'
  time = -COUNTDOWN
  private readonly events: RaceEvents
  private readonly rng: () => number
  /** Null in a race without items. */
  readonly items: Items | null
  /** An online race ends only when everyone is home (the room decides the rest), not 15 s after the player. */
  readonly online: boolean
  /** This machine simulates the bots. Always true offline; in an online race only the host does. */
  onlineHost: boolean

  /** Rival tuning for this race (offline difficulty; online bots stay normal). */
  readonly difficulty: Difficulty
  private readonly tuning: (typeof DIFFICULTY_TUNING)[Difficulty]

  constructor(track: Track, specs: RacerSpec[], laps: number, seed: number, events: RaceEvents = {}, useItems = false, opts: { online?: boolean; host?: boolean; difficulty?: Difficulty } = {}) {
    this.track = track
    this.laps = laps
    this.difficulty = opts.difficulty ?? 'normal'
    this.tuning = DIFFICULTY_TUNING[this.difficulty]
    this.events = events
    this.online = !!opts.online
    this.onlineHost = opts.host ?? true
    this.rng = makeRng(seed)
    this.items = useItems ? new Items(track, makeRng(seed ^ 0x9e3779b9), events) : null
    // Grid slot = position in the list: the caller decides where on the grid the player starts.
    // A container semi is eleven metres long: rows step back far enough that
    // nobody starts inside the vehicle ahead. Ordinary grids keep 9 m rows.
    const longest = Math.max(0, ...specs.map((spec) => spec.stats.lengthHalf ?? 0))
    const rowStep = longest > 2 ? Math.ceil((longest * 2 + 3) / STEP) : 3
    this.racers = specs.map((spec, id) => {
      const slot = id
      const g = track.grid(slot, rowStep)
      const control = spec.control ?? (spec.player ? 'local' : 'bot')
      return {
        id,
        name: spec.name,
        isPlayer: control === 'local',
        control,
        seat: spec.seat ?? null,
        remote: null,
        fallback: false,
        body: spec.body ?? 'mochi',
        stripe: spec.stripe ?? '#ffffff',
        livery: spec.livery,
        finish: spec.finish,
        glass: spec.glass,
        underglow: spec.underglow,
        dressed: spec.dressed ?? control === 'local',
        color: spec.color,
        stats: spec.stats,
        car: newCar(g.x, g.z, g.heading),
        index: track.count - 3 - Math.floor(slot / 2) * rowStep,
        crossings: 0,
        dist: -((3 + Math.floor(slot / 2) * rowStep) / track.count) * track.length,
        lateral: 0,
        place: id + 1,
        finished: false,
        finishTime: 0,
        // Remote cars get AI habits too: they are what drives the car if its snapshots stop coming.
        ai: control === 'local'
          ? null
          : {
              lane: (this.rng() - 0.5) * 0.7,
              // Below the player's cars on purpose: a rival's edge should come from the race, not raw pace.
              // Per-track pace, measured with driver profiles (speed-feel):
              // rivals were far too weak on Sài Gòn/Đỉnh Tuyết (a novice won
              // hard there) and too strong on the desert, where the long
              // straight is pure top speed and items punish the leader.
              skill: (({ sakura: 0.93, saigon: 0.94, snow: 0.945, desert: 0.92, phoco: 0.935 } as Record<string, number>)[track.def.theme] ?? 0.942) + this.tuning.skill + this.rng() * 0.04,
              nerve: Math.max(0.05, Math.min(0.98, 0.4 + this.rng() * 0.6 + this.tuning.nerve)),
              drifting: false,
              wobblePhase: this.rng() * Math.PI * 2,
              wobbleRate: 0.35 + this.rng() * 0.45,
              steer: 0,
            },
        launched: false,
        launchPrev: false,
        stuckTime: 0,
        pinnedAnchorDist: -((3 + Math.floor(slot / 2) * rowStep) / track.count) * track.length,
        pinnedAnchorTime: 0,
        pinnedWallTime: 0,
        pinnedRespawns: 0,
        resetPrev: false,
        resetCooldown: 0,
        wrongWay: false,
        distFrac: track.count - 3 - Math.floor(slot / 2) * rowStep,
        prevX: g.x,
        prevZ: g.z,
        braking: false,
        item: null,
        itemHeld: 0,
        usePrev: false,
      }
    })
  }

  get player(): Racer {
    return this.racers.find((r) => r.isPlayer) ?? this.racers[0]
  }

  /** Advances one fixed step. `input` is the player's. */
  step(input: CarInput): void {
    const dt = STEP_DT
    this.time += dt
    if (this.phase === 'countdown' && this.time >= 0) this.phase = 'racing'
    const racing = this.phase !== 'countdown'
    // A remote car (or a bot on a machine that is not hosting) whose snapshots stopped for over
    // 2.5 s — the player or the host dropped — is driven by the local AI until they return, so it
    // keeps racing instead of freezing on the road. A car that never sent anything gets the same
    // treatment once the race is 2.5 s old; during the countdown it just sits on the grid.
    for (const r of this.racers) {
      if (r.control === 'local' || (r.control === 'bot' && this.onlineHost)) {
        r.fallback = false
      } else if (r.finished) {
        r.fallback = false
      } else if (r.remote) {
        r.fallback = this.time - r.remote.at > 2.5 || this.time - r.remote.tChangedAt > 2.5
      } else {
        r.fallback = this.time > 2.5
      }
    }

    // A good start is a timed press, not a held button: the drift button must
    // go down inside the last third of a second. Holding it through the whole
    // countdown (or pressing early and keeping it down) earns nothing.
    for (const r of this.racers) {
      if (!racing && r.isPlayer && input.drift && !r.launchPrev && this.time > -0.35 && !r.launched) {
        r.launched = true
        r.car.boostTime = 1.1
        r.car.boostPower = 0.26
        r.car.sinceBoost = 0
      }
      if (r.isPlayer) r.launchPrev = !!input.drift
      r.prevX = r.car.x
      r.prevZ = r.car.z
      r.resetCooldown = Math.max(0, r.resetCooldown - dt)
    }

    const player = this.player
    // Manual reset (player only, on the press, with a cooldown so it cannot be
    // spammed as a steering aid): back to the middle of the road where you are.
    if (racing && input.reset && !player.resetPrev && !player.finished && player.resetCooldown <= 0) {
      this.respawn(player)
      player.resetCooldown = 3
    }
    player.resetPrev = !!input.reset
    for (const r of this.racers) {
      if (this.isGhost(r)) {
        this.poseRemote(r, dt)
        continue
      }
      // On the grid nobody drives: no steering the car round during the
      // countdown, no nitro, no brake tricks. The launch press is read above.
      const drive = !racing
        ? { steer: 0, drift: false, nitro: false, brake: false }
        : r.isPlayer
          ? input
          : this.drive(r, player)
      r.braking = racing && !!drive.brake
      const stats = r.isPlayer
        ? r.stats
        : { ...r.stats, top: r.stats.top * r.ai!.skill * this.rubber(r, player), accel: r.stats.accel * (0.9 + r.ai!.skill * 0.08) }
      const here = this.track.at(r.index)
      // Continuous grade under the car (not the per-sample step), signed along its heading.
      const grade = this.track.gradeAt(r.car.x, r.car.z, r.index) * (Math.sin(r.car.heading) * here.t.x + Math.cos(r.car.heading) * here.t.z)
      stepCar(r.car, drive, dt, stats, racing ? 1 : 0, 0, grade)
      this.keepOnRoad(r)
    }
    this.collide()
    // A car-car push must not shove anyone through the wall, and nobody stays stuck forever.
    // Remote cars are left exactly where their snapshots put them.
    for (const r of this.racers) {
      if (this.isGhost(r)) continue
      this.clampToWall(r, false)
      // A deliberate stop (brake held) is not stuck, and neither is a finished car.
      if (racing && !r.finished && r.car.stun <= 0 && !r.braking && speedOf(r.car) < 2.5) {
        r.stuckTime += dt
        if (r.stuckTime > 1.2) this.respawn(r)
      } else {
        r.stuckTime = 0
      }
      // Pinned: an AI car wedged against the barrier (usually with another car)
      // creeps along it for minutes — speed 8-15 m/s, far above the stuck
      // threshold, yet gaining road at half race pace or less. Judge by progress
      // over a 5 s window, measured across seeds: a clean bot never gains under
      // ~50 m in 5 s (item recovery included), a wedged one gains 28-38 m, and a
      // wall-riding pair ~70 m while sitting out by the barrier the whole time.
      // So: under 45 m in the window is a wedge anywhere; under 80 m with four of
      // those seconds spent in the barrier zone is a wall-ride. Either way the
      // car goes back on the road in its own lane, so a pair does not land on top
      // of itself. A stun or a slick is the game's doing, not a wedge, so the
      // window restarts while either lasts. The player is never moved: their
      // reset key is theirs, and a bot wedged with them respawning frees both.
      if (r.ai && !r.isPlayer) {
        r.pinnedWallTime = Math.abs(r.lateral) > this.track.width / 2 + 2 ? r.pinnedWallTime + dt : 0
        if (!racing || r.finished || this.time < 6 || r.car.stun > 0 || r.car.slick > 0) {
          r.pinnedAnchorDist = r.dist
          r.pinnedAnchorTime = this.time
        } else if (r.dist - r.pinnedAnchorDist >= 80) {
          r.pinnedAnchorDist = r.dist
          r.pinnedAnchorTime = this.time
        } else if (r.pinnedWallTime >= 8) {
          // A pair of long vehicles can wall-ride a fast track (the desert
          // straight, the snow sweepers) at off-road pace for minutes: they
          // gain too much road for the progress window above, yet never come
          // back onto it. Eight continuous seconds in the barrier zone is
          // never a clean line, whatever the speed.
          r.pinnedRespawns += 1
          r.pinnedWallTime = 0
          this.respawn(r, ((r.id % 3) - 1) * 2.6)
          r.pinnedAnchorDist = r.dist
          r.pinnedAnchorTime = this.time
        } else if (this.time - r.pinnedAnchorTime >= 5) {
          const gained = r.dist - r.pinnedAnchorDist
          if (gained < 45 || (gained < 80 && r.pinnedWallTime >= 4)) {
            r.pinnedRespawns += 1
            this.respawn(r, ((r.id % 3) - 1) * 2.6)
          } else {
            r.pinnedAnchorDist = r.dist
            r.pinnedAnchorTime = this.time
          }
        }
      }
    }
    if (this.items && racing) this.useItems(input, player)
    this.rank()
    if (this.phase !== 'finished') {
      if (this.online) {
        // Online the room calls the end (someone may never finish); here the phase only settles
        // once every car is home.
        if (this.racers.every((x) => x.finished)) this.phase = 'finished'
      } else if (this.player.finished && this.racers.every((x) => x.finished || this.time - this.player.finishTime > 15)) {
        // The race is over once the player is home and the rest have finished, or have had 15 seconds to.
        this.phase = 'finished'
      }
    }
  }

  /** A car this machine does not simulate: a remote player, or a bot while someone else hosts. */
  private isGhost(r: Racer): boolean {
    return !r.fallback && (r.control === 'remote' || (r.control === 'bot' && !this.onlineHost))
  }

  /** This car's state for the wire (rounded: it is sent several times a second). */
  snapshotOf(r: Racer): RacerSnapshot {
    const c = r.car
    const r2 = (n: number) => Math.round(n * 100) / 100
    return {
      t: Math.round(this.time * 1000) / 1000,
      x: r2(c.x),
      z: r2(c.z),
      h: Math.round(c.heading * 1000) / 1000,
      vx: r2(c.vx),
      vz: r2(c.vz),
      // The relay refuses a negative distance, and the grid is behind the line.
      dist: Math.max(0, Math.round(r.dist * 10) / 10),
      lap: r.crossings,
      drift: c.drifting,
      tier: c.tier,
      boost: c.boostTime > 0,
      nitroOn: c.nitroOn,
      shield: c.shield > 0,
      item: r.item,
      finished: r.finished,
      finishTime: r.finished ? r2(r.finishTime) : null,
    }
  }

  /** Takes in a remote car's snapshot; the pose is eased towards it in `step`, never snapped (unless it is far away). */
  applySnapshot(r: Racer, snap: RacerSnapshot): void {
    const prev = r.remote
    r.remote = { snap, at: this.time, tChangedAt: prev && snap.t <= prev.snap.t ? prev.tChangedAt : this.time }
  }

  /** The race clock was re-anchored (a sleeping tab woke up): snapshots are not stale just because time jumped. */
  noteTimeJump(): void {
    for (const r of this.racers) {
      if (!r.remote) continue
      r.remote.at = this.time
      r.remote.tChangedAt = this.time
    }
  }

  /**
   * Puts a remote car where its last snapshot says, carried forward by its velocity for up to
   * 300 ms (the snapshot is that old by the time it arrives) and damped so the 8 Hz updates do
   * not judder. A car more than 25 m from where it should be (a reset, a long dropout) snaps.
   */
  private poseRemote(r: Racer, dt: number): void {
    const c = r.car
    const snap = r.remote?.snap
    if (snap) {
      const age = clamp(this.time - snap.t, 0, 0.3)
      const tx = snap.x + snap.vx * age
      const tz = snap.z + snap.vz * age
      const dx = tx - c.x
      const dz = tz - c.z
      const dh = wrapPi(snap.h - c.heading)
      if (Math.hypot(dx, dz) > 25) {
        c.x = tx
        c.z = tz
        c.heading = snap.h
        c.steer = 0
      } else {
        const k = 1 - Math.exp(-dt * 10)
        c.x += dx * k
        c.z += dz * k
        c.heading += dh * (1 - Math.exp(-dt * 12))
        // The wheel angle the turn implies, for the body lean and the front wheels.
        const steer = clamp((-dh / dt) * 0.25, -1, 1)
        c.steer += (steer - c.steer) * Math.min(1, dt * 8)
      }
      c.vx = snap.vx
      c.vz = snap.vz
      c.drifting = snap.drift
      c.tier = snap.tier
      c.charge = snap.drift ? TIER_TIMES[Math.max(0, snap.tier - 1)] ?? 0 : 0
      c.boostTime = snap.boost ? 0.6 : 0
      c.nitroOn = snap.nitroOn
      c.shield = snap.shield ? 5 : 0
      const fx = Math.sin(c.heading)
      const fz = Math.cos(c.heading)
      const vl = c.vx * -fz + c.vz * fx
      const vf = c.vx * fx + c.vz * fz
      c.slipAngle = Math.atan2(vl, Math.max(1, Math.abs(vf)))
      if (c.drifting && Math.abs(vl) > 0.5) c.driftDir = Math.sign(vl)
      c.driftQuality = c.drifting ? 0.7 : 0
      r.item = snap.item
      // A clamped 0 with no crossings yet is a car still behind the line, like the local grid.
      r.dist = snap.lap === 0 && snap.dist === 0 ? -9 : snap.dist + Math.hypot(snap.vx, snap.vz) * age
      r.crossings = snap.lap
      // The snapshot is the truth about finishing, both ways: a car the local
      // fallback AI drove over the line is not finished if its own machine
      // says it is still racing, and a real finish lands here exactly once.
      if (snap.finished && !r.finished) {
        r.finished = true
        r.finishTime = snap.finishTime ?? this.time
        this.events.onFinish?.(r)
      } else if (snap.finished && snap.finishTime != null) {
        r.finishTime = snap.finishTime
      } else if (!snap.finished && r.finished) {
        r.finished = false
        r.finishTime = 0
      }
      // Trailer angle follows the heading the snapshots describe.
      if (r.stats.trailer) {
        const vf = c.vx * Math.sin(c.heading) + c.vz * Math.cos(c.heading)
        const trailerLen = capsuleOf(r.stats).lengthHalf + 0.8
        c.trailerAngle = clamp(c.trailerAngle + (-(dh / dt) - (vf / trailerLen) * Math.sin(c.trailerAngle)) * dt, -0.65, 0.65)
      }
    }
    c.bump = Math.max(0, c.bump - dt * 3)
    c.settle *= Math.exp(-dt * 5)
    this.smoothPose(r, false)
  }

  /**
   * Where a car is on the road, smoothly: fractional sample position (so
   * `dist` no longer jumps in 3 m sample steps and places/rocket targeting
   * stop flickering), lateral from the road segment under the car, and
   * wrong-way judged by where the car is actually travelling.
   */
  private smoothPose(r: Racer, advanceDist: boolean): void {
    const t = this.track
    const p = t.project(r.car.x, r.car.z, r.index)
    r.index = p.index
    const fi = t.fractionalIndex(r.car.x, r.car.z, p.index)
    const a = t.at(Math.floor(fi))
    const b = t.at(Math.floor(fi), 1)
    const frac = fi - Math.floor(fi)
    const cx = a.p.x + (b.p.x - a.p.x) * frac
    const cz = a.p.z + (b.p.z - a.p.z) * frac
    const nx = a.n.x + (b.n.x - a.n.x) * frac
    const nz = a.n.z + (b.n.z - a.n.z) * frac
    const nl = Math.hypot(nx, nz) || 1
    r.lateral = ((r.car.x - cx) * nx + (r.car.z - cz) * nz) / nl
    r.car.offRoad = Math.abs(r.lateral) > t.width / 2
    if (advanceDist) {
      let delta = fi - r.distFrac
      delta -= Math.round(delta / t.count) * t.count
      // A teleport (respawn, snapshot snap) re-anchors distFrac itself; a
      // delta this large in one step is not driving, so do not count it.
      if (Math.abs(delta) < t.count * 0.25) r.dist += (delta / t.count) * t.length
    }
    r.distFrac = fi
    const s = t.at(r.index)
    const along = r.car.vx * s.t.x + r.car.vz * s.t.z
    const speed = speedOf(r.car)
    r.wrongWay = speed > 6 && along < -Math.max(4, speed * 0.35)
  }

  /** A gentle catch-up: a driver far behind the player gets a little extra speed, one far ahead a little less. Never more than a few percent. */
  /** Hands in: the player uses an item on a press of the button, rivals when it would help. Then the items move. */
  private useItems(input: CarInput, player: Racer): void {
    const items = this.items!
    for (const r of this.racers) {
      // A remote car's item is whatever its snapshot says; it is used on its own machine and
      // arrives here as an item event, never from this simulation.
      if (this.isGhost(r)) {
        r.usePrev = false
        continue
      }
      if (r.item) r.itemHeld += STEP_DT
      else r.itemHeld = 0
      const pressed = r.isPlayer ? !!input.item : this.wantsItem(r)
      if (pressed && !r.usePrev && r.item) items.use(r, this.racers)
      r.usePrev = pressed
    }
    // Only cars simulated here pick boxes up or get hit; a remote car is stunned on its own machine.
    items.step(STEP_DT, this.racers, (r) => !this.isGhost(r))
    void player
  }

  /** A rival uses what it holds when it would do some good. */
  private wantsItem(r: Racer): boolean {
    if (!r.item || r.itemHeld < 1.2) return false
    const others = this.racers.filter((o) => o.id !== r.id)
    const ahead = others.filter((o) => o.dist > r.dist && o.dist - r.dist < 90 && Math.abs(o.lateral - r.lateral) < 7)
    const behind = others.filter((o) => o.dist < r.dist && r.dist - o.dist < 32 && Math.abs(o.lateral - r.lateral) < 8)
    switch (r.item) {
      case 'rocket':
        return ahead.some((o) => o.dist - r.dist > 14)
      case 'bomb':
      case 'slick':
        return behind.length > 0
      case 'shield':
        return r.itemHeld > 5 || (this.items?.threat(r.id, this.racers) ?? Infinity) < 60
      case 'gas':
        return !r.car.drifting && r.itemHeld > 2
    }
  }

  private rubber(r: Racer, player: Racer): number {
    // Gentle only at normal: at most +2.5% from behind, -3% when far ahead.
    // Easy barely chases; hard chases and waits less, so a lead has to be held.
    const k = this.tuning.rubber
    return 1 + clamp(((player.dist - r.dist) / 560) * k, -0.03 * k, 0.025 * k)
  }

  /**
   * Puts a car back on the road at its current sample, rolling slowly. No distance
   * is gained. `lateral` picks the lane (the pinned detector spreads a wedged pair
   * across lanes instead of stacking both in the middle).
   */
  respawn(r: Racer, lateral = 0): void {
    // Same sample, not behind it: resetting near the line must not let a car cross it twice.
    const s = this.track.at(r.index)
    r.car.x = s.p.x + s.n.x * lateral
    r.car.z = s.p.z + s.n.z * lateral
    r.car.heading = Math.atan2(s.t.x, s.t.z)
    r.car.vx = s.t.x * 8
    r.car.vz = s.t.z * 8
    r.car.steer = 0
    r.car.stun = 0
    r.car.slick = 0
    r.car.bump = 0
    r.car.bumpYaw = 0
    r.car.trailerAngle = 0
    endDrift(r.car, false)
    r.stuckTime = 0
    r.lateral = lateral
    r.wrongWay = false
    r.distFrac = r.index
    r.dist = (r.crossings - 1) * this.track.length + (r.index / this.track.count) * this.track.length
    r.pinnedAnchorDist = r.dist
    r.pinnedAnchorTime = this.time
    r.pinnedWallTime = 0
    r.prevX = r.car.x
    r.prevZ = r.car.z
    this.events.onReset?.(r)
  }

  /**
   * Walls stand a little outside the road edge. The whole capsule meets the
   * barrier, not just the car's middle: nose, tail and (for the semi) the
   * articulated trailer tail are each projected at their own sample, so a
   * long vehicle turned across the road or rounding a curve cannot put its
   * end a metre and a half through the barrier while its centre is legal.
   * Hitting one slides the car along it; the nose is eased back towards the
   * road at a limited rate — a rescue the driver can feel, not an 85%-per-step
   * snap that steers the car for them and lets bots drive by wall.
   */
  private clampToWall(r: Racer, impact: boolean): void {
    const t = this.track
    const { half } = capsuleOf(r.stats)
    const allowed = t.width / 2 + BARRIER_FACE - half
    let worst: { excess: number; side: number; nx: number; nz: number; index: number } | null = null
    for (let pass = 0; pass < 2; pass += 1) {
      const previous = worst
      worst = null
      const points: [number, number][] = [[r.car.x, r.car.z]]
      for (const seg of capsuleSegments(r.car, r.stats)) points.push([seg[0], seg[1]], [seg[2], seg[3]])
      const centre = t.at(r.index)
      for (const [px, pz] of points) {
        // Project near where the point should be along the road, not wherever
        // the nearest sample in a wide window happens to be: a nose poking
        // past the barrier can be nearer another bend of the road, whose
        // normal would shove the car the wrong way.
        const alongOffset = (px - r.car.x) * centre.t.x + (pz - r.car.z) * centre.t.z
        const expected = r.index + Math.round(alongOffset / STEP)
        let sample = t.at(expected)
        let lateral = (px - sample.p.x) * sample.n.x + (pz - sample.p.z) * sample.n.z
        let bestD = Infinity
        for (let k = -4; k <= 4; k += 1) {
          const cand = t.at(expected, k)
          const d = (cand.p.x - px) * (cand.p.x - px) + (cand.p.z - pz) * (cand.p.z - pz)
          if (d < bestD) {
            bestD = d
            sample = cand
            lateral = (px - cand.p.x) * cand.n.x + (pz - cand.p.z) * cand.n.z
          }
        }
        const excess = Math.abs(lateral) - allowed
        if (excess > 0 && (!worst || excess > worst.excess)) {
          worst = { excess, side: Math.sign(lateral), nx: sample.n.x, nz: sample.n.z, index: expected }
        }
      }
      if (!worst) {
        worst = previous
        break
      }
      r.car.x -= worst.nx * worst.side * worst.excess
      r.car.z -= worst.nz * worst.side * worst.excess
    }
    if (!worst) return
    const s = t.at(worst.index)
    const side = worst.side
    const vn = r.car.vx * s.n.x + r.car.vz * s.n.z
    if (vn * side <= 0) return
    const hard = clamp(Math.abs(vn) / 20, 0, 1)
    // It bounces a little: the into-wall speed comes back reversed, and the
    // scrape costs a real share of the rest, so riding the wall is slow.
    const give = 1 + 0.18 + 0.32 * hard
    r.car.vx -= s.n.x * vn * give
    r.car.vz -= s.n.z * vn * give
    const scrub = 1 - (0.04 + 0.27 * hard) * Math.min(1, Math.abs(vn) / 9)
    r.car.vx *= scrub
    r.car.vz *= scrub
    if (!impact) return
    // Knock the nose away from the wall, angled slightly inwards, at a capped
    // rate: a hard hit turns it more, but over a few steps, not in one.
    const along = Math.atan2(s.t.x, s.t.z)
    const want = along + side * 0.14
    const turn = wrapPi(want - r.car.heading)
    const cap = (1.1 + 3.2 * hard) * STEP_DT
    r.car.heading += clamp(turn, -cap, cap)
    if (hard > 0.08) {
      r.car.bump = Math.max(r.car.bump, hard)
      this.events.onBump?.(r, hard)
      this.events.onWallHit?.(r, hard)
    }
    // A hard hit forfeits the drift boost; a light scrape keeps it. The boost may already have
    // been paid this step (the drift ended as speed fell), so cancel a just-paid one too.
    if (hard > 0.3) {
      endDrift(r.car, false)
      if (r.car.sinceBoost < 0.25) {
        r.car.boostTime = 0
        r.car.boostPower = 0
      }
    } else if (r.car.drifting) {
      endDrift(r.car, true)
    }
  }

  private keepOnRoad(r: Racer): void {
    const t = this.track
    const prev = r.index
    this.smoothPose(r, true)
    this.clampToWall(r, true)
    // The clamp may have moved the car; keep the readings honest without
    // counting the clamped movement as distance driven.
    this.smoothPose(r, false)
    // Lap line: the sample index wraps round.
    const n = t.count
    if (prev > n * 0.75 && r.index < n * 0.25) {
      r.crossings += 1
      if (r.crossings >= 2) this.events.onLap?.(r, r.crossings - 1)
      // A fallback AI driving a dropped player's car does not finish their
      // race for them: only a real snapshot (or a locally simulated car)
      // settles `finished`. The fallback car keeps circulating meanwhile.
      if (r.crossings - 1 >= this.laps && !r.finished && !r.fallback) {
        r.finished = true
        r.finishTime = this.time
        this.events.onFinish?.(r)
      }
    } else if (prev < n * 0.25 && r.index > n * 0.75) {
      r.crossings -= 1
    }
  }

  /**
   * Cars are capsules to each other — every car, every pairing, the semi's
   * trailer articulated — pushed apart and trading speed by mass. The test
   * is swept over the step's movement, so a fast rear-end closing (well past
   * 22 m/s) meets the car ahead instead of overlapping it collinearly and
   * being shoved sideways through it. A remote car is immovable here — its
   * pose belongs to its own machine — so the simulated car takes the whole
   * push and knock, and two remote cars pass through each other.
   */
  private collide(): void {
    const rs = this.racers
    // Two passes: a pack shove that pushes a car into a third is settled too.
    for (let pass = 0; pass < 2; pass += 1) {
      for (let i = 0; i < rs.length; i += 1) {
        for (let j = i + 1; j < rs.length; j += 1) {
          this.collidePair(rs[i], rs[j], pass === 0)
        }
      }
    }
  }

  private collidePair(ra: Racer, rb: Racer, swept: boolean): void {
    const ghostA = this.isGhost(ra)
    const ghostB = this.isGhost(rb)
    if (ghostA && ghostB) return
    const a = ra.car
    const b = rb.car
    const min = capsuleOf(ra.stats).half + capsuleOf(rb.stats).half
    const shifted = (r: Racer, dx: number, dz: number): [number, number, number, number][] =>
      capsuleSegments(r.car, r.stats).map(([x1, z1, x2, z2]) => [x1 + dx, z1 + dz, x2 + dx, z2 + dz])
    const closestAt = (fa: number, fb: number): { d: number; pa: [number, number]; pb: [number, number] } => {
      const segsA = shifted(ra, (ra.prevX - a.x) * fa, (ra.prevZ - a.z) * fa)
      const segsB = shifted(rb, (rb.prevX - b.x) * fb, (rb.prevZ - b.z) * fb)
      let best = { d: Infinity, pa: [a.x, a.z] as [number, number], pb: [b.x, b.z] as [number, number] }
      for (const sa of segsA) {
        for (const sb of segsB) {
          const [ax, az, bx, bz] = segmentClosest(sa, sb)
          const d = Math.hypot(bx - ax, bz - az)
          if (d < best.d) best = { d, pa: [ax, az], pb: [bx, bz] }
        }
      }
      return best
    }
    let hit = closestAt(0, 0)
    if (hit.d >= min) {
      if (!swept) return
      // Swept: did the capsules cross during this step even though they end
      // it apart (a closing speed that jumps the whole overlap)? Sample the
      // step; on a crossing, rewind both to first contact and resolve there.
      let crossed: { f: number; d: number; pa: [number, number]; pb: [number, number] } | null = null
      for (let k = 1; k <= 8; k += 1) {
        const f = 1 - k / 8
        const sample = closestAt(f, f)
        if (sample.d < min) crossed = { f, ...sample }
        else if (crossed) break
      }
      if (!crossed) return
      if (!ghostA) {
        a.x += (ra.prevX - a.x) * crossed.f
        a.z += (ra.prevZ - a.z) * crossed.f
      }
      if (!ghostB) {
        b.x += (rb.prevX - b.x) * crossed.f
        b.z += (rb.prevZ - b.z) * crossed.f
      }
      hit = closestAt(0, 0)
      if (hit.d >= min) return
    }
    // Contact normal a -> b. When the spines overlap collinearly (the classic
    // rear-end) the closest points coincide and carry no direction: fall back
    // to the centre line, then to the closing velocity — never sideways.
    let nx = hit.pb[0] - hit.pa[0]
    let nz = hit.pb[1] - hit.pa[1]
    let d = Math.hypot(nx, nz)
    if (d < 0.05) {
      nx = b.x - a.x
      nz = b.z - a.z
      d = Math.hypot(nx, nz)
    }
    if (d < 0.05) {
      nx = a.vx - b.vx
      nz = a.vz - b.vz
      d = Math.hypot(nx, nz)
    }
    if (d < 0.001) {
      nx = Math.sin(a.heading)
      nz = Math.cos(a.heading)
      d = 1
    }
    nx /= d
    nz /= d
    const massA = ra.stats.mass ?? 1
    const massB = rb.stats.mass ?? 1
    const invA = ghostA ? 0 : 1 / massA
    const invB = ghostB ? 0 : 1 / massB
    const invSum = invA + invB
    if (invSum <= 0) return
    // Positional separation shared by inverse mass: a superbike bounces off a
    // semi, the semi barely notices; two ordinary cars split it.
    const push = Math.max(0, min - hit.d)
    a.x -= nx * push * (invA / invSum)
    a.z -= nz * push * (invA / invSum)
    b.x += nx * push * (invB / invSum)
    b.z += nz * push * (invB / invSum)
    // Impulse at the contact point, with yaw: a T-bone into a trailer twists
    // the trailer's car the way the hit actually pushes it.
    const inertia = (r: Racer, mass: number): number => {
      const { half, lengthHalf } = capsuleOf(r.stats)
      return mass * (lengthHalf * lengthHalf + half * half) / 3 + 0.25
    }
    const invIa = ghostA ? 0 : 1 / inertia(ra, massA)
    const invIb = ghostB ? 0 : 1 / inertia(rb, massB)
    const rax = hit.pa[0] - a.x
    const raz = hit.pa[1] - a.z
    const rbx = hit.pb[0] - b.x
    const rbz = hit.pb[1] - b.z
    const omegaA = a.yawRate + a.bumpYaw
    const omegaB = b.yawRate + b.bumpYaw
    const vax = a.vx + omegaA * raz
    const vaz = a.vz - omegaA * rax
    const vbx = b.vx + omegaB * rbz
    const vbz = b.vz - omegaB * rbx
    const rel = (vbx - vax) * nx + (vbz - vaz) * nz
    if (rel >= 0) return
    const crossA = raz * nx - rax * nz
    const crossB = rbz * nx - rbx * nz
    const denom = invSum + invIa * crossA * crossA + invIb * crossB * crossB
    const restitution = 0.22
    const impulse = (-(1 + restitution) * rel) / denom
    const preA = speedOf(a)
    const preB = speedOf(b)
    a.vx -= nx * impulse * invA
    a.vz -= nz * impulse * invA
    b.vx += nx * impulse * invB
    b.vz += nz * impulse * invB
    a.bumpYaw = clamp(a.bumpYaw - invIa * crossA * impulse, -2.4, 2.4)
    b.bumpYaw = clamp(b.bumpYaw + invIb * crossB * impulse, -2.4, 2.4)
    // A little tangential friction, capped well under the normal impulse.
    const tx = -nz
    const tz = nx
    const relT = (vbx - vax) * tx + (vbz - vaz) * tz
    const friction = clamp((-relT * 0.14) / invSum, -0.3 * impulse, 0.3 * impulse)
    a.vx -= tx * friction * invA
    a.vz -= tz * friction * invA
    b.vx += tx * friction * invB
    b.vz += tz * friction * invB
    // No pack explosion: a knock can hand a car speed, but not far beyond
    // what it already had or what its own engine and boost could reach.
    for (const [r, pre] of [[ra, preA], [rb, preB]] as const) {
      const cap = Math.max(pre + 5, r.stats.top * 1.28)
      const speed = speedOf(r.car)
      if (speed > cap) {
        r.car.vx *= cap / speed
        r.car.vz *= cap / speed
      }
    }
    const hard = clamp(-rel / 18, 0, 1)
    a.bump = Math.max(a.bump, hard)
    b.bump = Math.max(b.bump, hard)
    if (ra.isPlayer || rb.isPlayer) this.events.onBump?.(ra.isPlayer ? ra : rb, hard * 0.6)
  }

  private rank(): void {
    const order = [...this.racers].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime
      if (a.finished) return -1
      if (b.finished) return 1
      return b.dist - a.dist
    })
    order.forEach((r, i) => {
      r.place = i + 1
    })
  }

  private habits = { lane: 0, skill: 1, nerve: 0.7, drifting: false, wobblePhase: 0, wobbleRate: 0, steer: 0 }

  /** Dev: what a rival driver would do in the player's car (for checks that need a car that can drive). */
  autoDrive(r: Racer): CarInput {
    const saved = r.ai
    r.ai = this.habits
    const input = this.drive(r, r)
    r.ai = saved
    return input
  }

  /**
   * What a rival driver does this step: follow the road a little ahead, drift
   * the sharp corners, use nitro on straights. The driver knows what it is
   * sitting in — a semi looks further ahead, brakes earlier for a corner its
   * steering cannot take, and does not try to drift a trailer round Sài Gòn;
   * a superbike turns eagerly and brakes late. It also leaves the walls and
   * the pack alone instead of using either as a steering aid.
   */
  private drive(r: Racer, player: Racer): CarInput {
    const ai = r.ai!
    const t = this.track
    const c = r.car
    const speed = speedOf(c)
    const { lengthHalf } = capsuleOf(r.stats)
    const steerRate = r.stats.steerRate ?? 1
    const driftRate = r.stats.driftRate ?? 1
    const long = Math.max(0, lengthHalf - 1.15)
    const look = clamp(10 + speed * (0.54 + 0.015 * long + 0.1 * Math.max(0, 1 - steerRate)), 11, 48)
    const ahead = t.at(r.index, Math.round(look / STEP))
    // A wandering line: weaker rivals wander more. Deterministic (seeded phase), so replays still match.
    const wobble = Math.sin(this.time * ai.wobbleRate * Math.PI * 2 + ai.wobblePhase) * (1 - ai.skill) * 2.2 * this.tuning.wobble
    let lane = clamp(ai.lane + wobble, -0.85, 0.85)
    // Keep off the barrier: near it, the target line moves back to the road.
    const wallRoom = t.width / 2 + BARRIER_FACE - capsuleOf(r.stats).half
    if (Math.abs(r.lateral) > wallRoom - 2.6) lane = clamp(lane - Math.sign(r.lateral) * 0.55, -0.7, 0.7)
    // Pack sense: a car just ahead in the same lane is steered around, and
    // braked for if it is close and slower, instead of being shoved.
    let packBrake = false
    for (const o of this.racers) {
      if (o.id === r.id) continue
      const gap = o.dist - r.dist
      const side = o.lateral - r.lateral
      if (gap > 0 && gap < 18 + speed * 0.25 && Math.abs(side) < 2.6) {
        lane = clamp(lane - Math.sign(side || 1) * 0.45, -0.9, 0.9)
        if (gap < 6 + lengthHalf && speed - speedOf(o.car) > 5) packBrake = true
      }
    }
    // The sharpest turn within braking reach (further for a long, slow-steering vehicle).
    let curve = 0
    const horizon = Math.round(clamp(30 + speed * 1.6 + long * 6, 36, 60))
    for (let k = 6; k < horizon; k += 3) {
      const sample = t.at(r.index, k).curve
      if (Math.abs(sample) > Math.abs(curve)) curve = sample
    }
    const sharp = Math.abs(curve)
    // Aim for the inside of the coming corner, not the middle of the road.
    if (sharp > 0.006) lane = clamp(lane + Math.sign(curve) * Math.min(0.42, sharp * 16), -0.9, 0.9)
    // Off the road and staying out (a wall-riding pair, not a brief wide
    // drift — those recover on the normal line and must keep their pace):
    // coming back beats every other line choice.
    if (Math.abs(r.lateral) > t.width / 2 + 2.5 && r.pinnedWallTime > 2.5) lane = -Math.sign(r.lateral) * 0.7
    const tx = ahead.p.x + ahead.n.x * lane * t.width * 0.28
    const tz = ahead.p.z + ahead.n.z * lane * t.width * 0.28
    const want = Math.atan2(tx - c.x, tz - c.z)
    const err = wrapPi(want - c.heading)
    // Reaction delay: the wheel moves towards the wanted steer instead of
    // snapping to it, slower in a vehicle whose steering is slow.
    const wanted = clamp(-err * 2.9, -1, 1)
    ai.steer += (wanted - ai.steer) * Math.min(1, STEP_DT * (4 + ai.skill * 2.2) * (0.72 + 0.38 * steerRate))
    const steer = ai.steer

    const fast = speed > r.stats.top * 0.58
    const input: CarInput = { steer, drift: false, nitro: false, brake: false }

    // Facing the wrong way or nearly stopped: point at the road and roll,
    // never sit on the brake waiting for the stuck respawn.
    if (Math.abs(err) > 2.1 && speed > 16) input.brake = true
    if (speed < 3) {
      input.brake = false
      ai.drifting = false
      return input
    }

    // Corner speed this vehicle can actually hold: tyre grip, steering yaw
    // and (while drifting) drift yaw each cap it; the tightest cap wins.
    const gripLimit = Math.sqrt((30 * r.stats.grip) / Math.max(sharp, 0.002))
    const yawLimit = (1.3 * steerRate) / Math.max(sharp, 0.002)
    const driftLimit = (1.08 * driftRate) / Math.max(sharp, 0.002)
    const limit = Math.max(15, Math.min(gripLimit, ai.drifting ? Math.max(yawLimit, driftLimit) : yawLimit))
    const driftThreshold = 0.019 * (1.3 - ai.nerve * 0.5) * (1 + 0.04 * long)
    if (ai.drifting) {
      if (sharp < 0.007 || !fast) ai.drifting = false
      else input.drift = true
    } else if (sharp > driftThreshold && fast && !c.offRoad && Math.abs(err) > 0.1 && speed < limit * 1.12) {
      ai.drifting = true
      input.drift = true
      // Lean the wheel into the corner so the drift can begin.
      input.steer = clamp(Math.sign(curve) * Math.max(0.5, Math.abs(steer)), -1, 1)
    }
    // Brake for a corner that is too tight to take at this speed — including
    // trail-braking a drift that arrived far too fast, instead of the wall.
    if (sharp > 0.006 && speed > limit * (0.97 + ai.nerve * 0.07) && (!c.drifting || speed > limit * 1.18)) input.brake = true
    if (packBrake) input.brake = true
    if (!ai.drifting && sharp < 0.004 && c.nitro > 0.85 - ai.skill * 0.35 && speed > r.stats.top * 0.8 && Math.abs(r.lateral) < wallRoom - 3) input.nitro = true
    // Braver rivals chain: light nitro on the drift boost coming out of a corner. The
    // cautious ones save it for straights, so the field does not all boost at once.
    if (!ai.drifting && ai.nerve > 0.62 && c.boostTime > 0.25 && c.nitro > 0.4 && sharp < 0.007 && speed > r.stats.top * 0.55) input.nitro = true
    if (player.dist - r.dist > 200) input.nitro = input.nitro || (c.nitro > 0.45 && sharp < 0.006)
    if (c.drifting) endIfWrong(c, input)
    return input
  }
}

/** A rival that drifts into the wrong side lets go. */
function endIfWrong(c: CarState, input: CarInput): void {
  const into = -input.steer * c.driftDir
  if (into < -0.6 && forwardSpeed(c) < 20) input.drift = false
}
