// Dev-only regression checks for the Mochi Speed engine: item pickup, wall sliding,
// stuck recovery, rival pace and the replay reset flag. Run with: bun scripts/speed-engine-check.ts
import { Race, type Racer, type RacerSpec } from '../src/games/speed/engine/race'
import { Track, TRACKS } from '../src/games/speed/engine/track'
import { Items, PICKUP_RADIUS } from '../src/games/speed/engine/items'
import { CAR_DEFS, CARS } from '../src/games/speed/engine/cars'
import { flagsOf, inputOf, offlineRace, quantise, RunRecorder, simulateRace, validRuns, MAX_SEGMENTS } from '../src/games/speed/engine/replay'
import { capsuleDistance, capsuleSegments, newCar, speedOf, stepCar } from '../src/games/speed/engine/car'
import { DriftScore, DRIFT_GRACE, DRIFT_HARD_HIT, driftDistanceBonus, driftMultiplier } from '../src/games/speed/engine/drift-score'
import { runBalance } from './speed-balance'

let failures = 0
function check(name: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failures += 1
}

const idle = { steer: 0, drift: false, nitro: false, brake: false }

function trialRace(trackId = 'sakura'): Race {
  const specs: RacerSpec[] = [{ name: 'You', color: '#f0f', stats: { ...CARS.mochi }, player: true }]
  const race = new Race(new Track(TRACKS[trackId]()), specs, 3, 20260101, {}, true)
  // Skip the countdown.
  for (let i = 0; i < 60 * 4 && race.phase === 'countdown'; i += 1) race.step(idle)
  return race
}

// --- Item pickup: the nearest box the capsule reaches, not the next lane's. ---
{
  const track = new Track(TRACKS.sakura())
  let full = 0
  const items = new Items(track, () => 0.5, { onFull: () => { full += 1 } })
  const box = items.boxes[1]
  const fake = (item: Racer['item'], offset: number): Racer =>
    ({
      id: 0,
      item,
      finished: false,
      place: 3,
      stats: { ...CARS.hayate },
      prevX: box.x - 6,
      prevZ: box.z + offset,
      car: { ...newCar(box.x + 6, box.z + offset, Math.PI / 2), vx: 720, vz: 0 },
    }) as unknown as Racer
  const taker = fake(null, 2.0)
  items.step(1 / 60, [taker])
  check('pickup: capsule pass within radius takes the box', taker.item !== null && PICKUP_RADIUS <= 1.6, `item=${taker.item}`)
  const holder = fake('shield', 2.0)
  box.cooldown = 0
  items.step(1 / 60, [holder])
  items.step(1 / 60, [holder])
  check('pickup: hands-full feedback fires once per pass', full === 1, `full=${full}`)
  const farLane = fake(null, 4.0)
  box.cooldown = 0
  items.step(1 / 60, [farLane])
  check('pickup: the next lane over is not taken', farLane.item === null)
}

// --- Wall: head-on hit slides along the wall, forfeits drift boost, and the car escapes. ---
{
  const race = trialRace()
  const r = race.player
  const s = race.track.at(120)
  const wall = race.track.width / 2 + 5
  r.index = 120
  r.car.x = s.p.x + s.n.x * (wall - 0.2)
  r.car.z = s.p.z + s.n.z * (wall - 0.2)
  r.car.heading = Math.atan2(s.n.x, s.n.z) // straight into the right wall
  r.car.vx = s.n.x * 18 + s.t.x * 20
  r.car.vz = s.n.z * 18 + s.t.z * 20
  r.car.drifting = true
  r.car.tier = 3
  r.car.charge = 3
  const alignBefore = Math.sin(r.car.heading) * s.t.x + Math.cos(r.car.heading) * s.t.z
  race.step(idle)
  const vn = r.car.vx * s.n.x + r.car.vz * s.n.z
  const vt = r.car.vx * s.t.x + r.car.vz * s.t.z
  check('wall: into-wall velocity removed, along-wall kept', vn <= 0.01 && vt > 8, `vn=${vn.toFixed(2)} vt=${vt.toFixed(2)}`)
  check('wall: hard hit pays no drift boost', r.car.boostTime === 0 && !r.car.drifting)
  check('wall: car stays inside the wall', Math.abs(r.lateral) <= wall + 0.01, `lateral=${r.lateral.toFixed(2)} wall=${wall}`)
  const alignAfter = Math.sin(r.car.heading) * s.t.x + Math.cos(r.car.heading) * s.t.z
  check('wall: nose eased back towards the road', alignAfter > alignBefore, `${alignBefore.toFixed(2)} -> ${alignAfter.toFixed(2)}`)
  // Keep steering left (away from the right wall): the car must get moving along the road again.
  const dist0 = r.dist
  for (let i = 0; i < 60 * 3; i += 1) race.step(race.autoDrive(r))
  check('wall: car escapes instead of wedging', speedOf(r.car) > 10 && r.dist > dist0 + 20, `speed=${speedOf(r.car).toFixed(1)} dist+${(r.dist - dist0).toFixed(0)}m`)
}

// --- Reset: manual reset and respawn put the car mid-road at rolling speed, gaining no distance. ---
{
  const race = trialRace()
  const r = race.player
  const s = race.track.at(80)
  r.index = 80
  r.car.x = s.p.x + s.n.x * 11
  r.car.z = s.p.z + s.n.z * 11
  r.car.vx = 0
  r.car.vz = 0
  race.step({ ...idle, reset: true })
  check('reset: back mid-road and rolling', Math.abs(r.lateral) < 1 && speedOf(r.car) > 5, `lateral=${r.lateral.toFixed(2)} speed=${speedOf(r.car).toFixed(1)}`)
}

// --- Sài Gòn: wall, reset and item boxes behave on the new track, bridge included. ---
{
  const race = trialRace('saigon')
  const r = race.player
  // On the bridge deck: reset lands mid-road at deck height, rolling.
  const bridgeIdx = Math.floor(race.track.count * 0.815)
  const bs = race.track.at(bridgeIdx)
  r.index = bridgeIdx
  r.car.x = bs.p.x + bs.n.x * 11
  r.car.z = bs.p.z + bs.n.z * 11
  r.car.vx = 0
  r.car.vz = 0
  race.step({ ...idle, reset: true })
  check('saigon reset: back mid-road on the bridge deck', Math.abs(r.lateral) < 1 && speedOf(r.car) > 5 && bs.p.y > 3.7, `lateral=${r.lateral.toFixed(2)} deckY=${bs.p.y.toFixed(1)}`)
  // Head-on into the night-market wall: slides and escapes, like Sakura.
  const s = race.track.at(190)
  const wall = race.track.width / 2 + 5
  r.index = 190
  r.car.x = s.p.x + s.n.x * (wall - 0.2)
  r.car.z = s.p.z + s.n.z * (wall - 0.2)
  r.car.heading = Math.atan2(s.n.x, s.n.z)
  r.car.vx = s.n.x * 18 + s.t.x * 20
  r.car.vz = s.n.z * 18 + s.t.z * 20
  race.step(idle)
  check('saigon wall: car stays inside the wall', Math.abs(r.lateral) <= wall + 0.01, `lateral=${r.lateral.toFixed(2)} wall=${wall}`)
  const dist0 = r.dist
  for (let i = 0; i < 60 * 3; i += 1) race.step(race.autoDrive(r))
  check('saigon wall: car escapes instead of wedging', speedOf(r.car) > 10 && r.dist > dist0 + 20, `speed=${speedOf(r.car).toFixed(1)} dist+${(r.dist - dist0).toFixed(0)}m`)
  // Item boxes exist and sit on the road.
  const items = new Items(race.track, () => 0.5, {})
  check('saigon items: boxes are placed round the lap', items.boxes.length >= 12, `${items.boxes.length} boxes`)
}

