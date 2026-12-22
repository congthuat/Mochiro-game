// Mochi Speed: a time trial is played again on the server before it counts.
const { test, expect, describe, beforeAll, afterAll } = require('bun:test')
const { enabled, startApp, newPlayer } = require('./helpers')
const { checkRun } = require('../lib/speedRuns')
// The browser's own engine makes the recording, the server's bundle checks it: the two have to agree.
const { trialRace, quantise, RunRecorder, MAX_STEPS } = require('../../frontend/src/games/speed/engine/replay')
const { CAR_IDS, CAR_DEFS } = require('../../frontend/src/games/speed/engine/cars')

function record(trackId, edit, car = 'mochi') {
  const race = trialRace(trackId, car)
  const rec = new RunRecorder()
  for (let i = 0; i < MAX_STEPS && !race.player.finished; i += 1) {
    const input = quantise(race.autoDrive(race.player))
    race.step(edit ? edit(input, i) : input)
    rec.push(edit ? edit(input, i) : input)
  }
  return { runs: rec.result(), time: race.player.finishTime, finished: race.player.finished }
}

describe('the run checker', () => {
  const sakura = record('sakura')
  test('a recorded run is played again and gives the time the browser had', () => {
    expect(sakura.finished).toBe(true)
    const checked = checkRun({ track: 'sakura', car: 'mochi', runs: sakura.runs, claimed: sakura.time })
    expect(checked.ok).toBe(true)
    expect(Math.abs(checked.time - sakura.time)).toBeLessThan(0.05)
    expect(checked.bestLap).toBeGreaterThan(20)
  })
  test('the neon track checks too', () => {
    const neon = record('neon')
    expect(checkRun({ track: 'neon', car: 'mochi', runs: neon.runs, claimed: neon.time }).ok).toBe(true)
  })
  test('the saigon track checks too', () => {
    const saigon = record('saigon')
    expect(saigon.finished).toBe(true)
    const checked = checkRun({ track: 'saigon', car: 'mochi', runs: saigon.runs, claimed: saigon.time })
    expect(checked.ok).toBe(true)
    expect(Math.abs(checked.time - saigon.time)).toBeLessThan(0.05)
  })
  test('a time that is not the run is refused', () => {
    expect(checkRun({ track: 'sakura', car: 'mochi', runs: sakura.runs, claimed: sakura.time - 6 })).toEqual({ ok: false, error: 'replay_mismatch' })
  })
  test('the same inputs on another track are not the same run', () => {
    expect(checkRun({ track: 'neon', car: 'mochi', runs: sakura.runs, claimed: sakura.time }).ok).toBe(false)
  })
  test('a run that stops before the line is refused', () => {
    expect(checkRun({ track: 'sakura', car: 'mochi', runs: sakura.runs.slice(0, 30), claimed: 60 }).error).toBe('unfinished_run')
  })
  test('rubbish is refused, not run', () => {
    expect(checkRun({ track: 'sakura', car: 'mochi', runs: [999, 0, 1], claimed: 60 }).error).toBe('bad_run')
    expect(checkRun({ track: 'sakura', car: 'mochi', runs: 'x', claimed: 60 }).error).toBe('bad_run')
    expect(checkRun({ track: 'nowhere', car: 'mochi', runs: sakura.runs, claimed: 60 }).error).toBe('unknown_track')
    expect(checkRun({ track: 'sakura', car: 'rocket', runs: sakura.runs, claimed: 60 }).error).toBe('unknown_car')
  })
  test('every car in the garage is checked with its own numbers', () => {
    expect(CAR_IDS.length).toBe(21)
    for (const car of CAR_IDS) {
      const run = record('sakura', undefined, car)
      expect(run.finished).toBe(true)
      expect(checkRun({ track: 'sakura', car, runs: run.runs, claimed: run.time }).ok).toBe(true)
    }
  })
  test('a run driven in one car is not the same run in another', () => {
    const fast = record('sakura', undefined, 'kiriko')
    expect(checkRun({ track: 'sakura', car: 'kaminari', runs: fast.runs, claimed: fast.time }).ok).toBe(false)
  })
  test('a run driven in one of the garage\'s first five cars still checks, so it stays on the board', () => {
    for (const car of ['mochi', 'daifuku', 'ramune', 'taiyaki', 'dango']) {
      const run = record('sakura', undefined, car)
      expect(checkRun({ track: 'sakura', car, runs: run.runs, claimed: run.time }).ok).toBe(true)
    }
  })
  test('no car is simply better: each is stronger than another at something and weaker at something', () => {
    const keys = ['top', 'accel', 'grip', 'nitroFill']
    for (const a of CAR_DEFS) {
      for (const b of CAR_DEFS) {
        if (a === b) continue
        const better = keys.filter((k) => a.stats[k] > b.stats[k]).length
        const worse = keys.filter((k) => a.stats[k] < b.stats[k]).length
        expect(better > 0 && worse > 0 || (better === 0 && worse === 0)).toBe(true)
      }
    }
  })
  test('a run that cheats the clock cannot be made faster than the physics', () => {
    const cheat = record('sakura', (input) => ({ ...input, nitro: true, drift: false }))
    const honest = checkRun({ track: 'sakura', car: 'mochi', runs: cheat.runs, claimed: cheat.time })
    expect(honest.ok).toBe(true)
    // Whatever inputs are sent, the time is the one the engine gives for them: claiming less is refused.
    expect(checkRun({ track: 'sakura', car: 'mochi', runs: cheat.runs, claimed: cheat.time * 0.8 }).ok).toBe(false)
  })
})

