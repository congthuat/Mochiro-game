// The shop: boosts, looks and bundles for Gold (here) or USDC (through the wallet top-up flow,
// see routes/wallet.js). Every write is server-side and atomic; the client only ever asks.
//
//   GET  /api/shop?client_id=…   → catalog, inventory, loadout, equipped looks
//   POST /api/shop/buy           { client_id, item }            (Gold)
//   POST /api/shop/loadout       { client_id, boosts: [...] }   (at most 2, owned)
//   POST /api/shop/equip         { client_id, slot, item|null } (a look the player owns)
//   POST /api/shop/slot          { client_id, hero, slot, item|null } (an accessory the player owns, in a slot of a hero)
//   POST /api/shop/wear          { client_id, hero, costume|null } (a costume the player owns, per hero)
const { Router } = require('express')
const { dbQuery } = require('../db/client')
const { authorise } = require('../db/session')
const { ensureShopSchema } = require('../db/ensure')
const { featuredCostume } = require('../lib/costumes')
const { SLOTS } = require('../lib/accessories')
const { MAX_LOADOUT, BOOSTS, LOOKS, COSTUMES, ACCESSORIES, BOOST_IDS, grantsFor, priceOf, publicCatalog } = require('../lib/catalog')
const { buyWithGold } = require('../lib/inventory')
const { hit } = require('../lib/limits')

const HERO_IDS = new Set(['kai', 'mika', 'bjorn', 'nyx', 'rin', 'tim', 'ezgi', 'jeremy'])

const router = Router()
router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store')
  next()
})

const cleanClientId = (value) => {
  const id = String(value ?? '').trim()
  return id.length >= 6 && id.length <= 80 ? id : null
}

/** The shop is a feature of its own: if its tables cannot be made, say so instead of crashing. */
async function ready(res) {
  if (await ensureShopSchema()) return true
  res.status(503).json({ error: 'shop_unavailable' })
  return false
}

async function shopState(clientId) {
  const [inv, prof, worn, slotRows] = await Promise.all([
    dbQuery('SELECT item_id, qty FROM runner_inventory WHERE client_id = $1 AND qty > 0', [clientId]),
    dbQuery('SELECT bank, loadout, eq_trail, eq_pet FROM runner_profiles WHERE client_id = $1', [clientId]),
    dbQuery('SELECT hero, costume_id FROM runner_hero_costume WHERE client_id = $1', [clientId]),
    dbQuery('SELECT hero, slot, item_id FROM runner_hero_slots WHERE client_id = $1', [clientId]),
  ])
  const inventory = Object.fromEntries(inv.rows.map((r) => [r.item_id, Number(r.qty)]))
  const p = prof.rows[0]
  const loadout = String(p?.loadout ?? ',')
    .split(',')
    .filter((id) => id && BOOST_IDS.includes(id) && (inventory[id] ?? 0) > 0)
    .slice(0, MAX_LOADOUT)
  return {
    catalog: publicCatalog(),
    bank: Number(p?.bank ?? 0),
    inventory,
    loadout,
    equipped: {
      trail: p?.eq_trail && inventory[p.eq_trail] ? p.eq_trail : null,
      pet: p?.eq_pet && inventory[p.eq_pet] ? p.eq_pet : null,
    },
    // The costume each hero wears, as far as it is still owned.
    costumes: Object.fromEntries(worn.rows.filter((r) => HERO_IDS.has(r.hero) && inventory[r.costume_id]).map((r) => [r.hero, r.costume_id])),
    // The accessory in each slot of each hero, as far as it is still owned: { hero: { head, back, face } }.
    slots: slotRows.rows
      .filter((r) => HERO_IDS.has(r.hero) && SLOTS.includes(r.slot) && inventory[r.item_id] && ACCESSORIES[r.item_id]?.slot === r.slot)
      .reduce((all, r) => ({ ...all, [r.hero]: { ...(all[r.hero] ?? {}), [r.slot]: r.item_id } }), {}),
  }
}

