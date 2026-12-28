// Mochi Speed online rooms: the pure rules, plus the route driven against a fake
// database (the SQL is pattern-matched, so this proves the relay logic, not Postgres).
// Runs with `node --test backend/test/speedroom.test.js` and under bun test alike.
const { test, describe } = require('node:test')
const assert = require('node:assert/strict')
const lib = require('../lib/speedRoom')
const { pointAtArc, TRACK_INFO } = require('../lib/speedTracks')

const {
  cleanLook,
  cleanState,
  acceptState,
  cleanBotStates,
  cleanItemEvent,
  acceptItemEvent,
  ownedLook,
  computeResults,
  verifiedResults,
  raceKeyOf,
  advanceRoom,
  applyAction,
  newRoom,
  newPlayer,
  snapshotRoom,
  makeCode,
  hashToken,
  seatForToken,
  hitLimit,
  CODE_ALPHABET,
} = lib

const state = (over = {}) => ({
  t: 10, x: 0, z: 0, h: 0, vx: 10, vz: 0, dist: 100, lap: 0, drift: false, tier: 0,
  boost: false, nitroOn: false, shield: false, item: null, finished: false, finishTime: null,
  ...over,
})
const player = (seat, over = {}) => ({
  seat,
  ...newPlayer({ name: seat, look: null, tokenHash: hashToken('x'.repeat(64)), now: 1000 }),
  ...over,
})

describe('cleanLook', () => {
  test('a full garage look passes through', () => {
    const look = {
      car: 'kiriko', paint: 'pt_gold_leaf', stripe: '#343A40',
      livery: { stripes: 'twin', colour: '#FFD23A', number: 7 },
      finishStyle: 'chrome', glass: 'smoke', underglow: '#19e3ff',
    }
    assert.deepEqual(cleanLook(look), {
      ...look, stripe: '#343a40', livery: { stripes: 'twin', colour: '#ffd23a', number: 7 },
      driver: lib.DEFAULT_LOOK.driver,
    })
  })
  test('logo decals pass through', () => {
    for (const stripes of ['arc', 'usdc']) {
      assert.equal(cleanLook({ livery: { stripes, colour: '#69db7c', number: 17 } }).livery.stripes, stripes)
    }
  })
  test('rubbish falls back field by field, never an error', () => {
    assert.deepEqual(cleanLook(null), lib.DEFAULT_LOOK)
    assert.deepEqual(cleanLook('x'), lib.DEFAULT_LOOK)
    const look = cleanLook({
      car: 'rocket', paint: 'red;}', stripe: 'none', livery: { stripes: 'flames', colour: 'blue', number: 100 },
      finishStyle: 'sparkly', glass: 'Dark!', underglow: 'none',
    })
    assert.equal(look.car, 'hayate')
    assert.equal(look.paint, lib.DEFAULT_LOOK.paint)
    assert.equal(look.stripe, lib.DEFAULT_LOOK.stripe)
    assert.deepEqual(look.livery, { stripes: 'none', colour: '#ffffff', number: 0 })
    assert.equal(look.finishStyle, 'gloss')
    assert.equal(look.glass, 'clear')
    assert.equal(look.underglow, 'none')
  })
  test('a driver look is validated against the real catalogues, slot by slot', () => {
    const look = cleanLook({
      driver: { hero: 'ezgi', costume: 'cs_chef_mochi', head: 'ac_wizard_hat', back: 'ac_angel_wings', face: 'ac_cyber_visor', pet: 'pet_cat' },
    })
    assert.deepEqual(look.driver, {
      hero: 'ezgi', costume: 'cs_chef_mochi', head: 'ac_wizard_hat', back: 'ac_angel_wings', face: 'ac_cyber_visor', pet: 'pet_cat',
    })
    // Wrong slot, invented ids and a trail where a pet belongs all become null.
    const bad = cleanLook({ driver: { hero: 'nobody', costume: 'cs_nope', head: 'ac_angel_wings', back: 42, pet: 'trail_gold' } })
    assert.deepEqual(bad.driver, lib.DEFAULT_LOOK.driver)
    // An older client sends no driver at all and still gets in.
    assert.deepEqual(cleanLook({ car: 'oni' }).driver, lib.DEFAULT_LOOK.driver)
  })
  test('every garage car is accepted', () => {
    assert.equal(lib.CARS.size, 37)
    assert.equal(lib.FREE_CARS.length, 21)
    assert.equal(lib.SPECIAL_CARS.length, 16)
    for (const car of lib.CARS) assert.equal(cleanLook({ car }).car, car)
  })
  test('a guest is dressed down to the free garage', () => {
    const look = ownedLook({
      car: 'senpu', paint: 'pt_gold_leaf', stripe: 'pt_candy_red', underglow: '#19e3ff',
      driver: { hero: 'ezgi', costume: 'cs_chef_mochi', head: 'ac_wizard_hat', back: 'ac_angel_wings', face: 'ac_cyber_visor', pet: 'pet_cat' },
    }, new Set())
    assert.equal(look.car, 'hayate')
    assert.equal(look.paint, lib.DEFAULT_LOOK.paint)
    assert.equal(look.stripe, lib.DEFAULT_LOOK.stripe)
    assert.equal(look.underglow, '#19e3ff', 'a plain colour is free')
    assert.deepEqual(look.driver, { hero: 'ezgi', costume: null, head: null, back: null, face: null, pet: null })
  })
  test('what was bought is worn; what was not is not', () => {
    const owned = new Set(['car_senpu', 'pt_gold_leaf', 'cs_chef_mochi', 'pet_cat'])
    const look = ownedLook({
      car: 'senpu', paint: 'pt_gold_leaf',
      driver: { costume: 'cs_chef_mochi', head: 'ac_wizard_hat', pet: 'pet_cat' },
    }, owned)
    assert.equal(look.car, 'senpu')
    assert.equal(look.paint, 'pt_gold_leaf')
    assert.equal(look.driver.costume, 'cs_chef_mochi')
    assert.equal(look.driver.head, null)
    assert.equal(look.driver.pet, 'pet_cat')
    // An invented premium id is not a paint anyone can own.
    assert.equal(ownedLook({ paint: 'pt_invented' }, owned).paint, lib.DEFAULT_LOOK.paint)
  })
})

describe('cleanState', () => {
  test('a believable snapshot is kept, extra fields dropped', () => {
    const cleaned = cleanState({ ...state({ item: 'rocket', drift: true }), cheat: 1 })
    assert.equal(cleaned.item, 'rocket')
    assert.equal(cleaned.drift, true)
    assert.equal('cheat' in cleaned, false)
  })
  test('absurd values are refused whole', () => {
    for (const bad of [
      null, 'x', {}, state({ x: 2001 }), state({ z: -2001 }), state({ vx: 81 }),
      state({ dist: -1 }), state({ dist: 20001 }), state({ lap: 10 }), state({ tier: 4 }),
      state({ x: NaN }), state({ dist: '100' }),
    ]) assert.equal(cleanState(bad), null, JSON.stringify(bad))
  })
  test('an unknown item becomes no item; a finish needs a believable time', () => {
    assert.equal(cleanState(state({ item: 'banana' })).item, null)
    assert.equal(cleanState(state({ finished: true, finishTime: 49 })), null)
    assert.equal(cleanState(state({ finished: true, finishTime: 401 })), null)
    assert.equal(cleanState(state({ finished: true, finishTime: 95.5 })).finishTime, 95.5)
    assert.equal(cleanState(state({ finishTime: 95 })).finishTime, null)
  })
})

