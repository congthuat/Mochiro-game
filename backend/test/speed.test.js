// Mochi Speed: a time trial and an offline race are played again on the server before they count.
const { test, expect, describe, beforeAll, afterAll } = require('bun:test')
const { enabled, startApp, newPlayer } = require('./helpers')
const { checkRun, checkRace } = require('../lib/speedRuns')
// The browser's own engine makes the recording, the server's bundle checks it: the two have to agree.
const { trialRace, offlineRace, quantise, RunRecorder, MAX_STEPS } = require('../../frontend/src/games/speed/engine/replay')
const { CAR_IDS } = require('../../frontend/src/games/speed/engine/cars')
// The stats the server replays with: dominance is judged on the bundle, so a stat
// change that has not been rebuilt into it (bun run build:speed-engine) fails here.
const engine = require('../lib/speed-engine')
const { FREE_CARS, SPECIAL_CARS } = require('../lib/speedRuns')

function record(trackId, edit, car = 'hayate') {
  const race = trialRace(trackId, car)
  const rec = new RunRecorder()
  for (let i = 0; i < MAX_STEPS && !race.player.finished; i += 1) {
    const input = quantise(race.autoDrive(race.player))
    race.step(edit ? edit(input, i) : input)
    rec.push(edit ? edit(input, i) : input)
  }
  return { runs: rec.result(), time: race.player.finishTime, finished: race.player.finished }
}

/** A whole offline race recording on a seed, driven by the autopilot: what the browser sends at the finish. */
function recordRace(trackId, mode, seed, car = 'hayate', difficulty = 'normal') {
  const race = offlineRace(trackId, mode, car, seed, {}, undefined, difficulty)
  const rec = new RunRecorder()
  const cap = mode === 'drift' ? 60 * 124 : MAX_STEPS
  for (let i = 0; i < cap && !race.player.finished; i += 1) {
    const input = quantise(race.autoDrive(race.player))
    race.step(input)
    rec.push(input)
    if (mode === 'drift' && race.time >= 120) break
  }
  return { runs: rec.result(), place: race.player.place, finished: mode === 'drift' ? race.player.dist >= 1500 : race.player.finished, dist: race.player.dist }
}

describe('stage-2 rewards', () => {
  const { offlinePrize, onlinePrize, GOLD_PER_DAY, ONLINE_GOLD_PER_DAY } = require('../lib/speedRewards')
  test('a win pays about 450 and difficulty scales it', () => {
    expect(offlinePrize({ track: 'sakura', mode: 'speed', place: 1, difficulty: 'normal' })).toBe(450)
    expect(offlinePrize({ track: 'sakura', mode: 'speed', place: 1, difficulty: 'easy' })).toBe(315)
    expect(offlinePrize({ track: 'sakura', mode: 'speed', place: 1, difficulty: 'hard' })).toBe(630)
    expect(offlinePrize({ track: 'sakura', mode: 'speed', place: 6, difficulty: 'normal' })).toBe(30)
    expect(GOLD_PER_DAY).toBe(3000)
  })
  test('trial and drift pay by performance, never flat', () => {
    expect(offlinePrize({ track: 'sakura', mode: 'trial', timeS: 112 })).toBe(150)
    expect(offlinePrize({ track: 'sakura', mode: 'trial', timeS: 100 })).toBe(222)
    expect(offlinePrize({ track: 'sakura', mode: 'trial', timeS: 200 })).toBe(30)
    expect(offlinePrize({ track: 'sakura', mode: 'drift', driftScore: 0 })).toBe(60)
    expect(offlinePrize({ track: 'sakura', mode: 'drift', driftScore: 2500 })).toBe(160)
    expect(offlinePrize({ track: 'sakura', mode: 'drift', driftScore: 99999 })).toBe(300)
  })
  test('online pays only a verified finish against another signed-in racer', () => {
    expect(onlinePrize({ track: 'sakura', place: 1, finished: true, humans: 2 })).toBe(450)
    expect(onlinePrize({ track: 'sakura', place: 1, finished: true, humans: 1 })).toBe(0)
    expect(onlinePrize({ track: 'sakura', place: 1, finished: false, humans: 4 })).toBe(0)
    expect(ONLINE_GOLD_PER_DAY).toBe(900)
  })
})

describe('the race checker', () => {
  test('a recorded race replays to the place the browser saw', () => {
    for (const mode of ['speed', 'items']) {
      const run = recordRace('sakura', mode, 424242)
      expect(run.finished).toBe(true)
      const checked = checkRace({ track: 'sakura', mode, car: 'hayate', seed: 424242, runs: run.runs })
      expect(checked.ok).toBe(true)
      expect(checked.place).toBe(run.place)
      expect(checked.total).toBe(6)
    }
  }, 30000)
  test('a recording that stops before the line, or rubbish, is refused', () => {
    const run = recordRace('neon', 'speed', 777)
    expect(checkRace({ track: 'neon', mode: 'speed', car: 'hayate', seed: 777, runs: run.runs.slice(0, 30) }).error).toBe('unfinished_run')
    expect(checkRace({ track: 'neon', mode: 'speed', car: 'hayate', seed: 777, runs: [999, 0, 1] }).error).toBe('bad_run')
    expect(checkRace({ track: 'neon', mode: 'cheat', car: 'hayate', seed: 777, runs: run.runs }).error).toBe('bad_race')
    // Untouched inputs wall-ride home on the auto-throttle: never driven, never paid.
    expect(checkRace({ track: 'sakura', mode: 'speed', car: 'hayate', seed: 777, runs: [0, 0, 60 * 400] }).ok).toBe(false)
  })
  test('drift practice is judged on road covered: driving passes, parking does not', () => {
    const driven = recordRace('sakura', 'drift', 99)
    expect(driven.finished).toBe(true)
    expect(checkRace({ track: 'sakura', mode: 'drift', car: 'hayate', seed: 99, runs: driven.runs }).ok).toBe(true)
    const parked = checkRace({ track: 'sakura', mode: 'drift', car: 'hayate', seed: 99, runs: [0, 0, 60 * 124] })
    expect(parked.ok).toBe(false)
  })
})

