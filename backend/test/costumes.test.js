// The costume catalogue (pure) and the routes that sell and dress them (needs a database).
const { test, expect, describe, beforeAll, afterAll } = require('bun:test')
const { enabled, startApp, newPlayer } = require('./helpers')
const { COSTUMES, COSTUME_IDS, COLLECTION_IDS, RARITIES, featuredCostume } = require('../lib/costumes')
const S = require('../lib/seasons')
const { priceOf, grantsFor, publicCatalog } = require('../lib/catalog')
const { seasonOf, onSale } = require('../lib/costumes')

describe('costume catalogue', () => {
  test('the frontend draws exactly the costumes the server sells', () => {
    const source = require('node:fs').readFileSync(require('node:path').join(__dirname, '../../frontend/src/runner/costumes.ts'), 'utf8')
    const drawn = [...source.matchAll(/id: '(cs_[a-z_]+)', collection: '([a-z]+)'/g)].map((m) => [m[1], m[2]])
    expect(drawn.map(([id]) => id)).toEqual(COSTUME_IDS)
    for (const [id, collection] of drawn) expect(COSTUMES[id].collection).toBe(collection)
  })
  test('The catalogue is ten collections of ten, with no duplicate id', () => {
    expect(Object.keys(COLLECTION_IDS)).toEqual(['mochiro', 'builder', 'stable', 'viet', 'circle', 'chain', 'speed', 'cosmos', 'myth', 'city'])
    expect(COSTUME_IDS.length).toBe(100)
    expect(new Set(COSTUME_IDS).size).toBe(100)
  })
  test('every id fits the wallet memo and gift id pattern', () => {
    for (const id of COSTUME_IDS) expect(/^[a-z_]{2,24}$/.test(id)).toBe(true)
  })
  test('each collection is 3 common, 3 uncommon, 2 rare, 1 epic, 1 legendary', () => {
    for (const ids of Object.values(COLLECTION_IDS)) {
      const count = {}
      for (const id of ids) count[COSTUMES[id].rarity] = (count[COSTUMES[id].rarity] ?? 0) + 1
      expect(count).toEqual({ common: 3, uncommon: 3, rare: 2, epic: 1, legendary: 1 })
    }
  })
  test('rarity decides how a costume is paid for', () => {
    expect(RARITIES.common).toEqual({ gold: 3000, usdc: null })
    expect(RARITIES.uncommon).toEqual({ gold: 7000, usdc: null })
    expect(RARITIES.rare).toEqual({ gold: 14000, usdc: '1' })
    expect(RARITIES.epic).toEqual({ gold: null, usdc: '3' })
    expect(RARITIES.legendary).toEqual({ gold: null, usdc: '5' })
  })
  test('USDC prices stay in the 1 to 5 band and Rare Gold is 7x the Gold of one USDC', () => {
    for (const id of COSTUME_IDS) {
      const { usdc, gold, rarity } = COSTUMES[id]
      if (usdc !== null) expect(Number(usdc)).toBeGreaterThanOrEqual(1)
      if (usdc !== null) expect(Number(usdc)).toBeLessThanOrEqual(5)
      if (rarity === 'rare') expect(gold).toBe(Number(usdc) * 2000 * 7)
    }
  })
  test('a costume is priced, granted once and shown in the public catalogue', () => {
    const id = 'cs_chef_mochi'
    expect(priceOf(id)).toEqual({ gold: 14000, usdc: '1', kind: 'costume' })
    expect(grantsFor(id)).toEqual([{ item: id, qty: 1, stack: false }])
    expect(publicCatalog().costumes[id]).toEqual({ collection: 'mochiro', rarity: 'rare', gold: 14000, usdc: '1', season: null })
  })
  test('the costume of the day is the same for everyone, costs 30% less Gold, and changes with the date', () => {
    const noon = Date.UTC(2026, 11, 9, 12)
    const a = featuredCostume(noon)
    expect(featuredCostume(noon + 3_600_000)).toEqual(a)
    expect(COSTUMES[a.id].gold).not.toBeNull()
    expect(a.gold).toBe(Math.round((COSTUMES[a.id].gold * 0.7) / 100) * 100)
    expect(a.ends).toBe(Date.UTC(2026, 11, 10))
    const seen = new Set()
    for (let d = 0; d < 30; d += 1) {
      const f = featuredCostume(noon + d * 86_400_000)
      expect(COSTUMES[f.id].gold).not.toBeNull()
      seen.add(f.id)
    }
    expect(seen.size).toBeGreaterThan(10)
  })
  test('the Tet costume is on sale only in its windows, and everything else all year', () => {
    const id = 'cs_red_tet_ao_dai'
    const dec = Date.UTC(2026, 11, 9)
    const feb = Date.UTC(2027, 1, 6)
    expect(onSale(id, dec)).toBe(false)
    expect(priceOf(id, dec)).toBeNull()
    expect(seasonOf(id, dec)).toEqual({ open: false, from: Date.UTC(2027, 0, 15), to: Date.UTC(2027, 1, 22) })
    expect(priceOf(id, feb)).toEqual({ gold: 14000, usdc: '1', kind: 'costume' })
    expect(onSale(id, Date.UTC(2027, 5, 1))).toBe(false)
    expect(onSale(id, Date.UTC(2028, 0, 26))).toBe(true)
    expect(seasonOf('cs_chef_mochi')).toBeNull()
    expect(onSale('cs_chef_mochi', dec)).toBe(true)
  })
  test('the Mid-Autumn lantern opens around the festival each year', () => {
    const id = 'cs_mid_autumn_lantern'
    expect(onSale(id, Date.UTC(2026, 11, 9))).toBe(false)
    expect(onSale(id, Date.UTC(2027, 8, 15))).toBe(true)
    expect(onSale(id, Date.UTC(2027, 9, 20))).toBe(false)
    expect(onSale(id, Date.UTC(2028, 9, 3))).toBe(true)
  })
  test('a limited costume is never the costume of the day outside its window', () => {
    for (let d = 0; d < 400; d += 1) {
      const now = Date.UTC(2026, 11, 1) + d * 86_400_000
      expect(onSale(featuredCostume(now).id, now)).toBe(true)
    }
  })
  test('each collection is a set that pays a trail the player cannot buy', () => {
    for (const [name, trail] of [['mochiro', 'trail_petals'], ['builder', 'trail_commits'], ['stable', 'trail_peg'], ['viet', 'trail_lotus'], ['circle', 'trail_rings'], ['chain', 'trail_chains'], ['speed', 'trail_bolts'], ['cosmos', 'trail_stardust'], ['myth', 'trail_embers'], ['city', 'trail_neonsign']]) {
      const set = S.COLLECTIONS[`cos_${name}`]
      expect(set.items).toEqual(COLLECTION_IDS[name])
      expect(set.reward.items).toEqual([{ item: trail, qty: 1 }])
      expect(priceOf(trail)).toBeNull()
    }
  })
})

