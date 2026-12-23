// Who is sitting in the car: the player's own Mochiro hero, in the costume and
// accessories they wear in the runner, with their pet in the passenger seat.
// This module is pure data (no three.js) so the online look, the bot outfits and
// the cabin-fit maths can be checked without a renderer — scripts/speed-driver-check.ts
// runs the fit against the measured vertices of all twenty-one cars.
import { COSTUME_BY_ID, type AccessoryKind } from '../../../runner/costumes'
import { PIECES } from '../../../runner/accessory-pieces'
import type { VehicleKind } from './cars'

export interface DriverLook {
  /** Hero id (runner/config.ts CHARACTER_IDS). */
  hero: string
  /** Costume id worn by that hero, or null for their own clothes. */
  costume: string | null
  /** Accessory ids in the head / back / face slots, or null. */
  head: string | null
  back: string | null
  face: string | null
  /** Pet id riding in the passenger seat, or null. */
  pet: string | null
}

export const HERO_IDS = ['kai', 'mika', 'bjorn', 'nyx', 'rin', 'tim', 'ezgi', 'jeremy']
export const PET_IDS = [
  'pet_coin', 'pet_node', 'pet_cat', 'pet_dog', 'pet_bunny', 'pet_fox',
  'pet_panda', 'pet_duck', 'pet_penguin', 'pet_dragon', 'pet_whale', 'pet_mochi',
]

export const DEFAULT_DRIVER: DriverLook = { hero: 'kai', costume: null, head: null, back: null, face: null, pet: null }

const pieceInSlot = (id: unknown, slot: 'head' | 'back' | 'face'): string | null =>
  typeof id === 'string' && PIECES[id]?.slot === slot ? id : null

/**
 * Whatever arrived as a driver look, made safe field by field against the real
 * catalogues. A client that predates drivers sends nothing and gets the default
 * hero; a hostile one cannot name a costume, accessory or pet that does not exist.
 */
export function cleanDriverLook(raw: unknown): DriverLook {
  const look = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  return {
    hero: typeof look.hero === 'string' && HERO_IDS.includes(look.hero) ? look.hero : DEFAULT_DRIVER.hero,
    costume: typeof look.costume === 'string' && COSTUME_BY_ID[look.costume] ? look.costume : null,
    head: pieceInSlot(look.head, 'head'),
    back: pieceInSlot(look.back, 'back'),
    face: pieceInSlot(look.face, 'face'),
    pet: typeof look.pet === 'string' && PET_IDS.includes(look.pet) ? look.pet : null,
  }
}

export const sameDriverLook = (a: DriverLook, b: DriverLook): boolean =>
  a.hero === b.hero && a.costume === b.costume && a.head === b.head && a.back === b.back && a.face === b.face && a.pet === b.pet

/**
 * How far the tallest thing on the driver's head reaches above the crown, in rig
 * units (the head top is 2.224, the hips 0.41 — see runner/hero-fit.ts). Measured
 * generously from the piece builders in runner/costume-dress.ts: a wizard hat and
 * bunny ears are the tall ones, a halo floats, most hats add a hand's breadth.
 * A head-slot accessory replaces the costume's own head piece, so only one counts.
 */
const HEAD_EXTRA: Partial<Record<AccessoryKind, number>> = {
  wizard: 0.62, bunny: 0.58, chef: 0.5, halo: 0.42, archalo: 0.42, antenna: 0.45,
  ears: 0.34, kabuto: 0.34, lanterns: 0.3, whalehood: 0.28, sleepcap: 0.26,
  crown: 0.24, nonla: 0.2, tricorn: 0.22, helmet: 0.18, hood: 0.16,
  cap: 0.14, roundcap: 0.14, hardhat: 0.16, headphones: 0.14, hair: 0.12, headband: 0.08,
}