router.get('/', async (req, res) => {
  const clientId = cleanClientId(req.query.client_id)
  // The catalog alone is public: a signed-out visitor can still browse prices.
  if (!clientId) return res.json({ catalog: publicCatalog(), bank: 0, inventory: {}, loadout: [], equipped: { trail: null, pet: null }, costumes: {}, slots: {} })
  try {
    if (!(await ready(res))) return
    res.json(await shopState(clientId))
  } catch (error) {
    console.error('[shop] state failed', error)
    res.status(500).json({ error: 'shop_unavailable' })
  }
})

/** Same wrapper as the economy's: validate the id, check the owner, make sure the row exists. */
function writeRoute(handler) {
  return async (req, res) => {
    const clientId = cleanClientId(req.body?.client_id)
    if (!clientId) return res.status(400).json({ error: 'invalid_client_id' })
    try {
      if (!(await ready(res))) return
      const { ok, error } = await authorise(req, clientId)
      if (!ok) return res.status(401).json({ error })
      if (!(await hit(`shop:${clientId}`, 120, 60)).ok) return res.status(429).json({ error: 'slow_down' })
      await dbQuery(`INSERT INTO runner_profiles (client_id, name) VALUES ($1, 'Runner') ON CONFLICT (client_id) DO NOTHING`, [clientId])
      const outcome = await handler(clientId, req.body ?? {})
      if (outcome?.error) return res.status(outcome.status ?? 400).json({ error: outcome.error })
      res.json({ ...(outcome ?? {}), state: await shopState(clientId) })
    } catch (error) {
      console.error('[shop] write failed', error)
      res.status(500).json({ error: 'shop_write_failed' })
    }
  }
}

router.post(
  '/buy',
  writeRoute(async (clientId, body) => {
    const itemId = String(body.item ?? '')
    const price = priceOf(itemId)
    const grants = grantsFor(itemId)
    if (!price || !grants) return { error: 'unknown_item' }
    // Epic and legendary costumes are paid in USDC only: the Gold route says so instead of pricing them at nothing.
    if (price.gold === null) return { error: 'usdc_only', status: 400 }
    // A one-off look or costume can only be bought once (a bundle that includes one still pays out).
    const ownedGuard = price.kind === 'look' || price.kind === 'pass' || price.kind === 'costume' || price.kind === 'accessory' || price.kind === 'paint' || price.kind === 'vehicle' ? itemId : null
    // The costume of the day costs less Gold until midnight UTC (the price the shop showed).
    const featured = featuredCostume()
    const gold = featured.id === itemId ? featured.gold : price.gold
    const result = await buyWithGold(clientId, itemId, gold, grants, ownedGuard)
    if (!result) {
      const { rows } = await dbQuery('SELECT bank FROM runner_profiles WHERE client_id = $1', [clientId])
      if (ownedGuard) {
        const owned = await dbQuery('SELECT 1 FROM runner_inventory WHERE client_id = $1 AND item_id = $2', [clientId, itemId])
        if (owned.rows[0]) return { error: 'already_owned', status: 409 }
      }
      return Number(rows[0]?.bank ?? 0) < gold ? { error: 'not_enough_coins', status: 402 } : { error: 'purchase_failed', status: 409 }
    }
    return { bought: itemId }
  })
)

router.post(
  '/loadout',
  writeRoute(async (clientId, body) => {
    const wanted = Array.isArray(body.boosts) ? body.boosts.map(String) : []
    const unique = [...new Set(wanted)].filter((id) => Object.hasOwn(BOOSTS, id)).slice(0, MAX_LOADOUT)
    const owned = await dbQuery('SELECT item_id FROM runner_inventory WHERE client_id = $1 AND qty > 0 AND item_id = ANY($2)', [clientId, unique])
    const have = new Set(owned.rows.map((r) => r.item_id))
    const picked = unique.filter((id) => have.has(id))
    await dbQuery('UPDATE runner_profiles SET loadout = $2, updated_at = NOW() WHERE client_id = $1', [clientId, `,${picked.join(',')}${picked.length ? ',' : ''}`])
    return {}
  })
)

