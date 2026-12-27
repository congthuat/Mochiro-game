// Drift score: style points for sliding. In a race it is presentation and a
// personal record; in drift practice the server replays the recording, runs
// this same scoring on the replayed car and pays Gold on the banked total —
// the claimed score is never sent or believed. It is computed purely from
// the simulation state (slip angle, speed, boost-chain links, wall impacts)
// one fixed step at a time, so the same inputs always produce the same
// score; the engine check (scripts/speed-engine-check.ts) proves that
// against the real car model. No wall clock, no randomness.
//
// The rules, decided here so the HUD only has to show them:
// - While drifting, points accrue at |slip angle| x speed x RATE x multiplier.
//   The multiplier stacks two bonuses, capped at x5 in total:
//   * the boost chain: x1 with no chain, +0.5 per link (x1.5 / x2 / x2.5 at
//     1 / 2 / 3 links), so linking corners pays twice;
//   * the distance drifted inside the current chain: +0.5 per full 60 m,
//     so holding one long chain keeps raising the rate. Distance counts
//     only while points accrue (speed x dt each fixed step), survives the
//     grace pauses between linked drifts, and resets when the chain banks
//     or is lost. A chain under 60 m scores exactly as it did before the
//     distance bonus existed.
// - Points sit in a pending chain. Ending a drift does not bank them at once:
//   drift again inside the grace window and the same chain keeps growing.
// - The chain banks into the total when the grace window runs out, or the
//   moment the driver finishes.
// - A hard wall hit (hard > DRIFT_HARD_HIT, i.e. into-wall speed over about
//   4 m/s — race.ts reports hard as |vn| / 20), being spun out by an item,
//   or resetting to the road loses the whole pending chain, distance bonus
//   included. A light scrape and a car-to-car bump do not. Callers wire
//   this either by calling lose() from the race events or by passing the
//   step's wallHit into step(); the server replay must wire the same loss
//   or it would pay for a chain the driver already lost on screen.

/** Points per second at slip 1 rad and speed 1 m/s, before the multiplier. */
export const DRIFT_RATE = 12
/** Seconds after a drift ends in which the next drift still feeds the same chain. */
export const DRIFT_GRACE = 3.0
/** Below this slip angle (rad) or speed (m/s) a slide is not worth points. */
export const DRIFT_MIN_SLIP = 0.12
export const DRIFT_MIN_SPEED = 10
/** A banked/lost chain smaller than this banks silently, with no popup. */
export const DRIFT_POPUP_MIN = 100
/** Metres drifted inside one chain per distance-bonus step. */
export const DRIFT_DISTANCE_STEP = 60
/** Multiplier added per full DRIFT_DISTANCE_STEP metres in the chain. */
export const DRIFT_DISTANCE_BONUS = 0.5
/** The multiplier never pays above this, boost chain and distance combined. */
export const DRIFT_MULTIPLIER_MAX = 5
/** Wall impact hardness (0..1, race.ts onWallHit) above which the pending chain is lost. */
export const DRIFT_HARD_HIT = 0.2

/** The distance bonus alone: +0.5 per full 60 m drifted in the chain. */
export const driftDistanceBonus = (chainDistance: number): number =>
  DRIFT_DISTANCE_BONUS * Math.floor(Math.max(0, chainDistance) / DRIFT_DISTANCE_STEP)

/**
 * The paying multiplier: boost chain (no chain x1, then +0.5 a link up to
 * x2.5) plus the chain-distance bonus, capped at x5 in total.
 */
export const driftMultiplier = (chain: number, chainDistance = 0): number =>
  Math.min(DRIFT_MULTIPLIER_MAX, 1 + 0.5 * Math.max(0, Math.min(3, chain)) + driftDistanceBonus(chainDistance))

export interface DriftStep {
  drifting: boolean
  /** Signed slip angle in radians (CarState.slipAngle). */
  slipAngle: number
  /** Road speed in m/s. */
  speed: number
  /** Boost chain links, 0..3 (CarState.chain). */
  chain: number
  /**
   * Hardest wall impact this step, hard 0..1 as race.ts onWallHit reports
   * it. Above DRIFT_HARD_HIT the pending chain is lost before this step
   * accrues anything. Optional: callers that already call lose() from the
   * race events leave it out.
   */
  wallHit?: number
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
  /** Metres drifted inside the pending chain; drives the distance bonus. */
  chainDistance = 0
  /** The last bank/loss worth a popup, or null. */
  event: DriftEvent | null = null
  private seq = 0

  /** The multiplier the current chain is paying (for the HUD). */
  multiplier = 1

  reset(): void {
    this.total = 0
    this.pending = 0
    this.bestChain = 0
    this.grace = 0
    this.chainDistance = 0
    this.event = null
    this.multiplier = 1
  }

  /** One fixed simulation step of scoring. */
  step(dt: number, s: DriftStep): void {
    if ((s.wallHit ?? 0) > DRIFT_HARD_HIT) {
      this.lose()
      this.multiplier = driftMultiplier(s.chain, this.chainDistance)
      return
    }
    const slip = Math.min(0.85, Math.abs(s.slipAngle))
    if (s.drifting && slip > DRIFT_MIN_SLIP && s.speed > DRIFT_MIN_SPEED) {
      // This step's metres land first, so crossing a 60 m mark raises the
      // rate from that step on; the HUD multiplier is the paying rate.
      this.chainDistance += s.speed * dt
      this.multiplier = driftMultiplier(s.chain, this.chainDistance)
      this.pending += slip * Math.min(62, s.speed) * DRIFT_RATE * this.multiplier * dt
      this.grace = DRIFT_GRACE
      return
    }
    this.multiplier = driftMultiplier(s.chain, this.chainDistance)
    if (this.pending > 0 && this.grace > 0) {
      this.grace -= dt
      if (this.grace <= 0) this.bank()
    }
  }

  /** Banks the pending chain into the total (grace ran out, or the finish line). */
  bank(): void {
    const points = Math.round(this.pending)
    this.pending = 0
    this.grace = 0
    this.chainDistance = 0
    this.multiplier = 1
    if (points <= 0) return
    this.total += points
    this.bestChain = Math.max(this.bestChain, points)
    if (points >= DRIFT_POPUP_MIN) this.event = { kind: 'banked', points, seq: (this.seq += 1) }
  }

  /** The pending chain is gone: hard wall hit, spun out, or reset to the road. */
  lose(): void {
    const points = Math.round(this.pending)
    this.pending = 0
    this.grace = 0
    this.chainDistance = 0
    this.multiplier = 1
    if (points >= DRIFT_POPUP_MIN) this.event = { kind: 'lost', points, seq: (this.seq += 1) }
  }
}
