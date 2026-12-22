// A track is a closed curve with a width. Everything about a lap (where the road is, how sharp the
// next corner is, how far along a car has got, whether it is on the road) is read from samples of
// that curve taken every few metres.
import * as THREE from 'three'

export interface TrackDef {
  id: string
  /** i18n key of the name. */
  name: string
  width: number
  /** The closed outline, in metres: [x, z, height]. */
  points: [number, number, number][]
  theme: 'sakura' | 'neon' | 'saigon'
  /** Road height (m) at a fraction u of the lap, when the track climbs. Flat when absent. */
  elevation?: (u: number) => number
  /** Lap fractions [from, to] where the road is a bridge deck / runs through a tunnel. */
  bridge?: [number, number]
  tunnel?: [number, number]
}

export interface Sample {
  /** Centre of the road. */
  p: THREE.Vector3
  /** Unit direction of travel (flat). */
  t: THREE.Vector3
  /** Unit vector pointing to the right of the direction of travel (flat). Looking along +z the right is -x. */
  n: THREE.Vector3
  /** Signed turning: positive turns right, in radians per metre. */
  curve: number
  /** Rise over run along the direction of travel (0.08 = an 8% climb). */
  grade: number
  /** Distance from the start line along the road. */
  s: number
}

export const STEP = 3

