// The car: a small arcade model, the same every time it runs (fixed step, no randomness), so a
// recorded race can be run again on the server and come out the same.
//
// Heading 0 faces +z; a larger heading turns left. Looking along the heading, the right-hand side is (-cos h, sin h).
// What makes it arcade: it accelerates by itself, the tyres hold hard until you drift, a drift
// pays out a boost when you let go, and nitro adds speed on top. A clean drift (a held slip
// angle at speed, steered into the corner) charges tiers and nitro faster than a sloppy one,
// and boosts chain: drifting again while a boost or nitro is still burning keeps the chain
// alive and pays a little more each link.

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
  /** Half the collision capsule's spine. Set only on the specials: the first
      twenty-one keep their exact circle, so old replays verify as before. */
  lengthHalf?: number
  /** Yaw multipliers: a superbike turns eagerly, a container semi does not. */
  steerRate?: number
  driftRate?: number
  /** Braking deceleration in m/s per second (the old shared value was 42). */
  brake?: number
  /** Multiplier on the nitro top-speed gain (1 = the old +30%). */
  nitroPower?: number
  /** Lateral grip while drifting: low slides wide, high stays planted (old shared 2.6). */
  driftGrip?: number
  /** Fraction of the goal speed kept while drifting: momentum vs scrub. */
  driftRetention?: number
  /** Relative mass for car-to-car impulses (an ordinary car is 1, a semi about 4). */
  mass?: number
  /** A kingpin trailer behind the cab (the container semi): its tail articulates. */
  trailer?: boolean
}

export const DEFAULT_STATS: CarStats = { top: 45, accel: 17, grip: 1, nitroFill: 1 }

/** Bumped whenever stepCar or the garage numbers change what a recorded run replays to. */
export const PHYSICS_VERSION = 'speed-physics-v2-2026-12-28'

/** 0-100 km/h in seconds, measured by running the real longitudinal model, for the garage sheet. */
export function measureZero100(stats: CarStats): number {
  const c = newCar(0, 0, 0)
  const dt = 1 / 240
  for (let t = 0; t < 10; t += dt) {
    stepCar(c, { steer: 0, drift: false, nitro: false, brake: false }, dt, stats)
    if (forwardSpeed(c) * 3.6 >= 100) return t + dt
  }
  return 10
}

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
  /** Slip angle in radians, signed: how far the nose points away from where the car is going. */
  slipAngle: number
  /** 0..1 how clean the current drift is (angle, speed, steering into it); drives charge and nitro. */
  driftQuality: number
  /** Boost chain links (0..3): paid drifts and nitro chained inside the window. */
  chain: number
  /** Seconds left to keep the chain alive. */
  chainTime: number
  /** Seconds since a drift ended: grip ramps back over this instead of snapping. */
  recover: number
  /** Suspension settle 0..1 (visual): crests, landings and hard bumps compress the body. */
  settle: number
  /** Last step's road grade, so a crest can be felt. */
  prevGrade: number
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
  /** Trailer heading relative to the cab, radians (0 for everything without a trailer). */
  trailerAngle: number
  /** Extra yaw rate from a bump, decaying: a T-bone twists the car it hits. */
  bumpYaw: number
  /** Last step's commanded yaw rate, for the trailer and the body lean. */
  yawRate: number
}

export const TIER_TIMES = [0.6, 1.3, 2.2]
const BOOST_TIME = [0, 0.85, 1.35, 1.95]
const BOOST_POWER = [0, 0.17, 0.24, 0.31]
/** Seconds after a boost ends in which the next paid drift or nitro still chains. */
export const CHAIN_WINDOW = 2.2

