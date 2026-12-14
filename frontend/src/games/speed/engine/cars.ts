// The garage: five cars that are different to drive, not better or worse. Each trades one thing for another, and the
// time each posts on the two tracks stays within about two and a half percent (the autopilot's laps, checked by
// hand when the numbers were set), so the car is a way to play, not a way to win. The server knows the same numbers
// (this file goes into the bundle in backend/lib/speed-engine.js), because a replay has to use the car it was driven in.
import type { CarStats } from './car'

export type BodyId = 'mochi' | 'daifuku' | 'ramune' | 'taiyaki' | 'dango'

export interface CarDef {
  id: BodyId
  stats: CarStats
}

export const CAR_DEFS: CarDef[] = [
  { id: 'mochi', stats: { top: 45, accel: 17, grip: 1, nitroFill: 1 } },
  { id: 'daifuku', stats: { top: 45.2, accel: 16.8, grip: 1.1, nitroFill: 1.05 } },
  { id: 'ramune', stats: { top: 46, accel: 15.2, grip: 0.95, nitroFill: 0.95 } },
  { id: 'taiyaki', stats: { top: 44.2, accel: 19.5, grip: 1, nitroFill: 1 } },
  { id: 'dango', stats: { top: 44.8, accel: 16.5, grip: 0.98, nitroFill: 1.35 } },
]

export const CARS: Record<string, CarStats> = Object.fromEntries(CAR_DEFS.map((c) => [c.id, c.stats]))
export const CAR_IDS = CAR_DEFS.map((c) => c.id)

/** Paint and stripe colours a player can pick (cosmetic only). */
export const PAINTS = ['#ff5c9a', '#ff4d6d', '#ff922b', '#ffd43b', '#69db7c', '#2dd4bf', '#4dabf7', '#b197fc', '#f1f3f5', '#343a40']
export const STRIPES = ['#ffffff', '#1b2a5e', '#ffd43b', '#ff5c9a', '#2dd4bf', '#ff922b']

export interface Garage {
  car: BodyId
  paint: string
  stripe: string
}

export const DEFAULT_GARAGE: Garage = { car: 'mochi', paint: PAINTS[0], stripe: STRIPES[0] }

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
