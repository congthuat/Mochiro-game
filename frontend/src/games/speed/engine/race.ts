// A race: the cars, the rules (countdown, laps, places, walls, bumps) and the rival drivers.
// Everything advances in fixed steps and uses only the seeded generator, so a recorded set of
// inputs plays out the same way again.
import { endDrift, forwardSpeed, newCar, speedOf, stepCar, type CarInput, type CarState, type CarStats } from './car'
import { Items, type ItemEvents, type ItemKind } from './items'
import { makeRng } from './rng'
import { STEP, type Track } from './track'

export const STEP_DT = 1 / 60
export const COUNTDOWN = 3.2

export interface Racer {
  id: number
  name: string
  isPlayer: boolean
  color: string
  stats: CarStats
  /** The look of the car: its body and the colour of its stripe. */
  body: string
  stripe: string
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
  ai: { lane: number; skill: number; nerve: number; drifting: boolean } | null
  launched: boolean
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
}

const wrapPi = (a: number): number => {
  let x = a
  while (x > Math.PI) x -= Math.PI * 2
  while (x < -Math.PI) x += Math.PI * 2
  return x
}
const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n))

export interface RacerSpec {
  name: string
  color: string
  body?: string
  stripe?: string
  stats: CarStats
  player?: boolean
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

  constructor(track: Track, specs: RacerSpec[], laps: number, seed: number, events: RaceEvents = {}, useItems = false) {
    this.track = track
    this.laps = laps
    this.events = events
    this.rng = makeRng(seed)
    this.items = useItems ? new Items(track, makeRng(seed ^ 0x9e3779b9), events) : null
    // Grid slot = position in the list: the caller decides where on the grid the player starts.
    this.racers = specs.map((spec, id) => {
      const slot = id
      const g = track.grid(slot)
      return {
        id,
        name: spec.name,
        isPlayer: !!spec.player,
        body: spec.body ?? 'mochi',
        stripe: spec.stripe ?? '#ffffff',
        color: spec.color,
        stats: spec.stats,
        car: newCar(g.x, g.z, g.heading),
        index: track.count - 3 - Math.floor(slot / 2) * 3,
        crossings: 0,
        dist: -9,
        lateral: 0,
        place: id + 1,
        finished: false,
        finishTime: 0,
        ai: spec.player ? null : { lane: (this.rng() - 0.5) * 0.7, skill: 0.955 + this.rng() * 0.05, nerve: 0.4 + this.rng() * 0.6, drifting: false },
        launched: false,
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
    for (const r of this.racers) {
      const drive = r.isPlayer ? input : this.drive(r, player)
      const stats = r.isPlayer ? r.stats : { ...r.stats, top: r.stats.top * r.ai!.skill * this.rubber(r, player) }
      stepCar(r.car, drive, dt, stats, racing ? 1 : 0)
      this.keepOnRoad(r)
    }
    this.collide()
    if (this.items && racing) this.useItems(input, player)
    this.rank()
    // The race is over once the player is home and the rest have finished, or have had 15 seconds to.
    if (this.player.finished && this.phase !== 'finished' && this.racers.every((x) => x.finished || this.time - this.player.finishTime > 15)) this.phase = 'finished'
  }

  /** A gentle catch-up: a driver far behind the player gets a little extra speed, one far ahead a little less. Never more than a few percent. */
  /** Hands in: the player uses an item on a press of the button, rivals when it would help. Then the items move. */
  private useItems(input: CarInput, player: Racer): void {
    const items = this.items!
    for (const r of this.racers) {
      if (r.item) r.itemHeld += STEP_DT
      else r.itemHeld = 0
      const pressed = r.isPlayer ? !!input.item : this.wantsItem(r)
      if (pressed && !r.usePrev && r.item) items.use(r, this.racers)
      r.usePrev = pressed
    }
    items.step(STEP_DT, this.racers)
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
    return 1 + clamp((player.dist - r.dist) / 420, -0.035, 0.06)
  }

  private keepOnRoad(r: Racer): void {
    const t = this.track
    const prev = r.index
    const p = t.project(r.car.x, r.car.z, r.index)
    r.index = p.index
    r.lateral = p.lateral
    const half = t.width / 2
    r.car.offRoad = Math.abs(p.lateral) > half
    // Walls stand a little outside the road edge.
    const wall = half + 5
    if (Math.abs(p.lateral) > wall) {
      const s = t.at(p.index)
      const side = Math.sign(p.lateral)
      r.car.x = s.p.x + s.n.x * side * wall
      r.car.z = s.p.z + s.n.z * side * wall
      const vn = r.car.vx * s.n.x + r.car.vz * s.n.z
      if (vn * side > 0) {
        const hard = clamp(Math.abs(vn) / 20, 0, 1)
        r.car.vx -= s.n.x * vn * 1.15
        r.car.vz -= s.n.z * vn * 1.15
        r.car.vx *= 0.9
        r.car.vz *= 0.9
        r.car.bump = Math.max(r.car.bump, hard)
        endDrift(r.car)
        this.events.onBump?.(r, hard)
      }
    }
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

  /** Cars are round to each other: push them apart and trade a little speed. */
  private collide(): void {
    const rs = this.racers
    for (let i = 0; i < rs.length; i += 1) {
      for (let j = i + 1; j < rs.length; j += 1) {
        const a = rs[i].car
        const b = rs[j].car
        const dx = b.x - a.x
        const dz = b.z - a.z
        const d = Math.hypot(dx, dz)
        const min = 3.3
        if (d >= min || d < 0.001) continue
        const nx = dx / d
        const nz = dz / d
        const push = (min - d) / 2
        a.x -= nx * push
        a.z -= nz * push
        b.x += nx * push
        b.z += nz * push
        const rel = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz
        if (rel < 0) {
          const j2 = -rel * 0.45
          a.vx -= nx * j2
          a.vz -= nz * j2
          b.vx += nx * j2
          b.vz += nz * j2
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

  private habits = { lane: 0, skill: 1, nerve: 0.7, drifting: false }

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
    const tx = ahead.p.x + ahead.n.x * ai.lane * t.width * 0.34
    const tz = ahead.p.z + ahead.n.z * ai.lane * t.width * 0.34
    const want = Math.atan2(tx - c.x, tz - c.z)
    const err = wrapPi(want - c.heading)
    const steer = clamp(-err * 2.4, -1, 1)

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
    if (speed > limit * (1.05 + ai.nerve * 0.25) && !c.drifting) input.brake = true
    if (!ai.drifting && sharp < 0.004 && c.nitro > 0.55 && speed > r.stats.top * 0.8) input.nitro = true
    if (player.dist - r.dist > 200) input.nitro = input.nitro || (c.nitro > 0.3 && sharp < 0.006)
    if (c.drifting) endIfWrong(c, input)
    return input
  }
}

/** A rival that drifts into the wrong side lets go. */
function endIfWrong(c: CarState, input: CarInput): void {
  const into = -input.steer * c.driftDir
  if (into < -0.6 && forwardSpeed(c) < 20) input.drift = false
}
