// Dev-only regression checks for the Mochi Speed engine: item pickup, wall sliding,
// stuck recovery, rival pace and the replay reset flag. Run with: bun scripts/speed-engine-check.ts
import { Race, type Racer, type RacerSpec } from '../src/games/speed/engine/race'
import { Track, TRACKS } from '../src/games/speed/engine/track'
import { Items, PICKUP_RADIUS } from '../src/games/speed/engine/items'
import { CAR_DEFS, CARS } from '../src/games/speed/engine/cars'
import { flagsOf, inputOf, validRuns } from '../src/games/speed/engine/replay'
import { newCar, speedOf, stepCar } from '../src/games/speed/engine/car'
import { DriftScore, DRIFT_GRACE, driftMultiplier } from '../src/games/speed/engine/drift-score'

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

// --- Item pickup: a fast car passing 4 m to the side of a box still takes it (segment check). ---
{
  const track = new Track(TRACKS.sakura())
  let full = 0
  const items = new Items(track, () => 0.5, { onFull: () => { full += 1 } })
  const box = items.boxes[1]
  const fake = (item: Racer['item']): Racer =>
    ({
      id: 0,
      item,
      finished: false,
      place: 3,
      car: { x: box.x + 6, z: box.z + 4.0, vx: 720, vz: 0 },
    }) as unknown as Racer
  const taker = fake(null)
  items.step(1 / 60, [taker])
  check('pickup: segment pass within radius takes the box', taker.item !== null && PICKUP_RADIUS >= 4.2, `item=${taker.item}`)
  const holder = fake('shield')
  box.cooldown = 0
  items.step(1 / 60, [holder])
  items.step(1 / 60, [holder])
  check('pickup: hands-full feedback fires once per pass', full === 1, `full=${full}`)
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

// --- Drift score: slip x speed x time, boost-chain multiplier, grace banking,
// hard-wall loss, and the same numbers out of the real car model twice. ---
{
  check('drift score: multiplier ladder', driftMultiplier(0) === 1 && driftMultiplier(1) === 1.5 && driftMultiplier(2) === 2 && driftMultiplier(3) === 2.5 && driftMultiplier(9) === 2.5)
  const slide = (score: DriftScore, seconds: number, chain = 0) => {
    for (let k = 0; k < 60 * seconds; k += 1) score.step(1 / 60, { drifting: true, slipAngle: 0.5, speed: 36, chain })
  }
  const idleScore = (score: DriftScore, seconds: number) => {
    for (let k = 0; k < 60 * seconds; k += 1) score.step(1 / 60, { drifting: false, slipAngle: 0, speed: 36, chain: 0 })
  }
  // 0.5 rad x 36 m/s x 12 = 216 points a second at x1, double at chain 2.
  const a = new DriftScore()
  slide(a, 1)
  check('drift score: accrues slip x speed x time', Math.abs(a.pending - 216) < 0.01 && a.total === 0, `pending=${a.pending.toFixed(1)}`)
  const b = new DriftScore()
  slide(b, 1, 2)
  check('drift score: boost chain multiplies', Math.abs(b.pending - 432) < 0.01, `pending=${b.pending.toFixed(1)}`)
  // Too shallow or too slow earns nothing.
  const shallow = new DriftScore()
  for (let k = 0; k < 120; k += 1) shallow.step(1 / 60, { drifting: true, slipAngle: 0.05, speed: 36, chain: 0 })
  for (let k = 0; k < 120; k += 1) shallow.step(1 / 60, { drifting: true, slipAngle: 0.5, speed: 6, chain: 0 })
  check('drift score: shallow/slow slides earn nothing', shallow.pending === 0)
  // Grace: a pause inside the window keeps the chain alive and growing...
  idleScore(a, 1)
  slide(a, 1)
  check('drift score: chain survives the grace window', a.total === 0 && Math.abs(a.pending - 432) < 0.01, `pending=${a.pending.toFixed(1)}`)
  // ...and letting it run out banks the whole chain with a popup event.
  idleScore(a, DRIFT_GRACE + 0.1)
  check('drift score: grace expiry banks the chain', a.total === 432 && a.pending === 0 && a.bestChain === 432 && a.event?.kind === 'banked' && a.event.points === 432, `total=${a.total}`)
  // Losing: the pending chain goes, the banked total stays.
  slide(a, 1)
  a.lose()
  check('drift score: lose drops pending, keeps total', a.pending === 0 && a.total === 432 && a.event?.kind === 'lost' && a.event.points === 216)
  // A small chain banks silently (no popup), the finish line banks at once.
  const small = new DriftScore()
  slide(small, 0.2)
  small.bank()
  check('drift score: small chain banks without a popup', small.total === 43 && small.event === null, `total=${small.total}`)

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
  check('drift score: deterministic', run1.total === run2.total && run1.bestChain === run2.bestChain)

  // Integration: a hard wall hit in the race loses the chain (the game wires
  // onWallHit to lose() above the same 0.2 threshold that forfeits the boost).
  const score = new DriftScore()
  slide(score, 1)
  const specs: RacerSpec[] = [{ name: 'You', color: '#f0f', stats: { ...CARS.mochi }, player: true }]
  const race = new Race(new Track(TRACKS.sakura()), specs, 3, 20260101, {
    onWallHit: (r, hard) => {
      if (r.isPlayer && hard > 0.2) score.lose()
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
  check('drift score: hard wall hit loses the chain', score.pending === 0 && score.event?.kind === 'lost', `pending=${score.pending}`)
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
  check('specials: nine purchasable vehicles', specials.length === 9, specials.map((c) => c.id).join(','))
  const keys = ['top', 'accel', 'grip', 'nitroFill'] as const
  for (const def of specials) {
    const dominates = CAR_DEFS.filter((c) => !c.shopId).every((old) => keys.every((k) => def.stats[k] >= old.stats[k]))
    const inEnvelope = keys.every((k) => {
      const values = CAR_DEFS.filter((c) => !c.shopId).map((c) => c.stats[k])
      return def.stats[k] >= Math.min(...values) * 0.9 && def.stats[k] <= Math.max(...values) * 1.03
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


if (failures > 0) {
  console.error(`${failures} check(s) failed`)
  process.exit(1)
}
console.log('all speed engine checks passed')