export function newCar(x: number, z: number, heading: number): CarState {
  return { x, z, heading, vx: 0, vz: 0, steer: 0, drifting: false, driftDir: 0, charge: 0, tier: 0, boostTime: 0, boostPower: 0, nitro: 0.35, nitroOn: false, slipAngle: 0, driftQuality: 0, chain: 0, chainTime: 0, recover: 9, settle: 0, prevGrade: 0, sinceBoost: 9, double: false, offRoad: false, bump: 0, spin: 0, stun: 0, slick: 0, shield: 0, trailerAngle: 0, bumpYaw: 0, yawRate: 0 }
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
 * The collision capsule every vehicle shares: a spine along the heading with
 * radius `half`. Ordinary cars used to be circles to each other and capsules
 * only against a special, so the same pair could overlap or not depending on
 * who else was in the race; now the shape is the car's, not the pairing's.
 */
export function capsuleOf(stats: CarStats): { half: number; lengthHalf: number } {
  return { half: stats.half ?? 1.05, lengthHalf: stats.lengthHalf ?? 1.15 }
}

/** Spine segments [x1, z1, x2, z2]: one, or two for a semi (cab and articulated trailer). */
export function capsuleSegments(c: CarState, stats: CarStats): [number, number, number, number][] {
  const { lengthHalf } = capsuleOf(stats)
  const fx = Math.sin(c.heading)
  const fz = Math.cos(c.heading)
  if (!stats.trailer) return [[c.x - fx * lengthHalf, c.z - fz * lengthHalf, c.x + fx * lengthHalf, c.z + fz * lengthHalf]]
  // Kingpin a little ahead of the middle; the trailer spine runs from there to
  // the tail at its own articulated heading, so a jackknifed tail is solid
  // where it actually is, not where a rigid box would put it.
  const kx = c.x + fx * 0.8
  const kz = c.z + fz * 0.8
  const th = c.heading + c.trailerAngle
  const tx = Math.sin(th)
  const tz = Math.cos(th)
  const trailerLen = lengthHalf + 0.8
  return [
    [kx, kz, c.x + fx * lengthHalf, c.z + fz * lengthHalf],
    [kx - tx * trailerLen, kz - tz * trailerLen, kx, kz],
  ]
}

/** Distance from a point to the car's capsule surface (negative inside it). */
export function capsuleDistance(c: CarState, stats: CarStats, px: number, pz: number): number {
  const { half } = capsuleOf(stats)
  let best = Infinity
  for (const [ax, az, bx, bz] of capsuleSegments(c, stats)) {
    const dx = bx - ax
    const dz = bz - az
    const len2 = dx * dx + dz * dz || 1
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2))
    best = Math.min(best, Math.hypot(px - (ax + dx * t), pz - (az + dz * t)))
  }
  return best - half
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

  const top = stats.top
  const speed01 = Math.min(1, Math.abs(vf0) / top)

  // Steering is smoothed so it reads as a wheel turning, not a switch. The wheel is heavier
  // at speed: quick hands in a hairpin, small corrections on a straight.
  const target = Math.max(-1, Math.min(1, input.steer))
  c.steer += (target - c.steer) * Math.min(1, dt * (10 - 2.5 * speed01))

  // How sideways the car is travelling right now, before this step turns it.
  {
    const [fx0, fz0] = forward(c)
    const [rx0, rz0] = right(c)
    c.slipAngle = Math.atan2(c.vx * rx0 + c.vz * rz0, Math.max(1, Math.abs(c.vx * fx0 + c.vz * fz0)))
  }

  // A drift begins when the button is held with the wheel turned, fast enough, on the road.
  // A tap of brake with the wheel turned helps it break loose a little earlier.
  if (!c.drifting && input.drift && Math.abs(c.steer) > 0.22 && vf0 > top * (input.brake ? 0.3 : 0.36) && !c.offRoad) {
    c.drifting = true
    c.driftDir = c.steer > 0 ? -1 : 1
    c.charge = 0
    c.tier = 0
    c.driftQuality = 0
  }
  if (c.drifting && (!input.drift || vf0 < top * 0.24 || c.offRoad)) endDrift(c)

  // Chain clock: a boost still burning, or one that ended inside the window, keeps it alive.
  if (c.boostTime > 0 || c.nitroOn) c.chainTime = CHAIN_WINDOW
  else if (c.chainTime > 0) {
    c.chainTime -= dt
    if (c.chainTime <= 0) c.chain = 0
  }
  c.recover += dt

  // Yaw. Turning rate falls with speed; in a drift the car holds an angle and the wheel tightens or widens it.
  let yaw: number
  if (c.drifting) {
    // driftDir: +1 means the heading is increasing (a left turn).
    const into = -c.steer * c.driftDir // +1 when steering further into the drift
    const slip = Math.abs(c.slipAngle)
    // Past about 55 degrees the car is spinning, not drifting: yaw fades so it can be caught.
    const catchFactor = slip > 0.95 ? Math.max(0.25, 1 - (slip - 0.95) * 1.6) : 1
    yaw = c.driftDir * (0.8 + 0.43 * into) * catchFactor * (stats.driftRate ?? 1)
    // Drift quality: a held angle near 25-40 degrees at speed, steered into, is the sweet
    // spot. Too shallow or too sideways, or crawling, charges slowly.
    const angleScore = slip < 0.18 ? slip / 0.18 : slip <= 0.7 ? 1 : Math.max(0.25, 1 - (slip - 0.7) * 1.5)
    const speedScore = Math.min(1, Math.max(0.25, (vf0 / top - 0.3) / 0.45))
    const steerScore = 0.55 + 0.45 * Math.max(0, into)
    c.driftQuality = angleScore * speedScore * steerScore
    c.charge += dt * (0.55 + 1.25 * c.driftQuality)
    c.tier = c.charge >= TIER_TIMES[2] ? 3 : c.charge >= TIER_TIMES[1] ? 2 : c.charge >= TIER_TIMES[0] ? 1 : 0
  } else {
    c.driftQuality = 0
    // A floor on low-speed yaw, so a slow car nosed into a wall can still turn away from it.
    // At speed the same wheel angle turns the car less: heavy, planted, no twitch.
    yaw = -c.steer * (2.15 - 0.85 * speed01) * (0.35 + 0.65 * Math.min(1, Math.abs(vf0) / 9)) * (stats.steerRate ?? 1)
  }
  if (c.slick > 0) yaw += Math.sin(c.slick * 14) * 1.1
  yaw *= 1 + slip * 0.4
  c.yawRate = yaw
  c.heading += (yaw + c.bumpYaw) * dt
  c.bumpYaw *= Math.exp(-dt * 3.2)
  if (stats.trailer) {
    // The trailer is dragged by its kingpin: turning the cab opens the angle,
    // rolling forward closes it again (and rolling backwards jackknifes it,
    // up to the stop). This is the angle the collision capsule and the wall
    // check use, so the tail sweeps where the model draws it.
    const trailerLen = capsuleOf(stats).lengthHalf + 0.8
    c.trailerAngle += (-(yaw + c.bumpYaw) - (vf0 / trailerLen) * Math.sin(c.trailerAngle)) * dt
    c.trailerAngle = Math.max(-0.65, Math.min(0.65, c.trailerAngle))
  } else {
    c.trailerAngle = 0
  }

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
    if (!c.nitroOn) {
      c.double = c.sinceBoost < 0.8 && c.boostTime > 0
      // Lighting nitro inside the chain window is a link, same as a paid drift.
      if (c.chainTime > 0 || c.boostTime > 0) c.chain = Math.min(3, c.chain + 1)
      else c.chain = 1
    }
    c.nitroOn = true
    c.nitro = Math.max(0, c.nitro - dt * 0.3)
    gain += (c.double ? 0.38 : 0.3) * (stats.nitroPower ?? 1) + 0.02 * Math.max(0, c.chain - 1)
  } else {
    c.nitroOn = false
    c.double = false
  }
  // Boost + nitro + chain stack, but capped: uncapped, a chained double
  // boost reached 78 m/s on Sài Gòn and the next corner was a wall hit.
  gain = Math.min(0.42, gain)
  let goal = top * (1 + gain) * (1 - grade * 0.55)
  if (c.drifting) goal *= stats.driftRetention ?? 0.985
  if (c.offRoad) goal *= 0.55
  if (c.stun > 0) goal = Math.min(goal, top * 0.3)
  goal *= 1 - Math.min(0.15, slip * 0.1)
  if (input.brake) goal = Math.min(goal, 6)
  // Acceleration tapers as the car nears its goal, so top speed is approached, not hit like
  // a wall; a boost arrives at once and ignores most of the taper.
  const boosting = c.boostTime > 0 || c.nitroOn
  const taper = boosting ? 0.9 : Math.max(0.45, 1 - 0.35 * Math.min(1, vf / Math.max(1, goal)))
  const accel = stats.accel * (boosting ? 2.4 : 1) * taper * throttle
  if (vf < goal) vf = Math.min(goal, vf + accel * dt)
  else vf = Math.max(goal, vf - (input.brake ? (stats.brake ?? 42) : 14) * dt)
  // Gravity along the slope, softened so a hill is felt, not fought.
  vf -= 9.8 * grade * 0.8 * dt * throttle

  // Grip: how fast the sideways part of the velocity dies out. A drift lets it live; when
  // the drift ends grip ramps back over a third of a second, so the car straightens in an
  // arc instead of snapping upright and jerking the other way.
  const fullGrip = (c.offRoad ? 4.5 : 11) * stats.grip
  const grip = c.drifting ? (stats.driftGrip ?? 2.6) : c.slick > 0 ? 1.4 : fullGrip * Math.min(1, 0.3 + c.recover / 0.3)
  vl *= Math.exp(-grip * dt)

  // Suspension settle (visual, deterministic): a crest unloads then lands, a hard bump
  // compresses. The world dips the body by this. The bump term is a rate, not a per-step
  // lump: bump decays over ~0.3 s, and adding a fixed slice every step saturated the
  // settle at 1 for the whole scrape, bouncing the cockpit long after the hit.
  const crest = Math.abs(grade - c.prevGrade)
  c.prevGrade = grade
  c.settle = Math.min(1, c.settle * Math.exp(-dt * 5) + crest * speed01 * 2.2 + c.bump * dt * 4.5)

  // Back to world velocity.
  c.vx = fx * vf + rx * vl
  c.vz = fz * vf + rz * vl
  c.x += c.vx * dt
  c.z += c.vz * dt
  c.bump = Math.max(0, c.bump - dt * 3)

  // Nitro fills with drift quality, and faster again while a boost is already burning:
  // drifting inside a boost is how a chain is fed.
  if (c.drifting) {
    const feed = (0.09 + 0.3 * c.driftQuality) * (boosting ? 1.5 : 1)
    c.nitro = Math.min(1, c.nitro + dt * feed * stats.nitroFill)
  }
}

/** Lets go of a drift: pays out the boost for the tier that was reached. */
export function endDrift(c: CarState, pay = true): void {
  if (!c.drifting) return
  c.drifting = false
  c.recover = 0
  if (c.tier > 0 && pay) {
    // A paid drift inside the chain window is the next link: a touch more power and time.
    const linked = c.chainTime > 0 || c.boostTime > 0 || c.nitroOn
    c.chain = linked ? Math.min(3, c.chain + 1) : 1
    c.chainTime = CHAIN_WINDOW
    const bonus = Math.max(0, c.chain - 1)
    c.boostTime = Math.max(c.boostTime, BOOST_TIME[c.tier] + 0.15 * bonus)
    c.boostPower = Math.max(c.boostPower, BOOST_POWER[c.tier] + 0.025 * bonus)
    c.sinceBoost = 0
    c.nitro = Math.min(1, c.nitro + 0.06 * c.tier)
  }
  c.charge = 0
  c.tier = 0
  c.driftQuality = 0
}