describe('acceptState', () => {
  const goAt = 100_000
  const onTrack = (dist, over = {}) => {
    const at = pointAtArc('sakura', dist)
    return cleanState(state({ x: at.x, z: at.z, dist, lap: Math.min(4, Math.floor(dist / TRACK_INFO.sakura.length) + (dist > 0 ? 1 : 0)), ...over }))
  }
  test('ground covered is capped by the clock since the green light', () => {
    const ctx = { now: goAt + 10_000, goAt, status: 'racing', track: 'sakura' }
    assert.equal(acceptState(null, null, onTrack(600, { t: 10 }), ctx), true)
    assert.equal(acceptState(null, null, onTrack(68 * 10 + 31, { t: 10 }), ctx), false)
  })
  test('a teleport is refused, honest movement is not', () => {
    const prev = onTrack(100, { t: 10 })
    const ctx = { now: goAt + 10_250, goAt, status: 'racing', track: 'sakura' }
    assert.equal(acceptState(prev, goAt + 10_000, onTrack(115, { t: 10.25 }), ctx), true)
    assert.equal(acceptState(prev, goAt + 10_000, onTrack(500, { t: 10.25 }), ctx), false)
    // No +20 m gift per sync: 30 m in a quarter second is already too far.
    assert.equal(acceptState(prev, goAt + 10_000, onTrack(130, { t: 10.25 }), ctx), false)
  })
  test('position and claimed distance must agree on the track', () => {
    const ctx = { now: goAt + 60_000, goAt, status: 'racing', track: 'sakura' }
    const parked = onTrack(0, { t: 60, dist: 3000, lap: 3 })
    assert.equal(acceptState(null, null, parked, ctx), false, 'dist 3000 from the grid is a lie')
    const offRoad = cleanState(state({ t: 60, x: 0, z: 0, dist: 100, lap: 1 }))
    assert.equal(acceptState(null, null, offRoad, ctx), false)
  })
  test('progress never runs backwards and a stale snapshot is refused', () => {
    const prev = onTrack(1000, { t: 30 })
    const ctx = { now: goAt + 31_000, goAt, status: 'racing', track: 'sakura' }
    assert.equal(acceptState(prev, goAt + 30_000, onTrack(900, { t: 31 }), ctx), false)
    assert.equal(acceptState(prev, goAt + 30_000, onTrack(1040, { t: 29 }), ctx), false, 'older than the last state')
    assert.equal(acceptState(prev, goAt + 30_000, onTrack(1040, { t: 31 }), ctx), true)
  })
  test('the countdown is the grid: no distance, lap, speed or finish can be claimed', () => {
    const ctx = { now: goAt - 2000, goAt, status: 'countdown', track: 'sakura' }
    assert.equal(acceptState(null, null, onTrack(0, { t: -2, vx: 0 }), ctx), true)
    assert.equal(acceptState(null, null, onTrack(200, { t: -2 }), ctx), false)
    assert.equal(acceptState(null, null, onTrack(0, { t: -2, vx: 30 }), ctx), false)
    assert.equal(acceptState(null, null, onTrack(0, { t: -2, lap: 1 }), ctx), false)
  })
  test('a finish needs the whole race: distance, laps, time and the server clock', () => {
    const raceDist = TRACK_INFO.sakura.length * 3
    const fin = (over) => onTrack(raceDist + 5, { t: 95, lap: 4, finished: true, finishTime: 95, ...over })
    const ctx = { now: goAt + 95_000, goAt, status: 'racing', track: 'sakura' }
    assert.equal(acceptState(null, null, fin({}), ctx), true)
    assert.equal(acceptState(null, null, fin({ dist: 0, lap: 0 }), ctx), false, 'finished at dist 0')
    assert.equal(acceptState(null, null, fin({ lap: 2 }), ctx), false)
    assert.equal(acceptState(null, null, fin({ finishTime: 60, t: 95 }), ctx), false, 'faster than the track allows')
    assert.equal(acceptState(null, null, fin({}), { ...ctx, now: goAt + 80_000 }), false, 'server clock says not yet')
    assert.equal(acceptState(null, null, fin({}), { ...ctx, status: 'lobby' }), false)
    // Once finished, always finished with the same time.
    const done = fin({})
    assert.equal(acceptState(done, goAt + 95_000, onTrack(raceDist + 40, { t: 96, lap: 4 }), { ...ctx, now: goAt + 96_000 }), false)
    assert.equal(acceptState(done, goAt + 95_000, fin({ t: 110 }), { ...ctx, now: goAt + 110_000 }), true)
  })
})

describe('bots and item events', () => {
  const goAt = 100_000
  const onTrack = (dist, over = {}) => {
    const at = pointAtArc('sakura', dist)
    return { x: at.x, z: at.z, dist, lap: Math.floor(dist / TRACK_INFO.sakura.length) + 1, t: 100, ...over }
  }
  const ctx = { now: 200_000, goAt, status: 'racing', track: 'sakura', expectedBots: 4 }
  test('bots are the agreed grid fillers, cleaned, deduplicated and capped', () => {
    const bots = cleanBotStates(
      [
        { id: 'bot-0', ...state(onTrack(1000)) },
        { id: 'bot-0', ...state(onTrack(1010)) },
        { id: 'bot-9', ...state(onTrack(1000)) },
        { id: 'fake', ...state(onTrack(1000)) },
        { ...state(onTrack(1000)) },
      ],
      [], null, ctx
    )
    assert.deepEqual(bots.map((b) => b.id), ['bot-0'])
    const many = cleanBotStates(
      Array.from({ length: 9 }, (_, i) => ({ id: `bot-${i}`, ...state(onTrack(1000)) })),
      [], null, { ...ctx, expectedBots: 6 }
    )
    assert.equal(many.length, 6)
    assert.equal(cleanBotStates([{ id: 'bot-0', ...state(onTrack(1000)) }], [], null, { ...ctx, expectedBots: 0 }).length, 0)
    assert.equal(cleanBotStates('x', [], null, ctx), null)
  })
  test('a teleporting bot keeps its previous snapshot', () => {
    const prev = [{ id: 'bot-0', ...cleanState(state(onTrack(1000))) }]
    const bots = cleanBotStates([{ id: 'bot-0', ...state(onTrack(1900)) }], prev, 199_900, ctx)
    assert.equal(bots[0].dist, 1000)
  })
  test('item events need a known kind and a sane place', () => {
    assert.deepEqual(
      cleanItemEvent({ id: 'e1', kind: 'bomb', x: 1, z: 2, h: 0.5, t: 30, extra: 1 }),
      { id: 'e1', kind: 'bomb', x: 1, z: 2, h: 0.5, t: 30 }
    )
    assert.equal(cleanItemEvent({ id: 'e1', kind: 'shield', x: 0, z: 0, h: 0, t: 1 }), null)
    assert.equal(cleanItemEvent({ id: 'e1', kind: 'rocket', x: 5000, z: 0, h: 0, t: 1 }), null)
    assert.equal(cleanItemEvent(null), null)
  })
  test('item spam is refused: mode, place, clock, resend, gap and quota', () => {
    const at = pointAtArc('sakura', 1000)
    const me = player('a', { state: cleanState(state({ x: at.x, z: at.z, dist: 1000, lap: 1, t: 100 })) })
    const ev = (id, over = {}) => cleanItemEvent({ id, kind: 'bomb', x: at.x, z: at.z, h: 0, t: 100, ...over })
    const itemCtx = { now: 200_000, goAt, status: 'racing', mode: 'items' }
    assert.equal(acceptItemEvent(me, ev(1), { ...itemCtx, mode: 'speed' }), false, 'no items in speed mode')
    assert.equal(acceptItemEvent(me, ev(1, { x: at.x + 500 }), itemCtx), false, 'nowhere near the sender')
    assert.equal(acceptItemEvent(me, ev(1, { t: 40 }), itemCtx), false, 'not this moment of the race')
    assert.equal(acceptItemEvent(me, ev(1), itemCtx), true)
    assert.equal(me.itemQueue[0].id, 1, 'the server issues the sequence')
    assert.equal(acceptItemEvent(me, ev(1), { ...itemCtx, now: 202_000 }), false, 'a resend is a duplicate')
    assert.equal(acceptItemEvent(me, ev(2), { ...itemCtx, now: 200_500 }), false, 'inside the gap')
    assert.equal(acceptItemEvent(me, ev(2), { ...itemCtx, now: 201_100 }), true)
    assert.equal(me.itemQueue.length, 2, 'queued, not overwritten')
    assert.ok(me.itemQueue[1].relayFrom > me.itemQueue[0].relayFrom, 'each event gets its own relay window')
    me.itemCount = lib.ITEMS_PER_RACE
    assert.equal(acceptItemEvent(me, ev(3), { ...itemCtx, now: 205_000 }), false, 'over the race quota')
  })
})