// --- Car-car: exactly overlapping cars separate instead of staying fused. ---
{
  const specs: RacerSpec[] = [
    { name: 'You', color: '#f0f', stats: { ...CARS.mochi }, player: true },
    { name: 'Bot', color: '#fff', stats: { top: 44, accel: 15, grip: 1, nitroFill: 1 } },
  ]
  const race = new Race(new Track(TRACKS.sakura()), specs, 3, 7, {}, false)
  for (let i = 0; i < 60 * 4 && race.phase === 'countdown'; i += 1) race.step(idle)
  const [a, b] = race.racers
  b.car.x = a.car.x
  b.car.z = a.car.z
  race.step(idle)
  const d = Math.hypot(b.car.x - a.car.x, b.car.z - a.car.z)
  check('car-car: exact overlap separates', d > 0.5, `d=${d.toFixed(2)}`)
}

// --- Replay: the reset flag round-trips and old recordings (flags < 16) stay valid. ---
{
  const input = { steer: 0.25, drift: true, nitro: false, brake: false, item: false, reset: true }
  const back = inputOf(25, flagsOf(input))
  check('replay: reset flag round-trips', back.reset === true && back.drift === true)
  check('replay: old flag values still valid', validRuns([0, 15, 60]) === 60 && validRuns([0, 31, 60]) === 60 && validRuns([0, 32, 60]) === null)
}

// --- Terrain: Sakura climbs to a bridge and a tunnel, the start stays flat, Neon stays flat. ---
{
  const sakura = new Track(TRACKS.sakura())
  const heights = sakura.samples.map((s) => s.p.y)
  const maxH = Math.max(...heights)
  const maxGrade = Math.max(...sakura.samples.map((s) => Math.abs(s.grade)))
  const startFlat = [...sakura.samples.slice(0, 12), ...sakura.samples.slice(-10)].every((s) => Math.abs(s.p.y) < 0.05 && Math.abs(s.grade) < 0.01)
  check('terrain: start straight is flat', startFlat)
  // Flattened 2026-12-22 (cockpit shake): lower hills, longer ramps, grades under ~7.5%.
  check('terrain: hills rise but grades stay gentle', maxH > 7.5 && maxH < 9 && maxGrade < 0.075, `maxH=${maxH.toFixed(1)}m maxGrade=${(maxGrade * 100).toFixed(1)}%`)
  const bridgeIdx = sakura.samples.map((s, i) => i).filter((i) => sakura.onBridge(i))
  const tunnelIdx = sakura.samples.map((s, i) => i).filter((i) => sakura.inTunnel(i))
  check('terrain: bridge deck is high over the lake', bridgeIdx.length > 20 && bridgeIdx.every((i) => sakura.at(i).p.y > 6), `${bridgeIdx.length} samples`)
  check(
    'terrain: tunnel runs level through the hill',
    tunnelIdx.length > 20 && tunnelIdx.every((i) => Math.abs(sakura.at(i).grade) < 0.02 && sakura.at(i).p.y > 5.2),
    `${tunnelIdx.length} samples`
  )
  const neon = new Track(TRACKS.neon())
  check('terrain: neon is untouched and flat', neon.samples.every((s) => s.p.y === 0 && s.grade === 0) && !neon.def.bridge && !neon.def.tunnel)
  // Sài Gòn: a flat city with one canal bridge on the west straight, start flat.
  const saigon = new Track(TRACKS.saigon())
  const sgHeights = saigon.samples.map((s) => s.p.y)
  const sgGrade = Math.max(...saigon.samples.map((s) => Math.abs(s.grade)))
  const sgStartFlat = [...saigon.samples.slice(0, 12), ...saigon.samples.slice(-10)].every((s) => Math.abs(s.p.y) < 0.05 && Math.abs(s.grade) < 0.01)
  check('terrain: saigon start straight is flat', sgStartFlat)
  check('terrain: saigon bridge deck is level and grades stay gentle', Math.max(...sgHeights) > 3.7 && Math.max(...sgHeights) < 4.2 && sgGrade < 0.065, `maxH=${Math.max(...sgHeights).toFixed(1)}m maxGrade=${(sgGrade * 100).toFixed(1)}%`)
  const sgBridge = saigon.samples.map((s, i) => i).filter((i) => saigon.onBridge(i))
  check('terrain: saigon bridge runs level over the canal', sgBridge.length > 12 && sgBridge.every((i) => Math.abs(saigon.at(i).grade) < 0.02 && saigon.at(i).p.y > 3.7), `${sgBridge.length} samples`)
  check('terrain: saigon lap length matches the other tracks', Math.abs(saigon.length - sakura.length) < 90 && Math.abs(saigon.length - neon.length) < 90, `saigon=${saigon.length.toFixed(0)}m sakura=${sakura.length.toFixed(0)}m neon=${neon.length.toFixed(0)}m`)
  const sgCurve = Math.max(...saigon.samples.map((s) => Math.abs(s.curve)))
  check('terrain: saigon tightest corner is no tighter than neon', sgCurve <= 0.032, `maxCurve=${sgCurve.toFixed(3)}`)
  // Height and grade are continuous along the centreline: no step at sample boundaries,
  // which is what rattled the cockpit (the old linear height kinked every 3 m and the
  // per-sample grade pitched the dash in one step). Walked at 45 m/s in fixed steps.
  for (const [name, track] of [['sakura', sakura], ['saigon', saigon]] as const) {
    let prevY: number | null = null
    let prevPitch: number | null = null
    let worstAy = 0
    let worstPitchStep = 0
    let prevVy = 0
    const steps = Math.floor(track.length / (45 / 60))
    for (let i = 0; i < steps; i += 1) {
      const fi = (i * (45 / 60) / track.length) * track.count
      const idx = Math.floor(fi) % track.count
      const frac = fi - Math.floor(fi)
      const a = track.at(idx)
      const b = track.at(idx, 1)
      const x = a.p.x + (b.p.x - a.p.x) * frac
      const z = a.p.z + (b.p.z - a.p.z) * frac
      const hint = track.project(x, z, idx).index
      const y = track.heightAt(x, z, hint)
      const pitch = Math.atan(track.gradeAt(x, z, hint))
      if (prevY !== null) {
        const vy = (y - prevY) * 60
        worstAy = Math.max(worstAy, Math.abs(vy - prevVy) * 60)
        prevVy = vy
      }
      if (prevPitch !== null) worstPitchStep = Math.max(worstPitchStep, Math.abs(pitch - prevPitch))
      prevY = y
      prevPitch = pitch
    }
    // (The old per-sample grade stepped up to 0.008 rad in one step.)
    check(`terrain: ${name} height/grade continuous at speed`, worstAy < 8 && worstPitchStep < 0.0025, `worstAy=${worstAy.toFixed(1)}m/s2 worstPitchStep=${(worstPitchStep * 57.3).toFixed(3)}deg`)
  }
  // Height interpolation: halfway to the next sample is halfway up.
  const i = Math.floor(sakura.count * 0.09)
  const s = sakura.at(i)
  const mid = sakura.heightAt(s.p.x + s.t.x * 1.5, s.p.z + s.t.z * 1.5, i)
  check('terrain: height interpolates between samples', Math.abs(mid - (s.p.y + sakura.at(i, 1).p.y) / 2) < 0.05, `mid=${mid.toFixed(2)}`)
  // Slope physics: the same car, same inputs — uphill ends slower than flat, downhill faster.
  const run = (grade: number): number => {
    const c = newCar(0, 0, 0)
    c.vz = 30
    for (let k = 0; k < 60 * 4; k += 1) stepCar(c, idle, 1 / 60, { ...CARS.mochi }, 1, 0, grade)
    return speedOf(c)
  }
  check('terrain: climbs cost speed, descents give it back', run(0.08) < run(0) - 0.5 && run(-0.08) > run(0), `up=${run(0.08).toFixed(1)} flat=${run(0).toFixed(1)} down=${run(-0.08).toFixed(1)}`)
}

