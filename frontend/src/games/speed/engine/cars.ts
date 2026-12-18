// The garage: five cars that are different to drive, not better or worse. Each trades one thing for another, and the
// time each posts on the two tracks stays within about two and a half percent (the autopilot's laps, checked by
// hand when the numbers were set), so the car is a way to play, not a way to win. The server knows the same numbers
// (this file goes into the bundle in backend/lib/speed-engine.js), because a replay has to use the car it was driven in.
import type { CarStats } from './car'

/** The garage: six supercars, each a different way to play and none better than another. */
export type BodyId = 'hayate' | 'raijin' | 'kaminari' | 'kiriko' | 'mizuchi' | 'tsubame'

export interface CarDef {
  id: BodyId
  stats: CarStats
}

export const CAR_DEFS: CarDef[] = [
  // Hayate, the wedge: balanced.
  { id: 'hayate', stats: { top: 45, accel: 17, grip: 1, nitroFill: 1 } },
  // Raijin, the circuit racer: grip.
  { id: 'raijin', stats: { top: 45.3, accel: 16.8, grip: 1.1, nitroFill: 1 } },
  // Kaminari, the electric hypercar: it leaps, and tops out lower.
  { id: 'kaminari', stats: { top: 44, accel: 19.5, grip: 1, nitroFill: 1 } },
  // Kiriko, the V12 grand tourer: top speed, wide in the corners.
  { id: 'kiriko', stats: { top: 45.7, accel: 15, grip: 0.93, nitroFill: 0.95 } },
  // Mizuchi, the widebody: it drifts, and a drift fills its nitro.
  { id: 'mizuchi', stats: { top: 44.8, accel: 16.5, grip: 0.98, nitroFill: 1.35 } },
  // Tsubame, the track supercar: a little of everything.
  { id: 'tsubame', stats: { top: 45.4, accel: 16.8, grip: 1.04, nitroFill: 0.96 } },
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
