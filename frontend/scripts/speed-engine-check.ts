// Dev-only regression checks for the Mochi Speed engine: item pickup, wall sliding,
// stuck recovery, rival pace and the replay reset flag. Run with: bun scripts/speed-engine-check.ts
import { Race, type Racer, type RacerSpec } from '../src/games/speed/engine/race'
import { Track, TRACKS } from '../src/games/speed/engine/track'
import { Items, PICKUP_RADIUS } from '../src/games/speed/engine/items'
import { CARS } from '../src/games/speed/engine/cars'
import { flagsOf, inputOf, validRuns } from '../src/games/speed/engine/replay'
import { newCar, speedOf, stepCar } from '../src/games/speed/engine/car'

let failures = 0
function check(name: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failures += 1
}

const idle = { steer: 0, drift: false, nitro: false, brake: false }

function trialRace(): Race {
  const specs: RacerSpec[] = [{ name: 'You', color: '#f0f', stats: { ...CARS.mochi }, player: true }]
  const race = new Race(new Track(TRACKS.sakura()), specs, 3, 20260101, {}, true)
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
  check('terrain: hills rise but grades stay gentle', maxH > 9 && maxH < 14 && maxGrade < 0.11, `maxH=${maxH.toFixed(1)}m maxGrade=${(maxGrade * 100).toFixed(1)}%`)
  const bridgeIdx = sakura.samples.map((s, i) => i).filter((i) => sakura.onBridge(i))
  const tunnelIdx = sakura.samples.map((s, i) => i).filter((i) => sakura.inTunnel(i))
  check('terrain: bridge deck is high over the lake', bridgeIdx.length > 20 && bridgeIdx.every((i) => sakura.at(i).p.y > 6), `${bridgeIdx.length} samples`)
  check(
    'terrain: tunnel runs level through the hill',
    tunnelIdx.length > 20 && tunnelIdx.every((i) => Math.abs(sakura.at(i).grade) < 0.02 && sakura.at(i).p.y > 6),
    `${tunnelIdx.length} samples`
  )
  const neon = new Track(TRACKS.neon())
  check('terrain: neon is untouched and flat', neon.samples.every((s) => s.p.y === 0 && s.grade === 0) && !neon.def.bridge && !neon.def.tunnel)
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

// --- Rival pace: the autopilot (near-optimal, no launch boost) should be in the fight, not last. ---
for (const trackId of ['sakura', 'neon']) {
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

if (failures > 0) {
  console.error(`${failures} check(s) failed`)
  process.exit(1)
}
console.log('all speed engine checks passed')
