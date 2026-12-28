// The shop catalog: one list the server prices from and the client displays.
//
// Boosts are consumables sold in packs; looks (trails and pets) are bought once. Every item has
// a Gold price and a USDC price (testnet USDC on Arc, 1 to 5), so a free player can buy anything
// with Gold and a paying player takes the shortcut. Boosts never work in live races and a run
// that used one is marked `boosted`, so the leaderboard can show pure-skill runs on their own.
//
// Prices are tuned against the economy in routes/economy.js (an average run ≈ 730 Gold, a
// regular day ≈ 5,000; 1 USDC = 2,000 Gold in the top-up packs).

/** Boosts a player can carry into a run. A run holds at most this many. */
const MAX_LOADOUT = 5
/** Most of one item a player can hold. */
const MAX_STACK = 99

const { PASS, seasonAt } = require('./seasons')

const BOOSTS = {
  head: { gold: 1500, usdc: '1', qty: 5 }, // starts the run in Overdrive
  magnet: { gold: 1800, usdc: '1', qty: 5 }, // a magnet from the first metre
  shield: { gold: 1800, usdc: '1', qty: 5 }, // start behind an extra shield
  double: { gold: 2500, usdc: '1', qty: 5 }, // Double Score from the first metre (score only, never Gold)
  ghost: { gold: 2200, usdc: '1', qty: 5 }, // slip through the first obstacles
  revive: { gold: 3000, usdc: '1', qty: 5 }, // one free revive, no Gold cost
}

/** Looks: bought once, equipped in a slot. They change how the run looks, nothing else. */
const LOOKS = {
  trail_blocks: { slot: 'trail', gold: 6000, usdc: '3' }, // a trail of chain blocks
  trail_stable: { slot: 'trail', gold: 8000, usdc: '4' }, // a USDC-green glow
  trail_gold: { slot: 'trail', gold: 10000, usdc: '5' }, // a ribbon of gold
  pet_coin: { slot: 'pet', gold: 8000, usdc: '4' }, // Mini Coin, a little gold coin that follows you
  pet_node: { slot: 'pet', gold: 8000, usdc: '4' }, // Mochi Node, a floating validator cube
  // Animals that run beside you.
  pet_cat: { slot: 'pet', gold: 8000, usdc: '4' },
  pet_dog: { slot: 'pet', gold: 8000, usdc: '4' },
  pet_bunny: { slot: 'pet', gold: 8000, usdc: '4' },
  pet_fox: { slot: 'pet', gold: 8000, usdc: '4' },
  pet_panda: { slot: 'pet', gold: 8000, usdc: '4' },
  pet_duck: { slot: 'pet', gold: 8000, usdc: '4' },
  pet_penguin: { slot: 'pet', gold: 8000, usdc: '4' },
  pet_dragon: { slot: 'pet', gold: 8000, usdc: '4' },
  pet_whale: { slot: 'pet', gold: 8000, usdc: '4' },
  pet_mochi: { slot: 'pet', gold: 8000, usdc: '4' },
  // Season reward only: it can be owned and worn, never bought.
  trail_neon: { slot: 'trail', gold: 0, usdc: '0', exclusive: true }, // a neon circuit trail
  // Costume collection rewards: owned and worn, never bought.
  trail_petals: { slot: 'trail', gold: 0, usdc: '0', exclusive: true }, // Mochiro set: rice-cake petals
  trail_commits: { slot: 'trail', gold: 0, usdc: '0', exclusive: true }, // Arc Builder set: a stream of commits
  trail_peg: { slot: 'trail', gold: 0, usdc: '0', exclusive: true }, // USDC Stable set: a 1:1 ribbon
  trail_lotus: { slot: 'trail', gold: 0, usdc: '0', exclusive: true }, // Viet Arc set: lotus petals
  trail_rings: { slot: 'trail', gold: 0, usdc: '0', exclusive: true }, // Circle set: drifting rings
  trail_chains: { slot: 'trail', gold: 0, usdc: '0', exclusive: true }, // Chain Culture set: links of a chain
  trail_bolts: { slot: 'trail', gold: 0, usdc: '0', exclusive: true }, // Speed Lab set: lightning bolts
  trail_stardust: { slot: 'trail', gold: 0, usdc: '0', exclusive: true }, // Cosmos set: stardust
  trail_embers: { slot: 'trail', gold: 0, usdc: '0', exclusive: true }, // Myth and Legend set: embers
  trail_neonsign: { slot: 'trail', gold: 0, usdc: '0', exclusive: true }, // City Night set: neon tubes
  trail_lantern: { slot: 'trail', gold: 0, usdc: '0', exclusive: true }, // Tet 2027 event: paper lanterns
}

/** Bundles grant several items at once. */
const BUNDLES = {
  starter: { gold: 9000, usdc: '3', grants: { head: 5, shield: 5, revive: 3, trail_blocks: 1 } },
}

const { COSTUMES, featuredCostume, seasonOf, onSale } = require('./costumes')
const { ACCESSORIES } = require('./accessories')
const { PAINTS } = require('./paints')
const { VEHICLES } = require('./vehicles')

