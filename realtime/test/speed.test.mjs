// node --test realtime/test
import test from 'node:test'
import assert from 'node:assert/strict'
import { SpeedRoomCore, cleanSpeedState } from '../src/speed.js'

function harness() {
  let clock = 1_000_000
  const sent = new Map()
  const closed = new Map()
  const io = {
    now: () => clock,
    send: (c, m) => (sent.get(c) ?? sent.set(c, []).get(c)).push(m),
    close: (c, code) => closed.set(c, code),
    verify: async (t) => (t.startsWith('ok:') ? { seat: t.slice(3) } : null),
  }
  const core = new SpeedRoomCore('ABC123', io)
  const join = async (seat) => {
    const c = { seat }
    core.connect(c)
    await core.message(c, JSON.stringify({ type: 'hello', token: 'ok:' + seat }))
    return c
  }
  const state = (t, extra = {}) => ({
    t, x: t * 40, z: 0, h: 0, vx: 40, vz: 0, dist: t * 40, lap: 0, tier: 0, ...extra,
  })
  const sync = (c, body) => core.message(c, JSON.stringify({ type: 'sync', ...body }))
  const all = (c, type) => (sent.get(c) ?? []).filter((m) => m.type === type)
  return { core, join, state, sync, all, closed, advance: (ms) => (clock += ms) }
}

test('hello needs a backend-verified token; welcome + presence follow', async () => {
  const h = harness()
  const bad = { seat: 'bad' }
  h.core.connect(bad)
  await h.core.message(bad, JSON.stringify({ type: 'hello', token: 'nope' }))
  assert.equal(h.closed.get(bad), 4001)
  const a = await h.join('seat-a')
  const b = await h.join('seat-b')
  assert.equal(h.all(b, 'welcome')[0].seat, 'seat-b')
  assert.deepEqual(h.all(a, 'presence').map((m) => [m.seat, m.connected]), [['seat-b', true]])
})

test('snapshots fan out to peers, never back to the sender', async () => {
  const h = harness()
  const a = await h.join('seat-a')
  const b = await h.join('seat-b')
  await h.sync(a, { state: h.state(1) })
  assert.equal(h.all(a, 'peer').length, 0)
  const peer = h.all(b, 'peer')[0]
  assert.equal(peer.seat, 'seat-a')
  assert.equal(peer.state.dist, 40)
})

test('teleporting and backwards states are refused, honest ones pass', async () => {
  const h = harness()
  const a = await h.join('seat-a')
  const b = await h.join('seat-b')
  await h.sync(a, { state: h.state(10) })
  h.advance(100)
  await h.sync(a, { state: h.state(10.1, { x: 900, dist: 900 }) }) // teleport
  await h.sync(a, { state: h.state(9) }) // clock backwards
  h.advance(100)
  await h.sync(a, { state: h.state(10.2) })
  assert.deepEqual(h.all(b, 'peer').map((m) => m.state.t), [10, 10.2])
})

test('item events: gap, dedupe, near-car and ack', async () => {
  const h = harness()
  const a = await h.join('seat-a')
  const b = await h.join('seat-b')
  await h.sync(a, { state: h.state(10) })
  const bomb = { id: 111, kind: 'bomb', x: 400, z: 0, h: 0, t: 10 }
  await h.sync(a, { state: h.state(10), itemEvent: bomb })
  await h.sync(a, { state: h.state(10), itemEvent: bomb }) // resend: ack, no re-relay
  h.advance(200)
  await h.sync(a, { state: h.state(10.2), itemEvent: { ...bomb, id: 112, x: 408, t: 10.2 } }) // inside gap
  h.advance(900)
  await h.sync(a, { state: h.state(11.1), itemEvent: { ...bomb, id: 113, x: 900, t: 11.1 } }) // far from car
  const events = h.all(b, 'peer').filter((m) => m.itemEvent)
  assert.equal(events.length, 1)
  assert.equal(events[0].itemEvent.clientId, 111)
  assert.deepEqual(h.all(a, 'ack').map((m) => m.itemId), [111, 111])
})

test('a refreshed tab replaces its seat socket; nudge is rate-limited', async () => {
  const h = harness()
  const a1 = await h.join('seat-a')
  const b = await h.join('seat-b')
  const a2 = await h.join('seat-a')
  assert.equal(h.closed.get(a1), 4002)
  await h.core.message(a2, JSON.stringify({ type: 'nudge' }))
  await h.core.message(a2, JSON.stringify({ type: 'nudge' }))
  assert.equal(h.all(b, 'nudge').length, 1)
  h.advance(600)
  await h.core.message(a2, JSON.stringify({ type: 'nudge' }))
  assert.equal(h.all(b, 'nudge').length, 2)
})

test('cleanSpeedState rejects absurd snapshots', () => {
  assert.equal(cleanSpeedState(null), null)
  assert.equal(cleanSpeedState({ t: 1, x: 0, z: 0, h: 0, vx: 200, vz: 0, dist: 0, lap: 0, tier: 0 }), null)
  assert.ok(cleanSpeedState({ t: 1, x: 0, z: 0, h: 0, vx: 40, vz: 0, dist: 0, lap: 0, tier: 0 }))
})