describe('the run checker', () => {
  const sakura = record('sakura')
  test('a recorded run is played again and gives the time the browser had', () => {
    expect(sakura.finished).toBe(true)
    const checked = checkRun({ track: 'sakura', car: 'hayate', runs: sakura.runs, claimed: sakura.time })
    expect(checked.ok).toBe(true)
    expect(Math.abs(checked.time - sakura.time)).toBeLessThan(0.05)
    expect(checked.bestLap).toBeGreaterThan(20)
  })
  test('the neon track checks too', () => {
    const neon = record('neon')
    expect(checkRun({ track: 'neon', car: 'hayate', runs: neon.runs, claimed: neon.time }).ok).toBe(true)
  })
  test('the saigon track checks too', () => {
    const saigon = record('saigon')
    expect(saigon.finished).toBe(true)
    const checked = checkRun({ track: 'saigon', car: 'hayate', runs: saigon.runs, claimed: saigon.time })
    expect(checked.ok).toBe(true)
    expect(Math.abs(checked.time - saigon.time)).toBeLessThan(0.05)
  })
  test('a time that is not the run is refused', () => {
    expect(checkRun({ track: 'sakura', car: 'hayate', runs: sakura.runs, claimed: sakura.time - 6 })).toEqual({ ok: false, error: 'replay_mismatch' })
  })
  test('the same inputs on another track are not the same run', () => {
    expect(checkRun({ track: 'neon', car: 'hayate', runs: sakura.runs, claimed: sakura.time }).ok).toBe(false)
  })
  test('a run that stops before the line is refused', () => {
    expect(checkRun({ track: 'sakura', car: 'hayate', runs: sakura.runs.slice(0, 30), claimed: 60 }).error).toBe('unfinished_run')
  })
  test('rubbish is refused, not run', () => {
    expect(checkRun({ track: 'sakura', car: 'hayate', runs: [999, 0, 1], claimed: 60 }).error).toBe('bad_run')
    expect(checkRun({ track: 'sakura', car: 'hayate', runs: 'x', claimed: 60 }).error).toBe('bad_run')
    expect(checkRun({ track: 'nowhere', car: 'hayate', runs: sakura.runs, claimed: 60 }).error).toBe('unknown_track')
    expect(checkRun({ track: 'sakura', car: 'rocket', runs: sakura.runs, claimed: 60 }).error).toBe('unknown_car')
  })
  test('every car in the garage is checked with its own numbers', () => {
    expect(CAR_IDS.length).toBe(37)
    expect(FREE_CARS.size).toBe(21)
    expect(SPECIAL_CARS.size).toBe(16)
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
  test('a run driven in one of the garage\'s first five cars still replays, so old board rows stay valid', () => {
    for (const car of ['mochi', 'daifuku', 'ramune', 'taiyaki', 'dango']) {
      const run = record('sakura', undefined, car)
      expect(checkRun({ track: 'sakura', car, runs: run.runs, claimed: run.time }).ok).toBe(true)
    }
  })
  test('no car is simply better: each is stronger than another at something and weaker at something', () => {
    const keys = ['top', 'accel', 'grip', 'nitroFill']
    const garage = [...FREE_CARS, ...SPECIAL_CARS]
    expect(garage.length).toBe(37)
    const dominated = []
    for (const a of garage) {
      for (const b of garage) {
        if (a === b) continue
        const A = engine.CARS[a]
        const B = engine.CARS[b]
        if (keys.every((k) => A[k] >= B[k]) && keys.some((k) => A[k] > B[k])) dominated.push(`${a} dominates ${b}`)
      }
    }
    expect(dominated).toEqual([])
  })
  test('a run that cheats the clock cannot be made faster than the physics', () => {
    const cheat = record('sakura', (input) => ({ ...input, nitro: true, drift: false }))
    const honest = checkRun({ track: 'sakura', car: 'hayate', runs: cheat.runs, claimed: cheat.time })
    expect(honest.ok).toBe(true)
    // Whatever inputs are sent, the time is the one the engine gives for them: claiming less is refused.
    expect(checkRun({ track: 'sakura', car: 'hayate', runs: cheat.runs, claimed: cheat.time * 0.8 }).ok).toBe(false)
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
    const first = await p.post('/api/speed/run', { track: 'sakura', car: 'hayate', hero: 'kai', time: sakura.time, runs: sakura.runs })
    expect(first.status).toBe(200)
    expect(first.body.new_best).toBe(true)
    expect(first.body.rank).toBeGreaterThanOrEqual(1)
    const again = await p.post('/api/speed/run', { track: 'sakura', car: 'hayate', hero: 'kai', time: sakura.time, runs: sakura.runs })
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
  test('a copied ghost, an unbought vehicle and a legacy car are all refused', async () => {
    const other = await newPlayer(app.base, 'Copycat')
    // The exact inputs already on the board, submitted as somebody else's run.
    const copy = await other.post('/api/speed/run', { track: 'sakura', car: 'hayate', hero: 'kai', time: sakura.time, runs: sakura.runs })
    expect(copy.status).toBe(409)
    expect(copy.body.error).toBe('duplicate_run')
    const unbought = await other.post('/api/speed/run', { track: 'sakura', car: 'senpu', hero: 'kai', time: sakura.time, runs: sakura.runs })
    expect(unbought.status).toBe(403)
    expect(unbought.body.error).toBe('car_not_owned')
    const legacy = await other.post('/api/speed/run', { track: 'sakura', car: 'ramune', hero: 'kai', time: sakura.time, runs: sakura.runs })
    expect(legacy.status).toBe(403)
    expect(legacy.body.error).toBe('car_not_owned')
  })
  test('two copies of one ghost in the same instant: one lands, one is refused', async () => {
    const neon = record('neon')
    const [a, b] = await Promise.all([newPlayer(app.base, 'TwinA'), newPlayer(app.base, 'TwinB')])
    const body = { track: 'neon', car: 'hayate', hero: 'kai', time: neon.time, runs: neon.runs }
    const results = await Promise.all([a.post('/api/speed/run', body), b.post('/api/speed/run', body)])
    expect(results.map((r) => r.status).sort()).toEqual([200, 409])
  }, 60000)
  test('a wrong time, a stranger and a missing sign-in are all refused', async () => {
    expect((await p.post('/api/speed/run', { track: 'sakura', car: 'hayate', time: sakura.time - 9, runs: sakura.runs })).status).toBe(422)
    expect((await p.post('/api/speed/run', { client_id: 'arc:0x0000000000000000000000000000000000000001', track: 'sakura', car: 'hayate', time: sakura.time, runs: sakura.runs })).status).toBe(401)
  })
})

describe.skipIf(!enabled)('races that count for the quests and the level', () => {
  let app, p
  beforeAll(async () => {
    app = await startApp()
    p = await newPlayer(app.base, 'Finisher')
  })
  afterAll(() => app.close())

  const PRIZES = [450, 300, 210, 120, 60, 30]
  // A ticket, backdated past the shortest believable race, and the recording of
  // that seed driven by the autopilot: the test does not wait out a real race,
  // but the replay, the place and the spend are all the real path.
  async function start(player, { track = 'sakura', mode = 'speed', total = 6, car = 'hayate', difficulty = 'normal' } = {}) {
    const started = await player.post('/api/speed/start', { track, mode, total, car, difficulty })
    expect(started.status).toBe(200)
    expect(started.body.ticket).toMatch(/^[0-9a-f]{64}$/)
    expect(Number.isInteger(started.body.seed)).toBe(true)
    await player.sql(
      `UPDATE speed_race_tickets SET issued_at = NOW() - INTERVAL '10 minutes' WHERE client_id = $1 AND consumed_at IS NULL`,
      [player.clientId]
    )
    return started.body
  }
  async function race(player, opts = {}) {
    const { track = 'sakura', mode = 'speed', total = 6, car = 'hayate', difficulty = 'normal' } = opts
    const ticket = await start(player, { track, mode, total, car, difficulty })
    const run = recordRace(track, mode, ticket.seed, car, difficulty)
    expect(run.finished).toBe(true)
    const done = await player.post('/api/speed/finish', { ticket: ticket.ticket, track, mode, total, car, difficulty, runs: run.runs })
    return { ...done, drivenPlace: run.place }
  }

  test('a finished race is counted, gives season XP, and the replay place is the place paid', async () => {
    const first = await race(p)
    expect(first.status).toBe(200)
    expect(first.body.counted).toBe(true)
    expect(first.body.place).toBe(first.drivenPlace)
    expect(first.body.win).toBe(first.body.place === 1)
    expect(first.body.xp).toBe(first.body.win ? 30 : 15)
    expect(first.body.gold).toBe(PRIZES[first.body.place - 1])
    const second = await race(p, { track: 'neon', mode: 'items' })
    expect(second.body.counted).toBe(true)
    expect(second.body.place).toBe(second.drivenPlace)
    const { rows } = await p.sql('SELECT count(*)::int AS n FROM speed_races WHERE client_id = $1', [p.clientId])
    expect(rows[0].n).toBe(2)
  }, 60000)
  test('a time trial and drift practice alone are races but not wins', async () => {
    const trial = await race(p, { mode: 'trial', total: 1 })
    expect(trial.body).toMatchObject({ counted: true, win: false, xp: 15 })
    // Paid by the replayed time against par, not a flat 20.
    expect(trial.body.gold).toBeGreaterThan(150)
    expect(trial.body.gold).toBeLessThanOrEqual(300)
    const drift = await race(p, { mode: 'drift', total: 1 })
    expect(drift.body).toMatchObject({ counted: true, win: false, xp: 15 })
    expect(drift.body.gold).toBeGreaterThan(60)
    expect(drift.body.gold).toBeLessThanOrEqual(300)
  }, 60000)
  test('difficulty is on the ticket: hard pays more, a swapped claim is refused', async () => {
    const q = await newPlayer(app.base, 'HardMode')
    const hard = await race(q, { difficulty: 'hard' })
    expect(hard.body).toMatchObject({ counted: true })
    expect(hard.body.place).toBe(hard.drivenPlace)
    expect(hard.body.gold).toBe(Math.round(PRIZES[hard.body.place - 1] * 1.4))
    const easy = await race(q, { difficulty: 'easy' })
    expect(easy.body.gold).toBe(Math.round(PRIZES[easy.body.place - 1] * 0.7))
    const started = await q.post('/api/speed/start', { track: 'sakura', mode: 'speed', total: 6, car: 'hayate', difficulty: 'easy' })
    await q.sql(
      `UPDATE speed_race_tickets SET issued_at = NOW() - INTERVAL '10 minutes' WHERE client_id = $1 AND consumed_at IS NULL`,
      [q.clientId]
    )
    const swapped = await q.post('/api/speed/finish', { ticket: started.body.ticket, difficulty: 'hard', car: 'hayate', runs: [0, 0, 60] })
    expect(swapped.status).toBe(400)
    expect(swapped.body.error).toBe('ticket_mismatch')
  }, 120000)
  test('an online finish pays once, from the verified room results', async () => {
    const [a, b] = await Promise.all([newPlayer(app.base, 'OnlineA'), newPlayer(app.base, 'OnlineB')])
    const created = await a.post('/api/speedroom/create', {})
    expect(created.status).toBe(200)
    const joined = await b.post('/api/speedroom/join', { code: created.body.code })
    expect(joined.status).toBe(200)
    // The room is driven to a verified finish the way accepted snapshots leave
    // it: status done, both seats finished, A ahead of B.
    const goAt = Date.now() - 200_000
    await a.sql(
      `UPDATE speed_rooms SET data = data || jsonb_build_object('status', 'done', 'goAt', $2::bigint, 'seed', 7, 'track', 'sakura', 'mode', 'speed') WHERE code = $1`,
      [created.body.code, goAt]
    )
    await a.sql(
      `UPDATE speed_room_players SET data = data || jsonb_build_object('state', jsonb_build_object('finished', true, 'finishTime', CASE WHEN seat = $2 THEN 100 ELSE 110 END, 'dist', 5000, 'lap', 3)) WHERE code = $1`,
      [created.body.code, created.body.seat]
    )
    const claimA = await a.post('/api/speedroom/claim', { code: created.body.code, token: created.body.token })
    expect(claimA.status).toBe(200)
    expect(claimA.body).toMatchObject({ counted: true, place: 1, gold: 450 })
    const again = await a.post('/api/speedroom/claim', { code: created.body.code, token: created.body.token })
    expect(again.body.reason).toBe('already_claimed')
    expect(again.body.gold).toBe(450)
    const claimB = await b.post('/api/speedroom/claim', { code: created.body.code, token: joined.body.token })
    expect(claimB.body).toMatchObject({ counted: true, place: 2, gold: 300 })
    // B cannot claim A's seat, and a forged token gets nothing.
    const stolen = await b.post('/api/speedroom/claim', { code: created.body.code, token: created.body.token })
    expect(stolen.status).toBe(403)
    const forged = await a.post('/api/speedroom/claim', { code: created.body.code, token: 'f'.repeat(64) })
    expect(forged.status).toBe(401)
  }, 60000)
  test('Gold is capped for the day, however many races are really driven', async () => {
    const q = await newPlayer(app.base, 'Prize')
    const startBank = (await q.get(`/api/economy?client_id=${encodeURIComponent(q.clientId)}`)).body.bank
    let total = 0
    let lastBank = startBank
    for (let i = 0; i < 24 && total < 3000; i += 1) {
      const r = await race(q)
      expect(r.body.counted).toBe(true)
      expect(r.body.prize).toBe(PRIZES[r.body.place - 1])
      total += r.body.gold
      if (r.body.bank !== null) lastBank = r.body.bank
    }
    expect(total).toBe(3000)
    expect(lastBank).toBe(startBank + 3000)
    // Every Gold payment has its ledger line, written in the same statement.
    const { rows } = await q.sql(
      `SELECT COALESCE(SUM(delta), 0)::int AS paid FROM runner_ledger WHERE client_id = $1 AND reason LIKE 'speed:%'`,
      [q.clientId]
    )
    expect(rows[0].paid).toBe(3000)
  }, 180000)
  test('ticket + wait + claimed place pays nothing: the recording is the claim', async () => {
    const q = await newPlayer(app.base, 'Cheat')
    const bank0 = (await q.get(`/api/economy?client_id=${encodeURIComponent(q.clientId)}`)).body.bank
    const noTicket = await q.post('/api/speed/finish', { track: 'sakura', mode: 'speed', place: 1, total: 6 })
    expect(noTicket.status).toBe(400)
    expect(noTicket.body.error).toBe('ticket_required')
    const forged = await q.post('/api/speed/finish', { ticket: 'a'.repeat(64), place: 1 })
    expect(forged.status).toBe(403)
    expect(forged.body.error).toBe('ticket_invalid')

    const started = await q.post('/api/speed/start', { track: 'sakura', mode: 'speed', total: 6, car: 'hayate' })
    const early = await q.post('/api/speed/finish', { ticket: started.body.ticket, place: 1, runs: [0, 0, 60] })
    expect(early.status).toBe(422)
    expect(early.body.error).toBe('ticket_too_early')
    const mismatch = await q.post('/api/speed/finish', { ticket: started.body.ticket, track: 'neon', place: 1, runs: [0, 0, 60] })
    expect(mismatch.status).toBe(400)
    expect(mismatch.body.error).toBe('ticket_mismatch')

    await q.sql(
      `UPDATE speed_race_tickets SET issued_at = NOW() - INTERVAL '10 minutes' WHERE client_id = $1 AND consumed_at IS NULL`,
      [q.clientId]
    )
    // Waited long enough and claims first, but sends no recording: refused.
    const noRuns = await q.post('/api/speed/finish', { ticket: started.body.ticket, place: 1 })
    expect(noRuns.status).toBe(422)
    expect(noRuns.body.error).toBe('replay_required')
    // A recording that never finishes: refused, and the ticket stays unspent.
    const parked = await q.post('/api/speed/finish', { ticket: started.body.ticket, place: 1, runs: [0, 0, 60 * 200] })
    expect(parked.status).toBe(422)
    expect(parked.body.error).toBe('unfinished_run')
    // The honest recording on the same ticket then counts, paid by its real place
    // even though the claim still says first.
    const run = recordRace('sakura', 'speed', started.body.seed)
    const honest = await q.post('/api/speed/finish', { ticket: started.body.ticket, place: 1, car: 'hayate', runs: run.runs })
    expect(honest.body.counted).toBe(true)
    expect(honest.body.place).toBe(run.place)
    expect(honest.body.gold).toBe(PRIZES[run.place - 1])
    const reused = await q.post('/api/speed/finish', { ticket: started.body.ticket, place: 1, car: 'hayate', runs: run.runs })
    expect(reused.status).toBe(409)
    expect(reused.body.error).toBe('ticket_used')
    const bank1 = (await q.get(`/api/economy?client_id=${encodeURIComponent(q.clientId)}`)).body.bank
    expect(bank1).toBe(bank0 + honest.body.gold)
  }, 60000)
  test('starting a new race voids the previous ticket, even in the same instant', async () => {
    const q = await newPlayer(app.base, 'Parallel')
    const first = await q.post('/api/speed/start', { track: 'sakura', mode: 'speed', total: 6, car: 'hayate' })
    const second = await q.post('/api/speed/start', { track: 'sakura', mode: 'speed', total: 6, car: 'hayate' })
    await q.sql(
      `UPDATE speed_race_tickets SET issued_at = NOW() - INTERVAL '10 minutes' WHERE client_id = $1 AND consumed_at IS NULL`,
      [q.clientId]
    )
    expect((await q.post('/api/speed/finish', { ticket: first.body.ticket, car: 'hayate', runs: [0, 0, 60] })).status).toBe(403)
    const run = recordRace('sakura', 'speed', second.body.seed)
    expect((await q.post('/api/speed/finish', { ticket: second.body.ticket, car: 'hayate', runs: run.runs })).body.counted).toBe(true)

    // Two starts at once: both answer, exactly one ticket is live afterwards.
    const [a, b] = await Promise.all([
      q.post('/api/speed/start', { track: 'neon', mode: 'speed', total: 6, car: 'hayate' }),
      q.post('/api/speed/start', { track: 'neon', mode: 'speed', total: 6, car: 'hayate' }),
    ])
    expect(a.status).toBe(200)
    expect(b.status).toBe(200)
    const { rows } = await q.sql(
      'SELECT count(*)::int AS n FROM speed_race_tickets WHERE client_id = $1 AND consumed_at IS NULL',
      [q.clientId]
    )
    expect(rows[0].n).toBe(1)
  }, 60000)
  test('two finishes of one ticket in the same instant pay once', async () => {
    const q = await newPlayer(app.base, 'Twice')
    const ticket = await start(q)
    const run = recordRace('sakura', 'speed', ticket.seed)
    const body = { ticket: ticket.ticket, car: 'hayate', runs: run.runs }
    const [a, b] = await Promise.all([q.post('/api/speed/finish', body), q.post('/api/speed/finish', body)])
    const counted = [a, b].filter((r) => r.body?.counted)
    expect(counted.length).toBe(1)
    const { rows } = await q.sql('SELECT count(*)::int AS n FROM speed_races WHERE client_id = $1', [q.clientId])
    expect(rows[0].n).toBe(1)
  }, 60000)
  test('nonsense is refused, including a car the player may not drive', async () => {
    for (const body of [
      { track: 'nowhere', mode: 'speed', total: 6, car: 'hayate' },
      { track: 'sakura', mode: 'cheat', total: 6, car: 'hayate' },
      { track: 'sakura', mode: 'speed', total: 9, car: 'hayate' },
      { track: 'sakura', mode: 'speed', total: 1, car: 'hayate' },
      { track: 'sakura', mode: 'trial', total: 6, car: 'hayate' },
      { track: 'sakura', mode: 'speed', total: 6 },
    ]) {
      expect((await p.post('/api/speed/start', body)).status).toBe(400)
    }
    expect((await p.post('/api/speed/start', { track: 'sakura', mode: 'speed', total: 6, car: 'senpu' })).status).toBe(403)
    expect((await p.post('/api/speed/start', { track: 'sakura', mode: 'speed', total: 6, car: 'rocket' })).status).toBe(422)
  })
  test('a stranger and a signed-out caller are refused', async () => {
    expect((await p.post('/api/speed/start', { client_id: 'arc:0x0000000000000000000000000000000000000002', track: 'sakura', mode: 'speed', total: 6, car: 'hayate' })).status).toBe(401)
  })
  test('the day has a limit, taken atomically at the boundary', async () => {
    const q = await newPlayer(app.base, 'Grinder')
    const today = new Date().toISOString().slice(0, 10)
    // Nineteen counted already today: the next race counts, the one after does not.
    await q.sql(
      `INSERT INTO runner_rate (key, window_start, n, last_grant) VALUES ($1, NOW(), 19, 1)
       ON CONFLICT (key) DO UPDATE SET n = 19`,
      [`speedraces:${q.clientId}:${today}`]
    )
    expect((await race(q)).body.counted).toBe(true)
    const over = await race(q)
    expect(over.body.counted).toBe(false)
    expect(over.body.gold).toBe(0)
    const { rows } = await q.sql('SELECT count(*)::int AS n FROM speed_races WHERE client_id = $1', [q.clientId])
    expect(rows[0].n).toBe(1)
  }, 60000)
  test('the economy state still loads (the daily quests count the races)', async () => {
    const { status, body } = await p.get(`/api/economy?client_id=${encodeURIComponent(p.clientId)}`)
    expect(status).toBe(200)
    expect(body.quests.length).toBe(3)
  })
})

describe.skipIf(!enabled)('the official season and the Tet event', () => {
  let app, p
  beforeAll(async () => {
    app = await startApp()
    p = await newPlayer(app.base, 'Seasoner')
  })
  afterAll(() => app.close())

  async function cupRace(player, track, cup) {
    // The autopilot occasionally fails to finish a seed; a fresh ticket is a
    // fresh grid, so retry rather than flake on the recording.
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const started = await player.post('/api/speed/start', { track, mode: 'speed', total: 6, car: 'hayate', difficulty: 'normal' })
      expect(started.status).toBe(200)
      await player.sql(
        `UPDATE speed_race_tickets SET issued_at = NOW() - INTERVAL '10 minutes' WHERE client_id = $1 AND consumed_at IS NULL`,
        [player.clientId]
      )
      const run = recordRace(track, 'speed', started.body.seed, 'hayate', 'normal')
      if (!run.finished) continue
      const done = await player.post('/api/speed/finish', {
        ticket: started.body.ticket, track, mode: 'speed', total: 6, car: 'hayate', difficulty: 'normal', runs: run.runs, cup,
      })
      if (done.body.error !== 'unfinished_run') return done
    }
    throw new Error(`autopilot never finished ${track}`)
  }

  test('the season endpoint carries the calendar, tiers and a summed ranking', async () => {
    const meta = require('../lib/speedMeta')
    const cal = meta.seasonCalendar()
    await p.sql(
      `INSERT INTO speed_online_season (season_key, client_id, name, points, cup_points, weekly_points, races, wins)
       VALUES ($1, $2, $3, 25, 24, 50, 3, 1)
       ON CONFLICT (season_key, client_id) DO UPDATE SET points = 25, cup_points = 24, weekly_points = 50`,
      [cal.current.key, p.clientId, p.name]
    )
    const { status, body } = await p.get(`/api/speed/season?client_id=${encodeURIComponent(p.clientId)}`)
    expect(status).toBe(200)
    expect(body.calendar.current.key).toBe(cal.current.key)
    expect(body.calendar.next.index).toBe(cal.current.index + 1)
    expect(body.mine).toMatchObject({ points: 99, online: 25, cup: 24, weekly: 50 })
    expect(body.rewards[0]).toEqual({ max_rank: 1, gold: 15000, badge: 'champion' })
    expect(body.participation).toEqual({ gold: 500, badge: 'racer' })
    // A season still running pays nothing, and a guest-shaped claim is refused.
    const early = await p.post('/api/speed/season/claim', { season_key: cal.current.key })
    expect(early.status).toBe(422)
    expect(early.body.error).toBe('season_not_ended')
    const bogus = await p.post('/api/speed/season/claim', { season_key: '2026-12' })
    expect(bogus.status).toBe(400)
  }, 60000)

  test('a finished cup scores its best total once; out-of-order stages are ignored', async () => {
    const meta = require('../lib/speedMeta')
    const cal = meta.seasonCalendar()
    const q = await newPlayer(app.base, 'Cupper')
    // Stage 1 before stage 0: the server has no run expecting it.
    const stray = await cupRace(q, 'desert', { id: 'sunset', stage: 1 })
    expect(stray.body).toMatchObject({ counted: true })
    expect(stray.body.cup).toBeNull()
    const stages = []
    for (const [stage, track] of [[0, 'sakura'], [1, 'desert'], [2, 'saigon']]) {
      const done = await cupRace(q, track, { id: 'sunset', stage })
      expect(done.body.counted).toBe(true)
      expect(done.body.cup).toMatchObject({ id: 'sunset', stage })
      stages.push(done.body)
    }
    const total = stages[2].cup.total
    expect(total).toBeGreaterThanOrEqual(3)
    expect(stages[2].cup.seasonDelta).toBe(total)
    expect(stages[2].seasonPoints).toBe(total)
    const { rows } = await q.sql(
      'SELECT cup_points FROM speed_online_season WHERE season_key = $1 AND client_id = $2',
      [cal.current.key, q.clientId]
    )
    expect(Number(rows[0].cup_points)).toBe(total)
    // Running it again can only improve the best, never stack a second cup.
    let secondTotal = null
    for (const [stage, track] of [[0, 'sakura'], [1, 'desert'], [2, 'saigon']]) {
      const done = await cupRace(q, track, { id: 'sunset', stage })
      if (stage === 2) secondTotal = done.body.cup
    }
    expect(secondTotal.seasonDelta).toBe(Math.max(0, secondTotal.total - total))
    const after = await q.sql(
      'SELECT cup_points FROM speed_online_season WHERE season_key = $1 AND client_id = $2',
      [cal.current.key, q.clientId]
    )
    expect(Number(after.rows[0].cup_points)).toBe(Math.max(total, secondTotal.total))
  }, 300000)

  test('the Tet event endpoint previews out of season and never claims for a guest', async () => {
    const meta = require('../lib/speedMeta')
    const { status, body } = await p.get(`/api/speed/event?client_id=${encodeURIComponent(p.clientId)}&preview=1`)
    expect(status).toBe(200)
    expect(body.key).toBe('tet2027')
    expect(body.starts_at).toBe(meta.TET_EVENT.startsAt)
    expect(body.tet_day_at).toBe(meta.TET_EVENT.tetDayAt)
    expect(body.challenges.map((c) => c.id)).toEqual(['tet-saigon-win', 'tet-saigon-drift', 'tet-saigon-trial'])
    if (!body.active) expect(body.preview).toBe(true)
    expect(body.completion_item).toBe('trail_lantern')
  }, 60000)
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

describe('meta: season, mastery, weekly, cup, Tet', () => {
  const meta = require('../lib/speedMeta')
  test('season points need a finish against another signed-in racer', () => {
    expect(meta.seasonPoints({ place: 1, humans: 2, finished: true })).toBe(25)
    expect(meta.seasonPoints({ place: 6, humans: 6, finished: true })).toBe(8)
    expect(meta.seasonPoints({ place: 1, humans: 1, finished: true })).toBe(0)
    expect(meta.seasonPoints({ place: 1, humans: 6, finished: false })).toBe(0)
    expect(meta.seasonPoints({ place: 7, humans: 6, finished: true })).toBe(0)
  })
  test('the official season is six weeks on the shared arcade calendar', () => {
    const s1 = meta.speedSeasonAt(Date.UTC(2026, 11, 25))
    expect(s1).toEqual({ index: 1, key: 's1', start: Date.UTC(2026, 11, 1), end: Date.UTC(2027, 0, 12) })
    expect(s1.end - s1.start).toBe(42 * 86_400_000)
    const cal = meta.seasonCalendar(Date.UTC(2026, 11, 25))
    expect(cal.previous).toBeNull()
    expect(cal.current.key).toBe('s1')
    expect(cal.next).toEqual({ index: 2, key: 's2', start: Date.UTC(2027, 0, 12), end: Date.UTC(2027, 1, 23) })
    // Tet 2027 (06/02) lands inside season 2.
    const tetCal = meta.seasonCalendar(Date.UTC(2027, 1, 6))
    expect(tetCal.current.key).toBe('s2')
    expect(tetCal.previous.key).toBe('s1')
    expect(tetCal.next.key).toBe('s3')
  })
  test('end-of-season rewards follow the rank tiers, nothing for no points', () => {
    expect(meta.seasonRewardFor(1, 900)).toEqual({ gold: 15000, badge: 'champion' })
    expect(meta.seasonRewardFor(3, 700)).toEqual({ gold: 10000, badge: 'gold' })
    expect(meta.seasonRewardFor(10, 500)).toEqual({ gold: 6000, badge: 'gold' })
    expect(meta.seasonRewardFor(11, 480)).toEqual({ gold: 3000, badge: 'silver' })
    expect(meta.seasonRewardFor(100, 60)).toEqual({ gold: 1500, badge: 'bronze' })
    expect(meta.seasonRewardFor(101, 25)).toEqual({ gold: 500, badge: 'racer' })
    expect(meta.seasonRewardFor(1, 0)).toBeNull()
    expect(meta.WEEKLY_SEASON_POINTS).toBe(50)
  })
  test('cup season points only improve on the best cup of the season', () => {
    expect(meta.cupSeasonDelta(0, 24)).toBe(24)
    expect(meta.cupSeasonDelta(24, 30)).toBe(6)
    expect(meta.cupSeasonDelta(24, 18)).toBe(0)
    expect(meta.cupDef('sunset').tracks).toEqual(['sakura', 'desert', 'saigon'])
    expect(meta.cupDef('nope')).toBeNull()
  })
  test('the Tet window wraps mung 1 2027 and challenges judge from replay facts', () => {
    const tet = meta.TET_EVENT
    // 30/01 00:00 to 15/02 00:00 Vietnam time; mung 1 is 06/02.
    expect(tet.startsAt).toBe(Date.UTC(2027, 0, 29, 17))
    expect(tet.endsAt).toBe(Date.UTC(2027, 1, 14, 17))
    expect(tet.tetDayAt).toBe(Date.UTC(2027, 1, 5, 17))
    expect(meta.tetAt(Date.UTC(2026, 11, 25)).active).toBe(false)
    expect(meta.tetAt(tet.tetDayAt).active).toBe(true)
    expect(meta.tetAt(tet.endsAt).active).toBe(false)
    const [win, drift, trial] = tet.challenges
    expect(meta.tetMet(win, { track: 'saigon', mode: 'items', place: 1 })).toBe(true)
    expect(meta.tetMet(win, { track: 'saigon', mode: 'speed', place: 2 })).toBe(false)
    expect(meta.tetMet(win, { track: 'sakura', mode: 'speed', place: 1 })).toBe(false)
    expect(meta.tetMet(drift, { track: 'saigon', mode: 'drift', driftScore: drift.target })).toBe(true)
    expect(meta.tetMet(drift, { track: 'saigon', mode: 'speed', driftScore: 99999 })).toBe(false)
    expect(meta.tetMet(trial, { track: 'saigon', mode: 'trial', timeS: trial.target })).toBe(true)
    expect(meta.tetMet(trial, { track: 'saigon', mode: 'trial', timeS: trial.target + 1 })).toBe(false)
    expect(tet.completionItem).toBe('trail_lantern')
  })
  test('mastery levels climb on races, wins and drift', () => {
    expect(meta.masteryLevel({ races: 0, wins: 0, driftPoints: 0 }).level).toBe(0)
    expect(meta.masteryLevel({ races: 6, wins: 0, driftPoints: 0 }).level).toBe(1)
    expect(meta.masteryLevel({ races: 10, wins: 2, driftPoints: 0 }).level).toBe(2)
    const top = meta.masteryLevel({ races: 100, wins: 20, driftPoints: 20000 })
    expect(top.level).toBe(5)
    expect(top.nextAt).toBeNull()
  })
  test('the weekly challenge rotates by week and judges from the replay facts', () => {
    const a = meta.weeklyAt(Date.UTC(2026, 11, 21, 12)) // a Monday
    const sameWeek = meta.weeklyAt(Date.UTC(2026, 11, 27, 12))
    const nextWeek = meta.weeklyAt(Date.UTC(2026, 11, 28, 12))
    expect(sameWeek.id).toBe(a.id)
    expect(nextWeek.id).not.toBe(a.id)
    expect(a.endsAt).toBeGreaterThan(Date.UTC(2026, 11, 27, 12))
    const win = meta.WEEKLY_CHALLENGES.find((w) => w.kind === 'win')
    expect(meta.weeklyMet(win, { track: win.track, mode: win.mode, place: 1 })).toBe(true)
    expect(meta.weeklyMet(win, { track: win.track, mode: win.mode, place: 2 })).toBe(false)
    expect(meta.weeklyMet(win, { track: 'sakura' === win.track ? 'neon' : 'sakura', mode: win.mode, place: 1 })).toBe(false)
    const drift = meta.WEEKLY_CHALLENGES.find((w) => w.kind === 'drift')
    expect(meta.weeklyMet(drift, { track: drift.track, mode: 'drift', driftScore: drift.target })).toBe(true)
    expect(meta.weeklyMet(drift, { track: drift.track, mode: 'drift', driftScore: drift.target - 1 })).toBe(false)
    const trial = meta.WEEKLY_CHALLENGES.find((w) => w.kind === 'trial')
    expect(meta.weeklyMet(trial, { track: trial.track, mode: 'trial', timeS: trial.target })).toBe(true)
    expect(meta.weeklyMet(trial, { track: trial.track, mode: 'trial', timeS: trial.target + 1 })).toBe(false)
    for (const w of meta.WEEKLY_CHALLENGES) expect(w.reward).toBeLessThanOrEqual(600)
  })
  test('cup points and medal edges', () => {
    expect(meta.cupPoints(1)).toBe(10)
    expect(meta.cupPoints(6)).toBe(1)
    expect(meta.cupMedal(24)).toBe('gold')
    expect(meta.cupMedal(23)).toBe('silver')
    expect(meta.cupMedal(18)).toBe('silver')
    expect(meta.cupMedal(12)).toBe('bronze')
    expect(meta.cupMedal(11)).toBeNull()
  })
  test('the two new tracks are registered everywhere the server looks', () => {
    const { TRACK_INFO, pointAtArc } = require('../lib/speedTracks')
    const { offlinePrize } = require('../lib/speedRewards')
    for (const id of ['desert', 'snow']) {
      expect(TRACK_INFO[id].length).toBeGreaterThan(1500)
      const p = pointAtArc(id, TRACK_INFO[id].length / 2)
      expect(Number.isFinite(p.x) && Number.isFinite(p.z)).toBe(true)
      // Longer races pay more than Sakura, capped by the same daily allowance.
      expect(offlinePrize({ track: id, mode: 'speed', place: 1, difficulty: 'normal' }))
        .toBeGreaterThan(offlinePrize({ track: 'sakura', mode: 'speed', place: 1, difficulty: 'normal' }))
    }
    expect(engine.TRACK_IDS).toEqual(expect.arrayContaining(['sakura', 'neon', 'saigon', 'desert', 'snow']))
  })
})