export function headExtraRig(look: DriverLook): number {
  const worn = look.head ? PIECES[look.head]?.defs : undefined
  const kinds = worn?.length
    ? worn.map((def) => def.kind)
    : (look.costume ? COSTUME_BY_ID[look.costume]?.accessories ?? [] : []).map((def) => def.kind)
  return Math.max(0.1, ...kinds.map((kind) => HEAD_EXTRA[kind] ?? 0.1))
}

/** The cabin of one car, measured from its real model (car-model.ts), in car-local metres. */
export interface Cabin {
  /** Centre of the steering wheel. The driver sits on this side; the pet mirrors it. */
  wheel: { x: number; y: number; z: number }
  /** Steering wheel radius, for where the hands grip. */
  wheelRadius: number
  /** Top of the glass over the driver's head spot. */
  glassTop: number
  /** Top of the driver's seat cushion. */
  cushionY: number
  /** Ordinary car unless this is a formula car, motorcycle or heavy vehicle.
      For a motorcycle, `wheel` is the handlebar centre and `wheelRadius` the
      half-spread of the grips; glassTop is the clearance the headwear needs. */
  kind?: VehicleKind
}

/** Rig landmarks (runner/hero-fit.ts): hips and head top in bind-pose units. */
export const RIG_HIPS_Y = 0.41
export const RIG_HEAD_TOP = 2.224
/** The runner's fit scale: modelHeight 1.74 over a ~2.47-unit rig. */
export const RIG_FIT = 0.704

export interface DriverFit {
  /** Uniform scale on top of the runner fit, so the head clears the glass. */
  scale: number
  /** Where the hips sit, car-local. */
  hips: { x: number; y: number; z: number }
  /** Head-plus-headwear top, car-local y. Must stay under Cabin.glassTop. */
  headTopY: number
}

/**
 * Seats the driver in one car's cabin. The chibi hero is big-headed (0.81 m across
 * at runner size) and a supercar cabin is low, so the driver is scaled to the
 * measured headroom of *this* car and *this* headwear — a wizard hat in the
 * lowest car shrinks the driver a little rather than poking through the roof.
 * Hips sink slightly into the cushion, the way a seated body compresses it.
 */
export function fitDriver(cabin: Cabin, look: DriverLook, rigFit: number = RIG_FIT): DriverFit {
  // Hips sink into the bucket seat: a supercar cushion is a shell the body sits
  // *in*, and sinking is what buys the headroom for a driver big enough that
  // their arms can reach the wheel (arm span is 0.58 rig units shoulder to hand).
  const kind = cabin.kind ?? 'car'
  // Enclosed hips sit only a little into the cushion: sinking 0.15 put the
  // head below the window line in high-sill cars (Musashi/Ogosoka showed a
  // white sliver instead of a driver). Moto hips ride higher on the seat.
  const hipsY = cabin.cushionY + (kind === 'moto' ? 0.22 : kind === 'formula' ? 0.02 : kind === 'heavy' || cabin.glassTop < 1.05 ? -0.15 : -0.08)
  const seatedRig = RIG_HEAD_TOP - RIG_HIPS_Y + headExtraRig(look)
  const room = cabin.glassTop - 0.045 - hipsY
  const cap = kind === 'moto' ? 0.54 : kind === 'formula' ? 0.46 : kind === 'heavy' ? 0.58 : 0.62
  const scale = Math.max(0.33, Math.min(cap, room / (seatedRig * rigFit)))
  // Moto reach was 1.22, which parked the hips over the tank with the torso
  // swallowed by the bodywork and only head/hat showing; 0.85 sits the rider
  // back on the seat with arms still reaching the grips.
  const reach = kind === 'moto' ? 0.85 : kind === 'formula' ? 0.34 : kind === 'heavy' ? 0.3 : 0.38
  return {
    scale,
    // Close enough to the wheel (or grips) that the hands land on it.
    hips: { x: cabin.wheel.x, y: hipsY, z: cabin.wheel.z - (reach * scale + 0.02) },
    headTopY: hipsY + seatedRig * rigFit * scale,
  }
}