// --- Drift feel: a clean held drift charges and fills nitro faster than a sloppy shallow one,
// boosts chain inside the window, and letting go straightens the car without a snap. ---
{
  const stats = { ...CARS.mochi }
  const driftRun = (steer: number, seconds: number) => {
    const c = newCar(0, 0, 0)
    c.vz = 38
    c.nitro = 0
    let quality = 0
    let steps = 0
    for (let k = 0; k < 60 * seconds; k += 1) {
      stepCar(c, { steer, drift: true, nitro: false, brake: false }, 1 / 60, stats)
      if (c.drifting) { quality += c.driftQuality; steps += 1 }
    }
    return { c, quality: steps ? quality / steps : 0 }
  }
  const clean = driftRun(-0.85, 2.2)
  const sloppy = driftRun(-0.32, 2.2)
  check('drift: clean angle charges faster than shallow', clean.c.charge > sloppy.c.charge + 0.3, `clean=${clean.c.charge.toFixed(2)} sloppy=${sloppy.c.charge.toFixed(2)} q=${clean.quality.toFixed(2)}/${sloppy.quality.toFixed(2)}`)
  check('drift: clean angle fills more nitro', clean.c.nitro > sloppy.c.nitro + 0.05, `clean=${clean.c.nitro.toFixed(2)} sloppy=${sloppy.c.nitro.toFixed(2)}`)
  check('drift: held drift reaches a tier', clean.c.tier >= 2, `tier=${clean.c.tier}`)

  // Exit: release after a tier-2 drift; boost pays, slip angle decays smoothly, no sign flip.
  const c = clean.c
  const slipBefore = Math.abs(c.slipAngle)
  stepCar(c, idle, 1 / 60, stats)
  const paid = c.boostTime > 0 && c.chain === 1
  let maxSlipJump = 0
  let prevSlip = c.slipAngle
  for (let k = 0; k < 60; k += 1) {
    stepCar(c, idle, 1 / 60, stats)
    maxSlipJump = Math.max(maxSlipJump, Math.abs(c.slipAngle - prevSlip))
    prevSlip = c.slipAngle
  }
  check('drift exit: boost pays and car straightens smoothly', paid && Math.abs(c.slipAngle) < slipBefore * 0.4 && maxSlipJump < 0.08, `slip ${slipBefore.toFixed(2)}->${Math.abs(c.slipAngle).toFixed(2)} jump=${maxSlipJump.toFixed(3)}`)

  // Chain: drift again while the boost burns, release for link 2 with more power; let the
  // window lapse and the chain resets.
  c.vz = Math.max(c.vz, 30)
  const power1 = c.boostPower
  for (let k = 0; k < 60 * 2 && c.tier < 1; k += 1) stepCar(c, { steer: -0.85, drift: true, nitro: false, brake: false }, 1 / 60, stats)
  stepCar(c, idle, 1 / 60, stats)
  // The second drift only reached tier 1 (base power 0.15): the chain bonus lifts it above base.
  check('boost chain: second paid drift links and pays above base', c.chain === 2 && c.boostPower > 0.15, `chain=${c.chain} power=${power1.toFixed(3)}->${c.boostPower.toFixed(3)}`)
  for (let k = 0; k < 60 * 5; k += 1) stepCar(c, idle, 1 / 60, stats)
  check('boost chain: window lapse resets the chain', c.chain === 0, `chain=${c.chain}`)

  // Determinism: identical inputs, identical outcome, bit for bit.
  const runOnce = (): string => {
    const d = newCar(0, 0, 0)
    d.vz = 35
    for (let k = 0; k < 60 * 6; k += 1) {
      const phase = Math.floor(k / 90) % 3
      stepCar(d, { steer: phase === 0 ? -0.8 : phase === 1 ? 0.4 : 0, drift: phase === 0, nitro: phase === 2, brake: false }, 1 / 60, stats)
    }
    return [d.x, d.z, d.heading, d.vx, d.vz, d.nitro, d.chain].map((n) => n.toPrecision(15)).join(',')
  }
  check('determinism: same inputs, same result', runOnce() === runOnce())
}

