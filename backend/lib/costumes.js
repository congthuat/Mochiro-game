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
  // Drop 3 (March) and City Night (Drop 4)
  speed: [
    'cs_running_tee',
    'cs_mochiro_fc_kit',
    'cs_gym_set',
    'cs_race_pilot',
    'cs_sprint_windcutter',
    'cs_pit_crew',
    'cs_marathon_runner',
    'cs_skater_mochi',
    'cs_lightning_sprinter',
    'cs_speed_king',
  ],
  cosmos: [
    'cs_cadet',
    'cs_galaxy_hoodie',
    'cs_star_cap',
    'cs_astronaut',
    'cs_comet_hunter',
    'cs_robot_mochi',
    'cs_mars_envoy',
    'cs_orbit_captain',
    'cs_lightspeed',
    'cs_galaxy_sovereign',
  ],
  myth: [
    'cs_ninja_mochi',
    'cs_squire',
    'cs_apprentice_wizard',
    'cs_samurai_mochi',
    'cs_pirate_mochi',
    'cs_ice_mage',
    'cs_forest_archer',
    'cs_dragon_monk',
    'cs_fire_phoenix',
    'cs_arc_dragon_king',
  ],
  city: [
    'cs_neon_tee',
    'cs_night_bomber',
    'cs_city_jogger',
    'cs_saigon_night',
    'cs_cyber_mochi',
    'cs_dj_mochi',
    'cs_hooded_hacker',
    'cs_streamer_mochi',
    'cs_hologram_dance',
    'cs_neon_emperor',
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

/**
 * Limited costumes can only be bought inside a window (UTC ms); once owned they are kept for good.
 * The Tet costume opens before Tet each year (6 Feb 2027, 26 Jan 2028) and returns the year after; the
 * Mid-Autumn lantern does the same around the Mid-Autumn festival.
 */
const SEASONS = {
  cs_red_tet_ao_dai: [
    { from: Date.UTC(2027, 0, 15), to: Date.UTC(2027, 1, 22) },
    { from: Date.UTC(2028, 0, 10), to: Date.UTC(2028, 1, 12) },
  ],
  // Mid-Autumn (Tet Trung Thu): 15 Sep 2027, 3 Oct 2028.
  cs_mid_autumn_lantern: [
    { from: Date.UTC(2027, 8, 1), to: Date.UTC(2027, 8, 25) },
    { from: Date.UTC(2028, 8, 20), to: Date.UTC(2028, 9, 12) },
  ],
}

/** Where a limited costume stands: null for an everyday one; else { open, from, to } (the open window, or the next one). */
function seasonOf(id, now = Date.now()) {
  const windows = SEASONS[id]
  if (!windows) return null
  const open = windows.find((w) => now >= w.from && now < w.to)
  if (open) return { open: true, from: open.from, to: open.to }
  const next = windows.find((w) => now < w.from) ?? windows[windows.length - 1]
  return { open: false, from: next.from, to: next.to }
}

/** Whether `id` can be bought now. */
const onSale = (id, now = Date.now()) => seasonOf(id, now)?.open !== false
/** Share of the Gold price taken off the featured costume of the day. */
const FEATURED_OFF = 0.3

/**
 * The costume of the day: one costume that can be bought with Gold, picked from the date alone (UTC),
 * so every player sees the same one and it needs no storage. Its Gold price is 30% off until midnight UTC.
 * Costumes that are USDC only are never featured: the discount is a Gold discount.
 */
function featuredCostume(now = Date.now()) {
  const eligible = COSTUME_IDS.filter((id) => COSTUMES[id].gold !== null && onSale(id, now))
  const day = Math.floor(now / DAY)
  const id = eligible[(day * 7) % eligible.length]
  const gold = Math.round((COSTUMES[id].gold * (1 - FEATURED_OFF)) / 100) * 100
  return { id, gold, was: COSTUMES[id].gold, ends: (day + 1) * DAY }
}

module.exports = { COSTUMES, COSTUME_IDS, COLLECTION_IDS, RARITIES, ORDER, featuredCostume, FEATURED_OFF, seasonOf, onSale }
