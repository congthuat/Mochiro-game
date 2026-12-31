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
  theme: 'sakura' | 'neon' | 'saigon' | 'desert' | 'snow' | 'heritage' | 'phoco'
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

/**
 * Quintic smootherstep: like smoothstep but the second derivative is also zero at both
 * ends, so a ramp joins the flat (and the plateau) without a kink in the curvature.
 * From the cockpit that kink was a visible jolt every time a climb started or ended.
 */
const smooth = (a: number, b: number, u: number): number => {
  const t = Math.max(0, Math.min(1, (u - a) / (b - a)))
  return t * t * t * (t * (t * 6 - 15) + 10)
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
 * in the south hill and back down to the line. Flattened 2026-12-22 at the driver's request
 * ("làm đường phẳng lại"): heights down ~15%, ramps ~40% longer, grades under about 7.5% and
 * half the old curvature, so the cockpit stops bouncing over every crest. The bridge deck and
 * the tunnel stay level where their structures stand.
 */
export function sakuraElevation(u: number): number {
  return (
    6.4 * plateau(u, 0.02, 0.135, 0.225, 0.345) + // the bridge deck and its ramps
    0.4 * hill(u, 0.18, 0.12) + // a gentle arch over the water
    3.8 * hill(u, 0.4, 0.19) +
    7.0 * hill(u, 0.52, 0.23) +
    7.8 * hill(u, 0.64, 0.28) + // the blind crest
    5.6 * plateau(u, 0.64, 0.795, 0.885, 0.985) // up to, level through, and down from the tunnel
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
 * sweeper onto the canal straight. Flattened with Sakura 2026-12-22: longer ramps, grades
 * under about 6%, the deck itself still level.
 */
export function saigonElevation(u: number): number {
  return 3.8 * plateau(u, 0.71, 0.795, 0.835, 0.925)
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

/**
 * Sa Mạc Hoàng Hôn's height: long dune swells, never a climb — the road rises
 * and falls a few metres over hundreds, so at speed it feels like breathing
 * over sand, and the low sun rakes across every crest.
 */
export function desertElevation(u: number): number {
  return 2.6 * hill(u, 0.3, 0.34) + 3.4 * hill(u, 0.62, 0.3) + 1.8 * hill(u, 0.88, 0.24)
}

/**
 * The fourth track, a different family from the three loops: a long desert
 * straight (the start/finish, ~600 m flat out), one huge banked-feeling
 * sweeper round the east dunes, a fast kinked back straight, and a wide west
 * bowl that tightens just enough to punish a lazy line. Authored wide
 * (17 m) so drift chains and slipstream fights have room; the lap is the
 * longest in the game, so prizes scale with it.
 */
export function desertTrack(): TrackDef {
  const points: [number, number, number][] = [
    [-380, -150, 0], [-180, -156, 0], [40, -158, 0], [250, -152, 0],
    [360, -128, 0], [425, -70, 0], [442, 8, 0], [408, 84, 0],
    [322, 138, 0], [205, 162, 0], [80, 150, 0], [-40, 166, 0],
    [-170, 158, 0], [-292, 138, 0], [-385, 92, 0], [-432, 18, 0],
    [-430, -68, 0], [-408, -122, 0],
  ]
  return {
    id: 'desert',
    name: 'speed.track.desert',
    width: 17,
    points,
    theme: 'desert',
    elevation: desertElevation,
  }
}

/**
 * Đỉnh Tuyết's height: the start sits in the valley, the road climbs through
 * the pine switchbacks to a high plateau on the north side, then drops down
 * the fast south-west sweeper back to the line. Grades stay under ~7% so the
 * climb is a rhythm change, not a wall.
 */
export function snowElevation(u: number): number {
  return 11 * plateau(u, 0.16, 0.42, 0.66, 0.9) + 2.2 * hill(u, 0.55, 0.22)
}

/**
 * The fifth track, the technical opposite of the desert: a compact mountain
 * circuit of tight hairpins and linked S-bends on a narrower road (15 m).
 * A short start straight, a double-apex hairpin in the east, switchbacks
 * climbing north, a blind crest, then a fast downhill sweeper home. Where
 * the desert rewards top speed, this one rewards braking points and grip.
 */
export function snowTrack(): TrackDef {
  const points: [number, number, number][] = [
    [-240, -170, 0], [-70, -178, 0], [100, -172, 0], [225, -148, 0],
    [300, -92, 0], [306, -8, 0], [248, 58, 0], [158, 44, 0],
    [96, -6, 0], [38, 34, 0], [-14, 96, 0], [-86, 128, 0],
    [-162, 104, 0], [-206, 152, 0], [-282, 160, 0], [-348, 104, 0],
    [-360, 8, 0], [-324, -88, 0], [-288, -142, 0],
  ]
  return {
    id: 'snow',
    name: 'speed.track.snow',
    width: 15,
    points,
    theme: 'snow',
    elevation: snowElevation,
  }
}

/**
 * Di Sản Việt: a daylight heritage circuit. Four long straights, each one driving
 * straight THROUGH a Vietnamese citadel gate (Đoan Môn south, Ô Quan Chưởng east,
 * Ngọ Môn north, Khuê Văn Các west — the models stand astride the road in world.ts,
 * their centre arches carved to a fair opening), linked by four fast sweepers.
 * Flat and wide (16 m) so six cars can fight through a gate side by side; the
 * landmarks beside the road (Tháp Rùa, Nhà thờ Đức Bà, Phước Duyên, Ponagar) are
 * the scenery, the gates are the lap.
 */
export function heritageTrack(): TrackDef {
  const points: [number, number, number][] = [
    [-320, -170, 0], [-80, -178, 0], [160, -172, 0], [330, -140, 0],
    [405, -60, 0], [410, 40, 0], [350, 120, 0], [220, 165, 0],
    [20, 178, 0], [-200, 168, 0], [-350, 120, 0], [-415, 30, 0],
    [-410, -70, 0], [-375, -140, 0],
  ]
  return { id: 'heritage', name: 'speed.track.heritage', width: 16, points, theme: 'heritage' }
}

/**
 * Phố Cổ: a daylight old-quarter street circuit, the narrowest lap in the
 * game (12.5 m). The outline is authored as city blocks, not a flowing loop:
 * long shophouse straights joined by square street corners (dense points
 * either side of each corner keep the Catmull-Rom radius tight, 18-30 m), and
 * the north side steps down a block halfway along, so one lap has six real
 * corners plus the jog. Flat, so braking points and the racing line through
 * the corners are the whole lap; tube houses, signs, stalls, motorbikes and
 * cyclos crowd both pavements in world.ts, always behind the barrier face.
 */
export function phocoTrack(): TrackDef {
  const points: [number, number, number][] = [
    [-160, -150, 0], [-40, -150, 0], [90, -150, 0], [190, -150, 0],
    [232, -149, 0], [254, -140, 0], [264, -118, 0], [266, -88, 0],
    [266, -20, 0], [266, 55, 0], [262, 105, 0],
    [252, 134, 0], [228, 150, 0], [190, 157, 0], [110, 158, 0], [70, 157, 0],
    [44, 151, 0], [33, 128, 0], [32, 104, 0], [22, 83, 0], [-8, 77, 0],
    [-90, 76, 0], [-180, 76, 0], [-232, 72, 0], [-256, 52, 0], [-264, 18, 0],
    [-264, -50, 0], [-260, -105, 0], [-248, -134, 0], [-218, -148, 0],
  ]
  return { id: 'phoco', name: 'speed.track.phoco', width: 12.5, points, theme: 'phoco' }
}

export const TRACKS: Record<string, () => TrackDef> = {
  sakura: sakuraTrack,
  neon: neonTrack,
  saigon: saigonTrack,
  desert: desertTrack,
  snow: snowTrack,
  heritage: heritageTrack,
  phoco: phocoTrack,
}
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

  /**
   * Where a point near sample `hint` sits along the lap, in fractional samples. Heights and
   * grades are read at this fractional position, so they move continuously as the car does
   * instead of stepping sample to sample. The point is projected onto the two road segments
   * beside the hint and the closer one wins: projecting onto the hint's tangent instead
   * jumped by over a centimetre of height whenever the nearest sample changed on a graded
   * corner with the car off-centre (the tangent turns, the lateral offset leaks into "along").
   */
  fractionalIndex(x: number, z: number, hint: number): number {
    let bestFi = hint
    let bestD = Infinity
    for (const start of [hint - 1, hint]) {
      const a = this.at(start)
      const b = this.at(start, 1)
      const abx = b.p.x - a.p.x
      const abz = b.p.z - a.p.z
      const len2 = abx * abx + abz * abz || 1
      const t = Math.max(0, Math.min(1, ((x - a.p.x) * abx + (z - a.p.z) * abz) / len2))
      const dx = x - (a.p.x + abx * t)
      const dz = z - (a.p.z + abz * t)
      const d = dx * dx + dz * dz
      if (d < bestD) {
        bestD = d
        bestFi = start + t
      }
    }
    return bestFi
  }

  /**
   * Height and grade at a fractional sample position, from a cubic Hermite spline through the
   * sample heights with the sample grades as tangents. The old straight-line interpolation
   * kinked at every sample (every 3 m): at speed the car's vertical velocity stepped ~15 times
   * a second and the cockpit shook. The spline's slope is continuous, so the climb is one
   * smooth motion; it stays within a few millimetres of the drawn road ribbon.
   */
  private splineAt(fi: number): { y: number; grade: number } {
    const n = this.samples.length
    const i0 = Math.floor(fi)
    const t = fi - i0
    const a = this.samples[((i0 % n) + n) % n]
    const b = this.samples[(((i0 + 1) % n) + n) % n]
    const m0 = a.grade * STEP
    const m1 = b.grade * STEP
    const t2 = t * t
    const t3 = t2 * t
    const y = (2 * t3 - 3 * t2 + 1) * a.p.y + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * b.p.y + (t3 - t2) * m1
    const dy = (6 * t2 - 6 * t) * a.p.y + (3 * t2 - 4 * t + 1) * m0 + (-6 * t2 + 6 * t) * b.p.y + (3 * t2 - 2 * t) * m1
    return { y, grade: dy / STEP }
  }

  /** Road height under a point near sample `hint`, spline-smooth so cars do not step up the hill. */
  heightAt(x: number, z: number, hint: number): number {
    return this.splineAt(this.fractionalIndex(x, z, hint)).y
  }

  /**
   * The road's grade (rise over run) under a point near sample `hint`, continuous like the
   * height. Physics, the body's pitch on the hill and the cockpit camera all read this; the
   * per-sample grade they used before changed in one step every 3 m, which pitched the dash
   * against the horizon ~15 times a second at speed.
   */
  gradeAt(x: number, z: number, hint: number): number {
    return this.splineAt(this.fractionalIndex(x, z, hint)).grade
  }

  /** Road height at a fractional sample position (for looking up the road ahead, smoothly). */
  heightAtIndex(fi: number): number {
    return this.splineAt(fi).y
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
  grid(slot: number, rowStep = 3): { x: number; z: number; heading: number } {
    const row = Math.floor(slot / 2)
    const lane = slot % 2 === 0 ? -1 : 1
    const base = this.at(this.count - 3 - row * rowStep)
    const x = base.p.x + base.n.x * lane * (this.width * 0.19)
    const z = base.p.z + base.n.z * lane * (this.width * 0.19)
    return { x, z, heading: Math.atan2(base.t.x, base.t.z) }
  }
}
