// Items: boxes on the road, what comes out of them (by place: the pack behind gets the sharp tools, the leader gets
// the light ones), and what each does. Every attack can be seen coming and can be dodged or blocked; nothing
// homes in on the leader no matter what.
import { capsuleDistance, capsuleOf, capsuleSegments, endDrift, speedOf } from './car'
import type { Racer } from './race'
import type { Track } from './track'

export type ItemKind = 'bomb' | 'slick' | 'shield' | 'gas' | 'rocket'

export interface ItemBox {
  x: number
  z: number
  index: number
  /** Seconds until it comes back after being taken (0 = there). */
  cooldown: number
}
export interface Hazard {
  kind: 'bomb' | 'slick'
  x: number
  z: number
  life: number
  owner: number
  /** Seconds since it was dropped (the owner's grace runs from this). */
  age: number
  /** Racers this slick has already caught: one catch per car per slick. */
  hitIds: number[]
}
export interface Missile {
  x: number
  z: number
  heading: number
  life: number
  owner: number
  target: number
}

/** Weights from the leader (first) to the last car (second): the roll is between the two, by place. */
const TABLE: Record<ItemKind, [number, number]> = {
  slick: [3, 1],
  bomb: [3, 1.2],
  shield: [3, 1.2],
  gas: [1.2, 3],
  rocket: [0.4, 3],
}

const ORDER: ItemKind[] = ['slick', 'bomb', 'shield', 'gas', 'rocket']

export interface ItemEvents {
  onPickup?: (r: Racer, kind: ItemKind) => void
  onHit?: (r: Racer, kind: 'bomb' | 'slick' | 'rocket', blocked: boolean) => void
  onFire?: (r: Racer, kind: ItemKind) => void
  /** Drove through a box while already holding an item (so the player knows why nothing happened). */
  onFull?: (r: Racer) => void
}

/**
 * How close a car's capsule surface must pass to a box to take it. Boxes sit
 * in lanes 4 m apart, so this reaches the box you aimed at, not the next lane.
 */
export const PICKUP_RADIUS = 1.5

/** Distance from a point to the segment a car travelled this step, so a fast car cannot jump over a box. */
function segmentDistance(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax
  const dz = bz - az
  const len2 = dx * dx + dz * dz
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2)) : 0
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t))
}

/** Distance between two segments (a rocket's step and a car's capsule spine). */
function segmentSegmentDistance(a: [number, number, number, number], b: [number, number, number, number]): number {
  return Math.min(
    segmentDistance(a[0], a[1], b[0], b[1], b[2], b[3]),
    segmentDistance(a[2], a[3], b[0], b[1], b[2], b[3]),
    segmentDistance(b[0], b[1], a[0], a[1], a[2], a[3]),
    segmentDistance(b[2], b[3], a[0], a[1], a[2], a[3])
  )
}

export class Items {
  readonly boxes: ItemBox[] = []
  readonly hazards: Hazard[] = []
  readonly missiles: Missile[] = []
  private readonly track: Track
  private readonly rng: () => number
  private readonly events: ItemEvents
  /** Per-racer cooldown for the "hands full" feedback, so it flashes once per pass, not every step. */
  private readonly fullCooldown = new Map<number, number>()

  constructor(track: Track, rng: () => number, events: ItemEvents = {}) {
    this.track = track
    this.rng = rng
    this.events = events
    // A row of three boxes every 260 m or so, never right on the start line.
    const every = Math.round(260 / (track.length / track.count))
    for (let i = every; i < track.count - 20; i += every) {
      const s = track.at(i)
      for (const lane of [-1, 0, 1]) {
        this.boxes.push({ x: s.p.x + s.n.x * lane * 4, z: s.p.z + s.n.z * lane * 4, index: i, cooldown: 0 })
      }
    }
  }

  /** A roll by place (0 = first, 1 = last). */
  roll(place01: number): ItemKind {
    const weights = ORDER.map((k) => TABLE[k][0] + (TABLE[k][1] - TABLE[k][0]) * place01)
    const total = weights.reduce((a, b) => a + b, 0)
    let pick = this.rng() * total
    for (let i = 0; i < ORDER.length; i += 1) {
      pick -= weights[i]
      if (pick <= 0) return ORDER[i]
    }
    return 'shield'
  }