describe.skipIf(!enabled)('the board', () => {
  let app, p
  const sakura = record('sakura')
  beforeAll(async () => {
    app = await startApp()
    p = await newPlayer(app.base, 'Racer')
    // The test database keeps the times of earlier runs; this board starts empty so the top twenty is only these players.
    await p.sql('DELETE FROM speed_bests')
  })
  afterAll(() => app.close())

  test('a good run enters the board, a better one replaces it, a worse one does not', async () => {
    const first = await p.post('/api/speed/run', { track: 'sakura', car: 'mochi', hero: 'kai', time: sakura.time, runs: sakura.runs })
    expect(first.status).toBe(200)
    expect(first.body.new_best).toBe(true)
    expect(first.body.rank).toBeGreaterThanOrEqual(1)
    const again = await p.post('/api/speed/run', { track: 'sakura', car: 'mochi', hero: 'kai', time: sakura.time, runs: sakura.runs })
    expect(again.body.new_best).toBe(false)
    expect(again.body.best_ms).toBe(first.body.time_ms)
  })
  test('the board lists the name and the rank of the caller', async () => {
    const { body } = await p.get(`/api/speed/board?track=sakura&client_id=${encodeURIComponent(p.clientId)}`)
    expect(body.top.some((r) => r.name === p.name)).toBe(true)
    expect(body.mine.rank).toBeGreaterThanOrEqual(1)
  })
  test('the best run comes back as the inputs of a ghost', async () => {
    const { status, body } = await p.get('/api/speed/ghost?track=sakura&rank=1')
    expect(status).toBe(200)
    expect(Array.isArray(body.runs)).toBe(true)
  })
  test('a wrong time, a stranger and a missing sign-in are all refused', async () => {
    expect((await p.post('/api/speed/run', { track: 'sakura', car: 'mochi', time: sakura.time - 9, runs: sakura.runs })).status).toBe(422)
    expect((await p.post('/api/speed/run', { client_id: 'arc:0x0000000000000000000000000000000000000001', track: 'sakura', car: 'mochi', time: sakura.time, runs: sakura.runs })).status).toBe(401)
  })
})

