// A race: the cars, the rules (countdown, laps, places, walls, bumps) and the rival drivers.
// Everything advances in fixed steps and uses only the seeded generator, so a recorded set of
// inputs plays out the same way again.
import { endDrift, forwardSpeed, newCar, speedOf, stepCar, TIER_TIMES, type CarInput, type CarState, type CarStats } from './car'
import type { Livery, PaintFinish } from './cars'
import { Items, type ItemEvents, type ItemKind } from './items'
import { makeRng } from './rng'
import { STEP, type Track } from './track'
import { DEFAULT_DRIVER, type DriverLook } from './driver-look'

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
  /** Who sits in the seat, wardrobe and all. Presentation only: never simulated, never recorded. */
  driver: DriverLook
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
  /** Seconds spent nearly stopped while racing (stuck detection). */
  stuckTime: number
  resetPrev: boolean
  /** The item in hand, and how long it has been there. */
  item: ItemKind | null
  itemHeld: number
  usePrev: boolean
}

export type RacePhase = 'countdown' | 'racing' | 'finished'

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

/** Vector between the closest points of two segments (a capsule spine each). */
function segmentClosest(a: [number, number, number, number], b: [number, number, number, number]): [number, number] {
  const pointSeg = (px: number, pz: number, s: [number, number, number, number]): [number, number] => {
    const vx = s[2] - s[0]
    const vz = s[3] - s[1]
    const len2 = vx * vx + vz * vz || 1
    const t = clamp(((px - s[0]) * vx + (pz - s[1]) * vz) / len2, 0, 1)
    return [s[0] + vx * t, s[1] + vz * t]
  }
  let best: [number, number] = [b[0] - a[0], b[1] - a[1]]
  let bestD = Infinity
  const consider = (ax: number, az: number, bx: number, bz: number): void => {
    const d = (bx - ax) * (bx - ax) + (bz - az) * (bz - az)
    if (d < bestD) {
      bestD = d
      best = [bx - ax, bz - az]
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
  driver?: DriverLook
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

  constructor(track: Track, specs: RacerSpec[], laps: number, seed: number, events: RaceEvents = {}, useItems = false, opts: { online?: boolean; host?: boolean } = {}) {
    this.track = track
    this.laps = laps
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
        driver: spec.driver ?? DEFAULT_DRIVER,
        dressed: spec.dressed ?? control === 'local',
        color: spec.color,
        stats: spec.stats,
        car: newCar(g.x, g.z, g.heading),
        index: track.count - 3 - Math.floor(slot / 2) * rowStep,
        crossings: 0,
        dist: -9,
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
              // Sài Gòn's lap runs ~20% longer on the clock and its tight sectors
              // punish a human more than a line-following bot, so rivals ease off a
              // touch there; the Gold prize for the track is scaled up to match.
              skill: (track.def.theme === 'saigon' ? 0.933 : 0.945) + this.rng() * 0.04,
              nerve: 0.4 + this.rng() * 0.6,
              drifting: false,
              wobblePhase: this.rng() * Math.PI * 2,
              wobbleRate: 0.35 + this.rng() * 0.45,
              steer: 0,
            },
        launched: false,
        stuckTime: 0,
        resetPrev: false,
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

    // A good start: the drift button pressed in the last third of a second of the countdown.
    for (const r of this.racers) {
      if (!racing && r.isPlayer && input.drift && this.time > -0.4 && !r.launched) {
        r.launched = true
        r.car.boostTime = 1.1
        r.car.boostPower = 0.26
        r.car.sinceBoost = 0
      }
    }

    const player = this.player
    // Manual reset (player only, on the press): back to the middle of the road where you are.
    if (racing && input.reset && !player.resetPrev && !player.finished) this.respawn(player)
    player.resetPrev = !!input.reset
    for (const r of this.racers) {
      if (this.isGhost(r)) {
        this.poseRemote(r, dt)
        continue
      }
      const drive = r.isPlayer ? input : this.drive(r, player)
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
      if (racing && !r.finished && r.car.stun <= 0 && speedOf(r.car) < 2.5) {
        r.stuckTime += dt
        if (r.stuckTime > 1.2) this.respawn(r)
      } else {
        r.stuckTime = 0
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
      finishTime: r2(r.finishTime),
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
      if (Math.hypot(dx, dz) > 25) {
        c.x = tx
        c.z = tz
        c.heading = snap.h
        c.steer = 0
      } else {
        const k = 1 - Math.exp(-dt * 10)
        c.x += dx * k
        c.z += dz * k
        const dh = wrapPi(snap.h - c.heading)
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
      if (snap.finished && !r.finished) {
        r.finished = true
        r.finishTime = snap.finishTime ?? this.time
        this.events.onFinish?.(r)
      } else if (snap.finished && snap.finishTime != null) {
        r.finishTime = snap.finishTime
      }
    }
    c.bump = Math.max(0, c.bump - dt * 3)
    c.settle *= Math.exp(-dt * 5)
    const p = this.track.project(c.x, c.z, r.index)
    r.index = p.index
    r.lateral = p.lateral
    c.offRoad = Math.abs(p.lateral) > this.track.width / 2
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
        return r.itemHeld > 5 || (this.items?.threat(r.id, this.racers) ?? Infinity) < 45
      case 'gas':
        return !r.car.drifting && r.itemHeld > 2
    }
  }

  private rubber(r: Racer, player: Racer): number {
    // Gentle only: at most +2.5% from behind, -3% when far ahead.
    return 1 + clamp((player.dist - r.dist) / 560, -0.03, 0.025)
  }

  /** Puts a car back in the middle of the road at its current sample, rolling slowly. No distance is gained. */
  respawn(r: Racer): void {
    // Same sample, not behind it: resetting near the line must not let a car cross it twice.
    const s = this.track.at(r.index)
    r.car.x = s.p.x
    r.car.z = s.p.z
    r.car.heading = Math.atan2(s.t.x, s.t.z)
    r.car.vx = s.t.x * 8
    r.car.vz = s.t.z * 8
    r.car.steer = 0
    r.car.stun = 0
    r.car.slick = 0
    r.car.bump = 0
    endDrift(r.car, false)
    r.stuckTime = 0
    r.lateral = 0
    this.events.onReset?.(r)
  }

  /**
   * Walls stand a little outside the road edge. Hitting one slides the car along it: the velocity
   * into the wall is removed (not bounced back), the along-wall part mostly survives, and the nose
   * is eased back towards the road so a head-on hit cannot wedge the car forever.
   */
  private clampToWall(r: Racer, impact: boolean): void {
    const t = this.track
    const p = t.project(r.car.x, r.car.z, r.index)
    const s = t.at(p.index)
    const side = Math.sign(p.lateral)
    // The barrier is drawn with its face BARRIER_FACE past the road's edge. The car's body, not its middle, meets it:
    // half a car's width, and more of it when the car is turned across the road.
    const along = Math.atan2(s.t.x, s.t.z)
    const reach = (r.stats.half ?? 1.05) + (r.stats.lengthHalf ?? 2.0) * Math.abs(Math.sin(wrapPi(r.car.heading - along)))
    const wall = Math.max(t.width / 2 + 1.8, t.width / 2 + BARRIER_FACE - reach)
    if (Math.abs(p.lateral) <= wall) return
    r.car.x = s.p.x + s.n.x * side * wall
    r.car.z = s.p.z + s.n.z * side * wall
    const vn = r.car.vx * s.n.x + r.car.vz * s.n.z
    if (vn * side <= 0) return
    const hard = clamp(Math.abs(vn) / 20, 0, 1)
    // It bounces: the into-wall speed comes back reversed (harder hits give back more), and the scrape costs some of the rest.
    const give = 1 + 0.2 + 0.4 * hard
    r.car.vx -= s.n.x * vn * give
    r.car.vz -= s.n.z * vn * give
    const scrub = 1 - 0.3 * hard
    r.car.vx *= scrub
    r.car.vz *= scrub
    if (!impact) return
    // Out of the wall by a little, so the next step does not start inside it again.
    r.car.x -= s.n.x * side * 0.3 * hard
    r.car.z -= s.n.z * side * 0.3 * hard
    // Knock the nose away from the wall, angled slightly inwards (a hard hit turns it more).
    const want = along + side * 0.18
    r.car.heading += wrapPi(want - r.car.heading) * clamp(0.25 + 0.6 * hard, 0, 0.85)
    if (hard > 0.08) {
      r.car.bump = Math.max(r.car.bump, hard)
      this.events.onBump?.(r, hard)
      this.events.onWallHit?.(r, hard)
    }
    // A hard hit forfeits the drift boost; a light scrape keeps it. The boost may already have
    // been paid this step (the drift ended as speed fell), so cancel a just-paid one too.
    if (hard > 0.2) {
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
    const p = t.project(r.car.x, r.car.z, r.index)
    r.index = p.index
    r.lateral = p.lateral
    const half = t.width / 2
    r.car.offRoad = Math.abs(p.lateral) > half
    this.clampToWall(r, true)
    // The clamp may have moved the car; keep the lateral reading honest for items and ranking.
    if (Math.abs(p.lateral) > half + 5) r.lateral = Math.sign(p.lateral) * (half + 5)
    // Lap line: the sample index wraps round.
    const n = t.count
    if (prev > n * 0.75 && r.index < n * 0.25) {
      r.crossings += 1
      if (r.crossings >= 2) this.events.onLap?.(r, r.crossings - 1)
      if (r.crossings - 1 >= this.laps && !r.finished) {
        r.finished = true
        r.finishTime = this.time
        this.events.onFinish?.(r)
      }
    } else if (prev < n * 0.25 && r.index > n * 0.75) {
      r.crossings -= 1
    }
    r.dist = (r.crossings - 1) * t.length + (r.index / n) * t.length
  }

  /**
   * Cars are round to each other: push them apart and trade a little speed. A remote car is
   * immovable here — its pose belongs to its own machine — so the simulated car takes the whole
   * push and the whole knock, and two remote cars pass through each other.
   */
  private collide(): void {
    const rs = this.racers
    for (let i = 0; i < rs.length; i += 1) {
      for (let j = i + 1; j < rs.length; j += 1) {
        const ghostA = this.isGhost(rs[i])
        const ghostB = this.isGhost(rs[j])
        if (ghostA && ghostB) continue
        const a = rs[i].car
        const b = rs[j].car
        // The first twenty-one cars are circles, exactly as old replays expect.
        // A special vehicle (moto, semi, bus) is a capsule along its heading, so
        // its trailer and nose are solid and its narrow sides are not.
        const capsule = rs[i].stats.lengthHalf !== undefined || rs[j].stats.lengthHalf !== undefined
        const seg = (r: Racer): [number, number, number, number] => {
          const lh = r.stats.lengthHalf ?? 1.55
          const fx = Math.sin(r.car.heading)
          const fz = Math.cos(r.car.heading)
          return [r.car.x - fx * lh, r.car.z - fz * lh, r.car.x + fx * lh, r.car.z + fz * lh]
        }
        const closest = capsule ? segmentClosest(seg(rs[i]), seg(rs[j])) : null
        let dx = closest ? closest[0] : b.x - a.x
        let dz = closest ? closest[1] : b.z - a.z
        let d = Math.hypot(dx, dz)
        const min = capsule
          ? (rs[i].stats.half ?? 1.05) + (rs[j].stats.half ?? 1.05)
          : (rs[i].stats.radius ?? 1.65) + (rs[j].stats.radius ?? 1.65)
        if (d >= min) continue
        if (d < 0.001) {
          // Exactly overlapping: separate sideways from a's heading instead of staying fused.
          dx = -Math.cos(a.heading)
          dz = Math.sin(a.heading)
          d = 1
        }
        const nx = dx / d
        const nz = dz / d
        const push = min - d
        if (!ghostA) {
          const share = ghostB ? push : push / 2
          a.x -= nx * share
          a.z -= nz * share
        }
        if (!ghostB) {
          const share = ghostA ? push : push / 2
          b.x += nx * share
          b.z += nz * share
        }
        const rel = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz
        if (rel < 0) {
          const j2 = -rel * 0.45
          // Against an immovable remote car the knock is one-sided, so it lands harder.
          if (!ghostA) {
            const k = ghostB ? j2 * 1.6 : j2
            a.vx -= nx * k
            a.vz -= nz * k
          }
          if (!ghostB) {
            const k = ghostA ? j2 * 1.6 : j2
            b.vx += nx * k
            b.vz += nz * k
          }
          const hard = clamp(-rel / 18, 0, 1)
          a.bump = Math.max(a.bump, hard)
          b.bump = Math.max(b.bump, hard)
          if (rs[i].isPlayer || rs[j].isPlayer) this.events.onBump?.(rs[i].isPlayer ? rs[i] : rs[j], hard * 0.6)
        }
      }
    }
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

  /** What a rival driver does this step: follow the road a little ahead, drift the sharp corners, use nitro on straights. */
  private drive(r: Racer, player: Racer): CarInput {
    const ai = r.ai!
    const t = this.track
    const c = r.car
    const speed = speedOf(c)
    const look = clamp(9 + speed * 0.42, 10, 34)
    const ahead = t.at(r.index, Math.round(look / STEP))
    // A wandering line: weaker rivals wander more. Deterministic (seeded phase), so replays still match.
    const wobble = Math.sin(this.time * ai.wobbleRate * Math.PI * 2 + ai.wobblePhase) * (1 - ai.skill) * 2.2
    const lane = clamp(ai.lane + wobble, -0.85, 0.85)
    const tx = ahead.p.x + ahead.n.x * lane * t.width * 0.34
    const tz = ahead.p.z + ahead.n.z * lane * t.width * 0.34
    const want = Math.atan2(tx - c.x, tz - c.z)
    const err = wrapPi(want - c.heading)
    // Reaction delay: the wheel moves towards the wanted steer instead of snapping to it.
    const wanted = clamp(-err * 2.4, -1, 1)
    ai.steer += (wanted - ai.steer) * Math.min(1, STEP_DT * (4 + ai.skill * 2.2))
    const steer = ai.steer

    // The sharpest turn in the next stretch of road (about 70 to 130 m).
    let curve = 0
    for (let k = 8; k < 44; k += 3) {
      const s = t.at(r.index, k).curve
      if (Math.abs(s) > Math.abs(curve)) curve = s
    }
    const sharp = Math.abs(curve)
    const fast = speed > r.stats.top * 0.58
    const input: CarInput = { steer, drift: false, nitro: false, brake: false }

    if (ai.drifting) {
      if (sharp < 0.005 || !fast) ai.drifting = false
      else input.drift = true
    } else if (sharp > 0.0105 * (1.3 - ai.nerve * 0.5) && fast && !c.offRoad && Math.abs(err) > 0.1) {
      ai.drifting = true
      input.drift = true
      // Lean the wheel into the corner so the drift can begin.
      input.steer = clamp(Math.sign(curve) * Math.max(0.5, Math.abs(steer)), -1, 1)
    }
    // Brake for a corner that is too tight to take at this speed.
    const limit = Math.sqrt(46 / Math.max(sharp, 0.002))
    if (speed > limit * (1.0 + ai.nerve * 0.2) && !c.drifting) input.brake = true
    if (!ai.drifting && sharp < 0.004 && c.nitro > 0.7 && speed > r.stats.top * 0.8) input.nitro = true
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
