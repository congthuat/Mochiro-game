// Friends: you add someone with the code they share, they are your friend and you are theirs.
const { test, expect, describe, beforeAll, afterAll } = require('bun:test')
const { enabled, startApp, newPlayer } = require('./helpers')

describe.skipIf(!enabled)('friends', () => {
  let app, a, b, c, aCode, bCode
  beforeAll(async () => {
    app = await startApp()
    a = await newPlayer(app.base, 'Ann')
    b = await newPlayer(app.base, 'Bo')
    c = await newPlayer(app.base, 'Cy')
    aCode = (await a.get(`/api/friends?client_id=${a.clientId}`)).body.code
    bCode = (await b.get(`/api/friends?client_id=${b.clientId}`)).body.code
  })
  afterAll(() => app.close())

  test('every account has a code to share, and a guest has none', async () => {
    expect(aCode).toMatch(/^[0-9A-Z]{3,10}$/)
    expect(aCode).not.toBe(bCode)
    const guest = await fetch(`${app.base}/api/friends?client_id=guest-12345678`)
    expect(guest.status).toBe(400)
  })
  test('typing a code makes friends both ways', async () => {
    const add = await a.post('/api/friends/add', { code: bCode })
    expect(add.body).toMatchObject({ ok: true, already: false, friend: { name: b.name, code: bCode } })
    const mine = (await a.get(`/api/friends?client_id=${a.clientId}`)).body.friends
    expect(mine.map((f) => f.name)).toEqual([b.name])
    const theirs = (await b.get(`/api/friends?client_id=${b.clientId}`)).body.friends
    expect(theirs.map((f) => f.name)).toEqual([a.name])
  })
  test('adding the same friend again changes nothing', async () => {
    const again = await a.post('/api/friends/add', { code: bCode })
    expect(again.body).toMatchObject({ ok: true, already: true })
    expect((await a.get(`/api/friends?client_id=${a.clientId}`)).body.friends.length).toBe(1)
  })
  test('their best times show up in the list', async () => {
    await b.sql(
      `INSERT INTO speed_bests (client_id, track, time_ms, best_lap_ms, name, car, runs) VALUES ($1, 'sakura', 91000, 29500, $2, 'mochi', '[]'::jsonb)
         ON CONFLICT (client_id, track) DO UPDATE SET time_ms = 91000`,
      [b.clientId, b.name]
    )
    const friend = (await a.get(`/api/friends?client_id=${a.clientId}`)).body.friends[0]
    expect(friend.speed).toEqual({ sakura: 91000, neon: null, saigon: null })
  })
  test('you cannot befriend yourself, a made-up code, or an account that is not there', async () => {
    expect((await a.post('/api/friends/add', { code: aCode })).body.error).toBe('self')
    expect((await a.post('/api/friends/add', { code: 'ZZZZZZZZ' })).status).toBe(400)
    expect((await a.post('/api/friends/add', { code: '###' })).body.error).toBe('bad_code')
  })
  test('someone else cannot add friends in your name', async () => {
    const forged = await fetch(`${app.base}/api/friends/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173', Authorization: `Bearer ${c.token}` },
      body: JSON.stringify({ client_id: a.clientId, code: bCode }),
    })
    expect([401, 403]).toContain(forged.status)
  })
  test('removing a friend removes both rows', async () => {
    expect((await a.post('/api/friends/remove', { code: bCode })).body.ok).toBe(true)
    expect((await a.get(`/api/friends?client_id=${a.clientId}`)).body.friends).toEqual([])
    expect((await b.get(`/api/friends?client_id=${b.clientId}`)).body.friends).toEqual([])
  })
})
