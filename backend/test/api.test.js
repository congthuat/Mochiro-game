// The routes that move Gold, items and data, run against a real database.
const { test, expect, describe, beforeAll, afterAll } = require('bun:test')
const { enabled, startApp, newPlayer } = require('./helpers')

const suite = enabled ? describe : describe.skip

suite('shop', () => {
  let app, p
  beforeAll(async () => {
    app = await startApp()
    p = await newPlayer(app.base, 'Shopper')
  })
  afterAll(() => app.close())

  test('buying with Gold takes the price and grants the pack', async () => {
    const r = await p.post('/api/shop/buy', { item: 'head' })
    expect(r.status).toBe(200)
    expect(r.body.state.inventory.head).toBe(5)
    expect(r.body.state.bank).toBe(20000 - 1500)
  })
  test('a look is bought once and the second try costs nothing', async () => {
    expect((await p.post('/api/shop/buy', { item: 'trail_blocks' })).status).toBe(200)
    const again = await p.post('/api/shop/buy', { item: 'trail_blocks' })
    expect(again.status).toBe(409)
    expect(again.body.error).toBe('already_owned')
    expect((await p.get(`/api/shop?client_id=${encodeURIComponent(p.clientId)}`)).body.bank).toBe(20000 - 1500 - 6000)
  })
  test('too little Gold buys nothing', async () => {
    await p.sql('UPDATE runner_profiles SET bank = 10 WHERE client_id = $1', [p.clientId])
    const r = await p.post('/api/shop/buy', { item: 'revive' })
    expect(r.status).toBe(402)
    expect(r.body.error).toBe('not_enough_coins')
  })
  test('unknown and season-only items are refused', async () => {
    expect((await p.post('/api/shop/buy', { item: 'nonsense' })).body.error).toBe('unknown_item')
    expect((await p.post('/api/shop/buy', { item: 'trail_neon' })).body.error).toBe('unknown_item')
  })
  test('the loadout keeps only owned boosts and at most five', async () => {
    const r = await p.post('/api/shop/loadout', { boosts: ['head', 'ghost', 'shield', 'magnet', 'double', 'revive'] })
    expect(r.body.state.loadout).toEqual(['head'])
  })
  test('a look goes in its own slot only', async () => {
    expect((await p.post('/api/shop/equip', { slot: 'trail', item: 'trail_blocks' })).body.state.equipped.trail).toBe('trail_blocks')
    expect((await p.post('/api/shop/equip', { slot: 'pet', item: 'trail_blocks' })).status).toBe(400)
  })
  test('writes need a signed-in owner', async () => {
    const other = await newPlayer(app.base, 'Other')
    const r = await fetch(`${app.base}/api/shop/buy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${other.token}` },
      body: JSON.stringify({ client_id: p.clientId, item: 'head' }),
    })
    expect(r.status).toBe(401)
  })
  test('a USDC payment grants once however often it is replayed', async () => {
    const { grantUsdcPurchase } = require('../lib/inventory')
    const { grantsFor } = require('../lib/catalog')
    const hash = `0x${Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join('')}`
    expect(await grantUsdcPurchase(p.clientId, 'shield', '1', hash, grantsFor('shield'))).toBe(true)
    expect(await grantUsdcPurchase(p.clientId, 'shield', '1', hash, grantsFor('shield'))).toBe(false)
    const inv = (await p.get(`/api/shop?client_id=${encodeURIComponent(p.clientId)}`)).body.inventory
    expect(inv.shield).toBe(5)
  })
})