const BOOST_IDS = Object.keys(BOOSTS)
const LOOK_IDS = Object.keys(LOOKS)

/** The inventory id of the current season's pass; owning it unlocks the premium track. */
const passId = () => `pass_${seasonAt().key}`

/** What buying `id` puts in the inventory: [{ item, qty, stack }]. Null for an unknown id. */
function grantsFor(id) {
  if (/^pass_s\d+$/.test(id)) return [{ item: id, qty: 1, stack: false }]
  if (Object.hasOwn(BOOSTS, id)) return [{ item: id, qty: BOOSTS[id].qty, stack: true }]
  if (Object.hasOwn(LOOKS, id)) return [{ item: id, qty: 1, stack: false }]
  if (Object.hasOwn(COSTUMES, id)) return [{ item: id, qty: 1, stack: false }]
  if (Object.hasOwn(ACCESSORIES, id)) return [{ item: id, qty: 1, stack: false }]
  if (Object.hasOwn(PAINTS, id)) return [{ item: id, qty: 1, stack: false }]
  if (Object.hasOwn(VEHICLES, id)) return [{ item: id, qty: 1, stack: false }]
  if (Object.hasOwn(BUNDLES, id)) {
    return Object.entries(BUNDLES[id].grants).map(([item, qty]) => ({ item, qty, stack: Object.hasOwn(BOOSTS, item) }))
  }
  return null
}

/** Gold price, USDC price (a string, as in the wallet packs) and kind of an item. */
function priceOf(id, now = Date.now()) {
  if (id === passId()) return { gold: PASS.gold, usdc: PASS.usdc, kind: 'pass' }
  if (Object.hasOwn(LOOKS, id) && LOOKS[id].exclusive) return null
  // A costume is paid in Gold, in USDC or in either, by rarity: `gold` / `usdc` is null where that currency is not accepted.
  // A limited costume cannot be bought, gifted or paid for outside its window (what is owned stays owned).
  if (Object.hasOwn(COSTUMES, id) && !onSale(id, now)) return null
  if (Object.hasOwn(COSTUMES, id)) return { gold: COSTUMES[id].gold, usdc: COSTUMES[id].usdc, kind: 'costume' }
  if (Object.hasOwn(ACCESSORIES, id)) return { gold: ACCESSORIES[id].gold, usdc: ACCESSORIES[id].usdc, kind: 'accessory' }
  if (Object.hasOwn(PAINTS, id)) return { gold: PAINTS[id].gold, usdc: PAINTS[id].usdc, kind: 'paint' }
  if (Object.hasOwn(VEHICLES, id)) return { gold: VEHICLES[id].gold, usdc: VEHICLES[id].usdc, kind: 'vehicle' }
  const entry = BOOSTS[id] ?? LOOKS[id] ?? BUNDLES[id]
  if (!entry) return null
  const kind = Object.hasOwn(BOOSTS, id) ? 'boost' : Object.hasOwn(LOOKS, id) ? 'look' : 'bundle'
  return { gold: entry.gold, usdc: entry.usdc, kind }
}

/** The client's copy of the catalog. */
function publicCatalog() {
  return {
    maxLoadout: MAX_LOADOUT,
    boosts: Object.fromEntries(Object.entries(BOOSTS).map(([id, b]) => [id, { gold: b.gold, usdc: b.usdc, qty: b.qty }])),
    looks: Object.fromEntries(Object.entries(LOOKS).map(([id, l]) => [id, { slot: l.slot, gold: l.gold, usdc: l.usdc, exclusive: l.exclusive === true }])),
    paints: Object.fromEntries(Object.entries(PAINTS).map(([id, p]) => [id, { rarity: p.rarity, gold: p.gold, usdc: p.usdc }])),
    vehicles: Object.fromEntries(Object.entries(VEHICLES).map(([id, v]) => [id, { body: v.body, gold: v.gold, usdc: v.usdc }])),
    accessories: Object.fromEntries(Object.entries(ACCESSORIES).map(([id, a]) => [id, { slot: a.slot, rarity: a.rarity, gold: a.gold, usdc: a.usdc }])),
    featured: featuredCostume(),
    costumes: Object.fromEntries(
      Object.entries(COSTUMES).map(([id, c]) => [id, { collection: c.collection, rarity: c.rarity, gold: c.gold, usdc: c.usdc, season: seasonOf(id) }])
    ),
    pass: { id: passId(), gold: PASS.gold, usdc: PASS.usdc },
    bundles: Object.fromEntries(Object.entries(BUNDLES).map(([id, b]) => [id, { gold: b.gold, usdc: b.usdc, grants: b.grants }])),
  }
}

module.exports = { COSTUMES, ACCESSORIES, PAINTS, VEHICLES, passId, MAX_LOADOUT, MAX_STACK, BOOSTS, LOOKS, BUNDLES, BOOST_IDS, LOOK_IDS, grantsFor, priceOf, publicCatalog }
