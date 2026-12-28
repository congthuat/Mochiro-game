// Rules that need no database: the catalog, seasons, moderation, ghost recordings, gift notes.
const { test, expect, describe } = require('bun:test')
const catalog = require('../lib/catalog')
const seasons = require('../lib/seasons')
const { nameBlocked, textBlocked } = require('../lib/moderation')
const { cleanSamples } = require('../lib/ghosts')
const { cleanNote, giftable } = require('../lib/gifts')
const { resolvePack, packFromOrder, orderExpired, memoOrderId } = require('../routes/wallet').__test
const { ALLOWED: EVENT_NAMES } = require('../routes/events')
const fs = require('node:fs')
const path = require('node:path')

describe('catalog', () => {
  test('every boost and look has a Gold price and a USDC price between 0 and 5', () => {
    for (const [id, item] of Object.entries({ ...catalog.BOOSTS, ...catalog.LOOKS })) {
      expect(typeof item.gold).toBe('number')
      const usdc = Number(item.usdc)
      expect(usdc).toBeGreaterThanOrEqual(0)
      expect(usdc).toBeLessThanOrEqual(5)
      expect(id).toMatch(/^[a-z_]{2,24}$/)
    }
  })
  test('a season reward look cannot be bought', () => {
    expect(catalog.priceOf('trail_neon')).toBeNull()
    expect(catalog.grantsFor('trail_neon')).toEqual([{ item: 'trail_neon', qty: 1, stack: false }])
  })
  test('the pass is priced for the current season only', () => {
    expect(catalog.priceOf(catalog.passId())?.kind).toBe('pass')
    expect(catalog.priceOf('pass_s999')).toBeNull()
  })
  test('a bundle grants every item it lists', () => {
    const grants = catalog.grantsFor('starter')
    expect(grants.map((g) => g.item).sort()).toEqual(Object.keys(catalog.BUNDLES.starter.grants).sort())
  })
  test('special vehicles are Gold-only, granted once and listed publicly', () => {
    expect(Object.keys(catalog.VEHICLES)).toHaveLength(16)
    expect(catalog.priceOf('car_daichi')).toEqual({ gold: 15000, usdc: null, kind: 'vehicle' })
    expect(catalog.grantsFor('car_kazemoto')).toEqual([{ item: 'car_kazemoto', qty: 1, stack: false }])
    expect(catalog.publicCatalog().vehicles.car_akari).toEqual({ body: 'akari', gold: 11000, usdc: null })
  })
  test('a loadout never holds more than five boosts', () => {
    expect(catalog.MAX_LOADOUT).toBe(5)
  })
})

describe('wallet packs (BUG01 regression)', () => {
  test('the season pass resolves as a USDC pack despite the digit in its id', () => {
    const pack = resolvePack(`item:${catalog.passId()}`)
    expect(pack?.item).toBe(catalog.passId())
    expect(pack?.usdc).toBe(catalog.priceOf(catalog.passId()).usdc)
  })
  test('an order snapshot delivers after a season rollover as the new pass', () => {
    const order = { pack: 'item:pass_s1', item: 'pass_s1', gift: null, usdc: '4', arc: 0, expires_at: new Date(Date.now() + 3600_000) }
    // Whatever season is current now, an old-season pass snapshot grants that season's pass.
    expect(packFromOrder(order).item).toBe(catalog.passId())
    expect(catalog.grantsFor(packFromOrder(order).item)).toEqual([{ item: catalog.passId(), qty: 1, stack: false }])
    // A limited costume snapshot keeps its item and price even outside its window.
    const costume = packFromOrder({ pack: 'item:cos_limited', item: 'cos_limited', gift: null, usdc: '2', arc: 0 })
    expect(costume.item).toBe('cos_limited')
    expect(costume.usdc).toBe('2')
  })
  test('orders expire 48 hours after validation and memos carry the order id', () => {
    const expires = Date.now() + 48 * 3600_000
    const order = { expires_at: new Date(expires) }
    expect(orderExpired(order, expires / 1000 - 60)).toBe(false)
    expect(orderExpired(order, expires / 1000 + 60)).toBe(true)
    expect(memoOrderId('mochiro-topup:0123456789abcdef')).toBe('0123456789abcdef')
    expect(memoOrderId('mochiro-topup:item:pass_s1:abcd1234')).toBeNull()
    expect(memoOrderId('something else')).toBeNull()
  })
  test('unknown and Gold-only items do not resolve', () => {
    expect(resolvePack('item:nonsense')).toBeNull()
    expect(resolvePack('item:car_daichi')).toBeNull()
    expect(resolvePack('item:pass_s999')).toBeNull()
  })
})