suite('progress', () => {
  let app, p
  beforeAll(async () => {
    app = await startApp()
    p = await newPlayer(app.base, 'Climber')
    await p.sql(`INSERT INTO runner_season_xp (client_id, season_key, xp) VALUES ($1, 's1', 400) ON CONFLICT (client_id, season_key) DO UPDATE SET xp = 400`, [p.clientId])
    await p.sql(`INSERT INTO runner_hero_xp (client_id, hero, xp) VALUES ($1, 'jeremy', 760) ON CONFLICT (client_id, hero) DO UPDATE SET xp = 760`, [p.clientId])
  })
  afterAll(() => app.close())

  test('a free level pays once', async () => {
    const first = await p.post('/api/progress/claim', { kind: 'season', track: 'free', level: 1 })
    expect(first.status).toBe(200)
    expect(first.body.reward.gold).toBe(125)
    expect((await p.post('/api/progress/claim', { kind: 'season', track: 'free', level: 1 })).body.error).toBe('already_claimed')
  })
  test('a level not yet reached cannot be claimed', async () => {
    expect((await p.post('/api/progress/claim', { kind: 'season', track: 'free', level: 4 })).body.error).toBe('level_not_reached')
  })
  test('the pass track needs the pass', async () => {
    expect((await p.post('/api/progress/claim', { kind: 'season', track: 'premium', level: 1 })).body.error).toBe('pass_required')
    expect((await p.post('/api/shop/buy', { item: 'pass_s1' })).status).toBe(200)
    expect((await p.post('/api/progress/claim', { kind: 'season', track: 'premium', level: 1 })).status).toBe(200)
  })
  test('hero mastery rewards follow the hero level', async () => {
    expect((await p.post('/api/progress/claim', { kind: 'hero', hero: 'jeremy', level: 4 })).body.reward.gold).toBe(800)
    expect((await p.post('/api/progress/claim', { kind: 'hero', hero: 'jeremy', level: 5 })).body.error).toBe('level_not_reached')
  })
  test('a collection needs every look in it', async () => {
    expect((await p.post('/api/progress/claim', { kind: 'collection', id: 'builder' })).body.error).toBe('incomplete')
  })
  test('the community reward needs the goal and a run this week', async () => {
    expect((await p.post('/api/progress/claim', { kind: 'community' })).body.error).toMatch(/goal_not_reached|not_joined/)
  })
})

suite('gifts, teams and reports', () => {
  let app, ann, bob
  beforeAll(async () => {
    app = await startApp()
    ann = await newPlayer(app.base, 'Ann')
    bob = await newPlayer(app.base, 'Bob')
  })
  afterAll(() => app.close())

  test('a gift costs the sender and waits in the inbox until it is claimed once', async () => {
    const sent = await ann.post('/api/gifts/send', { to_name: bob.name, item: 'head', note: 'good luck' })
    expect(sent.status).toBe(200)
    expect(sent.body.bank).toBe(20000 - 1500)
    const inbox = (await bob.get(`/api/gifts?client_id=${encodeURIComponent(bob.clientId)}`)).body.inbox
    expect(inbox).toHaveLength(1)
    expect(inbox[0].from).toBe(ann.name)
    expect((await ann.post('/api/gifts/claim', { id: inbox[0].id })).body.error).toBe('already_claimed')
    expect((await bob.post('/api/gifts/claim', { id: inbox[0].id })).status).toBe(200)
    expect((await bob.post('/api/gifts/claim', { id: inbox[0].id })).status).toBe(409)
  })
  test('nobody can give to themselves, to nobody, or the pass', async () => {
    expect((await ann.post('/api/gifts/send', { to_name: ann.name, item: 'head' })).body.error).toBe('not_yourself')
    expect((await ann.post('/api/gifts/send', { to_name: 'zzzzqq', item: 'head' })).body.error).toBe('no_such_player')
    expect((await ann.post('/api/gifts/send', { to_name: bob.name, item: 'pass_s1' })).body.error).toBe('not_giftable')
  })
  test('an insulting note is refused', async () => {
    expect((await ann.post('/api/gifts/send', { to_name: bob.name, item: 'head', note: 'đ.m mày' })).body.error).toBe('note_not_allowed')
  })
  test('a team: one name, joined by code, goal reached once for everyone', async () => {
    const tag = Math.floor(Math.random() * 9000 + 1000)
    expect((await ann.post('/api/teams/create', { name: `Crew${tag}` })).status).toBe(200)
    expect((await bob.post('/api/teams/create', { name: `crew${tag}` })).body.error).toBe('name_taken')
    expect((await ann.post('/api/teams/create', { name: `Other${tag}` })).body.error).toBe('already_in_team')
    const code = (await ann.get(`/api/teams?client_id=${encodeURIComponent(ann.clientId)}`)).body.team.code
    expect((await bob.post('/api/teams/join', { code })).status).toBe(200)
    expect((await bob.post('/api/teams/claim', {})).body.error).toBe('goal_not_reached')
    await ann.sql(`INSERT INTO runner_runs (client_id, name, score, coins, verified) VALUES ($1, 'x', 1, 41000, true), ($2, 'y', 1, 10, true)`, [ann.clientId, bob.clientId])
    expect((await bob.post('/api/teams/claim', {})).status).toBe(200)
    expect((await bob.post('/api/teams/claim', {})).status).toBe(409)
    expect((await ann.post('/api/teams/leave', {})).status).toBe(200)
    const after = (await bob.get(`/api/teams?client_id=${encodeURIComponent(bob.clientId)}`)).body.team
    expect(after.members.find((m) => m.owner).name).toBe(bob.name)
  })
  test('an offensive team name is refused', async () => {
    const carl = await newPlayer(app.base, 'Carl')
    expect((await carl.post('/api/teams/create', { name: 'f.u.c.k club' })).body.error).toBe('name_not_allowed')
  })
  test('only a few teams a day', async () => {
    const dan = await newPlayer(app.base, 'Dan')
    let refused = 0
    for (let i = 0; i < 5; i++) {
      const r = await dan.post('/api/teams/create', { name: `Squad${i}${Math.floor(Math.random() * 9000)}` })
      if (r.status === 200) await dan.post('/api/teams/leave', {})
      if (r.status === 429) refused++
    }
    expect(refused).toBeGreaterThan(0)
  })
  test('a report is stored; the list is closed without the admin key', async () => {
    expect((await ann.post('/api/reports', { kind: 'team', target: 'Some Team', note: 'rude name' })).status).toBe(200)
    expect((await ann.post('/api/reports', { kind: 'nonsense', target: 'x' })).status).toBe(400)
    const r = await fetch(`${app.base}/api/reports?key=whatever`)
    expect([403, 404]).toContain(r.status)
  })
})