describe('results', () => {
  test('finishers by time, then the rest by ground covered', () => {
    const players = [
      player('a', { state: cleanState(state({ dist: 3000 })) }),
      player('b', { state: cleanState(state({ finished: true, finishTime: 110, dist: 5400 })) }),
      player('c', { state: cleanState(state({ finished: true, finishTime: 95, dist: 5400 })) }),
      player('d', { state: null }),
    ]
    assert.deepEqual(computeResults(players), [
      { seat: 'c', name: 'c', place: 1, time: 95, finished: true },
      { seat: 'b', name: 'b', place: 2, time: 110, finished: true },
      { seat: 'a', name: 'a', place: 3, time: null, finished: false },
      { seat: 'd', name: 'd', place: 4, time: null, finished: false },
    ])
  })
})

describe('advanceRoom', () => {
  test('stale lobby players drop out and the host passes to the earliest left', () => {
    const room = newRoom('host', 0)
    const players = [
      player('host', { joinedAt: 0, lastSeen: 0 }),
      player('guest', { joinedAt: 100, lastSeen: 25_000 }),
      player('late', { joinedAt: 200, lastSeen: 25_000 }),
    ]
    const { removed } = advanceRoom(room, players, 25_000)
    assert.deepEqual(removed, ['host'])
    assert.equal(room.host, 'guest')
    assert.deepEqual(players.map((p) => p.seat), ['guest', 'late'])
  })
  test('the countdown turns into the race at the green light', () => {
    const room = { ...newRoom('host', 0), status: 'countdown', goAt: 10_000 }
    const players = [player('host', { lastSeen: 10_000 })]
    advanceRoom(room, players, 9_999)
    assert.equal(room.status, 'countdown')
    advanceRoom(room, players, 10_000)
    assert.equal(room.status, 'racing')
  })
  test('a silent host mid-race is replaced by the earliest connected player', () => {
    const room = { ...newRoom('host', 0), status: 'racing', goAt: 0 }
    const players = [
      player('host', { joinedAt: 0, lastSeen: 0, botStates: [{ id: 'bot1', ...cleanState(state()) }], botAt: 0 }),
      player('away', { joinedAt: 50, lastSeen: 0 }),
      player('guest', {
        joinedAt: 100, lastSeen: 10_000,
        botStates: [{ id: 'stale', ...cleanState(state()) }], botAt: 5_000,
      }),
    ]
    const { clearedBots } = advanceRoom(room, players, 10_000)
    assert.equal(room.host, 'guest')
    assert.equal(clearedBots, 'guest', 'the route must write the new host seat back')
    assert.deepEqual(players[2].botStates, [], 'empty until the new host syncs as host')
    assert.equal(players[2].botAt, null)
    assert.equal(snapshotRoom('ABC234', room, players, 10_000).botStates.length, 0)
    assert.equal(players.length, 3, 'nobody is removed mid-race')
  })
  test('the race ends when everyone finished, on the grace clock, or at six minutes', () => {
    const done = (players, now) => {
      const room = { ...newRoom('a', 0), status: 'racing', goAt: 0 }
      advanceRoom(room, players, now)
      return room
    }
    const fin = (seat, time) => player(seat, { lastSeen: 200_000, state: cleanState(state({ finished: true, finishTime: time, dist: 5400 })) })
    assert.equal(done([fin('a', 90)], 95_000).status, 'done')
    const grace = done([fin('a', 90), player('b', { lastSeen: 200_000, state: cleanState(state({ dist: 4000 })) })], 110_000)
    assert.equal(grace.status, 'done')
    assert.equal(grace.results[1].seat, 'b')
    assert.equal(done([player('a', { lastSeen: 400_000 })], 360_001).status, 'done')
    assert.equal(done([player('a', { lastSeen: 100_000 })], 100_000).status, 'racing')
  })
  test('a silent host after the finish hands over, so again has a host who is here', () => {
    const room = { ...newRoom('host', 0), status: 'done', goAt: 0 }
    const players = [
      player('host', { joinedAt: 0, lastSeen: 0 }),
      player('guest', { joinedAt: 100, lastSeen: 50_000 }),
    ]
    advanceRoom(room, players, 50_000)
    assert.equal(room.host, 'guest')
    assert.equal(applyAction(room, players, 'guest', { action: 'again' }, 50_000).error, undefined)
    assert.equal(room.status, 'lobby')
  })
  test('a disconnected racer is DNF and does not hold the finish open', () => {
    const room = { ...newRoom('a', 0), status: 'racing', goAt: 0 }
    const players = [
      player('a', { lastSeen: 100_000, state: cleanState(state({ finished: true, finishTime: 95, dist: 4500, lap: 4 })) }),
      player('gone', { lastSeen: 0, state: cleanState(state({ dist: 2000 })) }),
    ]
    advanceRoom(room, players, 100_000)
    assert.equal(room.status, 'done')
    assert.deepEqual(room.results.map((r) => [r.seat, r.finished]), [['a', true], ['gone', false]])
  })
})

