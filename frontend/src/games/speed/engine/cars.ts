// The garage: cars that are different to drive, not better or worse. Each trades one thing for another (the numbers are chosen so
// that no car is at least as good as another at all four, and the autopilot's laps on the two tracks stay within about three
// percent), so the car is a way to play, not a way to win. The server knows the same numbers
// (this file goes into the bundle in backend/lib/speed-engine.js), because a replay has to use the car it was driven in.
import type { CarStats } from './car'

/** The garage: twenty-one cars in three classes, each a different way to play and none better than another. */
export type BodyId = 'hayate' | 'raijin' | 'kaminari' | 'kiriko' | 'mizuchi' | 'tsubame' | 'kurokage' | 'oni' | 'shirogane' | 'taifu' | 'honoo' | 'akatsuki' | 'aomi' | 'gekko' | 'haruka' | 'ginga' | 'raiden' | 'ronin' | 'kaen' | 'yamabiko' | 'tanuki'
export type CarClass = 'super' | 'sports' | 'classic'
export const CAR_CLASSES: CarClass[] = ['super', 'sports', 'classic']

export interface CarDef {
  id: BodyId
  class: CarClass
  stats: CarStats
}

export const CAR_DEFS: CarDef[] = [
  // Mid-engine wedge: balanced
  { id: 'hayate', class: 'super', stats: { top: 45.3, accel: 17, grip: 1, nitroFill: 1 } },
  // Circuit racer: grip
  { id: 'raijin', class: 'super', stats: { top: 45.25, accel: 16.8, grip: 1.12, nitroFill: 1 } },
  // Electric hypercar: it leaps
  { id: 'kaminari', class: 'super', stats: { top: 44.58, accel: 19.6, grip: 1, nitroFill: 1.05 } },
  // V12 grand tourer: top speed
  { id: 'kiriko', class: 'super', stats: { top: 45.78, accel: 14.2, grip: 0.92, nitroFill: 0.88 } },
  // Widebody: a drift fills its nitro
  { id: 'mizuchi', class: 'super', stats: { top: 45.16, accel: 16.6, grip: 1.02, nitroFill: 1.38 } },
  // Track supercar: a little of everything
  { id: 'tsubame', class: 'super', stats: { top: 45.06, accel: 17.3, grip: 1.05, nitroFill: 0.96 } },
  // Electric super GT
  { id: 'kurokage', class: 'super', stats: { top: 44.77, accel: 18.4, grip: 1.04, nitroFill: 1.15 } },
  // American V8
  { id: 'oni', class: 'super', stats: { top: 44.89, accel: 17.8, grip: 0.94, nitroFill: 1.1 } },
  // Four-door super saloon
  { id: 'shirogane', class: 'super', stats: { top: 45.24, accel: 16.4, grip: 1.03, nitroFill: 1.2 } },
  // Super SUV
  { id: 'taifu', class: 'super', stats: { top: 44.83, accel: 18.2, grip: 0.91, nitroFill: 1.3 } },
  // Finned hypercar
  { id: 'honoo', class: 'super', stats: { top: 45.02, accel: 17.5, grip: 1.09, nitroFill: 0.88 } },
  // Track day coupe
  { id: 'akatsuki', class: 'sports', stats: { top: 45.26, accel: 16.7, grip: 1.14, nitroFill: 0.95 } },
  // Mid-engine sports coupe
  { id: 'aomi', class: 'sports', stats: { top: 44.83, accel: 18, grip: 1.02, nitroFill: 0.9 } },
  // V12 grand coupe
  { id: 'gekko', class: 'sports', stats: { top: 45.5, accel: 14.6, grip: 0.95, nitroFill: 1.0 } },
  // Targa
  { id: 'haruka', class: 'sports', stats: { top: 45.07, accel: 17.2, grip: 1.08, nitroFill: 1.1 } },
  // Super saloon
  { id: 'ginga', class: 'sports', stats: { top: 45.33, accel: 16.1, grip: 1.06, nitroFill: 1.25 } },
  // Electric sports saloon
  { id: 'raiden', class: 'sports', stats: { top: 44.69, accel: 19, grip: 0.98, nitroFill: 1.12 } },
  // Classic V8 fastback
  { id: 'ronin', class: 'classic', stats: { top: 44.77, accel: 18.6, grip: 0.9, nitroFill: 1.35 } },
  // Drag coupe
  { id: 'kaen', class: 'classic', stats: { top: 44.1, accel: 20, grip: 0.9, nitroFill: 0.85 } },
  // Rally hatchback
  { id: 'yamabiko', class: 'classic', stats: { top: 44.53, accel: 17.9, grip: 1.12, nitroFill: 0.98 } },
  // Pocket rocket
  { id: 'tanuki', class: 'classic', stats: { top: 44.69, accel: 18.8, grip: 1.07, nitroFill: 0.86 } },
]

/**
 * The garage's first five cars, which are gone from the garage but not from the board: a run driven in one of them is still
 * played again with its numbers, so it stays on the board.
 */
const LEGACY: Record<string, CarStats> = {
  mochi: { top: 45, accel: 17, grip: 1, nitroFill: 1 },
  daifuku: { top: 45.2, accel: 16.8, grip: 1.1, nitroFill: 1.05 },
  ramune: { top: 46, accel: 15.2, grip: 0.95, nitroFill: 0.95 },
  taiyaki: { top: 44.2, accel: 19.5, grip: 1, nitroFill: 1 },
  dango: { top: 44.8, accel: 16.5, grip: 0.98, nitroFill: 1.35 },
}

export const CARS: Record<string, CarStats> = { ...LEGACY, ...Object.fromEntries(CAR_DEFS.map((c) => [c.id, c.stats])) }
export const CAR_IDS = CAR_DEFS.map((c) => c.id)

/** Paint and stripe colours a player can pick (cosmetic only). */
export const PAINTS = ['#ff5c9a', '#ff4d6d', '#ff922b', '#ffd43b', '#69db7c', '#2dd4bf', '#4dabf7', '#b197fc', '#f1f3f5', '#343a40']
export const STRIPES = ['#ffffff', '#1b2a5e', '#ffd43b', '#ff5c9a', '#2dd4bf', '#ff922b']

export interface Garage {
  car: BodyId
  paint: string
  stripe: string
}

export const DEFAULT_GARAGE: Garage = { car: 'hayate', paint: PAINTS[0], stripe: STRIPES[0] }

export function loadGarage(): Garage {
  try {
    const raw = JSON.parse(localStorage.getItem('mochiro.speed.garage') || 'null') as Partial<Garage> | null
    return {
      car: CAR_IDS.includes(raw?.car as BodyId) ? (raw!.car as BodyId) : DEFAULT_GARAGE.car,
      paint: PAINTS.includes(String(raw?.paint)) ? String(raw!.paint) : DEFAULT_GARAGE.paint,
      stripe: STRIPES.includes(String(raw?.stripe)) ? String(raw!.stripe) : DEFAULT_GARAGE.stripe,
    }
  } catch {
    return { ...DEFAULT_GARAGE }
  }
}

export function saveGarage(garage: Garage): void {
  try {
    localStorage.setItem('mochiro.speed.garage', JSON.stringify(garage))
  } catch {
    /* the choice only lasts for this visit */
  }
}