const suite = enabled ? describe : describe.skip

suite('costume shop', () => {
  let app, p
  beforeAll(async () => {
    app = await startApp()
    p = await newPlayer(app.base, 'Dresser')
  })
  afterAll(() => app.close())
  const state = async () => (await p.get(`/api/shop?client_id=${encodeURIComponent(p.clientId)}`)).body

  test('a common costume is bought with Gold, once', async () => {
    const r = await p.post('/api/shop/buy', { item: 'cs_pink_mochi_hoodie' })
    expect(r.status).toBe(200)
    expect(r.body.state.inventory.cs_pink_mochi_hoodie).toBe(1)
    expect(r.body.state.bank).toBe(20000 - 3000)
    const again = await p.post('/api/shop/buy', { item: 'cs_pink_mochi_hoodie' })
    expect(again.status).toBe(409)
    expect(again.body.error).toBe('already_owned')
    expect((await state()).bank).toBe(20000 - 3000)
  })
  test('epic and legendary costumes cannot be bought with Gold', async () => {
    for (const id of ['cs_sakura_kimono', 'cs_golden_mochi']) {
      const r = await p.post('/api/shop/buy', { item: id })
      expect(r.status).toBe(400)
      expect(r.body.error).toBe('usdc_only')
    }
    expect((await state()).bank).toBe(20000 - 3000)
  })
  test('a costume is worn per hero, and only if it is owned', async () => {
    const owned = await p.post('/api/shop/wear', { hero: 'kai', costume: 'cs_pink_mochi_hoodie' })
    expect(owned.status).toBe(200)
    expect(owned.body.state.costumes).toEqual({ kai: 'cs_pink_mochi_hoodie' })
    const other = await p.post('/api/shop/wear', { hero: 'mika', costume: 'cs_gm_hoodie' })
    expect(other.status).toBe(409)
    expect(other.body.error).toBe('not_owned')
    expect((await state()).costumes).toEqual({ kai: 'cs_pink_mochi_hoodie' })
  })
  test('the same costume can be worn by two heroes, and taken off', async () => {
    expect((await p.post('/api/shop/wear', { hero: 'mika', costume: 'cs_pink_mochi_hoodie' })).body.state.costumes).toEqual({
      kai: 'cs_pink_mochi_hoodie',
      mika: 'cs_pink_mochi_hoodie',
    })
    expect((await p.post('/api/shop/wear', { hero: 'kai', costume: null })).body.state.costumes).toEqual({ mika: 'cs_pink_mochi_hoodie' })
  })
  test('unknown heroes and costumes are refused', async () => {
    expect((await p.post('/api/shop/wear', { hero: 'nobody', costume: null })).body.error).toBe('unknown_hero')
    expect((await p.post('/api/shop/wear', { hero: 'kai', costume: 'cs_nonsense' })).body.error).toBe('unknown_item')
  })
  test('the costume of the day is bought at the day\'s price', async () => {
    const f = featuredCostume()
    const before = (await state()).bank
    expect((await state()).catalog.featured.id).toBe(f.id)
    const r = await p.post('/api/shop/buy', { item: f.id })
    // Already owned (the common one bought above can be today's pick): then nothing is charged.
    if (r.status === 200) expect(r.body.state.bank).toBe(before - f.gold)
    else expect(r.body.error).toBe('already_owned')
  })
  test('owning a whole collection pays its reward once', async () => {
    const q = await newPlayer(app.base, 'Collector')
    for (const id of COLLECTION_IDS.mochiro) await q.sql('INSERT INTO runner_inventory (client_id, item_id, qty) VALUES ($1, $2, 1)', [q.clientId, id])
    const first = await q.post('/api/progress/claim', { kind: 'collection', id: 'cos_mochiro' })
    expect(first.status).toBe(200)
    const shop = (await q.get(`/api/shop?client_id=${encodeURIComponent(q.clientId)}`)).body
    expect(shop.inventory.trail_petals).toBe(1)
    expect((await q.post('/api/progress/claim', { kind: 'collection', id: 'cos_mochiro' })).body.error).toBe('already_claimed')
    expect((await q.post('/api/progress/claim', { kind: 'collection', id: 'cos_builder' })).body.error).toBe('incomplete')
  })
  test('a Gold gift of an epic costume is refused, a common one is accepted', async () => {
    const friend = await newPlayer(app.base, 'Friend')
    expect((await p.post('/api/gifts/send', { item: 'cs_sakura_kimono', to_name: friend.name })).body.error).toBe('usdc_only')
    expect((await p.post('/api/gifts/send', { item: 'cs_matcha_mochi', to_name: friend.name })).status).toBe(200)
  })
})