describe('applyAction', () => {
  const lobby = () => {
    const room = newRoom('host', 0)
    const players = [player('host', { joinedAt: 0 }), player('guest', { joinedAt: 100 })]
    return { room, players }
  }
  test('only the host configures and starts; start sets seed, green light and laps', () => {
    const { room, players } = lobby()
    assert.equal(applyAction(room, players, 'guest', { action: 'config', track: 'neon' }, 1000).error, 'not_host')
    applyAction(room, players, 'host', { action: 'config', track: 'neon', mode: 'items', bots: false }, 1000)
    assert.deepEqual([room.track, room.mode, room.bots], ['neon', 'items', false])
    applyAction(room, players, 'host', { action: 'config', track: 'moon', mode: 'chaos', bots: 'yes' }, 1000)
    assert.deepEqual([room.track, room.mode, room.bots], ['neon', 'items', false], 'invalid config is ignored')
    applyAction(room, players, 'host', { action: 'config', track: 'saigon' }, 1000)
    assert.equal(room.track, 'saigon', 'the third track is a valid host pick')
    assert.equal(applyAction(room, players, 'guest', { action: 'start' }, 2000).error, 'not_host')
    // Nobody is dragged in unready: a present guest who has not readied blocks the start.
    for (const p of players) p.lastSeen = 2000
    assert.equal(applyAction(room, players, 'host', { action: 'start' }, 2000, { seed: 42 }).error, 'not_ready')
    assert.equal(room.status, 'lobby')
    // A silent seat does not block the room: the start below goes through.
    players[1].lastSeen = 2000 - 60_000
    players[0].state = cleanState(state())
    for (const p of players) { p.botStates = [{ id: 'bot1', ...cleanState(state()) }]; p.botAt = 1500 }
    const started = applyAction(room, players, 'host', { action: 'start' }, 2000, { seed: 42 })
    assert.deepEqual(started.removed, ['guest'], 'the stale unready seat is removed, not dragged in')
    assert.deepEqual(players.map((p) => p.seat), ['host'])
    assert.equal(room.status, 'countdown')
    assert.equal(room.seed, 42)
    assert.equal(room.goAt, 2000 + 4200)
    assert.equal(room.laps, 3)
    assert.equal(players[0].state, null)
    assert.deepEqual(players.map((p) => [p.botStates, p.botAt]), [[[], null]],
      'start clears every seat\'s bots')
    assert.equal(applyAction(room, players, 'host', { action: 'start' }, 3000).error, 'bad_status')
  })
  test('ready, look and chat, with the chat gap enforced', () => {
    const { room, players } = lobby()
    applyAction(room, players, 'guest', { action: 'ready', ready: true }, 1000)
    assert.equal(players[1].ready, true)
    applyAction(room, players, 'guest', { action: 'look', look: { car: 'oni', paint: '#123456' } }, 1000)
    assert.equal(players[1].look.car, 'oni')
    assert.equal(applyAction(room, players, 'guest', { action: 'chat', kind: 8 }, 10_000).error, 'bad_chat')
    applyAction(room, players, 'guest', { action: 'chat', kind: 3 }, 10_000, { chatId: 'c1' })
    assert.deepEqual(players[1].chat, { id: 'c1', kind: 3, at: 10_000 })
    assert.equal(applyAction(room, players, 'guest', { action: 'chat', kind: 3 }, 11_000).error, 'slow_down')
    assert.equal(applyAction(room, players, 'guest', { action: 'chat', kind: 3 }, 11_500).error, undefined)
    assert.equal(applyAction(room, players, 'guest', { action: 'dance' }, 13_000).error, 'bad_action')
  })
  test('leave passes the host on, and the last leave empties the room', () => {
    const { room, players } = lobby()
    players[1].botStates = [{ id: 'bot1', ...cleanState(state()) }]
    players[1].botAt = 900
    assert.deepEqual(applyAction(room, players, 'host', { action: 'leave' }, 1000),
      { removed: ['host'], empty: false, clearedBots: 'guest' })
    assert.equal(room.host, 'guest')
    assert.deepEqual(players[0].botStates, [], 'the new host starts with no bots')
    assert.equal(players[0].botAt, null)
    assert.deepEqual(applyAction(room, players, 'guest', { action: 'leave' }, 1000), { removed: ['guest'], empty: true })
    assert.equal(room.host, null)
  })
  test('again returns a finished room to the lobby, reset', () => {
    const { room, players } = lobby()
    room.status = 'done'
    room.results = [{ seat: 'host', name: 'host', place: 1, time: 90, finished: true }]
    room.seed = 7
    room.goAt = 5000
    players[0].ready = true
    players[0].state = cleanState(state({ finished: true, finishTime: 90, dist: 5400 }))
    for (const p of players) { p.botStates = [{ id: 'bot1', ...cleanState(state()) }]; p.botAt = 8000 }
    assert.equal(applyAction(room, players, 'guest', { action: 'again' }, 9000).error, 'not_host')
    applyAction(room, players, 'host', { action: 'again' }, 9000)
    assert.equal(room.status, 'lobby')
    assert.equal(room.results, null)
    assert.equal(room.seed, null)
    assert.equal(room.goAt, null)
    assert.equal(players[0].ready, false)
    assert.equal(players[0].state, null)
    assert.deepEqual(players.map((p) => [p.botStates, p.botAt]), [[[], null], [[], null]],
      'again clears every seat\'s bots')
  })
})

describe('snapshot, codes, tokens, limits', () => {
  test('the snapshot carries the contract shape and no secrets', () => {
    const room = { ...newRoom('host', 0), status: 'racing', goAt: 0, seed: 5 }
    const host = player('host', {
      lastSeen: 10_000,
      chat: { id: 'c1', kind: 2, at: 9_000 },
      itemQueue: [{ id: 3, clientId: 9, kind: 'bomb', x: 1, z: 2, h: 0, t: 5, at: 9_500, relayFrom: 9_500 }],
      botStates: [{ id: 'bot1', ...cleanState(state()) }],
      botAt: 9_900,
    })
    const guest = player('guest', {
      joinedAt: 2000, lastSeen: 0,
      botStates: [{ id: 'fake', ...cleanState(state()) }], botAt: 9_900,
    })
    const snap = snapshotRoom('ABC234', room, [guest, host], 10_000)
    assert.deepEqual(Object.keys(snap).sort(), [
      'autoStartAt', 'botStates', 'bots', 'code', 'goAt', 'host', 'laps', 'mode', 'players', 'public', 'results', 'seed', 'status', 'track',
    ])
    assert.deepEqual(Object.keys(snap.players[0]).sort(), [
      'chat', 'connected', 'finishTime', 'finished', 'host', 'itemEvent', 'itemEvents', 'look', 'name', 'ready', 'seat', 'state',
    ])
    assert.equal(snap.players[0].seat, 'host', 'seated in join order')
    assert.equal(snap.players[0].host, true)
    assert.equal(snap.players[0].connected, true)
    assert.equal(snap.players[1].connected, false)
    assert.deepEqual(snap.botStates.map((b) => b.id), ['bot1'], "bots come from the host's seat only")
    assert.deepEqual(snap.players[0].chat, { id: 'c1', kind: 2, at: 9_000 })
    assert.deepEqual(snap.players[0].itemEvent, { id: 3, seq: 3, clientId: 9, kind: 'bomb', x: 1, z: 2, h: 0, t: 5 })
    assert.deepEqual(snap.players[0].itemEvents, [snap.players[0].itemEvent])
    assert.equal(JSON.stringify(snap).includes('tokenHash'), false)
    assert.equal(JSON.stringify(snap).includes('owner'), false)
    // clientId (the sender's own event id) is relayed on purpose now: the
    // WebSocket relay delivers the same event under it and receivers dedupe
    // across transports. It is a counter, not a secret.
    const later = snapshotRoom('ABC234', room, [host], 40_000)
    assert.equal(later.players[0].chat, null, 'old chat stops relaying')
    assert.equal(later.players[0].itemEvent, null, 'old item events stop relaying')
  })
  test('codes use the unambiguous alphabet', () => {
    assert.equal(/[01OIL]/.test(CODE_ALPHABET), false)
    let i = 0
    const code = makeCode(() => (i += 7) % CODE_ALPHABET.length)
    assert.match(code, /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/)
  })
  test('a token seats only its owner', () => {
    const token = 'a'.repeat(64)
    const players = [player('one', { tokenHash: hashToken(token) }), player('two')]
    assert.equal(seatForToken(players, token), 'one')
    assert.equal(seatForToken(players, 'b'.repeat(64)), null)
    assert.equal(seatForToken(players, 'short'), null)
    assert.equal(seatForToken(players, null), null)
  })
  test('the sliding window limit trips and then clears', () => {
    const map = new Map()
    assert.equal(hitLimit(map, 'ip', 2, 1000, 0), false)
    assert.equal(hitLimit(map, 'ip', 2, 1000, 100), false)
    assert.equal(hitLimit(map, 'ip', 2, 1000, 200), true)
    assert.equal(hitLimit(map, 'ip', 2, 1000, 5000), false)
  })
})

