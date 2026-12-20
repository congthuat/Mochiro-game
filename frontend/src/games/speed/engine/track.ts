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
  theme: 'sakura' | 'neon'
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
  /** Distance from the start line along the road. */
  s: number
}

export const STEP = 3

/** The first track: a rounded loop with a long straight, a sweeper and a hairpin. Star-shaped, so it never crosses itself. */
export function sakuraTrack(): TrackDef {
  const points: [number, number, number][] = []
  const count = 44
  for (let i = 0; i < count; i += 1) {
    const a = (i / count) * Math.PI * 2
    const r = 160 * (1 + 0.22 * Math.sin(2 * a + 0.6) + 0.13 * Math.sin(3 * a + 1.9) + 0.07 * Math.sin(5 * a + 0.4))
    // Flat for now: a hill needs an embankment under it, or the road floats.
    points.push([Math.cos(a) * r * 1.55, Math.sin(a) * r, 0])
  }
  return { id: 'sakura', name: 'speed.track.sakura', width: 15, points, theme: 'sakura' }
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

export const TRACKS: Record<string, () => TrackDef> = { sakura: sakuraTrack, neon: neonTrack }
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
      const next = spaced[(i + 1) % n]
      const t = new THREE.Vector3(next.x - p.x, 0, next.z - p.z).normalize()
      this.samples.push({ p, t, n: new THREE.Vector3(-t.z, 0, t.x), curve: 0, s: (i / n) * total })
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