router.post(
  '/equip',
  writeRoute(async (clientId, body) => {
    const slot = body.slot === 'trail' || body.slot === 'pet' ? body.slot : null
    if (!slot) return { error: 'unknown_slot' }
    const item = body.item === null || body.item === undefined || body.item === '' ? null : String(body.item)
    if (item !== null) {
      if (!Object.hasOwn(LOOKS, item) || LOOKS[item].slot !== slot) return { error: 'unknown_item' }
      const owned = await dbQuery('SELECT 1 FROM runner_inventory WHERE client_id = $1 AND item_id = $2 AND qty > 0', [clientId, item])
      if (!owned.rows[0]) return { error: 'not_owned', status: 409 }
    }
    const column = slot === 'trail' ? 'eq_trail' : 'eq_pet' // whitelisted above
    await dbQuery(`UPDATE runner_profiles SET ${column} = $2, updated_at = NOW() WHERE client_id = $1`, [clientId, item])
    return {}
  })
)

router.post(
  '/slot',
  writeRoute(async (clientId, body) => {
    const hero = String(body.hero ?? '')
    if (!HERO_IDS.has(hero)) return { error: 'unknown_hero' }
    const slot = String(body.slot ?? '')
    if (!SLOTS.includes(slot)) return { error: 'unknown_slot' }
    const item = body.item === null || body.item === undefined || body.item === '' ? null : String(body.item)
    if (item === null) {
      await dbQuery('DELETE FROM runner_hero_slots WHERE client_id = $1 AND hero = $2 AND slot = $3', [clientId, hero, slot])
      return {}
    }
    if (!Object.hasOwn(ACCESSORIES, item) || ACCESSORIES[item].slot !== slot) return { error: 'unknown_item' }
    // One statement: it is saved only if the player really owns it.
    const { rowCount } = await dbQuery(
      `INSERT INTO runner_hero_slots (client_id, hero, slot, item_id)
       SELECT $1, $2, $3, $4 WHERE EXISTS (SELECT 1 FROM runner_inventory WHERE client_id = $1 AND item_id = $4 AND qty > 0)
       ON CONFLICT (client_id, hero, slot) DO UPDATE SET item_id = EXCLUDED.item_id, updated_at = NOW()`,
      [clientId, hero, slot, item]
    )
    if (!rowCount) return { error: 'not_owned', status: 409 }
    return {}
  })
)

router.post(
  '/wear',
  writeRoute(async (clientId, body) => {
    const hero = String(body.hero ?? '')
    if (!HERO_IDS.has(hero)) return { error: 'unknown_hero' }
    const costume = body.costume === null || body.costume === undefined || body.costume === '' ? null : String(body.costume)
    if (costume === null) {
      await dbQuery('DELETE FROM runner_hero_costume WHERE client_id = $1 AND hero = $2', [clientId, hero])
      return {}
    }
    if (!Object.hasOwn(COSTUMES, costume)) return { error: 'unknown_item' }
    // One statement: it is saved only if the player really owns it.
    const { rowCount } = await dbQuery(
      `INSERT INTO runner_hero_costume (client_id, hero, costume_id)
       SELECT $1, $2, $3 WHERE EXISTS (SELECT 1 FROM runner_inventory WHERE client_id = $1 AND item_id = $3 AND qty > 0)
       ON CONFLICT (client_id, hero) DO UPDATE SET costume_id = EXCLUDED.costume_id, updated_at = NOW()`,
      [clientId, hero, costume]
    )
    if (!rowCount) return { error: 'not_owned', status: 409 }
    return {}
  })
)

module.exports = router