// ------------------------------------------------------------- the route --
// The route is loaded with express, the database and the session check stubbed, then
// driven handler by handler. The fake database pattern-matches the route's SQL and
// clones rows in and out, like Postgres would.
const Module = require('node:module')

const store = {
  rooms: new Map(),
  players: new Map(),
  profiles: new Map([['arc:abc123', 'Makoto']]),
  inventory: new Map([['arc:abc123', ['car_senpu', 'pt_gold_leaf', 'pet_cat']]]),
  rate: new Map(),
  season: [],
}
const clone = (v) => JSON.parse(JSON.stringify(v))
const staleCodes = () => {
  const cutoff = Date.now() - 2 * 60 * 60_000
  return [...store.rooms.entries()]
    .filter(([code, r]) => r.updatedAt < cutoff &&
      ![...store.players.entries()].some(([k, p]) => k.startsWith(code + ':') && p.updatedAt >= cutoff))
    .map(([code]) => code)
}
async function fakeDbQuery(sql, params = []) {
  const q = sql.replace(/\s+/g, ' ')
  if (q.startsWith('CREATE TABLE') || q.startsWith('CREATE INDEX')) return { rows: [] }
  if (q.startsWith('INSERT INTO runner_rate')) {
    // The database-backed limiter (lib/limits.js): one counter row per key.
    const prev = store.rate.get(params[0])
    const fresh = !prev || prev.at < Date.now() - params[1] * 1000
    const row = fresh ? { n: 1, at: Date.now() } : { n: prev.n + 1, at: prev.at }
    store.rate.set(params[0], row)
    return { rows: [{ n: row.n }] }
  }
  if (q.startsWith('DELETE FROM runner_rate')) return { rows: [] }
  if (q.startsWith('SELECT code FROM speed_rooms')) {
    // Matchmaking candidates: public lobby rooms, newest first.
    const rows = [...store.rooms.entries()]
      .filter(([, r]) => r.data.public === true && r.data.status === 'lobby' && r.updatedAt > Date.now() - 10 * 60_000)
      .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
      .slice(0, 8)
      .map(([code]) => ({ code }))
    return { rows }
  }
  if (q.startsWith('SELECT name, points, races, wins, client_id FROM speed_online_season')) {
    return { rows: store.season.filter((r) => r.season_key === params[0]) }
  }
  if (q.startsWith('SELECT name, points, races, wins FROM speed_online_season')) {
    return { rows: store.season.filter((r) => r.season_key === params[0] && r.client_id === params[1]) }
  }
  if (q.startsWith('SELECT count(*)::int AS n FROM speed_online_season')) {
    return { rows: [{ n: store.season.filter((r) => r.season_key === params[0] && r.points > params[1]).length }] }
  }
  if (q.startsWith('DELETE FROM speed_room_players WHERE code IN')) {
    for (const code of staleCodes()) {
      for (const k of [...store.players.keys()]) if (k.startsWith(code + ':')) store.players.delete(k)
    }
    return { rows: [] }
  }
  if (q.startsWith('DELETE FROM speed_rooms WHERE code IN')) {
    for (const code of staleCodes()) store.rooms.delete(code)
    return { rows: [] }
  }
  if (q.startsWith('INSERT INTO speed_rooms')) {
    if (store.rooms.has(params[0])) return { rows: [] }
    store.rooms.set(params[0], { data: JSON.parse(params[1]), updatedAt: Date.now() })
    return { rows: [{ code: params[0] }] }
  }
  if (q.startsWith('INSERT INTO speed_room_players')) {
    const key = `${params[0]}:${params[1]}`
    const existing = store.players.get(key)
    // Conditional on the revision read: a stale writer gets no row back.
    if (existing && (existing.data.rev || 0) !== params[3]) return { rows: [] }
    store.players.set(key, { data: JSON.parse(params[2]), updatedAt: Date.now() })
    return { rows: [{ seat: params[1] }] }
  }
  if (q.startsWith('SELECT r.data AS room')) {
    const room = store.rooms.get(params[0])
    if (!room) return { rows: [] }
    const players = [...store.players.entries()]
      .filter(([k]) => k.startsWith(params[0] + ':'))
      .map(([k, p]) => ({ seat: k.split(':')[1], data: clone(p.data) }))
    // pg hands json_agg back parsed; the Surf gateway may hand it back as a string.
    // Returning the string here proves the route's parser tolerates both.
    return { rows: [{ room: clone(room.data), players: JSON.stringify(players) }] }
  }
  if (q.startsWith('UPDATE speed_rooms')) {
    const room = store.rooms.get(params[0])
    if (!room || (room.data.rev || 0) !== params[2]) return { rows: [] }
    room.data = JSON.parse(params[1])
    room.updatedAt = Date.now()
    return { rows: [{ code: params[0] }] }
  }
  if (q.startsWith('DELETE FROM speed_rooms WHERE code = $1')) {
    const room = store.rooms.get(params[0])
    if (!room || (room.data.rev || 0) !== params[1]) return { rows: [] }
    store.rooms.delete(params[0])
    return { rows: [{ code: params[0] }] }
  }
  if (q.startsWith('DELETE FROM speed_room_players p')) {
    for (const [k, v] of [...store.players.entries()]) {
      if (v.updatedAt < Date.now() - 2 * 60 * 60_000 && !store.rooms.has(k.split(':')[0])) store.players.delete(k)
    }
    return { rows: [] }
  }
  if (q.startsWith('DELETE FROM speed_room_players WHERE code = $1 AND seat')) {
    const key = `${params[0]}:${params[1]}`
    const existing = store.players.get(key)
    if (!existing || (existing.data.rev || 0) !== params[2]) return { rows: [] }
    store.players.delete(key)
    return { rows: [{ seat: params[1] }] }
  }
  if (q.startsWith('DELETE FROM speed_room_players WHERE code = $1')) {
    for (const k of [...store.players.keys()]) if (k.startsWith(params[0] + ':')) store.players.delete(k)
    return { rows: [] }
  }
  if (q.includes('FROM speed_online_season')) return { rows: [] }
  if (q.startsWith('SELECT name FROM runner_profiles')) {
    const name = store.profiles.get(params[0])
    return { rows: name ? [{ name }] : [] }
  }
  if (q.startsWith('SELECT item_id FROM runner_inventory')) {
    return { rows: (store.inventory.get(params[0]) || []).map((item_id) => ({ item_id })) }
  }
  throw new Error('fake db does not know: ' + q)
}

const handlers = {}
const fakeExpress = {
  Router: () => ({
    use() {},
    post(path, handler) { handlers[path] = handler },
    get(path, handler) { handlers[path] = handler },
  }),
}
const fakeAuthorise = async (req, clientId) =>
  req.headers.authorization === 'Bearer good' && clientId === 'arc:abc123'
    ? { ok: true, account: {}, error: null }
    : { ok: false, account: null, error: 'not_signed_in' }