// --- Drift score: slip x speed x time, boost-chain + chain-distance
// multiplier, grace banking, hard-wall loss, and the same numbers out of
// the real car model twice. ---
{
  check('drift score: multiplier ladder', driftMultiplier(0) === 1 && driftMultiplier(1) === 1.5 && driftMultiplier(2) === 2 && driftMultiplier(3) === 2.5 && driftMultiplier(9) === 2.5)
  // Distance bonus: +0.5 per full 60 m in the chain, stacked on the boost
  // chain, x5 in total however long the chain runs.
  check(
    'drift score: distance bonus ladder and x5 cap',
    driftDistanceBonus(0) === 0 && driftDistanceBonus(59.9) === 0 && driftDistanceBonus(60) === 0.5 && driftDistanceBonus(119.9) === 0.5 && driftDistanceBonus(120) === 1 &&
      driftMultiplier(0, 60) === 1.5 && driftMultiplier(0, 120) === 2 && driftMultiplier(3, 300) === 5 && driftMultiplier(3, 360) === 5 && driftMultiplier(0, 10000) === 5
  )
  const slide = (score: DriftScore, seconds: number, chain = 0) => {
    for (let k = 0; k < 60 * seconds; k += 1) score.step(1 / 60, { drifting: true, slipAngle: 0.5, speed: 36, chain })
  }
  const idleScore = (score: DriftScore, seconds: number) => {
    for (let k = 0; k < 60 * seconds; k += 1) score.step(1 / 60, { drifting: false, slipAngle: 0, speed: 36, chain: 0 })
  }
  // 0.5 rad x 36 m/s x 12 = 216 points a second at x1, double at chain 2.
  // One second is 36 m, under the 60 m distance step, so a short chain
  // scores exactly what it scored before the distance bonus existed.
  const a = new DriftScore()
  slide(a, 1)
  check('drift score: accrues slip x speed x time', Math.abs(a.pending - 216) < 0.01 && a.total === 0 && a.multiplier === 1, `pending=${a.pending.toFixed(1)} dist=${a.chainDistance.toFixed(0)}m`)
  const b = new DriftScore()
  slide(b, 1, 2)
  check('drift score: boost chain multiplies', Math.abs(b.pending - 432) < 0.01, `pending=${b.pending.toFixed(1)}`)
  // Too shallow or too slow earns nothing.
  const shallow = new DriftScore()
  for (let k = 0; k < 120; k += 1) shallow.step(1 / 60, { drifting: true, slipAngle: 0.05, speed: 36, chain: 0 })
  for (let k = 0; k < 120; k += 1) shallow.step(1 / 60, { drifting: true, slipAngle: 0.5, speed: 6, chain: 0 })
  check('drift score: shallow/slow slides earn nothing', shallow.pending === 0)
  // Grace: a pause inside the window keeps the chain alive and growing.
  // The two slides total 72 m, so the last 12 m pay at x1.5 instead of x1:
  // 432 points at the old rate + 37.8 of distance bonus.
  idleScore(a, 1)
  slide(a, 1)
  check('drift score: chain survives the grace window', a.total === 0 && Math.abs(a.pending - 469.8) < 0.01 && a.multiplier === 1.5, `pending=${a.pending.toFixed(1)} dist=${a.chainDistance.toFixed(0)}m`)
  // ...and letting it run out banks the whole chain with a popup event and
  // resets the distance bonus with it.
  idleScore(a, DRIFT_GRACE + 0.1)
  check('drift score: grace expiry banks the chain', a.total === 470 && a.pending === 0 && a.bestChain === 470 && a.event?.kind === 'banked' && a.event.points === 470 && a.chainDistance === 0 && a.multiplier === 1, `total=${a.total}`)
  // Losing: the pending chain goes, the banked total stays. The fresh chain
  // starts back at the old rate (216 for a 36 m slide), bonus reset.
  slide(a, 1)
  check('drift score: banked bonus does not carry into the next chain', Math.abs(a.pending - 216) < 0.01, `pending=${a.pending.toFixed(1)}`)
  a.lose()
  check('drift score: lose drops pending, keeps total', a.pending === 0 && a.total === 470 && a.event?.kind === 'lost' && a.event.points === 216)
  // A small chain banks silently (no popup), the finish line banks at once.
  const small = new DriftScore()
  slide(small, 0.2)
  small.bank()
  check('drift score: small chain banks without a popup', small.total === 43 && small.event === null, `total=${small.total}`)

  // Distance bonus while holding one chain: the multiplier steps up every
  // 60 m (36 m/s here, so every 1.67 s) and stops at x5.
  const held = new DriftScore()
  slide(held, 2)
  check('drift score: 72 m in one chain pays x1.5', held.multiplier === 1.5 && Math.abs(held.pending - 469.8) < 0.01, `pending=${held.pending.toFixed(1)} dist=${held.chainDistance.toFixed(0)}m`)
  slide(held, 2)
  check('drift score: 144 m in one chain pays x2', held.multiplier === 2, `pending=${held.pending.toFixed(1)} dist=${held.chainDistance.toFixed(0)}m`)
  slide(held, 7)
  check('drift score: 396 m in one chain pays x4', held.multiplier === 4, `dist=${held.chainDistance.toFixed(0)}m`)
  slide(held, 20, 3)
  check('drift score: multiplier caps at x5 with boost chain stacked', held.multiplier === 5, `dist=${held.chainDistance.toFixed(0)}m`)
  // Losing that chain loses the bonus too: the next slide is back at x1.
  held.lose()
  slide(held, 1)
  check('drift score: lost chain loses its distance bonus', held.multiplier === 1 && Math.abs(held.pending - 216) < 0.01, `pending=${held.pending.toFixed(1)}`)

  // Hard-hit threshold through step(): a scrape at or under the threshold
  // keeps the chain (bonus included), over it the unbanked chain is gone
  // and the banked total stays.
  const hit = new DriftScore()
  slide(hit, 1)
  hit.bank()
  slide(hit, 2)
  const pendingBeforeHit = hit.pending
  hit.step(1 / 60, { drifting: false, slipAngle: 0, speed: 36, chain: 0, wallHit: DRIFT_HARD_HIT })
  hit.step(1 / 60, { drifting: false, slipAngle: 0, speed: 36, chain: 0, wallHit: 0.1 })
  check('drift score: light scrape keeps the chain', hit.pending === pendingBeforeHit && hit.chainDistance > 60 && hit.multiplier === 1.5, `pending=${hit.pending.toFixed(1)}`)
  hit.step(1 / 60, { drifting: true, slipAngle: 0.5, speed: 36, chain: 0, wallHit: DRIFT_HARD_HIT + 0.01 })
  check(
    'drift score: hard hit loses the unbanked chain',
    hit.pending === 0 && hit.chainDistance === 0 && hit.total === 216 && hit.event?.kind === 'lost' && hit.event.points === 470,
    `total=${hit.total} event=${hit.event?.kind} ${hit.event?.points}`
  )

  // Against the real car model, stepped the way the game steps it: a clean
  // held drift builds a chain, releasing and waiting banks it, and running
  // the identical inputs again scores identically.
  const scoredRun = (): DriftScore => {
    const c = newCar(0, 0, 0)
    c.vz = 38
    const score = new DriftScore()
    for (let k = 0; k < 60 * 2.2; k += 1) {
      stepCar(c, { steer: -0.85, drift: true, nitro: false, brake: false }, 1 / 60, { ...CARS.mochi })
      score.step(1 / 60, { drifting: c.drifting, slipAngle: c.slipAngle, speed: speedOf(c), chain: c.chain })
    }
    for (let k = 0; k < 60 * (DRIFT_GRACE + 1); k += 1) {
      stepCar(c, idle, 1 / 60, { ...CARS.mochi })
      score.step(1 / 60, { drifting: c.drifting, slipAngle: c.slipAngle, speed: speedOf(c), chain: c.chain })
    }
    return score
  }
  const run1 = scoredRun()
  const run2 = scoredRun()
  check('drift score: a real held drift banks a chain', run1.total > 250 && run1.pending === 0 && run1.event?.kind === 'banked', `total=${run1.total} bestChain=${run1.bestChain}`)
  check('drift score: deterministic', run1.total === run2.total && run1.bestChain === run2.bestChain && run1.chainDistance === run2.chainDistance && run1.multiplier === run2.multiplier)

  // Integration: a hard wall hit in the race loses the chain (the game wires
  // onWallHit to lose() above DRIFT_HARD_HIT; into-wall 18 m/s here).
  const score = new DriftScore()
  slide(score, 1)
  const specs: RacerSpec[] = [{ name: 'You', color: '#f0f', stats: { ...CARS.mochi }, player: true }]
  const race = new Race(new Track(TRACKS.sakura()), specs, 3, 20260101, {
    onWallHit: (r, hard) => {
      if (r.isPlayer && hard > DRIFT_HARD_HIT) score.lose()
    },
  }, false)
  for (let i = 0; i < 60 * 4 && race.phase === 'countdown'; i += 1) race.step(idle)
  const r = race.player
  const s = race.track.at(120)
  const wall = race.track.width / 2 + 5
  r.index = 120
  r.car.x = s.p.x + s.n.x * (wall - 0.2)
  r.car.z = s.p.z + s.n.z * (wall - 0.2)
  r.car.heading = Math.atan2(s.n.x, s.n.z)
  r.car.vx = s.n.x * 18 + s.t.x * 20
  r.car.vz = s.n.z * 18 + s.t.z * 20
  race.step(idle)
  check('drift score: hard wall hit loses the chain', score.pending === 0 && score.chainDistance === 0 && score.event?.kind === 'lost', `pending=${score.pending}`)
}

