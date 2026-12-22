// Items: boxes on the road, what comes out of them (by place: the pack behind gets the sharp tools, the leader gets
// the light ones), and what each does. Every attack can be seen coming and can be dodged or blocked; nothing
// homes in on the leader no matter what.
import { endDrift, speedOf } from './car'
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

/** How close (metres, on the ground) a car must pass to a box to take it. Generous: boxes sit between lanes. */
export const PICKUP_RADIUS = 4.2

/** Distance from a point to the segment a car travelled this step, so a fast car cannot jump over a box. */
function segmentDistance(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax
  const dz = bz - az
  const len2 = dx * dx + dz * dz
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2)) : 0
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t))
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

  /** Uses the item `r` is holding. Returns true when something was used. */
  use(r: Racer, racers: Racer[]): boolean {
    const kind = r.item
    if (!kind) return false
    r.item = null
    const c = r.car
    const fx = Math.sin(c.heading)
    const fz = Math.cos(c.heading)
    this.events.onFire?.(r, kind)
    switch (kind) {
      case 'bomb':
        this.spawnHazard('bomb', c.x - fx * 4.2, c.z - fz * 4.2, r.id)
        break
      case 'slick':
        this.spawnHazard('slick', c.x - fx * 4.2, c.z - fz * 4.2, r.id)
        break
      case 'shield':
        c.shield = 9
        break
      case 'gas':
        c.boostTime = Math.max(c.boostTime, 2.2)
        c.boostPower = Math.max(c.boostPower, 0.3)
        c.sinceBoost = 0
        break
      case 'rocket': {
        // At the nearest car ahead in the road; none ahead and it just flies on.
        let target = -1
        let best = 110
        for (const o of racers) {
          if (o.id === r.id) continue
          const gap = o.dist - r.dist
          if (gap > 0 && gap < best) {
            best = gap
            target = o.id
          }
        }
        this.spawnMissile(c.x + fx * 3, c.z + fz * 3, c.heading, r.id, target)
        break
      }
    }
    return true
  }

  /** Drops a bomb or a slick at a place. Online, this is how another player's item event lands here. */
  spawnHazard(kind: 'bomb' | 'slick', x: number, z: number, owner: number, life?: number): void {
    this.hazards.push({ kind, x, z, life: life ?? (kind === 'bomb' ? 25 : 12), owner })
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
    // Boxes. The check runs over the ground the car covered this step, not just where it ended up.
    for (const r of racers) {
      if (r.finished || !simulated(r)) continue
      const px = r.car.x - r.car.vx * dt
      const pz = r.car.z - r.car.vz * dt
      for (const b of this.boxes) {
        if (b.cooldown > 0) continue
        if (segmentDistance(b.x, b.z, px, pz, r.car.x, r.car.z) >= PICKUP_RADIUS) continue
        if (r.item) {
          if (!this.fullCooldown.has(r.id)) {
            this.fullCooldown.set(r.id, 1.2)
            this.events.onFull?.(r)
          }
          break
        }
        b.cooldown = 6
        const place01 = racers.length > 1 ? (r.place - 1) / (racers.length - 1) : 0.5
        r.item = this.roll(place01)
        this.events.onPickup?.(r, r.item)
        break
      }
    }
    // Bombs and slicks on the road.
    for (let i = this.hazards.length - 1; i >= 0; i -= 1) {
      const h = this.hazards[i]
      h.life -= dt
      let gone = h.life <= 0
      for (const r of racers) {
        if (gone && h.kind === 'bomb') break
        if (!simulated(r)) continue
        if (Math.hypot(h.x - r.car.x, h.z - r.car.z) > (h.kind === 'bomb' ? 2.8 : 3.4)) continue
        // A car cannot be caught by its own bomb in the first moments after dropping it.
        if (h.owner === r.id && h.life > (h.kind === 'bomb' ? 24 : 11.2)) continue
        if (r.car.shield > 0) {
          r.car.shield = 0
          this.events.onHit?.(r, h.kind, true)
        } else if (h.kind === 'bomb') {
          this.stun(r, 1.15)
          this.events.onHit?.(r, 'bomb', false)
        } else if (r.car.slick <= 0.1) {
          r.car.slick = 1.5
          this.events.onHit?.(r, 'slick', false)
        }
        if (h.kind === 'bomb') gone = true
      }
      if (gone) this.hazards.splice(i, 1)
    }
    // Rockets: fast, they bend a little towards their target, and a hard enough turn gets out of the way.
    for (let i = this.missiles.length - 1; i >= 0; i -= 1) {
      const m = this.missiles[i]
      m.life -= dt
      const target = racers.find((r) => r.id === m.target)
      if (target) {
        const want = Math.atan2(target.car.x - m.x, target.car.z - m.z)
        let diff = want - m.heading
        while (diff > Math.PI) diff -= Math.PI * 2
        while (diff < -Math.PI) diff += Math.PI * 2
        m.heading += Math.max(-1.0 * dt, Math.min(1.0 * dt, diff))
      }
      const speed = Math.max(60, (target ? speedOf(target.car) : 0) + 22)
      m.x += Math.sin(m.heading) * speed * dt
      m.z += Math.cos(m.heading) * speed * dt
      let done = m.life <= 0
      for (const r of racers) {
        if (r.id === m.owner || done || !simulated(r)) continue
        if (Math.hypot(m.x - r.car.x, m.z - r.car.z) < 2.6) {
          if (r.car.shield > 0) {
            r.car.shield = 0
            this.events.onHit?.(r, 'rocket', true)
          } else {
            this.stun(r, 1.5)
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
