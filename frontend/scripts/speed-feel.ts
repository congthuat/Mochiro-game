// Driving-feel measurement for Mochi Speed: three human-shaped driver
// profiles (novice / mid / expert) race the full offline field (items mode,
// 6 cars, 3 laps) on every track x every difficulty, several seeds each.
// Reports win/podium rate, mean place, finish + best-lap time, drift chain
// reached, and item outcomes for the player (rockets aimed at them, hits
// taken / blocked / dodged, hazard hits). Tuning changes are judged against
// this table, before vs after — not by feel alone.
//
//   bun scripts/speed-feel.ts              full sweep (5x3x3, 4 seeds)
//   bun scripts/speed-feel.ts --seeds=2    quicker
//   bun scripts/speed-feel.ts --track=sakura --profile=novice
//
// The profiles shape the rival autopilot's input the way a human would:
// reaction delay, steering noise, drift episodes accepted/released early,
// nitro saved or wasted, items used late or well, and (mid/expert) a swerve
// when a rocket is coming. Everything is seeded, so a run repeats exactly.
import { offlineRace, quantise } from '../src/games/speed/engine/replay'
import { DIFFICULTIES, type Difficulty, type Race } from '../src/games/speed/engine/race'
import { TRACK_IDS } from '../src/games/speed/engine/track'
import { makeRng } from '../src/games/speed/engine/rng'
import type { CarInput } from '../src/games/speed/engine/car'

interface Profile {
  name: 'novice' | 'mid' | 'expert'
  /** Input delay in fixed steps (reaction time). */
  lag: number
  /** Steering noise amplitude added per step (seeded). */
  noise: number
  /** Chance a drift episode the autopilot wants is actually taken. */
  driftTake: number
  /** Longest drift held, seconds (released early past this). */
  driftHold: number
  /** Nitro only above this tank level (1 = almost never). */
  nitroAt: number
  /** Seconds an item sits in hand before a use is even considered. */
  itemDelay: number
  /** Item use: 'waste' fires whatever, 'ok' waits for a plausible moment, 'smart' waits for a good one. */
  itemBrain: 'waste' | 'ok' | 'smart'
  /** Swerve when a rocket targets the player and is inside this range (m); 0 = never dodges. */
  dodgeAt: number
  /** Brake arrives this many steps late (corner entry overshoot). */
  brakeLag: number
  /** Only drift corners at least this sharp (rad/m ahead); 0 = any the autopilot wants. */
  driftSharpMin: number
  /** Let go once this tier is banked and the road ahead opens; 9 = hold the whole corner. */
  releaseTier: number
}

const PROFILES: Profile[] = [
  { name: 'novice', lag: 8, noise: 0.13, driftTake: 0.5, driftHold: 1.0, nitroAt: 0.92, itemDelay: 4.5, itemBrain: 'waste', dodgeAt: 0, brakeLag: 10, driftSharpMin: 0, releaseTier: 9 },
  { name: 'mid', lag: 5, noise: 0.07, driftTake: 0.85, driftHold: 1.8, nitroAt: 0.65, itemDelay: 1.4, itemBrain: 'ok', dodgeAt: 40, brakeLag: 6, driftSharpMin: 0.008, releaseTier: 9 },
  { name: 'expert', lag: 2, noise: 0.015, driftTake: 1, driftHold: 2.4, nitroAt: 0.3, itemDelay: 0.4, itemBrain: 'smart', dodgeAt: 46, brakeLag: 0, driftSharpMin: 0.011, releaseTier: 2 },
]

interface Result {
  place: number
  finished: boolean
  time: number
  bestLap: number
  maxChain: number
  chainLinks: number
  tier3: number
  drifts: number
  rocketsAtMe: number
  rocketHits: number
  blocked: number
  hazardHits: number
  itemsUsed: number
  wallHits: number
  respawns: number
}