// --- Rival pace: the autopilot (near-optimal, no launch boost) should be in the fight, not last. ---
for (const trackId of ['sakura', 'neon', 'saigon']) {
  for (const items of [false, true]) {
    const specs: RacerSpec[] = []
    for (let i = 0; i < 5; i += 1) {
      specs.push({ name: `Bot${i}`, color: '#fff', stats: { top: 44 + i * 0.55, accel: 15 + i * 0.45, grip: 1, nitroFill: 1 } })
    }
    specs.splice(3, 0, { name: 'Player', color: '#f0f', stats: { ...CARS.mochi }, player: true })
    const race = new Race(new Track(TRACKS[trackId]()), specs, 3, 20260101, {}, items)
    let steps = 0
    while (race.phase !== 'finished' && steps < 60 * 300) {
      race.step(race.autoDrive(race.player))
      steps += 1
      if (race.player.finished && race.time - race.player.finishTime > 15) break
    }
    const p = race.player
    check(
      `pace: ${trackId} ${items ? 'items' : 'speed'} autopilot finishes top 3`,
      p.finished && p.place <= 3,
      `place=${p.place} time=${p.finishTime.toFixed(1)}s`
    )
  }
}

// --- Special vehicles: same power envelope, capsule collision, grid room, and
// every one can actually lap the tightest track under autopilot. ---
{
  const specials = CAR_DEFS.filter((c) => c.shopId)
  check('specials: sixteen purchasable vehicles', specials.length === 16, specials.map((c) => c.id).join(','))
  const keys = ['top', 'accel', 'grip', 'nitroFill', 'brake', 'nitroPower', 'driftRetention'] as const
  for (const def of specials) {
    const dominates = CAR_DEFS.filter((c) => !c.shopId).every((old) => keys.every((k) => def.stats[k] >= old.stats[k]))
    const inEnvelope = keys.every((k) => {
      const values = CAR_DEFS.filter((c) => !c.shopId).map((c) => c.stats[k])
      return def.stats[k] >= Math.min(...values) * 0.72 && def.stats[k] <= Math.max(...values) * 1.03
    })
    check(`specials: ${def.id} is balanced, not pay-to-win`, !dominates && inEnvelope)
  }
  // Capsule: a car beside the trailer (far from the cab centre) still collides.
  const specs: RacerSpec[] = [
    { name: 'Semi', color: '#fff', stats: { ...CARS.daichi }, player: true },
    { name: 'Filler', color: '#fff', stats: { ...CARS.hayate } },
    { name: 'Car', color: '#fff', stats: { ...CARS.hayate } },
  ]
  const race = new Race(new Track(TRACKS.sakura()), specs, 3, 11, {}, false)
  for (let i = 0; i < 60 * 4 && race.phase === 'countdown'; i += 1) race.step(idle)
  const [semi, , car] = race.racers
  const gridGap = Math.hypot(semi.car.x - car.car.x, semi.car.z - car.car.z)
  check('specials: grid leaves room for the semi', gridGap > 8, `gap=${gridGap.toFixed(1)}m`)
  car.car.x = semi.car.x + Math.cos(semi.car.heading) * 1.2 - Math.sin(semi.car.heading) * 3.8
  car.car.z = semi.car.z - Math.sin(semi.car.heading) * 1.2 - Math.cos(semi.car.heading) * 3.8
  car.car.heading = semi.car.heading
  car.car.vx = 0
  car.car.vz = 0
  semi.car.vx = 0
  semi.car.vz = 0
  race.step(idle)
  const sideGap = Math.hypot(car.car.x - semi.car.x, car.car.z - semi.car.z)
  check('specials: trailer capsule pushes a car beside it', sideGap > 3.8, `gap=${sideGap.toFixed(2)}m`)
  for (const def of specials) {
    const trial = new Race(new Track(TRACKS.saigon()), [{ name: def.id, color: '#fff', stats: { ...CARS[def.id] }, player: true }], 1, 42, {}, false)
    let steps = 0
    while (!trial.player.finished && steps < 60 * 240) {
      trial.step(trial.autoDrive(trial.player))
      steps += 1
    }
    check(`specials: ${def.id} laps Saigon`, trial.player.finished && trial.player.finishTime < 150, `time=${trial.player.finishTime.toFixed(1)}s`)
  }
}