suite('ghosts, events and limits', () => {
  let app, p
  beforeAll(async () => {
    app = await startApp()
    p = await newPlayer(app.base, 'Racer')
  })
  afterAll(() => app.close())

  test('only the better run is kept as the ghost', async () => {
    const { saveGhost } = require('../lib/ghosts')
    const line = (speed) => Array.from({ length: 40 }, (_, i) => [i * 0.25 * speed, 0, 0]).flat()
    const distance = 39 * 0.25 * 20
    expect(await saveGhost(p.clientId, p.name, 'kai', 2000, distance, line(20))).toBe(true)
    expect(await saveGhost(p.clientId, p.name, 'kai', 1000, distance, line(20))).toBe(false)
    expect(await saveGhost(p.clientId, p.name, 'kai', 3000, distance, line(20))).toBe(true)
    const mine = (await p.get(`/api/ghosts?client_id=${encodeURIComponent(p.clientId)}`)).body.mine
    expect(mine.score).toBe(3000)
  })
  test('a ghost that ends far from the real distance is refused', async () => {
    const { saveGhost } = require('../lib/ghosts')
    const line = Array.from({ length: 40 }, (_, i) => [i * 5, 0, 0]).flat()
    const q = await newPlayer(app.base, 'Liar')
    expect(await saveGhost(q.clientId, q.name, 'kai', 5000, 5000, line)).toBe(false)
  })
  test('events: only known names are stored, bad ids are refused', async () => {
    const post = (body) => fetch(`${app.base}/api/events`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-forwarded-for': `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }))
    expect((await post({ sid: 'abcdef123456', events: [{ name: 'app_open' }, { name: 'nope' }] })).body.stored).toBe(1)
    expect((await post({ sid: 'x', events: [{ name: 'app_open' }] })).status).toBe(400)
  })
  test('the rate limiter counts per window and the daily allowance stops at its cap', async () => {
    const { hit, takeDaily } = require('../lib/limits')
    const key = `test:${Math.random()}`
    expect((await hit(key, 2, 60)).ok).toBe(true)
    expect((await hit(key, 2, 60)).ok).toBe(true)
    expect((await hit(key, 2, 60)).ok).toBe(false)
    const who = `arc:${Math.random()}`
    expect(await takeDaily(who, 'gold', 700, 1000)).toBe(700)
    expect(await takeDaily(who, 'gold', 700, 1000)).toBe(300)
    expect(await takeDaily(who, 'gold', 700, 1000)).toBe(0)
  })
})

suite('privacy', () => {
  let app
  beforeAll(async () => {
    app = await startApp()
  })
  afterAll(() => app.close())

  test('deleting an account removes the data, keeps the ledger without the link, and ends the session', async () => {
    const p = await newPlayer(app.base, 'Leaver')
    await p.post('/api/shop/buy', { item: 'head' })
    const wrong = await p.post('/api/privacy/delete', { confirm: 'yes' })
    expect(wrong.status).toBe(400)
    const done = await p.post('/api/privacy/delete', { confirm: 'DELETE' })
    expect(done.status).toBe(200)
    const left = async (table, column) => (await p.sql(`SELECT COUNT(*)::int AS n FROM ${table} WHERE ${column} = $1`, [p.clientId])).rows[0].n
    expect(await left('runner_profiles', 'client_id')).toBe(0)
    expect(await left('runner_inventory', 'client_id')).toBe(0)
    expect(await left('runner_ledger', 'client_id')).toBe(0)
    const after = await p.post('/api/shop/buy', { item: 'head' })
    expect(after.status).toBe(401)
  })
})

suite('runs', () => {
  let app, p
  beforeAll(async () => {
    app = await startApp()
    p = await newPlayer(app.base, 'Runner')
  })
  afterAll(() => app.close())

  const play = async (extra = {}) => {
    const ticket = await p.post('/api/runner/runs/start', {})
    await new Promise((resolve) => setTimeout(resolve, 3300))
    return p.post('/api/runner/runs', {
      name: p.name, score: 1500, coins: 6, distance_m: 60, top_speed: 20, best_combo: 2, duration_s: 3,
      difficulty: 'normal', ticket: ticket.body.ticket, hero: 'kai', ...extra,
    })
  }

  test('a ticketed run banks Gold, earns experience and counts once', async () => {
    const before = (await p.sql('SELECT bank FROM runner_profiles WHERE client_id = $1', [p.clientId])).rows[0].bank
    const run = await play()
    expect(run.status).toBe(200)
    expect(run.body.verified).toBe(true)
    expect(run.body.progress.xp).toBeGreaterThanOrEqual(10)
    const after = (await p.sql('SELECT bank FROM runner_profiles WHERE client_id = $1', [p.clientId])).rows[0].bank
    expect(Number(after)).toBeGreaterThan(Number(before))
  }, 15000)

  test('a ticket cannot be spent more than twice', async () => {
    const ticket = await p.post('/api/runner/runs/start', {})
    await new Promise((resolve) => setTimeout(resolve, 3300))
    const body = { name: p.name, score: 1500, coins: 6, distance_m: 60, top_speed: 20, best_combo: 2, duration_s: 3, difficulty: 'normal', ticket: ticket.body.ticket, hero: 'kai' }
    expect((await p.post('/api/runner/runs', body)).status).toBe(200)
    // A ticket may be used a second time (the post after a revive) but never a third.
    await p.post('/api/runner/runs', body)
    expect([409, 422]).toContain((await p.post('/api/runner/runs', body)).status)
  }, 15000)

  test('a run that used a boost is kept off the pure board', async () => {
    await p.post('/api/shop/buy', { item: 'head' })
    await p.post('/api/shop/loadout', { boosts: ['head'] })
    const ticket = await p.post('/api/runner/runs/start', { boosts: ['head'] })
    expect(ticket.body.boosts).toEqual(['head'])
    await new Promise((resolve) => setTimeout(resolve, 3300))
    await p.post('/api/runner/runs', { name: p.name, score: 9999, coins: 6, distance_m: 60, top_speed: 20, best_combo: 2, duration_s: 3, difficulty: 'normal', ticket: ticket.body.ticket, hero: 'kai' })
    const pure = await fetch(`${app.base}/api/runner/leaderboard?scope=all&mode=pure`).then((r) => r.json())
    expect(pure.entries.some((e) => e.score === 9999)).toBe(false)
  }, 15000)

  test('past the daily allowance a run still counts but pays no more Gold', async () => {
    const day = new Date().toISOString().slice(0, 10)
    await p.sql(`INSERT INTO runner_rate (key, window_start, n) VALUES ($1, NOW(), 60000) ON CONFLICT (key) DO UPDATE SET n = 60000`, [`gold:${p.clientId}:${day}`])
    const before = (await p.sql('SELECT bank FROM runner_profiles WHERE client_id = $1', [p.clientId])).rows[0].bank
    const run = await play()
    expect(run.body.verified).toBe(true)
    const after = (await p.sql('SELECT bank FROM runner_profiles WHERE client_id = $1', [p.clientId])).rows[0].bank
    expect(Number(after)).toBe(Number(before))
  }, 15000)
})