/** The runner fit scale per hero: modelHeight over the rig's full height (mage rigs count the hidden hat). */
export const heroRigFit = (hero: string): number => (hero === 'mika' || hero === 'ezgi' ? 2.1 / 2.72 : 1.74 / 2.47)

/**
 * A bot's outfit, the same on every machine: seeded by the race seed and its slot,
 * like the bot car look. Heroes rotate so the grid is not six copies of Sam, and
 * about half the bots wear a costume, a third a head piece, a few bring a pet.
 */
export function botDriverLook(seed: number, index: number): DriverLook {
  let state = (seed ^ Math.imul(index + 7, 0x85ebca6b)) >>> 0
  const next = (count: number): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state % count
  }
  const costumeIds = Object.keys(COSTUME_BY_ID)
  const headIds = Object.keys(PIECES).filter((id) => PIECES[id].slot === 'head')
  const faceIds = Object.keys(PIECES).filter((id) => PIECES[id].slot === 'face')
  const hero = HERO_IDS[(index + next(3)) % HERO_IDS.length]
  return {
    hero,
    costume: next(2) === 0 ? costumeIds[next(costumeIds.length)] : null,
    head: next(3) === 0 ? headIds[next(headIds.length)] : null,
    back: null,
    face: next(4) === 0 ? faceIds[next(faceIds.length)] : null,
    pet: next(5) === 0 ? PET_IDS[2 + next(PET_IDS.length - 2)] : null,
  }
}

/**
 * Key dimensions of the detailed cockpit interior, derived from one car's
 * measured cabin.
 *
 * Two failed passes taught the proportions the hard way. Eye 0.38 m behind
 * the wheel put the wheel centre below the frame and the dash pad became a
 * black slab. Eye 1.12 m behind the wheel fixed the projection numbers but
 * read as sitting in the back seat of a bus: giant mirror, passenger seat
 * back filling a quarter of the frame, screens floating like tablets — the
 * screenshot the user sent back on 2026-12-22. A real driver's eye sits
 * ~0.58 m behind the wheel centre and ~0.30 m above it, with a wide lens;
 * the dash rear edge is ~0.30 m ahead of the wheel. These numbers are chosen
 * by projected screen position (projectCockpit below, checked in
 * scripts/speed-driver-check.ts) AND by screenshot: the harness in
 * frontend/harness.html renders the real game headlessly, and no cockpit
 * change ships without looking at the picture.
 */
export interface CockpitLayout {
  /** Interior width across the dash/doors (m), inside the body shell. */
  width: number
  /** Top of the dash pad at its rear (driver-side) edge. */
  dashTopY: number
  /** Rear edge of the dash pad, nearest the driver. */
  dashRearZ: number
  /** Front edge of the dash pad, under the windscreen. */
  dashZ: number
  /** Reference (desktop) driver eye. cockpitCamera adapts it to the aspect. */
  eyeX: number
  eyeY: number
  eyeZ: number
  /** Headliner height: at the glass top, never through the roof. */
  roofY: number
  clusterY: number
  clusterZ: number
  screenX: number
  screenY: number
  screenZ: number
  seatZ: number
}

export function cockpitLayout(cabin: Cabin, halfWidth: number): CockpitLayout {
  const eye = cockpitCamera(cabin, 16 / 9)
  const kind = cabin.kind ?? 'car'
  return {
    width: Math.min(halfWidth * 2 - (kind === 'heavy' ? 0.28 : 0.1), kind === 'heavy' ? 2.2 : cabin.glassTop < 1.05 ? 1.32 : 1.94),
    dashTopY: cabin.wheel.y + (kind === 'heavy' ? -0.07 : kind === 'formula' || kind === 'moto' ? -0.12 : 0.03),
    dashRearZ: cabin.wheel.z + (kind === 'heavy' ? 0.34 : 0.3),
    dashZ: cabin.wheel.z + (kind === 'heavy' ? 0.86 : 0.78),
    eyeX: eye.x,
    eyeY: eye.y,
    eyeZ: eye.z,
    roofY: cabin.glassTop + 0.03,
    // One compact cluster, recessed low behind the wheel: its top stays
    // below the dash line and the horizon, never a floating slab in the
    // sightline (the two-frame cockpit the user sent back, 2026-12-23).
    clusterY: cabin.wheel.y + (kind === 'heavy' ? 0.0 : 0.04),
    clusterZ: cabin.wheel.z + 0.38,
    screenX: cabin.wheel.x - 0.45,
    screenY: cabin.wheel.y + 0.05,
    screenZ: cabin.wheel.z + 0.36,
    seatZ: cabin.wheel.z - 0.3,
  }
}