  /**
   * Uses the item `r` is holding. Returns true when something was used.
   * Hazards drop clear of the whole capsule (a semi's bomb lands behind its
   * trailer, not inside it) and rockets leave from the nose. A shield or gas
   * that would mostly waste itself is kept, not spent.
   */
  use(r: Racer, racers: Racer[]): boolean {
    const kind = r.item
    if (!kind) return false
    const c = r.car
    if (kind === 'shield' && c.shield > 2) return false
    if (kind === 'gas' && c.boostTime > 1.4) return false
    r.item = null
    const fx = Math.sin(c.heading)
    const fz = Math.cos(c.heading)
    const { half, lengthHalf } = capsuleOf(r.stats)
    this.events.onFire?.(r, kind)
    switch (kind) {
      case 'bomb':
      case 'slick': {
        // Behind the tail: the rearmost capsule point, stepped back along
        // the tail's own heading (the trailer's, when articulated).
        const segs = capsuleSegments(c, r.stats)
        const tail = segs[segs.length - 1]
        const rearX = tail[0]
        const rearZ = tail[1]
        const backX = rearX - c.x
        const backZ = rearZ - c.z
        const backLen = Math.hypot(backX, backZ) || 1
        const clear = half + 1.3
        this.spawnHazard(kind, rearX + (backX / backLen) * clear, rearZ + (backZ / backLen) * clear, r.id)
        break
      }
      case 'shield':
        c.shield = 8
        break
      case 'gas':
        c.boostTime = Math.max(c.boostTime, 1.9)
        c.boostPower = Math.max(c.boostPower, 0.27)
        c.sinceBoost = 0
        c.chainTime = Math.max(c.chainTime, 1.6)
        break
      case 'rocket': {
        // The best car ahead: near in the road and near your line. A car far
        // across the road is not a target just for being ahead on dist.
        let target = -1
        let best = Infinity
        for (const o of racers) {
          if (o.id === r.id || o.finished) continue
          const gap = o.dist - r.dist
          const lateral = Math.abs(o.lateral - r.lateral)
          if (gap < 9 || gap > 110 || lateral > 6.5) continue
          const score = gap + lateral * 5
          if (score < best) {
            best = score
            target = o.id
          }
        }
        const nose = lengthHalf + half + 0.9
        this.spawnMissile(c.x + fx * nose, c.z + fz * nose, c.heading, r.id, target)
        break
      }
    }
    return true
  }

  /** Drops a bomb or a slick at a place. Online, this is how another player's item event lands here. */
  spawnHazard(kind: 'bomb' | 'slick', x: number, z: number, owner: number, life?: number): void {
    this.hazards.push({ kind, x, z, life: life ?? (kind === 'bomb' ? 25 : 12), owner, age: 0, hitIds: [] })
  }

  /** Fires a rocket from a place along a heading, homing a little on `target` (-1 = nobody). */
  spawnMissile(x: number, z: number, heading: number, owner: number, target: number): void {
    this.missiles.push({ x, z, heading, life: 3.2, owner, target })
  }

  /** The id of a car a rocket is flying at and is close to (for the warning on screen). */
  threat(id: number, racers: Racer[]): number {
    let nearest = Infinity
    const me = racers.find((r) => r.id === id)
    if (!me) return Infinity
    for (const m of this.missiles) {
      if (m.target !== id) continue
      nearest = Math.min(nearest, Math.hypot(m.x - me.car.x, m.z - me.car.z))
    }
    return nearest
  }

  /**
   * The nearest bomb/slick in this car's lane just ahead, in metres of road
   * (null when clear): the warning that gives a driver a chance to change
   * lane instead of meeting it blind round a corner. Own fresh drops and
   * hazards already behind do not count.
   */
  hazardAhead(r: Racer): number | null {
    let best: number | null = null
    for (const h of this.hazards) {
      if (h.owner === r.id && h.age < 2) continue
      const dx = h.x - r.car.x
      const dz = h.z - r.car.z
      const dist = Math.hypot(dx, dz)
      if (dist > 46 || dist < 4) continue
      const fx = Math.sin(r.car.heading)
      const fz = Math.cos(r.car.heading)
      const ahead = dx * fx + dz * fz
      const side = Math.abs(dx * -fz + dz * fx)
      if (ahead < 4 || side > 3.4) continue
      if (best === null || ahead < best) best = ahead
    }
    return best
  }

