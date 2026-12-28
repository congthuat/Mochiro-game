// A run, written down and played again. The race steps at a fixed rate, has no randomness the player can
// reach and uses the same numbers on the server as in the browser, so a list of inputs is a whole run:
// the server plays it again to learn the real time instead of believing the one the browser claims.
import type { Livery, PaintFinish } from './cars'
import { Race, STEP_DT, type Difficulty, type RaceEvents, type RacerSpec } from './race'
import { DriftScore, DRIFT_HARD_HIT } from './drift-score'
import { speedOf, PHYSICS_VERSION } from './car'
export { PHYSICS_VERSION }
import type { CarInput } from './car'
import { CAR_IDS, CARS, STRIPES } from './cars'
import { makeRng } from './rng'
import { Track, TRACKS } from './track'

/** The seed every time trial uses (a trial has no rivals, so only the starting order of the generator matters). */
export const TRIAL_SEED = 20261214
export const LAPS = 3
/** Seven minutes of steps: longer than any honest three laps. */
export const MAX_STEPS = 60 * 420

export { CARS }
export type { Difficulty }
export { DIFFICULTIES } from './race'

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

export function trialRace(trackId: string, car: string, events: RaceEvents = {}, look: { name: string; color: string; body?: string; stripe?: string; livery?: Livery; finish?: PaintFinish; glass?: { colour: string; opacity: number }; underglow?: string } = { name: 'You', color: '#ff5c9a' }): Race | null {
  const make = TRACKS[trackId]
  const stats = CARS[car]
  if (!make || !stats) return null
  const specs: RacerSpec[] = [{ name: look.name, color: look.color, body: look.body ?? car, stripe: look.stripe, livery: look.livery, finish: look.finish, glass: look.glass, underglow: look.underglow, stats: { ...stats }, player: true }]
  return new Race(new Track(make()), specs, LAPS, TRIAL_SEED, events, false)
}

export type OfflineMode = 'speed' | 'items' | 'trial' | 'drift'

const RIVAL_NAMES = ['Kiki', 'Sora', 'Bảo', 'Lina', 'Hugo', 'Mimi']
const RIVAL_COLOURS = ['#ff4d6d', '#4dabf7', '#ffd43b', '#69db7c', '#b197fc', '#ff922b']

/**
 * The five rival bodies for a seeded offline race: a seeded shuffle of the garage,
 * never the player's own car. The server issues the seed with the race ticket, so
 * the grid the browser builds is the grid the server replays — rivals, their AI
 * habits and the item boxes all follow from the one seed.
 */
export function rivalBodies(seed: number, playerCar: string): string[] {
  const rng = makeRng((seed ^ 0x51ab3) >>> 0)
  const pool = CAR_IDS.filter((id) => id !== playerCar)
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  return pool.slice(0, 5)
}

export interface PlayerLook {
  name: string
  color: string
  body?: string
  stripe?: string
  livery?: Livery
  finish?: PaintFinish
  glass?: { colour: string; opacity: number }
  underglow?: string
}

/**
 * An offline race exactly as both sides build it: the browser to play, the server
 * to replay the recording and learn the real place. Rivals are a touch slower than
 * the garage cars (44.2-46.2 top): the player wins by driving, not by stats. Their
 * grip, size and mass are their body's own, which is why the body is part of the
 * seeded grid and not just a look.
 */
