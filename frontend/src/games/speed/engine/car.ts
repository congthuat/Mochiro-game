// The car: a small arcade model, the same every time it runs (fixed step, no randomness), so a
// recorded race can be run again on the server and come out the same.
//
// Heading 0 faces +z; a larger heading turns left. Looking along the heading, the right-hand side is (-cos h, sin h).
// What makes it arcade: it accelerates by itself, the tyres hold hard until you drift, a drift
// pays out a boost when you let go, and nitro adds speed on top.

export interface CarInput {
  /** -1 (left) to 1 (right). */
  steer: number
  drift: boolean
  nitro: boolean
  brake: boolean
  /** Use the item you are holding. */
  item?: boolean
  /** Put the car back on the road (stuck recovery). */
  reset?: boolean
}

export interface CarStats {
  /** Top speed in m/s, acceleration in m/s per second, grip as a multiplier, nitro fill as a multiplier. */
  top: number
  accel: number
  grip: number
  nitroFill: number
  /** How far the car reaches round its middle for other cars (a car's circle), and from its middle to its side for a wall (m). */
  radius?: number
  half?: number
}

export const DEFAULT_STATS: CarStats = { top: 45, accel: 17, grip: 1, nitroFill: 1 }

export interface CarState {
  x: number
  z: number
  heading: number
  vx: number
  vz: number
  /** Smoothed steering, -1..1. */
  steer: number
  drifting: boolean
  driftDir: number
  /** Seconds held in the current drift. */
  charge: number
  /** 0 to 3: the tier the drift has reached (shown by the sparks' colour). */
  tier: number
  boostTime: number
  boostPower: number
  nitro: number
  nitroOn: boolean
  /** Seconds since the last drift boost was released (a nitro soon after chains into a double boost). */
  sinceBoost: number
  double: boolean
  offRoad: boolean
  /** Visual: how hard the car hit something this step (0 to 1), for the camera and sound. */
  bump: number
  spin: number
  /** Seconds left of being spun out by a bomb or rocket: no steering and a crawl. */
  stun: number
  /** Seconds left on an oil slick: the tyres hardly hold. */
  slick: number
  /** Seconds left of a bubble shield. */
  shield: number
}

export const TIER_TIMES = [0.75, 1.6, 2.7]
const BOOST_TIME = [0, 0.7, 1.15, 1.7]
const BOOST_POWER = [0, 0.15, 0.21, 0.27]

export function newCar(x: number, z: number, heading: number): CarState {
  return { x, z, heading, vx: 0, vz: 0, steer: 0, drifting: false, driftDir: 0, charge: 0, tier: 0, boostTime: 0, boostPower: 0, nitro: 0.35, nitroOn: false, sinceBoost: 9, double: false, offRoad: false, bump: 0, spin: 0, stun: 0, slick: 0, shield: 0 }
}

export const forward = (c: CarState): [number, number] => [Math.sin(c.heading), Math.cos(c.heading)]
/** Looking along the car's heading, the right-hand side. */
export const right = (c: CarState): [number, number] => [-Math.cos(c.heading), Math.sin(c.heading)]

export const speedOf = (c: CarState): number => Math.hypot(c.vx, c.vz)
export const forwardSpeed = (c: CarState): number => {
  const [fx, fz] = forward(c)
  return c.vx * fx + c.vz * fz
}

/**
 * Runs one fixed step. `throttle` is how much the engine is asked for (the player and the AI both hold it at 1).
 * `grade` is the road's rise over run under the car, signed along its heading: a climb costs a
 * little speed, a descent gives a little back — the same for rivals and the player.
 */