const MODE = (argMode()) as 'items' | 'speed' | 'trial'
function argMode(): string { const h = process.argv.find((a) => a.startsWith('--mode=')); return h ? h.slice(7) : 'items' }
function runRace(trackId: string, difficulty: Difficulty, profile: Profile, seed: number): Result {
  const res: Result = {
    place: 6, finished: false, time: 0, bestLap: Infinity, maxChain: 0, chainLinks: 0,
    tier3: 0, drifts: 0, rocketsAtMe: 0, rocketHits: 0, blocked: 0, hazardHits: 0,
    itemsUsed: 0, wallHits: 0, respawns: 0,
  }
  let lapStart = 0
  const race: Race = offlineRace(trackId, MODE, 'hayate', seed, {
    onLap: (r) => {
      if (!r.isPlayer) return
      const lap = race.time - lapStart
      lapStart = race.time
      if (lap > 5) res.bestLap = Math.min(res.bestLap, lap)
    },
    onHit: (r, kind, blocked) => {
      if (!r.isPlayer) return
      if (blocked) res.blocked += 1
      else if (kind === 'rocket') res.rocketHits += 1
      else res.hazardHits += 1
    },
    onFire: (r) => { if (r.isPlayer) res.itemsUsed += 1 },
    onWallHit: (r, hard) => { if (r.isPlayer && hard > 0.35) res.wallHits += 1 },
    onReset: (r) => { if (r.isPlayer) res.respawns += 1 },
  }, { name: 'You', color: '#ff5c9a' }, difficulty)!
  const rng = makeRng((seed ^ 0x5eed) >>> 0)
  const queue: CarInput[] = []
  const brakeQueue: boolean[] = []
  let driftWanted = false
  let driftAccepted = false
  let driftHeldFor = 0
  let wasDrifting = false
  let wasTier = 0
  let prevChain = 0
  const seenMissiles = new Set<object>()
  let steps = 0
  while (!race.player.finished && steps < 60 * 420) {
    const p = race.player
    const auto = race.autoDrive(p)
    // Drift episodes: a novice takes fewer corners sideways and lets go early.
    // Sharpest corner in the next ~90 m, the way a driver reads the road.
    let sharpAhead = 0
    for (let k = 4; k < 34; k += 3) sharpAhead = Math.max(sharpAhead, Math.abs(race.track.at(p.index, k).curve))
    if (auto.drift && !driftWanted) {
      driftAccepted = rng() < profile.driftTake && sharpAhead >= profile.driftSharpMin
      driftHeldFor = 0
    }
    if (p.car.drifting && p.car.tier >= profile.releaseTier && sharpAhead < 0.008) driftAccepted = false
    driftWanted = !!auto.drift
    if (auto.drift && driftAccepted) driftHeldFor += 1 / 60
    const drift = !!auto.drift && driftAccepted && driftHeldFor <= profile.driftHold
    const nitro = !!auto.nitro && p.car.nitro >= profile.nitroAt
    // Item brain.
    let item = false
    if (p.item && p.itemHeld >= profile.itemDelay) {
      const others = race.racers.filter((o) => o.id !== p.id)
      const ahead = others.some((o) => o.dist - p.dist > 12 && o.dist - p.dist < 85 && Math.abs(o.lateral - p.lateral) < 6)
      const behind = others.some((o) => p.dist - o.dist > 0 && p.dist - o.dist < 30 && Math.abs(o.lateral - p.lateral) < 7)
      const threat = race.items ? race.items.threat(p.id, race.racers) : Infinity
      if (profile.itemBrain === 'waste') item = true
      else if (profile.itemBrain === 'ok') {
        item = p.item === 'shield' ? threat < 70 || p.itemHeld > 6
          : p.item === 'rocket' ? ahead
          : p.item === 'gas' ? !p.car.drifting
          : behind || p.itemHeld > 7
      } else {
        item = p.item === 'shield' ? threat < 55
          : p.item === 'rocket' ? ahead
          : p.item === 'gas' ? !p.car.drifting && p.car.boostTime <= 0
          : behind
      }
    }
    // Hazard warning reaction: change lane away from a trap in the lane ahead
    // (the HUD chip). A novice notices late, an expert early.
    const hazardReact = profile.name === 'expert' ? 42 : profile.name === 'mid' ? 30 : 14
    if (race.items) {
      const ahead = race.items.hazardAhead(p)
      if (ahead !== null && ahead < hazardReact) {
        // Steer away from the hazard's side of the car.
        let side = 0
        for (const h of race.items.hazards) {
          const dx = h.x - p.car.x
          const dz = h.z - p.car.z
          const fx = Math.sin(p.car.heading)
          const fz = Math.cos(p.car.heading)
          if (Math.abs(dx * fx + dz * fz - ahead) < 2) side = dx * -fz + dz * fx
        }
        auto.steer = side > 0 ? -0.9 : 0.9
      }
    }
    // Dodge: swerve toward the side with more road when a rocket is close.
    let steer = auto.steer + (rng() - 0.5) * 2 * profile.noise
    if (profile.dodgeAt > 0 && race.items) {
      const threat = race.items.threat(p.id, race.racers)
      if (threat < profile.dodgeAt) {
        // Steer sign: +1 is right. Head for whichever side has room.
        steer = p.lateral > 0 ? -1 : 1
      }
    }
    brakeQueue.push(!!auto.brake)
    const brake = brakeQueue.length > profile.brakeLag ? brakeQueue.shift()! : false
    queue.push({ steer: Math.max(-1, Math.min(1, steer)), drift, nitro, brake, item })
    const input = queue.length > profile.lag ? queue.shift()! : { steer: 0, drift: false, nitro: false, brake: false }
    race.step(quantise(input))
    steps += 1
    const c = p.car
    if (c.drifting && !wasDrifting) res.drifts += 1
    if (c.tier === 3 && wasTier < 3) res.tier3 += 1
    wasDrifting = c.drifting
    wasTier = c.tier
    if (c.chain > prevChain) res.chainLinks += c.chain - prevChain
    prevChain = c.chain
    res.maxChain = Math.max(res.maxChain, c.chain)
    if (race.items) {
      for (const m of race.items.missiles) {
        if (m.target === p.id && !seenMissiles.has(m)) {
          seenMissiles.add(m)
          res.rocketsAtMe += 1
        }
      }
    }
  }
  res.place = race.player.place
  res.finished = race.player.finished
  res.time = race.player.finishTime
  if (!Number.isFinite(res.bestLap)) res.bestLap = 0
  return res
}