export function offlineRace(
  trackId: string,
  mode: OfflineMode,
  car: string,
  seed: number,
  events: RaceEvents = {},
  look: PlayerLook = { name: 'You', color: '#ff5c9a' },
  difficulty: Difficulty = 'normal',
  laps: number = LAPS,
): Race | null {
  if (mode === 'trial') return trialRace(trackId, car, events, look)
  const make = TRACKS[trackId]
  const stats = CARS[car]
  if (!make || !stats) return null
  const mine: RacerSpec = {
    name: look.name, color: look.color, body: look.body ?? car, stripe: look.stripe,
    livery: look.livery, finish: look.finish, glass: look.glass, underglow: look.underglow,
    stats: { ...stats }, player: true,
  }
  if (mode === 'drift') return new Race(new Track(make()), [mine], 99, seed, events, false, { difficulty })
  const specs: RacerSpec[] = rivalBodies(seed, car).map((body, i) => ({
    name: RIVAL_NAMES[i],
    color: RIVAL_COLOURS[i],
    body,
    stripe: STRIPES[(i * 2 + 1) % STRIPES.length],
    stats: { ...CARS[body], top: 44 + i * 0.55, accel: 15 + i * 0.45, grip: CARS[body].grip, nitroFill: 1 },
  }))
  specs.splice(3, 0, mine)
  return new Race(new Track(make()), specs, laps, seed, events, mode === 'items', { difficulty })
}

export interface ReplayedRace {
  finished: boolean
  /** The place the replay gives the player (1 for the solo modes). */
  place: number
  total: number
  /** Seconds from the lights going out to the line; 0 when unfinished. */
  time: number
  /** Metres of road covered (drift practice is judged on this, not a place). */
  dist: number
  steps: number
  /** Drift style points banked in the replay (drift practice pays on this). */
  driftScore: number
}

/**
 * Plays a whole offline race recording again: same seed, same grid, same bots.
 * The place is the replay's, never the browser's claim. Drift practice has no
 * line to cross, so it is finished when the recording covers the practice clock
 * and real road — a parked car records the same steps and almost no distance.
 */
export function simulateRace(trackId: string, mode: OfflineMode, car: string, seed: number, runs: number[], difficulty: Difficulty = 'normal'): ReplayedRace | null {
  const steps = validRuns(runs)
  if (steps === null) return null
  // The same scoring the HUD runs, fed from the replayed car: the server pays
  // drift practice on points it computed itself, never on a claimed score.
  // Chain-loss events mirror game.ts exactly, or the server would pay for a
  // chain the player already lost on screen.
  const drift = new DriftScore()
  const race = offlineRace(trackId, mode, car, seed, {
    onWallHit: (r, hard) => { if (r.isPlayer && hard > DRIFT_HARD_HIT) drift.lose() },
    onReset: (r) => { if (r.isPlayer) drift.lose() },
    onHit: (r, _kind, blocked) => { if (r.isPlayer && !blocked) drift.lose() },
  }, { name: 'You', color: '#ff5c9a' }, difficulty)
  if (!race) return null
  let driftSteps = 0
  let steerSteps = 0
  for (let i = 0; i < runs.length; i += 3) {
    const input = inputOf(runs[i], runs[i + 1])
    if (input.drift) driftSteps += runs[i + 2]
    if (input.steer !== 0) steerSteps += runs[i + 2]
    for (let n = 0; n < runs[i + 2]; n += 1) {
      race.step(input)
      const pc = race.player.car
      drift.step(STEP_DT, { drifting: pc.drifting, slipAngle: pc.slipAngle, speed: speedOf(pc), chain: pc.chain })
      if (mode !== 'drift' && race.player.finished) {
        // The car rolls forward on its own and can wall-ride home untouched, so
        // a finish with almost no steering in it was never driven.
        const driven = steerSteps >= 60 * 5
        drift.bank()
        return { finished: driven, place: race.player.place, total: race.racers.length, time: driven ? race.player.finishTime : 0, dist: race.player.dist, steps, driftScore: drift.total }
      }
    }
  }
  if (mode === 'drift') {
    // The car rolls forward on its own, so distance alone would pay a parked
    // recording that creeps along the barrier: practice means drifting, too.
    const covered = steps >= 60 * 118 && race.player.dist >= 1500 && driftSteps >= 60 * 5
    drift.bank()
    return { finished: covered, place: 1, total: 1, time: covered ? 120 : 0, dist: race.player.dist, steps, driftScore: drift.total }
  }
  drift.bank()
  return { finished: false, place: race.player.place, total: race.racers.length, time: 0, dist: race.player.dist, steps, driftScore: drift.total }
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