// Seed the require cache (bun honours that) and override the loader (node honours that,
// including when express is not installed at all, as in a bare checkout).
function stubModule(request, exports) {
  try {
    const filename = require.resolve(request)
    require.cache[filename] = { id: filename, filename, loaded: true, exports }
  } catch {
    // Not installed: the loader override below is the only route in.
  }
}
// Save whatever earlier test files already loaded (with a database present the API tests load
// the real server first) so the stubs below neither inherit a cached real route nor leak into
// later files — a stubbed db/ensure without STATEMENTS broke the migrations test in CI.
const savedCache = new Map()
for (const request of ['express', '../db/client', '../db/session', '../db/ensure', '../routes/speedroom']) {
  try {
    const filename = require.resolve(request)
    savedCache.set(filename, require.cache[filename])
    delete require.cache[filename]
  } catch {
    // Not installed/resolvable: nothing cached to save.
  }
}
stubModule('express', fakeExpress)
stubModule('../db/client', { dbQuery: fakeDbQuery })
stubModule('../db/session', { authorise: fakeAuthorise })
stubModule('../db/ensure', { ensureShopSchema: async () => true })
const originalLoad = Module._load
Module._load = function (request, ...rest) {
  if (request === 'express') return fakeExpress
  if (request.endsWith('/db/client')) return { dbQuery: fakeDbQuery }
  if (request.endsWith('/db/session')) return { authorise: fakeAuthorise }
  if (request.endsWith('/db/ensure')) return { ensureShopSchema: async () => true }
  return originalLoad.call(this, request, ...rest)
}
try {
  require('../routes/speedroom')
} catch {
  // No express and a loader that ignores the override: the pure tests still stand.
}
Module._load = originalLoad
for (const [filename, entry] of savedCache) {
  if (entry) require.cache[filename] = entry
  else delete require.cache[filename]
}
const routeAvailable = typeof handlers['/create'] === 'function'

let ipCounter = 0
async function call(path, body, headers = {}) {
  const req = { body, headers, query: body?.__query || {}, socket: { remoteAddress: `10.0.0.${ipCounter}` } }
  const res = {
    statusCode: 200,
    body: null,
    set() {},
    status(code) { this.statusCode = code; return this },
    json(payload) { this.body = payload; return this },
  }
  await handlers[path](req, res)
  return res
}
const freshIp = () => { ipCounter += 1 }
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const editRoom = (code, edit) => edit(store.rooms.get(code).data)
const editPlayer = (code, seat, edit) => edit(store.players.get(`${code}:${seat}`).data)

