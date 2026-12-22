// Who is sitting in the car: the player's own Mochiro hero, in the costume and
// accessories they wear in the runner, with their pet in the passenger seat.
// This module is pure data (no three.js) so the online look, the bot outfits and
// the cabin-fit maths can be checked without a renderer — scripts/speed-driver-check.ts
// runs the fit against the measured vertices of all twenty-one cars.
import { COSTUME_BY_ID, type AccessoryKind } from '../../../runner/costumes'
import { PIECES } from '../../../runner/accessory-pieces'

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
  const hipsY = cabin.cushionY - 0.15
  const seatedRig = RIG_HEAD_TOP - RIG_HIPS_Y + headExtraRig(look)
  const room = cabin.glassTop - 0.045 - hipsY
  const scale = Math.max(0.36, Math.min(0.62, room / (seatedRig * rigFit)))
  return {
    scale,
    // Close enough to the wheel that the hands land on it, scaled with the driver.
    hips: { x: cabin.wheel.x, y: hipsY, z: cabin.wheel.z - (0.44 * scale + 0.02) },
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

/** Key dimensions of the detailed cockpit interior, derived from one car's measured cabin. */
export interface CockpitLayout {
  /** Interior width across the dash/doors (m), inside the body shell. */
  width: number
  /** Top of the dash pad; must sit well below the eye so the road owns the frame. */
  dashTopY: number
  /** Dash face plane (front of the cabin furniture). */
  dashZ: number
  /** Driver eye height the cockpit camera uses. */
  eyeY: number
  eyeZ: number
  /** Headliner height: at the glass top, never through the roof. */
  roofY: number
  mirrorY: number
  seatZ: number
}

export function cockpitLayout(cabin: Cabin, halfWidth: number): CockpitLayout {
  const eyeY = Math.max(0.92, Math.min(cabin.wheel.y + 0.32, cabin.glassTop - 0.08))
  return {
    width: Math.min(halfWidth * 2 - 0.22, 1.74),
    dashTopY: Math.min(cabin.wheel.y + 0.13, eyeY - 0.16),
    dashZ: cabin.wheel.z + 0.4,
    eyeY,
    eyeZ: cabin.wheel.z - 0.38,
    roofY: cabin.glassTop + 0.03,
    mirrorY: cabin.glassTop - 0.13,
    seatZ: cabin.wheel.z - 0.34,
  }
}
