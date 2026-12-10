// Accessories: hats, back pieces and face pieces, bought one at a time and worn in a slot on top of
// whatever costume a hero has on (a piece in a slot replaces the costume's own piece of that kind).
// Pure cosmetics, like the costumes. The looks are in frontend/src/runner/accessory-pieces.ts.
//
// Price by rarity (1 USDC = 2,000 Gold): common 1,500 Gold, uncommon 3,000 Gold, rare 5,000 Gold or 1 USDC.
// Ids are lower-case letters and underscores only: they travel in a wallet memo ("item:<id>").

const SLOTS = ['head', 'back', 'face']

const RARITIES = {
  common: { gold: 1500, usdc: null },
  uncommon: { gold: 3000, usdc: null },
  rare: { gold: 5000, usdc: '1' },
}

/** [id, slot, rarity] */
const LIST = [
  ['ac_bunny_band', 'head', 'common'],
  ['ac_chef_hat', 'head', 'common'],
  ['ac_cap_navy', 'head', 'common'],
  ['ac_orange_cap', 'head', 'common'],
  ['ac_hard_hat', 'head', 'uncommon'],
  ['ac_red_headband', 'head', 'uncommon'],
  ['ac_non_la', 'head', 'uncommon'],
  ['ac_mochi_ears', 'head', 'uncommon'],
  ['ac_headphones', 'head', 'uncommon'],
  ['ac_antenna', 'head', 'uncommon'],
  ['ac_wizard_hat', 'head', 'rare'],
  ['ac_pirate_hat', 'head', 'rare'],
  ['ac_gold_crown', 'head', 'rare'],
  ['ac_halo', 'head', 'rare'],
  ['ac_skateboard', 'back', 'common'],
  ['ac_quiver', 'back', 'common'],
  ['ac_banh_mi', 'back', 'common'],
  ['ac_pickaxe', 'back', 'common'],
  ['ac_red_cape', 'back', 'uncommon'],
  ['ac_blue_cape', 'back', 'uncommon'],
  ['ac_lantern', 'back', 'uncommon'],
  ['ac_gold_ring', 'back', 'rare'],
  ['ac_angel_wings', 'back', 'rare'],
  ['ac_fire_wings', 'back', 'rare'],
  ['ac_dragon_ribbon', 'back', 'rare'],
  ['ac_pilot_goggles', 'face', 'common'],
  ['ac_night_goggles', 'face', 'common'],
  ['ac_sun_visor', 'face', 'common'],
  ['ac_snow_goggles', 'face', 'uncommon'],
  ['ac_cyber_visor', 'face', 'uncommon'],
  ['ac_neon_visor', 'face', 'rare'],
]

/** { id: { slot, rarity, gold, usdc } } */
const ACCESSORIES = Object.fromEntries(LIST.map(([id, slot, rarity]) => [id, { slot, rarity, ...RARITIES[rarity] }]))
const ACCESSORY_IDS = Object.keys(ACCESSORIES)

module.exports = { ACCESSORIES, ACCESSORY_IDS, SLOTS, RARITIES }