// --- Audit regressions: capsule collision, barrier, countdown, items, remote
// finish, replay segments and balance. ---
{
  const twoCars = (aId: string, bId: string): Race => {
    const specs: RacerSpec[] = [
      { name: 'A', color: '#f0f', stats: { ...CARS[aId] }, body: aId, player: true },
      { name: 'B', color: '#fff', stats: { ...CARS[bId] }, body: bId },
    ]
    const race = new Race(new Track(TRACKS.sakura()), specs, 3, 7, {}, false)
    for (let i = 0; i < 60 * 4 && race.phase === 'countdown'; i += 1) race.step(idle)
    return race
  }
  // Rear-end at 30 m/s closing, dead collinear: the fast car must knock the
  // slow one forward, not overlap it and get shoved sideways through it.
  {
    const race = twoCars('hayate', 'hayate')
    const [a, b] = race.racers
    const s = race.track.at(100)
    const heading = Math.atan2(s.t.x, s.t.z)
    a.index = 100
    b.index = 100
    a.car.x = s.p.x
    a.car.z = s.p.z
    b.car.x = s.p.x + s.t.x * 7
    b.car.z = s.p.z + s.t.z * 7
    a.car.heading = heading
    b.car.heading = heading
    a.car.vx = s.t.x * 42
    a.car.vz = s.t.z * 42
    b.car.vx = s.t.x * 12
    b.car.vz = s.t.z * 12
    let passedThrough = false
    for (let i = 0; i < 90; i += 1) {
      race.step(idle)
      const along = (a.car.x - b.car.x) * s.t.x + (a.car.z - b.car.z) * s.t.z
      if (along > 1) passedThrough = true
    }
    const bSpeed = b.car.vx * s.t.x + b.car.vz * s.t.z
    check('collision: 30 m/s rear-end knocks forward, no pass-through', !passedThrough && bSpeed > 16, `bSpeed=${bSpeed.toFixed(1)}`)
  }
  // Mass: a superbike rear-ending a semi loses far more speed than the semi gains.
  {
    const race = twoCars('kazemoto', 'daichi')
    const [a, b] = race.racers
    const s = race.track.at(100)
    const heading = Math.atan2(s.t.x, s.t.z)
    a.index = 100
    b.index = 100
    a.car.x = s.p.x
    a.car.z = s.p.z
    b.car.x = s.p.x + s.t.x * 9
    b.car.z = s.p.z + s.t.z * 9
    a.car.heading = heading
    b.car.heading = heading
    a.car.vx = s.t.x * 40
    a.car.vz = s.t.z * 40
    b.car.vx = s.t.x * 10
    b.car.vz = s.t.z * 10
    for (let i = 0; i < 45; i += 1) race.step(idle)
    const aSpeed = a.car.vx * s.t.x + a.car.vz * s.t.z
    const bSpeed = b.car.vx * s.t.x + b.car.vz * s.t.z
    check('collision: mass matters (moto vs semi)', aSpeed < 20 && bSpeed < 25, `moto=${aSpeed.toFixed(1)} semi=${bSpeed.toFixed(1)}`)
  }
  // Barrier: a semi turned across the road keeps its trailer tail inside the
  // barrier face, not a metre and a half through it.
  {
    const race = twoCars('daichi', 'hayate')
    const semi = race.racers[0]
    const s = race.track.at(100)
    semi.index = 100
    semi.car.x = s.p.x + s.n.x * 8
    semi.car.z = s.p.z + s.n.z * 8
    semi.car.heading = Math.atan2(s.n.x, s.n.z)
    semi.car.trailerAngle = 0.5
    semi.car.vx = s.n.x * 14
    semi.car.vz = s.n.z * 14
    race.step(idle)
    let worst = 0
    for (const seg of capsuleSegments(semi.car, semi.stats)) {
      for (const [px, pz] of [[seg[0], seg[1]], [seg[2], seg[3]]]) {
        const p = race.track.project(px, pz, 100)
        worst = Math.max(worst, Math.abs(p.lateral))
      }
    }
    const face = race.track.width / 2 + 4.94
    check('barrier: semi capsule ends stay inside the face', worst <= face - 1.0, `worst=${worst.toFixed(2)} face=${face.toFixed(2)}`)
  }
  // Countdown: steering does not turn the car, holding drift does not launch,
  // a timed press does.
  {
    const mk = (): Race => new Race(new Track(TRACKS.sakura()), [{ name: 'You', color: '#f0f', stats: { ...CARS.hayate }, player: true }], 1, 3, {}, false)
    const held = mk()
    const heading0 = held.player.car.heading
    for (let i = 0; i < 60 * 4 && held.phase === 'countdown'; i += 1) held.step({ steer: 1, drift: true, nitro: false, brake: false })
    check('countdown: no steering on the grid', Math.abs(held.player.car.heading - heading0) < 0.01)
    check('countdown: holding drift does not launch', held.player.car.boostTime <= 0)
    const timed = mk()
    for (let i = 0; i < 60 * 4 && timed.phase === 'countdown'; i += 1) {
      timed.step({ steer: 0, drift: timed.time > -0.3, nitro: false, brake: false })
    }
    check('countdown: a timed press launches', timed.player.car.boostTime > 0.5, `boost=${timed.player.car.boostTime.toFixed(2)}`)
  }
  // Reset cooldown, deliberate brake is not stuck, wrong-way by velocity.
  {
    const race = trialRace()
    const r = race.player
    const s = race.track.at(80)
    r.index = 80
    r.car.x = s.p.x + s.n.x * 11
    r.car.z = s.p.z + s.n.z * 11
    r.car.vx = 0
    r.car.vz = 0
    race.step({ ...idle, reset: true })
    const afterFirst = { x: r.car.x, z: r.car.z }
    r.car.x = s.p.x + s.n.x * 11
    r.car.z = s.p.z + s.n.z * 11
    race.step({ ...idle, reset: false })
    race.step({ ...idle, reset: true })
    check('reset: cooldown blocks an immediate second reset', Math.hypot(r.car.x - afterFirst.x, r.car.z - afterFirst.z) > 5)
    // Held brake at a standstill for 2 s: no stuck respawn.
    r.resetCooldown = 0
    r.car.x = s.p.x + s.n.x * 6
    r.car.z = s.p.z + s.n.z * 6
    r.car.vx = 0
    r.car.vz = 0
    for (let i = 0; i < 120; i += 1) race.step({ ...idle, brake: true })
    check('stuck: holding the brake is not stuck', Math.abs(r.lateral) > 3, `lateral=${r.lateral.toFixed(1)}`)
    // Nose along the road, travelling backwards: wrong way. Nose backwards,
    // travelling forwards (a slide): not wrong way.
    r.car.heading = Math.atan2(s.t.x, s.t.z)
    r.car.vx = -s.t.x * 20
    r.car.vz = -s.t.z * 20
    race.step(idle)
    const backwards = r.wrongWay
    r.car.heading = Math.atan2(-s.t.x, -s.t.z)
    r.car.vx = s.t.x * 20
    r.car.vz = s.t.z * 20
    race.step(idle)
    check('wrong-way: judged by velocity, not nose', backwards && !r.wrongWay)
  }
  // Items against the capsule: spawn clear of a semi, slick catches a trailer
  // flank once, rocket target respects lateral, shield/gas are not wasted.
  {
    const track = new Track(TRACKS.sakura())
    const items = new Items(track, () => 0.5, {})
    const race = twoCars('daichi', 'hayate')
    const [semi, car] = race.racers
    semi.item = 'bomb'
    items.use(semi, race.racers)
    const bomb = items.hazards[0]
    check('items: bomb drops clear of the semi capsule', capsuleDistance(semi.car, semi.stats, bomb.x, bomb.z) > 0.8)
    semi.item = 'shield'
    semi.car.shield = 5
    check('items: shield is kept while one is up', !items.use(semi, race.racers) && semi.item === 'shield')
    semi.car.shield = 0
    semi.item = 'gas'
    semi.car.boostTime = 2
    check('items: gas is kept while boosting hard', !items.use(semi, race.racers) && semi.item === 'gas')
    // Slick under the trailer flank, far from the cab centre.
    const segs = capsuleSegments(semi.car, semi.stats)
    const tail = segs[segs.length - 1]
    items.hazards.length = 0
    items.spawnHazard('slick', tail[0], tail[1], car.id)
    items.step(1 / 60, race.racers)
    const caught = semi.car.slick > 0
    semi.car.slick = 0
    items.step(1 / 60, race.racers)
    check('items: slick catches the trailer flank, once per car', caught && semi.car.slick === 0)
    // Rocket target: a car far across the road is skipped for one on the line.
    car.dist = semi.dist + 30
    car.lateral = semi.lateral + 9
    const third = { ...car, id: 99, dist: semi.dist + 45, lateral: semi.lateral } as Racer
    semi.item = 'rocket'
    items.use(semi, [semi, car, third])
    check('items: rocket target respects lateral', items.missiles[0]?.target === 99, `target=${items.missiles[0]?.target}`)
    // Counterplay: a rocket dodged past its target loses the lock for good,
    // and a hazard in the lane ahead is reported for the warning chip.
    items.missiles.length = 0
    car.car.x = semi.car.x + Math.sin(semi.car.heading) * 20
    car.car.z = semi.car.z + Math.cos(semi.car.heading) * 20
    car.car.heading = semi.car.heading
    items.spawnMissile(car.car.x + Math.sin(car.car.heading) * 6, car.car.z + Math.cos(car.car.heading) * 6, car.car.heading, semi.id, car.id)
    items.step(1 / 60, race.racers)
    check('items: dodged rocket loses its lock', items.missiles[0]?.target === -1, `target=${items.missiles[0]?.target}`)
    items.hazards.length = 0
    items.spawnHazard('bomb', car.car.x + Math.sin(car.car.heading) * 25, car.car.z + Math.cos(car.car.heading) * 25, semi.id)
    const ahead = items.hazardAhead(car)
    check('items: hazard ahead in lane is reported', ahead !== null && ahead > 15 && ahead < 35, `ahead=${ahead?.toFixed(1)}`)
    items.hazards.length = 0
    items.spawnHazard('bomb', car.car.x - Math.sin(car.car.heading) * 25, car.car.z - Math.cos(car.car.heading) * 25, semi.id)
    check('items: hazard behind is not reported', items.hazardAhead(car) === null)
  }
  // Remote finish reconcile: a real snapshot can unset a fallback finish, and
  // the fallback AI never sets the official flag.
  {
    const specs: RacerSpec[] = [
      { name: 'You', color: '#f0f', stats: { ...CARS.hayate }, player: true },
      { name: 'Remote', color: '#fff', stats: { ...CARS.hayate }, control: 'remote', seat: 's1' },
    ]
    const race = new Race(new Track(TRACKS.sakura()), specs, 1, 5, {}, false, { online: true, host: true })
    for (let i = 0; i < 60 * 4 && race.phase === 'countdown'; i += 1) race.step(idle)
    const remote = race.racers[1]
    remote.finished = true
    remote.finishTime = 99
    const snap = race.snapshotOf(remote)
    snap.finished = false
    snap.finishTime = null
    race.applySnapshot(remote, snap)
    race.step(idle)
    check('remote: a real snapshot unsets a fallback finish', !remote.finished && remote.finishTime === 0)
    // Fallback crossing the line does not finish the race for them.
    const race2 = new Race(new Track(TRACKS.sakura()), specs, 1, 5, {}, false, { online: true, host: true })
    for (let i = 0; i < 60 * 8 && race2.time < 3; i += 1) race2.step(idle)
    const fb = race2.racers[1]
    const s = race2.track.at(race2.track.count - 2)
    fb.index = race2.track.count - 2
    fb.crossings = 1
    fb.car.x = s.p.x
    fb.car.z = s.p.z
    fb.car.heading = Math.atan2(s.t.x, s.t.z)
    fb.car.vx = s.t.x * 40
    fb.car.vz = s.t.z * 40
    for (let i = 0; i < 30; i += 1) race2.step(idle)
    check('remote: fallback AI does not set official finished', fb.fallback && !fb.finished, `fallback=${fb.fallback} crossings=${fb.crossings}`)
  }
  // Replay: a gamepad's noisy stick over three minutes stays recordable.
  {
    const recorder = new RunRecorder()
    for (let i = 0; i < 60 * 180; i += 1) {
      const steer = Math.sin(i / 37) * 0.8 + Math.sin(i / 3.1) * 0.06
      recorder.push(quantise({ steer, drift: i % 500 < 200, nitro: false, brake: false }))
    }
    const runs = recorder.result()
    check('replay: gamepad run fits the segment cap', runs.length / 3 <= MAX_SEGMENTS && validRuns(runs) === 60 * 180, `segments=${runs.length / 3}`)
  }
  // Balance: no car dominates another on every driving stat (brake/nitro/drift included since physics v2), paid averages free,
  // and the autopilot spread stays bounded on every track.
  {
    const keys = ['top', 'accel', 'grip', 'nitroFill', 'brake', 'nitroPower', 'driftRetention'] as const
    let dominance = 0
    for (const a of CAR_DEFS) {
      for (const b of CAR_DEFS) {
        if (a.id !== b.id && keys.every((k) => a.stats[k] >= b.stats[k]) && keys.some((k) => a.stats[k] > b.stats[k])) dominance += 1
      }
    }
    check('balance: no absolute dominance pairs', dominance === 0, `pairs=${dominance}`)
    for (const trackId of ['sakura', 'neon', 'saigon']) {
      const times = new Map<string, number>()
      for (const def of CAR_DEFS) {
        const trial = new Race(new Track(TRACKS[trackId]()), [{ name: def.id, color: '#fff', stats: { ...CARS[def.id] }, body: def.id, player: true }], 1, 42, {}, false)
        let steps = 0
        while (!trial.player.finished && steps < 60 * 240) {
          trial.step(trial.autoDrive(trial.player))
          steps += 1
        }
        times.set(def.id, trial.player.finishTime)
      }
      const values = [...times.values()]
      const spread = Math.max(...values) / Math.min(...values) - 1
      const paid = CAR_DEFS.filter((c) => c.shopId).map((c) => times.get(c.id)!)
      const free = CAR_DEFS.filter((c) => !c.shopId).map((c) => times.get(c.id)!)
      const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length
      check(
        `balance: ${trackId} autopilot spread and paid-vs-free`,
        spread < (trackId === 'saigon' ? 0.1 : 0.055) && Math.abs(mean(paid) / mean(free) - 1) < 0.015,
        `spread=${(spread * 100).toFixed(1)}% paid=${mean(paid).toFixed(2)} free=${mean(free).toFixed(2)}`
      )
    }
  }
  // A full bot pack on Sài Gòn all gets home (no wall-riding DNFs).
  {
    const ids = ['daichi', 'mamoru', 'akari', 'kazemoto', 'hayate', 'senpu']
    const specs: RacerSpec[] = ids.map((id, i) => ({ name: id, color: '#fff', stats: { ...CARS[id] }, body: id, player: i === 4 }))
    const race = new Race(new Track(TRACKS.saigon()), specs, 3, 42, {}, true)
    let steps = 0
    while (steps < 60 * 300 && !race.racers.every((r) => r.finished)) {
      race.step(race.autoDrive(race.player))
      steps += 1
    }
    check('bots: full Saigon pack finishes', race.racers.every((r) => r.finished), race.racers.map((r) => `${r.name}:${r.finished ? r.finishTime.toFixed(0) : 'DNF'}`).join(' '))
  }
  // dist moves smoothly between samples, not in 3 m jumps.
  {
    const race = trialRace()
    const r = race.player
    let worstJump = 0
    let prev = r.dist
    for (let i = 0; i < 60 * 20; i += 1) {
      race.step(race.autoDrive(r))
      worstJump = Math.max(worstJump, Math.abs(r.dist - prev))
      prev = r.dist
    }
    check('dist: smooth between samples', worstJump < 1.2, `worstJump=${worstJump.toFixed(2)}m`)
  }
}