export function stepCar(c: CarState, inputIn: CarInput, dt: number, stats: CarStats, throttle = 1, slip = 0, grade = 0): void {
  let input = inputIn
  const vf0 = forwardSpeed(c)
  // Spun out: the wheel does nothing and the car spins while it slows.
  if (c.stun > 0) {
    c.stun = Math.max(0, c.stun - dt)
    c.spin += dt * 11
    input = { steer: 0, drift: false, nitro: false, brake: false }
    endDrift(c, false)
  }
  if (c.slick > 0) c.slick = Math.max(0, c.slick - dt)
  if (c.shield > 0) c.shield = Math.max(0, c.shield - dt)

  // Steering is smoothed so it reads as a wheel turning, not a switch.
  const target = Math.max(-1, Math.min(1, input.steer))
  c.steer += (target - c.steer) * Math.min(1, dt * 9)

  const top = stats.top
  const speed01 = Math.min(1, Math.abs(vf0) / top)

  // A drift begins when the button is held with the wheel turned, fast enough, on the road.
  if (!c.drifting && input.drift && Math.abs(c.steer) > 0.3 && vf0 > top * 0.42 && !c.offRoad) {
    c.drifting = true
    c.driftDir = c.steer > 0 ? -1 : 1
    c.charge = 0
    c.tier = 0
  }
  if (c.drifting && (!input.drift || vf0 < top * 0.3 || c.offRoad)) endDrift(c)

  // Yaw. Turning rate falls with speed; in a drift the car holds an angle and the wheel tightens or widens it.
  let yaw: number
  if (c.drifting) {
    // driftDir: +1 means the heading is increasing (a left turn).
    const into = -c.steer * c.driftDir // +1 when steering further into the drift
    yaw = c.driftDir * (0.95 + 0.55 * into)
    c.charge += dt * (0.85 + 0.35 * Math.max(0, into))
    c.tier = c.charge >= TIER_TIMES[2] ? 3 : c.charge >= TIER_TIMES[1] ? 2 : c.charge >= TIER_TIMES[0] ? 1 : 0
  } else {
    // A floor on low-speed yaw, so a slow car nosed into a wall can still turn away from it.
    yaw = -c.steer * (2.05 - 0.75 * speed01) * (0.35 + 0.65 * Math.min(1, Math.abs(vf0) / 9))
  }
  if (c.slick > 0) yaw += Math.sin(c.slick * 14) * 1.1
  yaw *= 1 + slip * 0.4
  c.heading += yaw * dt

  // The car has turned but the world velocity has not: what does not line up with the new heading is slide.
  const [fx, fz] = forward(c)
  const [rx, rz] = right(c)
  let vf = c.vx * fx + c.vz * fz
  let vl = c.vx * rx + c.vz * rz

  // Engine. Boost and nitro lift the speed we are working towards.
  // Boost and nitro add to the top speed (they do not multiply, or a chain would run away).
  let gain = 0
  if (c.boostTime > 0) {
    gain += c.boostPower
    c.boostTime -= dt
    if (c.boostTime <= 0) c.boostPower = 0
  }
  c.sinceBoost += dt
  if (input.nitro && c.nitro > 0.02 && vf > 8) {
    if (!c.nitroOn) c.double = c.sinceBoost < 0.8 && c.boostTime > 0
    c.nitroOn = true
    c.nitro = Math.max(0, c.nitro - dt * 0.33)
    gain += c.double ? 0.36 : 0.28
  } else {
    c.nitroOn = false
    c.double = false
  }
  let goal = top * (1 + gain) * (1 - grade * 0.55)
  if (c.offRoad) goal *= 0.55
  if (c.stun > 0) goal = Math.min(goal, top * 0.3)
  goal *= 1 - Math.min(0.15, slip * 0.1)
  if (input.brake) goal = Math.min(goal, 6)
  // Faster up to speed when boosting: the boost should arrive at once.
  const accel = stats.accel * (c.boostTime > 0 || c.nitroOn ? 2.4 : 1) * throttle
  if (vf < goal) vf = Math.min(goal, vf + accel * dt)
  else vf = Math.max(goal, vf - (input.brake ? 38 : 14) * dt)
  // Gravity along the slope, softened so a hill is felt, not fought.
  vf -= 9.8 * grade * 0.8 * dt * throttle

  // Grip: how fast the sideways part of the velocity dies out. A drift lets it live.
  const grip = c.drifting ? 1.7 : c.slick > 0 ? 1.4 : (c.offRoad ? 4.5 : 11) * stats.grip
  vl *= Math.exp(-grip * dt)

  // Back to world velocity.
  c.vx = fx * vf + rx * vl
  c.vz = fz * vf + rz * vl
  c.x += c.vx * dt
  c.z += c.vz * dt
  c.bump = Math.max(0, c.bump - dt * 3)

  if (c.drifting) c.nitro = Math.min(1, c.nitro + dt * 0.16 * stats.nitroFill)
}

/** Lets go of a drift: pays out the boost for the tier that was reached. */
export function endDrift(c: CarState, pay = true): void {
  if (!c.drifting) return
  c.drifting = false
  if (c.tier > 0 && pay) {
    c.boostTime = Math.max(c.boostTime, BOOST_TIME[c.tier])
    c.boostPower = Math.max(c.boostPower, BOOST_POWER[c.tier])
    c.sinceBoost = 0
    c.nitro = Math.min(1, c.nitro + 0.08 * c.tier)
  }
  c.charge = 0
  c.tier = 0
}