describe('the speedroom route', { skip: !routeAvailable }, () => {
  test('create seats a guest with a server-made name; join adds a second seat', async () => {
    freshIp()
    const created = await call('/create', { look: { car: 'oni' }, name: 'Hacker' })
    assert.equal(created.statusCode, 200)
    const { code, seat, token, room } = created.body
    assert.match(code, /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/)
    assert.match(token, /^[0-9a-f]{64}$/)
    assert.equal(room.status, 'lobby')
    assert.equal(room.host, seat)
    assert.equal(room.players.length, 1)
    assert.match(room.players[0].name, /^Khách \d{4}$/)
    assert.equal(room.players[0].look.car, 'oni')
    assert.equal(JSON.stringify(room).includes(token), false)

    const joined = await call('/join', { code: code.toLowerCase(), look: { car: 'tanuki' } })
    assert.equal(joined.statusCode, 200)
    assert.notEqual(joined.body.seat, seat)
    assert.equal(joined.body.room.players.length, 2)
    assert.equal(joined.body.room.players[1].look.car, 'tanuki')

    assert.equal((await call('/join', { code: 'ZZZZZZ' })).statusCode, 404)
    assert.deepEqual((await call('/join', { code: 'ZZZZZZ' })).body, { error: 'nocode' })
    assert.equal((await call('/sync', { code, token: 'f'.repeat(64) })).statusCode, 401)
  })

  test('a signed-in player races under their profile name; a bad session is refused', async () => {
    freshIp()
    const created = await call('/create', { client_id: 'arc:abc123' }, { authorization: 'Bearer good' })
    assert.equal(created.body.room.players[0].name, 'Makoto')
    const refused = await call('/create', { client_id: 'arc:abc123' }, { authorization: 'Bearer wrong' })
    assert.equal(refused.statusCode, 401)
  })

  test('a full room and a started room refuse joins', async () => {
    freshIp()
    const { body: host } = await call('/create', {})
    for (let i = 0; i < 5; i += 1) assert.equal((await call('/join', { code: host.code })).statusCode, 200)
    const full = await call('/join', { code: host.code })
    assert.deepEqual([full.statusCode, full.body], [409, { error: 'full' }])

    freshIp()
    const { body: solo } = await call('/create', {})
    await call('/action', { code: solo.code, token: solo.token, action: 'start' })
    const started = await call('/join', { code: solo.code })
    assert.deepEqual([started.statusCode, started.body], [409, { error: 'started' }])
  })

  test('a whole race: config, start, sync, bots, item, finish, results, again, leave', async () => {
    freshIp()
    const { body: host } = await call('/create', {})
    const { body: guest } = await call('/join', { code: host.code })
    const code = host.code

    const notHost = await call('/action', { code, token: guest.token, action: 'config', track: 'neon' })
    assert.equal(notHost.statusCode, 403)
    await call('/action', { code, token: host.token, action: 'config', track: 'neon', mode: 'items', bots: true })
    await call('/action', { code, token: guest.token, action: 'ready', ready: true })
    const started = await call('/action', { code, token: host.token, action: 'start' })
    assert.equal(started.body.room.status, 'countdown')
    assert.equal(typeof started.body.room.seed, 'number')
    assert.ok(started.body.room.goAt > Date.now())
    assert.equal(started.body.room.track, 'neon')

    // Wind the clock: the green light was 90 seconds ago, and both cars are honestly
    // placed on the neon centreline at the distance they claim.
    const onNeon = (dist, t, over = {}) => {
      const at = pointAtArc('neon', dist)
      return state({ x: at.x, z: at.z, dist, t, lap: Math.floor(dist / TRACK_INFO.neon.length) + 1, ...over })
    }
    editRoom(code, (room) => { room.goAt = Date.now() - 90_000 })
    await sleep(60)
    const hostAt = pointAtArc('neon', 4000)
    const synced = await call('/sync', {
      code, token: host.token,
      state: onNeon(4000, 90),
      bots: [{ id: 'bot-0', ...onNeon(3900, 90) }, { id: 'bot-9', ...onNeon(3900, 90) }],
      itemEvent: { id: 1, kind: 'rocket', x: hostAt.x, z: hostAt.z, h: 0, t: 90 },
    })
    assert.equal(synced.body.room.status, 'racing')
    assert.deepEqual(synced.body.room.botStates.map((b) => b.id), ['bot-0'], 'only the agreed grid fillers')
    assert.equal(store.players.get(`${code}:${host.seat}`).data.botStates.length, 1,
      "bots are stored on the host's seat row")
    assert.equal('botStates' in store.rooms.get(code).data, false, 'not on the room row')
    assert.equal(synced.body.room.players[0].itemEvent.kind, 'rocket')
    assert.equal(synced.body.room.players[0].itemEvent.seq, 1)
    assert.equal(typeof synced.body.now, 'number')

    // Item spam in the same breath is refused and the queued rocket is not overwritten.
    const spam = await call('/sync', {
      code, token: host.token,
      itemEvent: { id: 2, kind: 'bomb', x: hostAt.x, z: hostAt.z, h: 0, t: 90 },
    })
    assert.equal(spam.body.room.players[0].itemEvents.length, 1)

    // The guest sees the bot and the rocket; its own bot claim is ignored (not host),
    // and a finish claimed from the grid is refused. (Past the 180 ms seat-write
    // throttle, so the guest's state is persisted, not just answered.)
    await sleep(200)
    const guestView = await call('/sync', {
      code, token: guest.token, state: onNeon(3800, 90), bots: [{ id: 'bot-1', ...onNeon(3700, 90) }],
    })
    assert.deepEqual(guestView.body.room.botStates.map((b) => b.id), ['bot-0'])
    assert.equal(guestView.body.room.players[0].state.dist, 4000)
    const fakeFinish = await call('/sync', {
      code, token: guest.token,
      state: onNeon(0, 90, { lap: 0, finished: true, finishTime: 90 }),
    })
    assert.equal(fakeFinish.body.room.players[1].finished, false)
    assert.equal(fakeFinish.body.room.players[1].state.dist, 3800, 'the honest state is kept')

    // Host finishes honestly (seeded a second from the line), then the grace clock
    // (finish at 95 s, now past 115 s) ends the race on the guest's next sync.
    editPlayer(code, host.seat, (p) => {
      p.state = cleanState(onNeon(4500, 94))
      p.stateAt = Date.now() - 1000
    })
    editRoom(code, (room) => { room.goAt = Date.now() - 95_000 })
    await sleep(60)
    const finished = await call('/sync', {
      code, token: host.token,
      state: onNeon(4530, 95, { lap: 4, finished: true, finishTime: 95 }),
    })
    assert.equal(finished.body.room.players[0].finished, true)
    editRoom(code, (room) => { room.goAt = Date.now() - 120_000 })
    const done = await call('/sync', { code, token: guest.token })
    assert.equal(done.body.room.status, 'done')
    assert.deepEqual(done.body.room.results.map((r) => [r.seat, r.place, r.time, r.finished]), [
      [host.seat, 1, 95, true],
      [guest.seat, 2, null, false],
    ])

    const again = await call('/action', { code, token: host.token, action: 'again' })
    assert.equal(again.body.room.status, 'lobby')
    assert.equal(again.body.room.results, null)
    assert.deepEqual(again.body.room.botStates, [])
    assert.deepEqual(store.players.get(`${code}:${host.seat}`).data.botStates, [])
    assert.equal(again.body.room.players.every((p) => !p.ready && p.state === null), true)

    await call('/action', { code, token: host.token, action: 'leave' })
    const afterLeave = await call('/sync', { code, token: guest.token })
    assert.equal(afterLeave.body.room.host, guest.seat)
    await call('/action', { code, token: guest.token, action: 'leave' })
    assert.equal(store.rooms.has(code), false, 'the last leave deletes the room')
    assert.equal((await call('/sync', { code, token: guest.token })).statusCode, 404)
  })

  test('chat is relayed and rate-limited per seat', async () => {
    freshIp()
    const { body: host } = await call('/create', {})
    const chatted = await call('/action', { code: host.code, token: host.token, action: 'chat', kind: 4 })
    assert.equal(chatted.body.room.players[0].chat.kind, 4)
    const tooFast = await call('/action', { code: host.code, token: host.token, action: 'chat', kind: 4 })
    assert.equal(tooFast.statusCode, 429)
  })

  test('stale lobby seats are dropped and a silent racing host is replaced', async () => {
    freshIp()
    const { body: host } = await call('/create', {})
    const { body: guest } = await call('/join', { code: host.code })
    editPlayer(host.code, guest.seat, (p) => { p.lastSeen = Date.now() - 21_000 })
    const swept = await call('/sync', { code: host.code, token: host.token })
    assert.deepEqual(swept.body.room.players.map((p) => p.seat), [host.seat])

    const { body: guest2 } = await call('/join', { code: host.code })
    await call('/action', { code: host.code, token: guest2.token, action: 'ready', ready: true })
    await call('/action', { code: host.code, token: host.token, action: 'start' })
    editRoom(host.code, (room) => { room.goAt = Date.now() - 1000 })
    editPlayer(host.code, host.seat, (p) => { p.lastSeen = Date.now() - 7000 })
    // Bots left on the incoming host's seat from an earlier stint as host.
    editPlayer(host.code, guest2.seat, (p) => {
      p.botStates = [{ id: 'stale', ...cleanState(state()) }]
      p.botAt = Date.now() - 7000
    })
    const handed = await call('/sync', { code: host.code, token: guest2.token })
    assert.equal(handed.body.room.status, 'racing')
    assert.equal(handed.body.room.host, guest2.seat)
    assert.deepEqual(handed.body.room.botStates, [], 'empty until the new host syncs bots as host')
    assert.deepEqual(store.players.get(`${host.code}:${guest2.seat}`).data.botStates, [],
      'the clear is persisted, not just in this response')
    assert.equal(handed.body.room.players.find((p) => p.seat === host.seat).connected, false)
  })

  test('create is rate-limited per address and old rooms are swept', async () => {
    freshIp()
    store.rooms.set('OLD234', { data: newRoom('ghost', 0), updatedAt: Date.now() - 3 * 60 * 60_000 })
    store.players.set('OLD234:ghost', { data: {}, updatedAt: Date.now() - 3 * 60 * 60_000 })
    let last
    for (let i = 0; i < 11; i += 1) last = await call('/create', {})
    assert.equal(last.statusCode, 429)
    assert.equal(store.rooms.has('OLD234'), false)
  })

  test('a guest cannot wear what they have not bought; a signed-in owner can', async () => {
    freshIp()
    const premium = {
      car: 'senpu', paint: 'pt_gold_leaf',
      driver: { hero: 'kai', costume: 'cs_chef_mochi', head: null, back: null, face: null, pet: 'pet_cat' },
    }
    const guest = await call('/create', { look: premium })
    assert.equal(guest.body.room.players[0].look.car, 'hayate')
    assert.equal(guest.body.room.players[0].look.paint, lib.DEFAULT_LOOK.paint)
    assert.equal(guest.body.room.players[0].look.driver.pet, null)
    // Changing the look later does not sneak it on either.
    const changed = await call('/action', { code: guest.body.code, token: guest.body.token, action: 'look', look: premium })
    assert.equal(changed.body.room.players[0].look.car, 'hayate')

    const owner = await call('/create', { client_id: 'arc:abc123', look: premium }, { authorization: 'Bearer good' })
    assert.equal(owner.body.room.players[0].look.car, 'senpu')
    assert.equal(owner.body.room.players[0].look.paint, 'pt_gold_leaf')
    assert.equal(owner.body.room.players[0].look.driver.pet, 'pet_cat')
    assert.equal(owner.body.room.players[0].look.driver.costume, null, 'not in the inventory')
    assert.equal(JSON.stringify(owner.body.room).includes('arc:abc123'), false, 'the owner id stays server-side')
  })

  test('sync is rate-limited per seat', async () => {
    freshIp()
    const { body: host } = await call('/create', {})
    let last
    for (let i = 0; i < 61; i += 1) last = await call('/sync', { code: host.code, token: host.token })
    assert.equal(last.statusCode, 429)
    assert.deepEqual(last.body, { error: 'slow_down' })
  })
})