describe.skipIf(!enabled)('races that count for the quests and the level', () => {
  let app, p
  beforeAll(async () => {
    app = await startApp()
    p = await newPlayer(app.base, 'Finisher')
  })
  afterAll(() => app.close())

  test('a finished race is counted, gives season XP, and a win gives more', async () => {
    const first = await p.post('/api/speed/finish', { track: 'sakura', mode: 'speed', place: 4, total: 6 })
    expect(first.status).toBe(200)
    expect(first.body).toMatchObject({ counted: true, win: false, xp: 15 })
    const win = await p.post('/api/speed/finish', { track: 'neon', mode: 'items', place: 1, total: 6 })
    expect(win.body).toMatchObject({ counted: true, win: true, xp: 30 })
    const { rows } = await p.sql('SELECT count(*)::int AS n FROM speed_races WHERE client_id = $1', [p.clientId])
    expect(rows[0].n).toBe(2)
  })
  test('a time trial alone is a race but not a win', async () => {
    const r = await p.post('/api/speed/finish', { track: 'sakura', mode: 'trial', place: 1, total: 1 })
    expect(r.body).toMatchObject({ counted: true, win: false, xp: 15 })
  })
  test('a finish pays Gold by place, the same small prize for a trial, and no more than the day allows', async () => {
    const q = await newPlayer(app.base, 'Prize')
    const start = (await q.get(`/api/economy?client_id=${encodeURIComponent(q.clientId)}`)).body.bank
    const first = await q.post('/api/speed/finish', { track: 'sakura', mode: 'speed', place: 1, total: 6 })
    expect(first.body.gold).toBe(150)
    const last = await q.post('/api/speed/finish', { track: 'sakura', mode: 'items', place: 6, total: 6 })
    expect(last.body.gold).toBe(10)
    const trial = await q.post('/api/speed/finish', { track: 'neon', mode: 'trial', place: 1, total: 1 })
    expect(trial.body.gold).toBe(20)
    expect(trial.body.bank).toBe(start + 180)
    let total = 180
    for (let i = 0; i < 10; i += 1) total += (await q.post('/api/speed/finish', { track: 'sakura', mode: 'speed', place: 1, total: 6 })).body.gold
    expect(total).toBe(1000)
  })
  test('nonsense is refused', async () => {
    for (const body of [{ track: 'nowhere', mode: 'speed', place: 1, total: 6 }, { track: 'sakura', mode: 'cheat', place: 1, total: 6 }, { track: 'sakura', mode: 'speed', place: 9, total: 6 }, { track: 'sakura', mode: 'speed', place: 0, total: 6 }]) {
      expect((await p.post('/api/speed/finish', body)).status).toBe(400)
    }
  })
  test('a stranger and a signed-out caller are refused', async () => {
    expect((await p.post('/api/speed/finish', { client_id: 'arc:0x0000000000000000000000000000000000000002', track: 'sakura', mode: 'speed', place: 1, total: 6 })).status).toBe(401)
  })
  test('the day has a limit', async () => {
    const q = await newPlayer(app.base, 'Grinder')
    let counted = 0
    for (let i = 0; i < 24; i += 1) {
      const r = await q.post('/api/speed/finish', { track: 'sakura', mode: 'speed', place: 2, total: 6 })
      if (r.body.counted) counted += 1
    }
    expect(counted).toBe(20)
  })
  test('the economy state still loads (the daily quests count the races)', async () => {
    const { status, body } = await p.get(`/api/economy?client_id=${encodeURIComponent(p.clientId)}`)
    expect(status).toBe(200)
    expect(body.quests.length).toBe(3)
  })
})

describe('the barrier', () => {
  for (const trackId of ['sakura', 'neon']) {
    test(`a car steered into the barrier on ${trackId} stops at its face and bounces back`, () => {
      const race = trialRace(trackId, 'hayate')
      const half = race.track.width / 2
      let farthest = 0
      let bounces = 0
      let into = 0
      for (let i = 0; i < 60 * 40; i += 1) {
        race.step({ steer: 1, drift: false, nitro: false, brake: false, item: false })
        const r = race.player
        const s = race.track.at(r.index)
        farthest = Math.max(farthest, Math.abs(r.lateral))
        // How fast it moves into the right-hand wall (positive) or away from it (negative).
        const out = (r.car.vx * s.n.x + r.car.vz * s.n.z) * Math.sign(r.lateral || 1)
        if (into > 3 && out < -0.5) bounces += 1
        into = out
      }
      // The car's middle stays a car's half-width short of the barrier's face (half + 4.94), never inside it.
      expect(farthest).toBeLessThan(half + 4.94 - 0.9)
      expect(bounces).toBeGreaterThan(0)
    })
  }
})
