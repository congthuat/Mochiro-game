// Drift score: style points for sliding. In a race it is presentation and a
// personal record; in drift practice the server replays the recording, runs
// this same scoring on the replayed car and pays Gold on the banked total —
// the claimed score is never sent or believed. It is computed purely from
// the simulation state (slip angle, speed, boost-chain links) one fixed step at
// a time, so the same inputs always produce the same score; the engine check
// (scripts/speed-engine-check.ts) proves that against the real car model.
//
// The rules, decided here so the HUD only has to show them:
// - While drifting, points accrue at |slip angle| x speed x RATE x multiplier.
//   The multiplier comes from the boost chain: x1 with no chain, +0.5 per link
//   (x1.5 / x2 / x2.5 at 1 / 2 / 3 links), so linking corners pays twice.
// - Points sit in a pending chain. Ending a drift does not bank them at once:
//   drift again inside the grace window and the same chain keeps growing.
// - The chain banks into the total when the grace window runs out, or the
//   moment the driver finishes.
// - A hard wall hit (the same hit that forfeits the drift boost), being spun
//   out by an item, or resetting to the road loses the whole pending chain.
//   A light scrape and a car-to-car bump do not.

/** Points per second at slip 1 rad and speed 1 m/s, before the multiplier. */
export const DRIFT_RATE = 12
/** Seconds after a drift ends in which the next drift still feeds the same chain. */
export const DRIFT_GRACE = 3.0
/** Below this slip angle (rad) or speed (m/s) a slide is not worth points. */
export const DRIFT_MIN_SLIP = 0.12
export const DRIFT_MIN_SPEED = 10
/** A banked/lost chain smaller than this banks silently, with no popup. */
export const DRIFT_POPUP_MIN = 100

/** The boost-chain multiplier: no chain x1, then +0.5 a link up to x2.5. */
export const driftMultiplier = (chain: number): number => 1 + 0.5 * Math.max(0, Math.min(3, chain))

export interface DriftStep {
  drifting: boolean
  /** Signed slip angle in radians (CarState.slipAngle). */
  slipAngle: number
  /** Road speed in m/s. */
  speed: number
  /** Boost chain links, 0..3 (CarState.chain). */
  chain: number
}

export interface DriftEvent {
  kind: 'banked' | 'lost'
  points: number
  /** Counts up so the same popup can show twice. */
  seq: number
}

export class DriftScore {
  /** Banked points: the race total. */
  total = 0
  /** Points in the chain being built, not yet banked (and losable). */
  pending = 0
  /** The biggest chain banked this race. */
  bestChain = 0
  /** Seconds of grace left before the pending chain banks; 0 while drifting. */
  grace = 0
  /** The last bank/loss worth a popup, or null. */
  event: DriftEvent | null = null
  private seq = 0

  /** The multiplier the current boost chain is paying (for the HUD). */
  multiplier = 1

  reset(): void {
    this.total = 0
    this.pending = 0
    this.bestChain = 0
    this.grace = 0
    this.event = null
    this.multiplier = 1
  }

  /** One fixed simulation step of scoring. */
  step(dt: number, s: DriftStep): void {
    this.multiplier = driftMultiplier(s.chain)
    const slip = Math.min(0.85, Math.abs(s.slipAngle))
    if (s.drifting && slip > DRIFT_MIN_SLIP && s.speed > DRIFT_MIN_SPEED) {
      this.pending += slip * Math.min(62, s.speed) * DRIFT_RATE * this.multiplier * dt
      this.grace = DRIFT_GRACE
      return
    }
    if (this.pending > 0 && this.grace > 0) {
      this.grace -= dt
      if (this.grace <= 0) this.bank()
    }
  }

  /** Banks the pending chain into the total (grace ran out, or the finish line). */
  bank(): void {
    if (this.pending <= 0) return
    const points = Math.round(this.pending)
    this.total += points
    this.bestChain = Math.max(this.bestChain, points)
    this.pending = 0
    this.grace = 0
    if (points >= DRIFT_POPUP_MIN) this.event = { kind: 'banked', points, seq: (this.seq += 1) }
  }

  /** The pending chain is gone: hard wall hit, spun out, or reset to the road. */
  lose(): void {
    if (this.pending <= 0) return
    const points = Math.round(this.pending)
    this.pending = 0
    this.grace = 0
    if (points >= DRIFT_POPUP_MIN) this.event = { kind: 'lost', points, seq: (this.seq += 1) }
  }
}