describe('seasons', () => {
  test('seasons follow each other without a gap', () => {
    const a = seasons.seasonAt(Date.UTC(2026, 11, 1))
    const b = seasons.seasonAt(a.end)
    expect(a.key).toBe('s1')
    expect(b.key).toBe('s2')
    expect(b.start).toBe(a.end)
  })
  test('levels stop at the maximum', () => {
    expect(seasons.seasonLevel(0, 's1')).toBe(0)
    expect(seasons.seasonLevel(600, 's1')).toBe(5)
    expect(seasons.seasonLevel(10_000_000, 's1')).toBe(seasons.SEASON_LEVELS)
    expect(seasons.heroLevel(10_000_000)).toBe(seasons.HERO_MAX_LEVEL)
  })
  test('season 1 keeps 120 XP per level, season 2 onward takes 240', () => {
    const s1 = seasons.seasonAt(Date.UTC(2026, 11, 28))
    const s2 = seasons.seasonAt(s1.end)
    const s3 = seasons.seasonAt(s2.end)
    expect(seasons.seasonXpPerLevel(s1)).toBe(120)
    expect(seasons.seasonXpPerLevel(s2)).toBe(240)
    expect(seasons.seasonXpPerLevel(s3)).toBe(240)
    expect(seasons.seasonXpPerLevel('s1')).toBe(120)
    expect(seasons.seasonXpPerLevel(2)).toBe(240)
    // A maxed season-1 player stays maxed in s1; the same XP is level 15 in s2.
    expect(seasons.seasonLevel(3600, s1)).toBe(30)
    expect(seasons.seasonLevel(3600, s2)).toBe(15)
    expect(seasons.seasonLevel(7200, s2)).toBe(30)
    expect(seasons.seasonLevel(7199, s2)).toBe(29)
  })
  test('the pass track pays out the exclusive look at level 8', () => {
    expect(seasons.seasonReward('premium', 8).items[0].item).toBe('trail_neon')
  })
  test('a run is worth between 10 and 150 experience', () => {
    expect(seasons.runXp(0, 0)).toBe(10)
    expect(seasons.runXp(1_000_000, 1_000_000)).toBe(150)
  })
  test('the community week starts on a Monday', () => {
    const week = seasons.communityWeek(Date.UTC(2026, 11, 3, 15))
    expect(new Date(week.start).getUTCDay()).toBe(1)
    expect(week.end - week.start).toBe(7 * 86_400_000)
  })
})

describe('moderation', () => {
  test('blocks disguised insults and plain names pass', () => {
    expect(nameBlocked('f.u.c.k')).toBe(true)
    expect(nameBlocked('admin')).toBe(true)
    expect(nameBlocked('Makoto')).toBe(false)
    expect(nameBlocked('Scunthorpe')).toBe(false)
  })
  test('free text is checked word by word', () => {
    expect(textBlocked('good luck runner')).toBe(false)
    expect(textBlocked('đ.m mày')).toBe(true)
  })
})

describe('ghost recordings', () => {
  const run = (speed, n = 20) => Array.from({ length: n }, (_, i) => [i * 0.25 * speed, 0, 0]).flat()
  test('a believable run is kept', () => {
    expect(cleanSamples(run(20))).not.toBeNull()
  })
  test('too fast, backwards, or out of the road is refused', () => {
    expect(cleanSamples(run(400))).toBeNull()
    expect(cleanSamples([5, 0, 0, 4, 0, 0, 6, 0, 0, 7, 0, 0])).toBeNull()
    expect(cleanSamples([0, 99, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0])).toBeNull()
    expect(cleanSamples([1, 2, 3])).toBeNull()
  })
})

describe('gifts', () => {
  test('notes lose control characters and markup and stop at 80', () => {
    expect(cleanNote('hi <b>there</b>\n\n friend')).not.toMatch(/[<>\n]/)
    expect(cleanNote('x'.repeat(200))).toHaveLength(80)
  })
  test('the season pass cannot be given away', () => {
    expect(giftable(catalog.passId())).toBeNull()
    expect(giftable('head')).not.toBeNull()
  })
})

describe('analytics events (BUG11 regression)', () => {
  test('backend accepts exactly the event names the frontend sends', () => {
    const src = fs.readFileSync(path.join(__dirname, '../../frontend/src/lib/analytics.ts'), 'utf8')
    const block = src.slice(src.indexOf('export type EventName'), src.indexOf('type Props'))
    const frontend = [...block.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort()
    expect([...EVENT_NAMES].sort()).toEqual(frontend)
    expect(EVENT_NAMES.has('speed_cup_start')).toBe(true)
    expect(EVENT_NAMES.has('speed_cup_finish')).toBe(true)
  })
})