export interface CockpitCamera {
  x: number
  y: number
  z: number
  /** Vertical field of view in degrees, before the small speed stretch. */
  fov: number
  /** Look pitch in radians; positive looks slightly up, lowering the dash in frame. */
  pitch: number
}

/**
 * The cockpit eye for a screen aspect: a real driver's head position, ~0.58 m
 * behind the wheel centre on desktop, almost over the seat axis, with a wide
 * 66° lens. A portrait phone pulls the eye a little further back and widens
 * the lens so the wheel, cluster and screen stay inside the narrow frame.
 */
export function cockpitCamera(cabin: Cabin, aspect: number): CockpitCamera {
  const t = Math.max(0, Math.min(1, (aspect - 0.55) / 0.75))
  const lerp = (a: number, b: number): number => a + (b - a) * t
  const kind = cabin.kind ?? 'car'
  if (kind === 'moto') {
    return { x: 0, y: cabin.wheel.y + lerp(0.48, 0.42), z: cabin.wheel.z - lerp(0.86, 0.62), fov: lerp(74, 68), pitch: lerp(0.02, 0.01) }
  }
  if (kind === 'formula') {
    return { x: 0, y: cabin.wheel.y + lerp(0.42, 0.37), z: cabin.wheel.z - lerp(0.82, 0.62), fov: lerp(74, 69), pitch: lerp(0.02, 0.01) }
  }
  if (kind === 'heavy') {
    return {
      x: cabin.wheel.x * lerp(0.85, 0.9),
      y: Math.min(cabin.wheel.y + lerp(0.38, 0.3), cabin.glassTop - 0.08),
      z: cabin.wheel.z - lerp(0.92, 0.54),
      fov: lerp(72, 66),
      pitch: lerp(0.035, 0.02),
    }
  }
  const lowCanopy = cabin.glassTop < 1.05
  return {
    x: cabin.wheel.x * lerp(0.85, 0.9),
    y: lowCanopy ? cabin.wheel.y + lerp(0.46, 0.42) : Math.min(cabin.wheel.y + lerp(0.36, 0.34), cabin.glassTop - 0.06),
    z: cabin.wheel.z - (lowCanopy ? lerp(1.05, 0.74) : lerp(0.98, 0.58)),
    fov: lerp(72, 66),
    pitch: lerp(0.03, 0.015),
  }
}

/**
 * Eye-relative offsets of the decorative windscreen frame. A portrait lens is
 * much taller, so the mirror and header sit closer/higher there to stay in the
 * top band instead of drifting down to three-quarter height.
 */
export function cockpitFrame(aspect: number): { mirrorDy: number; mirrorDz: number; headerDy: number; headerDz: number } {
  const t = Math.max(0, Math.min(1, (aspect - 0.55) / 0.75))
  const lerp = (a: number, b: number): number => a + (b - a) * t
  return { mirrorDy: lerp(0.38, 0.34), mirrorDz: lerp(0.54, 0.58), headerDy: lerp(0.52, 0.47), headerDz: lerp(0.5, 0.54) }
}

/** How far the decorative windscreen frame (pillars/mirror/header) is squeezed
 *  horizontally on narrow screens so its edges stay at the frame edges. */
export const cockpitFrameScale = (aspect: number): number => Math.max(0.48, Math.min(1, aspect / 1.6))

export interface ScreenPoint {
  /** -1 left edge .. 1 right edge. */
  x: number
  /** 0 bottom edge .. 1 top edge. */
  y: number
}