// --- Pinned bots + race replay: many seeds, every track and mode. Before the
// pinned detector, wedged pairs crept along the barrier for 42-187 s and whole
// races ended with bots minutes late or never home (10 seeds a track/mode in the
// audit sim). Now every car must finish, and no bot may finish absurdly late.
{
  let races = 0
  let worstBot = 0
  let respawns = 0
  for (const trackId of ['sakura', 'neon', 'saigon']) {
    for (const mode of ['speed', 'items'] as const) {
      for (const seed of [11, 222, 3333, 44444, 555555, 6666666]) {
        const race = offlineRace(trackId, mode, 'hayate', seed)!
        let steps = 0
        while (steps < 60 * 300 && !race.racers.every((r) => r.finished)) {
          race.step(race.autoDrive(race.player))
          steps += 1
        }
        races += 1
        respawns += race.racers.reduce((n, r) => n + r.pinnedRespawns, 0)
        worstBot = Math.max(worstBot, ...race.racers.filter((r) => !r.isPlayer).map((r) => (r.finished ? r.finishTime : 999)))
        check(
          `pinned: ${trackId} ${mode} seed ${seed} whole grid finishes`,
          race.racers.every((r) => r.finished && r.finishTime < 210),
          race.racers.map((r) => `${r.body}:${r.finished ? r.finishTime.toFixed(0) : 'DNF'}`).join(' ')
        )
      }
    }
  }
  console.log(`pinned: ${races} races, worst bot finish ${worstBot.toFixed(0)}s, ${respawns} pinned respawns`)
  // The replay the server pays on: a recording replays to the same place, and
  // untouched inputs (the car wall-rides home on its own) are not a finish.
  const race = offlineRace('sakura', 'items', 'hayate', 424242)!
  const rec = new RunRecorder()
  for (let i = 0; i < 60 * 300 && !race.player.finished; i += 1) {
    const input = quantise(race.autoDrive(race.player))
    race.step(input)
    rec.push(input)
  }
  const replayed = simulateRace('sakura', 'items', 'hayate', 424242, rec.result())
  check('replay race: same place as the live race', !!replayed?.finished && replayed.place === race.player.place, `place=${replayed?.place} live=${race.player.place}`)
  check('replay race: untouched inputs are not driven', simulateRace('sakura', 'speed', 'hayate', 424242, [0, 0, 60 * 400])?.finished === false)
}