const smooth = (a: number, b: number, u: number): number => {
  const t = Math.max(0, Math.min(1, (u - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
/** A plateau: rises between a..b, holds, falls between c..d. */
const plateau = (u: number, a: number, b: number, c: number, d: number): number => smooth(a, b, u) * (1 - smooth(c, d, u))
/** A single rounded hill centred on `at`, `wide` of the lap across. */
const hill = (u: number, at: number, wide: number): number => {
  const d = Math.abs(u - at)
  return d >= wide / 2 ? 0 : 0.5 + 0.5 * Math.cos((d / (wide / 2)) * Math.PI)
}

/**
 * Sakura's height over a lap: flat at the start, a climb onto the bridge over the lake on the
 * north straight, rolling hills round the west with a blind crest, then level through the tunnel
 * in the south hill and back down to the line. Grades stay under about 9%.
 */
export function sakuraElevation(u: number): number {
  return (
    7.2 * plateau(u, 0.055, 0.135, 0.225, 0.305) + // the bridge deck and its ramps
    0.7 * hill(u, 0.18, 0.1) + // a gentle arch over the water
    4.5 * hill(u, 0.4, 0.17) +
    8.5 * hill(u, 0.52, 0.2) +
    9.5 * hill(u, 0.64, 0.26) + // the blind crest
    8 * plateau(u, 0.66, 0.795, 0.885, 0.975) // up to, level through, and down from the tunnel
  )
}

/** The first track: a rounded loop with a long straight, a sweeper and a hairpin. Star-shaped, so it never crosses itself. */
export function sakuraTrack(): TrackDef {
  const points: [number, number, number][] = []
  const count = 44
  for (let i = 0; i < count; i += 1) {
    const a = (i / count) * Math.PI * 2
    const r = 160 * (1 + 0.22 * Math.sin(2 * a + 0.6) + 0.13 * Math.sin(3 * a + 1.9) + 0.07 * Math.sin(5 * a + 0.4))
    points.push([Math.cos(a) * r * 1.55, Math.sin(a) * r, 0])
  }
  return {
    id: 'sakura',
    name: 'speed.track.sakura',
    width: 15,
    points,
    theme: 'sakura',
    elevation: sakuraElevation,
    bridge: [0.135, 0.225],
    tunnel: [0.795, 0.885],
  }
}

/** The second track: a night circuit through a neon city, longer and with more corners. */
export function neonTrack(): TrackDef {
  const points: [number, number, number][] = []
  const count = 52
  for (let i = 0; i < count; i += 1) {
    const a = (i / count) * Math.PI * 2
    const r = 150 * (1 + 0.18 * Math.sin(2 * a + 2.2) + 0.09 * Math.sin(4 * a + 0.3) + 0.03 * Math.sin(6 * a + 1.1))
    points.push([Math.cos(a) * r * 1.8, Math.sin(a) * r, 0])
  }
  return { id: 'neon', name: 'speed.track.neon', width: 16, points, theme: 'neon' }
}

/**
 * Sài Gòn Đêm's height over a lap: a flat city, except the west straight, which climbs onto
 * the bridge over the canal, runs level across it and drops back down through the south-west
 * sweeper onto the canal straight. Grades stay under about 8%.
 */
export function saigonElevation(u: number): number {
  return 4.2 * plateau(u, 0.74, 0.795, 0.835, 0.9)
}

/**
 * The third track: a warm night circuit through a Vietnamese old quarter of tube houses,
 * lanterns and night-market stalls. Unlike the two sine loops this one is authored point by
 * point, so each sector drives differently: a long straight along the canal, a fast south-east
 * sweeper, the tight S of the night market, the flowing S-bends of the alley, the roundabout
 * arc in the north-west, then the bridge over the canal and home. Same lap length as the
 * others (about 1.47 km); a more technical lap, so it runs a little longer on the clock.
 */
export function saigonTrack(): TrackDef {
  const points: [number, number, number][] = [
    [-44, 168, 0], [66, 166, 0], [176, 163, 0], [251, 149, 0], [305, 119, 0], [330, 69, 0],
    [326, 17, 0], [298, -20, 0], [259, -40, 0], [211, -32, 0], [154, -52, 0], [92, -46, 0],
    [30, -62, 0], [-30, -57, 0], [-92, -71, 0], [-149, -72, 0], [-193, -77, 0], [-225, -69, 0],
    [-248, -44, 0], [-259, -4, 0], [-261, 44, 0], [-258, 92, 0], [-241, 130, 0], [-197, 155, 0],
    [-130, 168, 0],
  ]
  return {
    id: 'saigon',
    name: 'speed.track.saigon',
    width: 15,
    points,
    theme: 'saigon',
    elevation: saigonElevation,
    bridge: [0.795, 0.835],
  }
}

export const TRACKS: Record<string, () => TrackDef> = { sakura: sakuraTrack, neon: neonTrack, saigon: saigonTrack }
export const TRACK_IDS = Object.keys(TRACKS)

export class Track {
  readonly def: TrackDef
  readonly samples: Sample[] = []
  readonly length: number
  readonly width: number
  private readonly curve: THREE.CatmullRomCurve3

  constructor(def: TrackDef) {
    this.def = def
    this.width = def.width
    this.curve = new THREE.CatmullRomCurve3(
      def.points.map(([x, z, y]) => new THREE.Vector3(x, y, z)),
      true,
      'centripetal'
    )
    const total = this.curve.getLength()
    const count = Math.max(24, Math.round(total / STEP))
    this.length = total
    const spaced = this.curve.getSpacedPoints(count)
    spaced.pop()
    const n = spaced.length
    for (let i = 0; i < n; i += 1) {
      const p = spaced[i]
      if (def.elevation) p.y = def.elevation(i / n)
      const next = spaced[(i + 1) % n]
      const t = new THREE.Vector3(next.x - p.x, 0, next.z - p.z).normalize()
      this.samples.push({ p, t, n: new THREE.Vector3(-t.z, 0, t.x), curve: 0, grade: 0, s: (i / n) * total })
    }
    // Grade from the height change over the next few samples, so a car's nose follows the hill smoothly.
    for (let i = 0; i < n; i += 1) {
      const back = this.samples[(i - 2 + n) % n].p.y
      const ahead = this.samples[(i + 2) % n].p.y
      this.samples[i].grade = (ahead - back) / (STEP * 4)
    }
    // Turning rate from the change of heading, smoothed over a few samples.
    for (let i = 0; i < n; i += 1) {
      const a = this.samples[(i - 2 + n) % n].t
      const b = this.samples[(i + 2) % n].t
      const cross = a.x * b.z - a.z * b.x
      this.samples[i].curve = Math.asin(Math.max(-1, Math.min(1, cross))) / (STEP * 4)
    }
  }

  get count(): number {
    return this.samples.length
  }

  /** The sample `ahead` places further along (wraps round the lap). */
  at(index: number, ahead = 0): Sample {
    const n = this.samples.length
    return this.samples[(((index + ahead) % n) + n) % n]
  }

  /**
   * Where a point is on the road: the nearest sample (searched around `hint`, which is where the
   * car was a moment ago) and how far to the right of the centre line it is.
   */
  project(x: number, z: number, hint: number): { index: number; lateral: number; dist: number } {
    const n = this.samples.length
    let best = hint
    let bestD = Infinity
    for (let k = -16; k <= 16; k += 1) {
      const i = (((hint + k) % n) + n) % n
      const p = this.samples[i].p
      const d = (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z)
      if (d < bestD) {
        bestD = d
        best = i
      }
    }
    const s = this.samples[best]
    const lateral = (x - s.p.x) * s.n.x + (z - s.p.z) * s.n.z
    return { index: best, lateral, dist: Math.sqrt(bestD) }
  }

  /** Road height under a point near sample `hint`, interpolated between samples so cars do not step up the hill. */
  heightAt(x: number, z: number, hint: number): number {
    const s = this.at(hint)
    const along = Math.max(-STEP, Math.min(STEP, (x - s.p.x) * s.t.x + (z - s.p.z) * s.t.z))
    const other = this.at(hint, along >= 0 ? 1 : -1)
    return s.p.y + (other.p.y - s.p.y) * (Math.abs(along) / STEP)
  }

  /** Road height under any point (searched over the whole lap; for the ghost and dropped items). */
  heightAtPoint(x: number, z: number): number {
    let best = 0
    let bestD = Infinity
    for (let i = 0; i < this.samples.length; i += 1) {
      const p = this.samples[i].p
      const d = (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z)
      if (d < bestD) {
        bestD = d
        best = i
      }
    }
    return this.heightAt(x, z, best)
  }

  /** Is sample `index` on the bridge / in the tunnel? */
  onBridge(index: number): boolean {
    return !!this.def.bridge && index / this.count >= this.def.bridge[0] && index / this.count <= this.def.bridge[1]
  }
  inTunnel(index: number): boolean {
    return !!this.def.tunnel && index / this.count >= this.def.tunnel[0] && index / this.count <= this.def.tunnel[1]
  }

  /** Start grid: row `row`, left or right lane, slightly behind the line. */
  grid(slot: number): { x: number; z: number; heading: number } {
    const row = Math.floor(slot / 2)
    const lane = slot % 2 === 0 ? -1 : 1
    const base = this.at(this.count - 3 - row * 3)
    const x = base.p.x + base.n.x * lane * (this.width * 0.19)
    const z = base.p.z + base.n.z * lane * (this.width * 0.19)
    return { x, z, heading: Math.atan2(base.t.x, base.t.z) }
  }
}