  /**
   * Moves everything one step. `simulated` says which cars this machine drives: online, only
   * those pick boxes up or get hit — a remote car takes its hits on its own machine, from the
   * item events it receives. Offline every car is simulated.
   */
  step(dt: number, racers: Racer[], simulated: (r: Racer) => boolean = () => true): void {
    for (const b of this.boxes) if (b.cooldown > 0) b.cooldown = Math.max(0, b.cooldown - dt)
    for (const [id, left] of this.fullCooldown) {
      if (left - dt <= 0) this.fullCooldown.delete(id)
      else this.fullCooldown.set(id, left - dt)
    }
    // Boxes: the nearest box the car's capsule actually reached this step
    // (swept from where the car was, so a fast car cannot jump over it, and
    // measured to the capsule surface, so a trailer flank counts and the
    // next lane's box does not).
    for (const r of racers) {
      if (r.finished || !simulated(r)) continue
      let nearest: ItemBox | null = null
      let nearestD = Infinity
      for (const b of this.boxes) {
        if (b.cooldown > 0) continue
        const now = capsuleDistance(r.car, r.stats, b.x, b.z)
        const sweptCar = { ...r.car, x: r.prevX, z: r.prevZ }
        const midCar = { ...r.car, x: (r.prevX + r.car.x) / 2, z: (r.prevZ + r.car.z) / 2 }
        const before = Math.min(capsuleDistance(sweptCar, r.stats, b.x, b.z), capsuleDistance(midCar, r.stats, b.x, b.z))
        const path = segmentDistance(b.x, b.z, r.prevX, r.prevZ, r.car.x, r.car.z) - capsuleOf(r.stats).half
        const d = Math.min(now, before, path)
        if (d <= PICKUP_RADIUS && d < nearestD) {
          nearest = b
          nearestD = d
        }
      }
      if (!nearest) continue
      if (r.item) {
        if (!this.fullCooldown.has(r.id)) {
          this.fullCooldown.set(r.id, 1.2)
          this.events.onFull?.(r)
        }
        continue
      }
      nearest.cooldown = 6
      const place01 = racers.length > 1 ? (r.place - 1) / (racers.length - 1) : 0.5
      r.item = this.roll(place01)
      this.events.onPickup?.(r, r.item)
    }
    // Bombs and slicks on the road, met by the capsule, not the centre: a
    // slick under a trailer's flank catches the semi, one beside its cab
    // centre but clear of the body does not.
    for (let i = this.hazards.length - 1; i >= 0; i -= 1) {
      const h = this.hazards[i]
      h.life -= dt
      h.age += dt
      let gone = h.life <= 0
      if (!gone) {
        for (const r of racers) {
          if (!simulated(r) || r.finished) continue
          if (capsuleDistance(r.car, r.stats, h.x, h.z) > (h.kind === 'bomb' ? 1.55 : 1.75)) continue
          // A car cannot be caught by its own hazard in the first moments after dropping it.
          if (h.owner === r.id && h.age < 0.9) continue
          if (h.kind === 'slick' && h.hitIds.includes(r.id)) continue
          if (h.kind === 'slick') h.hitIds.push(r.id)
          if (r.car.shield > 0) {
            r.car.shield = 0
            this.events.onHit?.(r, h.kind, true)
          } else if (h.kind === 'bomb') {
            this.stun(r, 1.0)
            this.events.onHit?.(r, 'bomb', false)
          } else if (r.car.slick <= 0.1) {
            r.car.slick = 1.5
            this.events.onHit?.(r, 'slick', false)
          }
          if (h.kind === 'bomb') gone = true
        }
      }
      if (gone) this.hazards.splice(i, 1)
    }
    // Rockets: fast, they bend a little towards their target, and a hard
    // enough turn gets out of the way. The hit test is swept along the
    // rocket's step against the capsule spine, so it cannot jump a trailer.
    for (let i = this.missiles.length - 1; i >= 0; i -= 1) {
      const m = this.missiles[i]
      m.life -= dt
      const target = racers.find((r) => r.id === m.target && !r.finished)
      if (target) {
        const dx = target.car.x - m.x
        const dz = target.car.z - m.z
        const dist = Math.hypot(dx, dz)
        // A rocket that has been dodged past its target loses the lock and
        // flies on: the swerve that beat it is rewarded, it never U-turns
        // back for a second try.
        if (dist < 30 && dx * Math.sin(m.heading) + dz * Math.cos(m.heading) < 0) {
          m.target = -1
        } else {
          const want = Math.atan2(dx, dz)
          let diff = want - m.heading
          while (diff > Math.PI) diff -= Math.PI * 2
          while (diff < -Math.PI) diff += Math.PI * 2
          // Skill shakes the lock: a drifting car (slip angle the seeker
          // cannot read) and a boosting car both bend the rocket less.
          const turn = target.car.drifting ? 0.55 : target.car.boostTime > 0 || target.car.nitroOn ? 0.8 : 1.0
          m.heading += Math.max(-turn * dt, Math.min(turn * dt, diff))
        }
      }
      const speed = Math.max(57, (target && m.target >= 0 ? speedOf(target.car) : 0) + 19)
      const fromX = m.x
      const fromZ = m.z
      m.x += Math.sin(m.heading) * speed * dt
      m.z += Math.cos(m.heading) * speed * dt
      let done = m.life <= 0
      for (const r of racers) {
        if (r.id === m.owner || done || !simulated(r) || r.finished) continue
        const reach = capsuleOf(r.stats).half + 1.1
        const hit = capsuleSegments(r.car, r.stats).some(
          (seg) => segmentSegmentDistance([fromX, fromZ, m.x, m.z], seg) <= reach
        )
        if (hit) {
          if (r.car.shield > 0) {
            r.car.shield = 0
            this.events.onHit?.(r, 'rocket', true)
          } else {
            this.stun(r, 1.3)
            this.events.onHit?.(r, 'rocket', false)
          }
          done = true
        }
      }
      if (done) this.missiles.splice(i, 1)
    }
  }

  private stun(r: Racer, seconds: number): void {
    const c = r.car
    c.stun = seconds
    c.spin = 0
    c.bump = 1
    endDrift(c, false)
    // A hard knock: most of the speed goes.
    const k = 0.45
    c.vx *= k
    c.vz *= k
  }
}
