// The routes that move Gold, items and data, run against a real database.
const { test, expect, describe, beforeAll, afterAll } = require('bun:test')
const { enabled, startApp, newPlayer } = require('./helpers')
const { seasonAt } = require('../lib/seasons')
const { passId } = require('../lib/catalog')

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
    await p.sql('INSERT INTO runner_season_xp (client_id, season_key, xp) VALUES ($1, $2, 400) ON CONFLICT (client_id, season_key) DO UPDATE SET xp = 400', [p.clientId, seasonAt().key])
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
    expect((await p.post('/api/shop/buy', { item: passId() })).status).toBe(200)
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
    expect((await ann.post('/api/gifts/send', { to_name: bob.name, item: passId() })).body.error).toBe('not_giftable')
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
    // Cup events used to be dropped silently by the backend allowlist (BUG11).
    expect((await post({ sid: 'abcdef123456', events: [{ name: 'speed_cup_start' }, { name: 'speed_cup_finish' }] })).body.stored).toBe(2)
  })
  test('summary reports cohort D1/D7/D30 retention, aggregate only', async () => {
    process.env.ANALYTICS_ADMIN_KEY = 'retention-test-key'
    try {
      const summary = () => fetch(`${app.base}/api/events/summary`, { headers: { authorization: 'Bearer retention-test-key' } }).then((r) => r.json())
      const before = (await summary()).retention
      const tag = Math.random().toString(36).slice(2, 10)
      const seed = (client, daysAgo) => p.sql(
        `INSERT INTO runner_runs (client_id, name, score, created_at) VALUES ($1, 'Cohort', 1, NOW() - ($2 || ' days')::interval)`,
        [`cohort-${tag}-${client}`, String(daysAgo)],
      )
      await seed('a', 8); await seed('a', 7) // back on D1, not D7
      await seed('b', 8) // never came back
      const after = (await summary()).retention
      expect(after.d1.eligible - before.d1.eligible).toBe(2)
      expect(after.d1.retained - before.d1.retained).toBe(1)
      expect(after.d7.eligible - before.d7.eligible).toBe(2)
      expect(after.d7.retained - before.d7.retained).toBe(0)
      expect(after.d30.eligible - before.d30.eligible).toBe(0) // cohort not matured yet
      expect(JSON.stringify(after)).not.toContain(tag)
    } finally {
      delete process.env.ANALYTICS_ADMIN_KEY
    }
  })
  test('validating a USDC pack snapshots a 48-hour payment order', async () => {
    const r = await p.post('/api/wallet/validate', { pack: `item:${passId()}` })
    expect(r.status).toBe(200)
    expect(r.body.orderId).toMatch(/^[0-9a-f]{16}$/)
    expect(r.body.memo).toBe(`mochiro-topup:${r.body.orderId}`)
    const { rows } = await p.sql('SELECT * FROM payment_orders WHERE order_id = $1', [r.body.orderId])
    expect(rows[0].client_id).toBe(p.clientId)
    expect(rows[0].item).toBe(passId())
    expect(rows[0].season_key).toBe(seasonAt().key)
    expect(rows[0].status).toBe('created')
    const hours = (new Date(rows[0].expires_at) - Date.now()) / 3600_000
    expect(hours).toBeGreaterThan(47)
    expect(hours).toBeLessThan(49)
    expect((await p.post('/api/wallet/validate', { pack: 'item:nonsense' })).status).toBe(400)
  })
  test('daily allowance: 100 left of the cap grants 100 of 1000, then nothing after a revive', async () => {
    const { takeDailyDetailed } = require('../lib/limits')
    const who = `arc:${Math.random()}`
    expect(await takeDailyDetailed(who, 'gold', 59900, 60000)).toEqual({ granted: 59900, error: false })
    expect(await takeDailyDetailed(who, 'gold', 1000, 60000)).toEqual({ granted: 100, error: false })
    // A revive continuation after the cap grants 0 — and that is the cap, not an error.
    expect(await takeDailyDetailed(who, 'gold', 500, 60000)).toEqual({ granted: 0, error: false })
    // A database error also grants 0 but is flagged, so the UI never calls it the cap.
    expect(await takeDailyDetailed(who, 'gold', 500, 'not-a-cap')).toEqual({ granted: 0, error: true })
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
    // Concurrent takes serialise on the counter row: together they never pass the cap.
    const racer = `arc:${Math.random()}`
    const grants = await Promise.all(Array.from({ length: 10 }, () => takeDaily(racer, 'gold', 300, 1000)))
    expect(grants.reduce((a, b) => a + b, 0)).toBe(1000)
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

suite('runs held for review', () => {
  let app, p
  const KEY = 'test-admin-key-123'
  const admin = (path, init = {}) =>
    fetch(`${app.base}${path}`, { ...init, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}`, ...(init.headers ?? {}) } })
  const insertRun = async (score, { verified, flag }) =>
    (
      await p.sql(
        `INSERT INTO runner_runs (client_id, name, score, coins, distance_m, top_speed, best_combo, duration_s, verified, flag, difficulty)
         VALUES ($1, 'Held Runner', $2, 10, 500, 30, 5, 60, $3, $4, 'normal') RETURNING id`,
        [p.clientId, score, verified, flag],
      )
    ).rows[0].id

  beforeAll(async () => {
    app = await startApp()
    p = await newPlayer(app.base, 'Held')
  })
  afterAll(() => {
    delete process.env.ANALYTICS_ADMIN_KEY
    app.close()
  })

  test('only a score more than three times the best on the board is held', async () => {
    const { needsReview, REVIEW } = require('../routes/runner').__test
    expect(REVIEW.overTop).toBe(3)
    const top = Number((await p.sql('SELECT COALESCE(MAX(score), 0)::bigint AS top FROM runner_runs WHERE verified = true')).rows[0].top)
    const big = Math.max(top, 400_000)
    await insertRun(big, { verified: true, flag: null })
    const best = Math.max(top, big)
    expect(await needsReview({ score: best * 2 })).toBe(false) // doubling the best is just a great run
    expect(await needsReview({ score: best * 3 + 10 })).toBe(true)
    expect(await needsReview({ score: 100_000 })).toBe(false) // too small to matter
  })

  test('the owner routes do not exist without a key, and refuse a wrong one', async () => {
    delete process.env.ANALYTICS_ADMIN_KEY
    expect((await fetch(`${app.base}/api/review`)).status).toBe(404)
    process.env.ANALYTICS_ADMIN_KEY = KEY
    expect((await fetch(`${app.base}/api/review`)).status).toBe(403)
    expect((await fetch(`${app.base}/api/review?key=nope`)).status).toBe(403)
    expect((await admin('/api/review')).status).toBe(200)
    expect((await fetch(`${app.base}/api/review?key=${KEY}`)).status).toBe(200) // the query form works too
  })

  test('a held run is listed, shown to its owner as pending, kept off the board, then approved onto it', async () => {
    process.env.ANALYTICS_ADMIN_KEY = KEY
    // Above everything already on the board, so it is on the top-20 whatever this database held before.
    const top = Number((await p.sql('SELECT COALESCE(MAX(score), 0)::bigint AS top FROM runner_runs')).rows[0].top)
    const SCORE = Math.max(top, 20_000_000) + 1_000_000 + Math.floor(Math.random() * 1000)
    const id = await insertRun(SCORE, { verified: false, flag: 'review' })
    const list = await (await admin('/api/review')).json()
    expect(list.held.some((run) => run.id === id && Number(run.score) === SCORE)).toBe(true)
    expect(typeof list.topVerified).toBe('number')

    const pending = await (await fetch(`${app.base}/api/runner/pending?client_id=${encodeURIComponent(p.clientId)}`)).json()
    expect(pending.pending).toBe(SCORE)
    const board = await (await fetch(`${app.base}/api/runner/leaderboard?scope=all&mode=all`)).json()
    expect(board.entries.some((entry) => Number(entry.score) === SCORE)).toBe(false)

    const approved = await admin('/api/review', { method: 'POST', body: JSON.stringify({ id, action: 'approve' }) })
    expect(approved.status).toBe(200)
    const after = await (await fetch(`${app.base}/api/runner/leaderboard?scope=all&mode=all`)).json()
    expect(after.entries.some((entry) => Number(entry.score) === SCORE)).toBe(true)
    expect((await (await fetch(`${app.base}/api/runner/pending?client_id=${encodeURIComponent(p.clientId)}`)).json()).pending).toBe(null)
    // A run can be decided once.
    expect((await admin('/api/review', { method: 'POST', body: JSON.stringify({ id, action: 'reject' }) })).status).toBe(404)
  })

  test('a rejected run stays off the board for good', async () => {
    process.env.ANALYTICS_ADMIN_KEY = KEY
    const id = await insertRun(5_000_000 + Math.floor(Math.random() * 1000), { verified: false, flag: 'review' })
    expect((await admin('/api/review', { method: 'POST', body: JSON.stringify({ id, action: 'reject' }) })).status).toBe(200)
    const row = (await p.sql('SELECT verified, flag FROM runner_runs WHERE id = $1', [id])).rows[0]
    expect(row.verified).toBe(false)
    expect(row.flag).toBe('rejected')
    expect((await admin('/api/review', { method: 'POST', body: JSON.stringify({ id, action: 'approve' }) })).status).toBe(404)
    expect((await admin('/api/review', { method: 'POST', body: JSON.stringify({ id: 'x', action: 'approve' }) })).status).toBe(400)
  })
})

suite('rival', () => {
  let app, me, near, far, guestRival
  beforeAll(async () => {
    app = await startApp()
    me = await newPlayer(app.base, 'Me')
    near = await newPlayer(app.base, 'Near')
    far = await newPlayer(app.base, 'Far')
    guestRival = await newPlayer(app.base, 'GuestRival')
    const run = (p, score, verified = true) =>
      p.sql('INSERT INTO runner_runs (client_id, name, score, verified) VALUES ($1, $2, $3, $4)', [p.clientId, p.name, score, verified])
    await run(me, 1000)
    await run(me, 900)
    await run(near, 1100)
    await run(near, 5000, false) // unverified: must not become the rival score
    await run(far, 900000)
    // Isolated guest rival just above the guest's 2000, so the shared test DB's
    // other rows (e.g. an earlier suite's 9999) can never become the expected rival.
    await run(guestRival, 2001)
  })
  afterAll(() => app.close())

  test('signed in, the best is the server verified best and the rival is the nearest above it', async () => {
    const r = await me.get(`/api/runner/rival?client_id=${encodeURIComponent(me.clientId)}&best=1`)
    expect(r.status).toBe(200)
    expect(r.body.serverBest).toBe(1000)
    expect(r.body.myBest).toBe(1000)
    expect(r.body.rival).toEqual({ name: near.name, score: 1100 })
  })

  test('a guest picks a rival from the device best, across everyone', async () => {
    const res = await fetch(`${app.base}/api/runner/rival?client_id=guest-device-1&best=2000`)
    const r = await res.json()
    expect(res.status).toBe(200)
    expect(r.serverBest).toBe(null)
    expect(r.myBest).toBe(2000)
    expect(r.rival).toEqual({ name: guestRival.name, score: 2001 })
  })

  test('no best, no rival', async () => {
    const r = await (await fetch(`${app.base}/api/runner/rival?client_id=guest-device-1&best=0`)).json()
    expect(r.rival).toBe(null)
  })
})