// --- Difficulty: easy rivals are slower than normal, hard faster, and the
// replay at the ticket's difficulty lands on the same place. ---
{
  // Bot finish means are the wrong yardstick (rubber-banding ties them to
  // the player and hard bots spend their pace fighting the player): judge by
  // what the same autopilot player gets — place and time across seeds.
  const playerResult = (difficulty: 'easy' | 'normal' | 'hard'): { place: number; time: number } => {
    let place = 0
    let time = 0
    for (const seed of [42, 777, 222, 1, 7, 99, 1234, 5555]) {
      const race = offlineRace('sakura', 'speed', 'hayate', seed, {}, undefined, difficulty)!
      let steps = 0
      while (steps < 60 * 300 && !race.player.finished) {
        race.step(race.autoDrive(race.player))
        steps += 1
      }
      place += race.player.place / 8
      time += race.player.finishTime / 8
    }
    return { place, time }
  }
  const easy = playerResult('easy')
  const normal = playerResult('normal')
  const hard = playerResult('hard')
  check(
    'difficulty: easy is a walkover, hard costs the player time and places',
    easy.place <= normal.place && hard.place > normal.place && hard.time > normal.time + 3 && easy.time <= normal.time + 2,
    `easy #${easy.place.toFixed(1)}/${easy.time.toFixed(0)}s normal #${normal.place.toFixed(1)}/${normal.time.toFixed(0)}s hard #${hard.place.toFixed(1)}/${hard.time.toFixed(0)}s`,
  )
  const race = offlineRace('neon', 'speed', 'hayate', 777, {}, undefined, 'hard')!
  const rec = new RunRecorder()
  for (let i = 0; i < 60 * 300 && !race.player.finished; i += 1) {
    const input = quantise(race.autoDrive(race.player))
    race.step(input)
    rec.push(input)
  }
  const replayed = simulateRace('neon', 'speed', 'hayate', 777, rec.result(), 'hard')
  check('difficulty: hard replay lands on the same place', !!replayed?.finished && replayed.place === race.player.place, `place=${replayed?.place} live=${race.player.place}`)
  // Drift practice replay banks real points (the server pays on them).
  const driftRace = offlineRace('sakura', 'drift', 'hayate', 99)!
  const drec = new RunRecorder()
  for (let i = 0; i < 60 * 125; i += 1) {
    const input = quantise(driftRace.autoDrive(driftRace.player))
    driftRace.step(input)
    drec.push(input)
  }
  const driftReplay = simulateRace('sakura', 'drift', 'hayate', 99, drec.result())
  check('drift replay: banked points computed server-side', !!driftReplay?.finished && driftReplay.driftScore > 500, `score=${driftReplay?.driftScore} dist=${driftReplay?.dist.toFixed(0)}`)
}

// --- Balance CI (quick sweep): profiles/seeds, spread + top-3 per track.
// Full sweep: bun scripts/speed-balance.ts ---
failures += runBalance(true)

if (failures > 0) {
  console.error(`${failures} check(s) failed`)
  process.exit(1)
}
console.log('all speed engine checks passed')