export interface CockpitProjection {
  aspect: number
  dashTop: ScreenPoint
  wheelCentre: ScreenPoint
  wheelTop: ScreenPoint
  wheelBottom: ScreenPoint
  wheelLeft: ScreenPoint
  wheelRight: ScreenPoint
  clusterCentre: ScreenPoint
  clusterTop: ScreenPoint
  mirrorCentre: ScreenPoint
  mirrorTop: ScreenPoint
  mirrorBottom: ScreenPoint
  mirrorLeft: ScreenPoint
  mirrorRight: ScreenPoint
  pillarDriverBase: ScreenPoint
  pillarDriverTop: ScreenPoint
  pillarPassengerBase: ScreenPoint
  pillarPassengerTop: ScreenPoint
  headerBottom: ScreenPoint
  horizon: ScreenPoint
}

/**
 * Projects the cockpit's key points onto a screen of the given aspect, in car
 * space looking along +z. Note the sign: looking along +z, the driver's side
 * (+x, where every measured wheel sits) is the LEFT of the frame.
 */
export function projectCockpit(cabin: Cabin, halfWidth: number, aspect: number): CockpitProjection {
  const L = cockpitLayout(cabin, halfWidth)
  const eye = cockpitCamera(cabin, aspect)
  const tanV = Math.tan((eye.fov * Math.PI) / 360)
  const tanH = tanV * aspect
  const frame = cockpitFrameScale(aspect)
  const project = (x: number, y: number, z: number): ScreenPoint => {
    const dx = x - eye.x
    const dy = y - eye.y
    const dz = z - eye.z
    const depth = dy * Math.sin(eye.pitch) + dz * Math.cos(eye.pitch)
    const vert = dy * Math.cos(eye.pitch) - dz * Math.sin(eye.pitch)
    return { x: -dx / (depth * tanH), y: (vert / (depth * tanV) + 1) / 2 }
  }
  const wx = cabin.wheel.x
  const wy = cabin.wheel.y
  const wz = cabin.wheel.z
  const wr = cabin.wheelRadius
  // The windscreen frame is built around the eye (cockpit.ts), so its points
  // are eye-relative offsets, squeezed by the frame scale on narrow screens.
  const framePoint = (dx: number, dy: number, dz: number): ScreenPoint =>
    project(eye.x + dx * frame, eye.y + dy, eye.z + dz)
  const frameOff = cockpitFrame(aspect)
  return {
    aspect,
    dashTop: project(eye.x, L.dashTopY, L.dashRearZ),
    wheelCentre: project(wx, wy, wz),
    wheelTop: project(wx, wy + wr, wz),
    wheelBottom: project(wx, wy - wr, wz),
    wheelLeft: project(wx + wr, wy, wz),
    wheelRight: project(wx - wr, wy, wz),
    clusterCentre: project(wx, L.clusterY, L.clusterZ),
    clusterTop: project(wx, L.clusterY + 0.07, L.clusterZ),
    mirrorCentre: framePoint(0, frameOff.mirrorDy, frameOff.mirrorDz),
    mirrorTop: framePoint(0, frameOff.mirrorDy + 0.0375, frameOff.mirrorDz),
    mirrorBottom: framePoint(0, frameOff.mirrorDy - 0.0375, frameOff.mirrorDz),
    mirrorLeft: framePoint(0.15, frameOff.mirrorDy, frameOff.mirrorDz),
    mirrorRight: framePoint(-0.15, frameOff.mirrorDy, frameOff.mirrorDz),
    pillarDriverBase: framePoint(0.86, -0.6, 0.98),
    pillarDriverTop: framePoint(0.7, 0.46, 0.54),
    pillarPassengerBase: framePoint(-0.86, -0.6, 0.98),
    pillarPassengerTop: framePoint(-0.7, 0.46, 0.54),
    headerBottom: framePoint(0, frameOff.headerDy - 0.02, frameOff.headerDz),
    horizon: project(eye.x, eye.y, eye.z + 100),
  }
}