describe('verifiedResults (online Gold)', () => {
  test('owners ride along internally; guests and DNFs are explicit', () => {
    const room = { ...newRoom('a', 1000), status: 'done', goAt: 5000, track: 'sakura', mode: 'speed' }
    const players = [
      player('a', { owner: 'arc:0xaaa', state: state({ finished: true, finishTime: 100, dist: 5000 }) }),
      player('b', { owner: null, state: state({ finished: true, finishTime: 110, dist: 5000 }) }),
      player('c', { owner: 'arc:0xccc', state: state({ dist: 3000 }) }),
    ]
    const results = verifiedResults(room, players)
    assert.deepEqual(results.map((r) => [r.seat, r.place, r.finished, r.owner]), [
      ['a', 1, true, 'arc:0xaaa'],
      ['b', 2, true, null],
      ['c', 3, false, 'arc:0xccc'],
    ])
    assert.equal(results[0].humans, 3)
    assert.equal(raceKeyOf('ABC123', room), 'ABC123:5000')
    // The snapshot never carries an owner.
    assert.ok(!JSON.stringify(snapshotRoom('ABC123', room, players, 2000)).includes('arc:0xaaa'))
  })
})

describe('public quick-join rooms (stage 3)', () => {
  const { shouldWriteSeat, AUTO_START_MS } = lib
  const publicRoom = (over = {}) => ({ ...newRoom('a', 1000, { public: true, bots: true, track: 'desert', mode: 'items' }), ...over })
  const ready = (seat, over = {}) => player(seat, { ready: true, lastSeen: 1000, ...over })

  test('newRoom carries the public flag and the preferred config; snapshot shows both', () => {
    const room = publicRoom()
    assert.equal(room.public, true)
    assert.equal(room.track, 'desert')
    assert.equal(room.mode, 'items')
    assert.equal(room.bots, true)
    const snap = snapshotRoom('ABC123', room, [ready('a')], 1000)
    assert.equal(snap.public, true)
    assert.equal(snap.autoStartAt, null)
    const priv = newRoom('a', 1000)
    assert.equal(priv.public, false)
    assert.equal(snapshotRoom('ABC123', priv, [ready('a')], 1000).public, false)
  })

  test('one ready racer alone never auto-starts', () => {
    const room = publicRoom()
    const players = [ready('a')]
    advanceRoom(room, players, 2000)
    assert.equal(room.autoStartAt, null)
    advanceRoom(room, players, 2000 + AUTO_START_MS + 1000)
    assert.equal(room.status, 'lobby')
  })

  test('two ready racers arm the timer; unreadying clears it', () => {
    const room = publicRoom()
    const players = [ready('a', { lastSeen: 5000 }), ready('b', { lastSeen: 5000 })]
    advanceRoom(room, players, 5000)
    assert.equal(room.autoStartAt, 5000 + AUTO_START_MS)
    players[1].ready = false
    players[1].lastSeen = 6000
    players[0].lastSeen = 6000
    advanceRoom(room, players, 6000)
    assert.equal(room.autoStartAt, null)
    assert.equal(room.status, 'lobby')
  })

  test('at the deadline the race starts itself and silent unready seats are dropped', () => {
    const room = publicRoom()
    const players = [
      ready('a', { lastSeen: 5000 }),
      ready('b', { lastSeen: 5000 }),
      player('ghost', { ready: false, lastSeen: -5000 }),
    ]
    advanceRoom(room, players, 5000)
    assert.equal(room.autoStartAt, 5000 + AUTO_START_MS)
    players[0].lastSeen = 5000 + AUTO_START_MS
    players[1].lastSeen = 5000 + AUTO_START_MS
    const out = advanceRoom(room, players, 5000 + AUTO_START_MS)
    assert.equal(out.started, true)
    assert.equal(room.status, 'countdown')
    assert.equal(room.autoStartAt, null)
    assert.ok(room.goAt > 5000 + AUTO_START_MS)
    assert.deepEqual(players.map((p) => p.seat).sort(), ['a', 'b'])
    assert.ok(out.removed.includes('ghost'))
  })

  test('a private room never auto-starts, however ready', () => {
    const room = newRoom('a', 1000)
    const players = [ready('a', { lastSeen: 5000 }), ready('b', { lastSeen: 5000 })]
    advanceRoom(room, players, 5000)
    assert.equal(room.autoStartAt, null)
    const out = advanceRoom(room, players, 5000 + AUTO_START_MS + 1000)
    assert.equal(out.started, false)
    assert.equal(room.status, 'lobby')
  })

  test('the seat write throttle: lobby/done slow, racing a few writes a second, force always', () => {
    const at = (over) => shouldWriteSeat({ now: 10000, lastWriteAt: 10000, status: 'racing', ...over })
    assert.equal(at({}), false)
    assert.equal(at({ now: 10179 }), false)
    assert.equal(at({ now: 10180 }), true)
    assert.equal(at({ force: true }), true)
    assert.equal(at({ status: 'lobby', now: 13000 }), false)
    assert.equal(at({ status: 'lobby', now: 14000 }), true)
    assert.equal(at({ status: 'done', now: 12000 }), false)
    assert.equal(at({ status: 'done', now: 12500 }), true)
    assert.equal(at({ status: 'countdown', now: 10180 }), true)
  })

  test('verifiedResults carries the car for mastery', () => {
    const room = { ...newRoom('a', 1000), status: 'done', goAt: 5000 }
    const players = [
      player('a', { owner: 'arc:0xaaa', look: { ...lib.DEFAULT_LOOK, car: 'kiriko' }, state: state({ finished: true, finishTime: 100, dist: 5000 }) }),
    ]
    assert.equal(verifiedResults(room, players)[0].car, 'kiriko')
  })
})

describe('the quickjoin route (stage 3)', { skip: !routeAvailable }, () => {
  test('first arrival opens a public room ready; the next is matched into it', async () => {
    freshIp()
    const first = await call('/quickjoin', { look: { car: 'oni' }, track: 'desert', mode: 'items' })
    assert.equal(first.statusCode, 200)
    assert.equal(first.body.matched, 'created')
    assert.equal(first.body.room.public, true)
    assert.equal(first.body.room.track, 'desert')
    assert.equal(first.body.room.mode, 'items')
    assert.equal(first.body.room.bots, true)
    assert.equal(first.body.room.players[0].ready, true)
    assert.equal(first.body.room.autoStartAt, null, 'a lone racer waits')

    freshIp()
    const second = await call('/quickjoin', { look: { car: 'tanuki' } })
    assert.equal(second.statusCode, 200)
    assert.equal(second.body.matched, 'joined')
    assert.equal(second.body.code, first.body.code)
    assert.equal(second.body.room.players.length, 2)
    assert.ok(second.body.room.players.every((p) => p.ready))

    // Both ready: the next sync arms the auto-start clock.
    const synced = await call('/sync', { code: first.body.code, token: first.body.token })
    assert.ok(synced.body.room.autoStartAt > Date.now())
  })

  test('the season board answers empty before anyone scores', async () => {
    const res = await call('/season', { __query: {} })
    assert.equal(res.statusCode, 200)
    assert.match(res.body.season, /^s\d+$/)
    assert.deepEqual(res.body.top, [])
    assert.equal(res.body.mine, null)
    assert.ok(res.body.ends_at > Date.now())
  })
})
