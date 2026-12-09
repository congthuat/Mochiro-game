// The costume catalogue: pure cosmetics, so none of it touches a stat or a score.
//
// Every costume is one row: its collection, its rarity and (from the rarity) how it is paid for.
// Drop 1 is live; later drops append rows here and in frontend/src/runner/costumes.ts (the looks)
// and nothing else changes. The ids are lower-case letters and underscores only because the same
// id travels in a wallet memo ("item:<id>", "gift:<id>:<name>").
//
// Rarity and price (1 USDC = 2,000 Gold in the top-up packs; the USDC band is 1 to 5):
//   common    Gold only   3,000
//   uncommon  Gold only   7,000
//   rare      Gold 14,000 or 1 USDC (7x on purpose, so USDC is the shortcut)
//   epic      USDC only   3
//   legendary USDC only   5
// See docs/plans/mochiro-costume-collection.md.

const RARITIES = {
  common: { gold: 3000, usdc: null },
  uncommon: { gold: 7000, usdc: null },
  rare: { gold: 14000, usdc: '1' },
  epic: { gold: null, usdc: '3' },
  legendary: { gold: null, usdc: '5' },
}

/** Within a collection the order is: 3 common, 3 uncommon, 2 rare, 1 epic, 1 legendary. */
const ORDER = ['common', 'common', 'common', 'uncommon', 'uncommon', 'uncommon', 'rare', 'rare', 'epic', 'legendary']

const COLLECTION_IDS = {
  mochiro: [
    'cs_pink_mochi_hoodie',
    'cs_matcha_mochi',
    'cs_cream_cloud_tee',
    'cs_taro_mochi',
    'cs_mango_raincoat',
    'cs_peach_mochi',
    'cs_chef_mochi',
    'cs_mochi_pyjamas',
    'cs_sakura_kimono',
    'cs_golden_mochi',
  ],
  builder: [
    'cs_gm_hoodie',
    'cs_testnet_tee',
    'cs_hackathon_bomber',
    'cs_night_shift_dev',
    'cs_code_review_shirt',
    'cs_node_station',
    'cs_block_guard',
    'cs_gasless_hero',
    'cs_finality_flash',
    'cs_arc_architect',
  ],
  stable: [
    'cs_usdc_blue_tee',
    'cs_one_to_one_jacket',
    'cs_dollar_cap',
    'cs_treasury_teller',
    'cs_on_ramp',
    'cs_off_ramp',
    'cs_mint_master',
    'cs_reserve_guard',
    'cs_stable_streak',
    'cs_peg_keeper',
  ],
  // Drop 2 (mid January, before Tet on 6 Feb 2027)
  viet: [
    'cs_ao_dai_blue',
    'cs_builder_non_la',
    'cs_ao_ba_ba_mochi',
    'cs_pho_runner',
    'cs_banh_mi_courier',
    'cs_xe_om_mochi',
    'cs_red_tet_ao_dai',
    'cs_mid_autumn_lantern',
    'cs_hoi_an_night',
    'cs_dragon_of_viet',
  ],
  circle: [
    'cs_ring_tee',
    'cs_blue_ring_hoodie',
    'cs_mint_scarf',
    'cs_double_ring_jacket',
    'cs_geometric_knit',
    'cs_arc_curve_tracksuit',
    'cs_boardroom_suit',
    'cs_crystal_raincoat',
    'cs_golden_cycle',
    'cs_perfect_circle',
  ],
  chain: [
    'cs_gm_gn_tee',
    'cs_hodl_hoodie',
    'cs_airdrop_tee',
    'cs_block_miner',
    'cs_wallet_wizard',
    'cs_nft_collector',
    'cs_whale',
    'cs_diamond_hands',
    'cs_gasless_ghost',
    'cs_anonymous_founder',
  ],
}

/** { id: { collection, rarity, gold|null, usdc|null } } */
const COSTUMES = {}
for (const [collection, ids] of Object.entries(COLLECTION_IDS)) {
  ids.forEach((id, i) => {
    const rarity = ORDER[i]
    COSTUMES[id] = { collection, rarity, ...RARITIES[rarity] }
  })
}

const COSTUME_IDS = Object.keys(COSTUMES)

const DAY = 86_400_000
/** Share of the Gold price taken off the featured costume of the day. */
const FEATURED_OFF = 0.3

/**
 * The costume of the day: one costume that can be bought with Gold, picked from the date alone (UTC),
 * so every player sees the same one and it needs no storage. Its Gold price is 30% off until midnight UTC.
 * Costumes that are USDC only are never featured: the discount is a Gold discount.
 */
function featuredCostume(now = Date.now()) {
  const eligible = COSTUME_IDS.filter((id) => COSTUMES[id].gold !== null)
  const day = Math.floor(now / DAY)
  const id = eligible[(day * 7) % eligible.length]
  const gold = Math.round((COSTUMES[id].gold * (1 - FEATURED_OFF)) / 100) * 100
  return { id, gold, was: COSTUMES[id].gold, ends: (day + 1) * DAY }
}

module.exports = { COSTUMES, COSTUME_IDS, COLLECTION_IDS, RARITIES, ORDER, featuredCostume, FEATURED_OFF }