const arg = (name: string): string | null => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`))
  return hit ? hit.slice(name.length + 3) : null
}
const seeds = Number(arg('seeds') ?? '4')
const onlyTrack = arg('track')
const onlyProfile = arg('profile')
const tracks = onlyTrack ? [onlyTrack] : TRACK_IDS
const difficulties = MODE === 'trial' ? (['normal'] as Difficulty[]) : DIFFICULTIES
const profiles = onlyProfile ? PROFILES.filter((p) => p.name === onlyProfile) : PROFILES
const seedBase = [20261225, 777001, 424242, 900913, 13579, 24680, 112233, 998877]

console.log(`feel sweep: ${tracks.length} tracks x ${difficulties.length} difficulties x ${profiles.length} profiles x ${seeds} seeds (${MODE}, 3 laps)`)
const summary = new Map<string, Result[]>()
for (const trackId of tracks) {
  for (const difficulty of difficulties) {
    for (const profile of profiles) {
      const results: Result[] = []
      for (let s = 0; s < seeds; s += 1) {
        results.push(runRace(trackId, difficulty, profile, seedBase[s % seedBase.length] + s * 131))
      }
      const mean = (f: (r: Result) => number): number => results.reduce((a, r) => a + f(r), 0) / results.length
      const win = mean((r) => (r.place === 1 ? 1 : 0)) * 100
      const podium = mean((r) => (r.place <= 3 ? 1 : 0)) * 100
      const dodged = mean((r) => Math.max(0, r.rocketsAtMe - r.rocketHits - r.blocked))
      console.log(
        `${trackId.padEnd(7)} ${difficulty.padEnd(6)} ${profile.name.padEnd(7)} ` +
        `win ${win.toFixed(0).padStart(3)}% podium ${podium.toFixed(0).padStart(3)}% place ${mean((r) => r.place).toFixed(1)} ` +
        `time ${mean((r) => r.time).toFixed(1)}s lap ${mean((r) => r.bestLap).toFixed(1)}s ` +
        `chain max ${mean((r) => r.maxChain).toFixed(1)} links ${mean((r) => r.chainLinks).toFixed(1)} tier3 ${mean((r) => r.tier3).toFixed(1)} drifts ${mean((r) => r.drifts).toFixed(0)} ` +
        `rockets@me ${mean((r) => r.rocketsAtMe).toFixed(1)} hit ${mean((r) => r.rocketHits).toFixed(1)} blocked ${mean((r) => r.blocked).toFixed(1)} dodged ${dodged.toFixed(1)} ` +
        `hazard ${mean((r) => r.hazardHits).toFixed(1)} wall ${mean((r) => r.wallHits).toFixed(1)} reset ${mean((r) => r.respawns).toFixed(1)}` +
        (results.some((r) => !r.finished) ? ' DNF!' : ''),
      )
      const key = `${difficulty}/${profile.name}`
      summary.set(key, [...(summary.get(key) ?? []), ...results])
    }
  }
}
console.log('--- summary over all tracks ---')
for (const difficulty of difficulties) {
  for (const profile of profiles) {
    const results = summary.get(`${difficulty}/${profile.name}`) ?? []
    if (!results.length) continue
    const mean = (f: (r: Result) => number): number => results.reduce((a, r) => a + f(r), 0) / results.length
    console.log(
      `${difficulty.padEnd(6)} ${profile.name.padEnd(7)} win ${(mean((r) => (r.place === 1 ? 1 : 0)) * 100).toFixed(0)}% ` +
      `podium ${(mean((r) => (r.place <= 3 ? 1 : 0)) * 100).toFixed(0)}% place ${mean((r) => r.place).toFixed(2)} ` +
      `chainMax ${mean((r) => r.maxChain).toFixed(2)} links ${mean((r) => r.chainLinks).toFixed(1)} ` +
      `rocketHit/race ${mean((r) => r.rocketHits).toFixed(2)} blocked ${mean((r) => r.blocked).toFixed(2)} ` +
      `hazard ${mean((r) => r.hazardHits).toFixed(2)} wall ${mean((r) => r.wallHits).toFixed(1)}`,
    )
  }
}
