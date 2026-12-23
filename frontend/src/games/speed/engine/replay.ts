// A run, written down and played again. The race steps at a fixed rate, has no randomness the player can
// reach and uses the same numbers on the server as in the browser, so a list of inputs is a whole run:
// the server plays it again to learn the real time instead of believing the one the browser claims.
import type { Livery, PaintFinish } from './cars'
import { Race, type RaceEvents, type RacerSpec } from './race'
import type { DriverLook } from './driver-look'
import type { CarInput } from './car'
import { CARS } from './cars'
import { Track, TRACKS } from './track'

/** The seed every time trial uses (a trial has no rivals, so only the starting order of the generator matters). */
export const TRIAL_SEED = 20261214
export const LAPS = 3
/** Seven minutes of steps: longer than any honest three laps. */
export const MAX_STEPS = 60 * 420

export { CARS }

export const FLAG = { drift: 1, nitro: 2, brake: 4, item: 8, reset: 16 } as const

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

/**
 * The input as the car will take it: steering in twentieths, so a recording
 * holds it exactly. Hundredths made a gamepad stick change value nearly
 * every step, and a real three-lap run overflowed the segment cap and was
 * refused; twentieths (with a small deadzone) are finer than a thumb and
 * merge into far fewer segments. The car drives on the quantised input, so
 * live and replay stay bit-identical.
 */
export function quantise(input: CarInput): CarInput {
  const raw = clamp(Number.isFinite(input.steer) ? input.steer : 0, -1, 1)
  const steer = Math.abs(raw) < 0.03 ? 0 : Math.round(raw * 20) / 20
  return { steer, drift: !!input.drift, nitro: !!input.nitro, brake: !!input.brake, item: !!input.item, reset: !!input.reset }
}

/** Most input segments a recording may hold: a gamepad run is the worst case. */
export const MAX_SEGMENTS = 18000

export const flagsOf = (i: CarInput): number =>
  (i.drift ? FLAG.drift : 0) | (i.nitro ? FLAG.nitro : 0) | (i.brake ? FLAG.brake : 0) | (i.item ? FLAG.item : 0) | (i.reset ? FLAG.reset : 0)

export function inputOf(steer100: number, flags: number): CarInput {
  return {
    steer: steer100 / 100,
    drift: !!(flags & FLAG.drift),
    nitro: !!(flags & FLAG.nitro),
    brake: !!(flags & FLAG.brake),
    item: !!(flags & FLAG.item),
    reset: !!(flags & FLAG.reset),
  }
}

/** Run-length writer: [steer in hundredths, flags, how many steps] repeated. */
export class RunRecorder {
  private runs: number[] = []
  steps = 0

  push(input: CarInput): void {
    const s = Math.round(input.steer * 100)
    const f = flagsOf(input)
    const n = this.runs.length
    if (n >= 3 && this.runs[n - 3] === s && this.runs[n - 2] === f) this.runs[n - 1] += 1
    else this.runs.push(s, f, 1)
    this.steps += 1
  }

  result(): number[] {
    return this.runs.slice()
  }
}

/** Is this a well-formed list of runs? Returns the number of steps it covers, or null. */
export function validRuns(runs: unknown): number | null {
  if (!Array.isArray(runs) || runs.length === 0 || runs.length % 3 !== 0 || runs.length > 3 * MAX_SEGMENTS) return null
  let steps = 0
  for (let i = 0; i < runs.length; i += 3) {
    const [s, f, n] = [runs[i], runs[i + 1], runs[i + 2]]
    if (!Number.isInteger(s) || s < -100 || s > 100) return null
    if (!Number.isInteger(f) || f < 0 || f > 31) return null
    if (!Number.isInteger(n) || n < 1 || n > MAX_STEPS) return null
    steps += n
    if (steps > MAX_STEPS) return null
  }
  return steps
}

export function trialRace(trackId: string, car: string, events: RaceEvents = {}, look: { name: string; color: string; body?: string; stripe?: string; livery?: Livery; finish?: PaintFinish; glass?: { colour: string; opacity: number }; underglow?: string; driver?: DriverLook } = { name: 'You', color: '#ff5c9a' }): Race | null {
  const make = TRACKS[trackId]
  const stats = CARS[car]
  if (!make || !stats) return null
  const specs: RacerSpec[] = [{ name: look.name, color: look.color, body: look.body ?? car, stripe: look.stripe, livery: look.livery, finish: look.finish, glass: look.glass, underglow: look.underglow, driver: look.driver, stats: { ...stats }, player: true }]
  return new Race(new Track(make()), specs, LAPS, TRIAL_SEED, events, false)
}

export interface Replayed {
  finished: boolean
  /** Seconds from the lights going out to the line; 0 when the run did not finish. */
  time: number
  bestLap: number | null
  trace: number[]
}

/** Plays a recording. A run that stops before the line is not a finished run. */
export function simulate(trackId: string, car: string, runs: number[], wantTrace = false): Replayed | null {
  const total = validRuns(runs)
  if (total === null) return null
  let lastLap = 0
  let bestLap: number | null = null
  const race = trialRace(trackId, car, {
    onLap: (r: { isPlayer: boolean }) => {
      if (!r.isPlayer) return
      const lap = race!.time - lastLap
      lastLap = race!.time
      if (bestLap === null || lap < bestLap) bestLap = lap
    },
  })
  if (!race) return null
  const trace: number[] = []
  for (let i = 0; i < runs.length; i += 3) {
    const input = inputOf(runs[i], runs[i + 1])
    for (let n = 0; n < runs[i + 2]; n += 1) {
      race.step(input)
      const car2 = race.player.car
      if (wantTrace && race.phase === 'racing' && !race.player.finished && Math.round(race.time * 60) % 6 === 0) trace.push(Math.round(car2.x * 100) / 100, Math.round(car2.z * 100) / 100, Math.round(car2.heading * 100) / 100)
      if (race.player.finished) return { finished: true, time: race.player.finishTime, bestLap, trace }
    }
  }
  return { finished: false, time: 0, bestLap, trace }
}
