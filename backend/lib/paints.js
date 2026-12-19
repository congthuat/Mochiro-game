// Special finishes for the cars of Mochi Speed: pearl, candy, matte, chrome, a flip colour. Pure looks, like costumes: a paint
// changes how the car shines, never how it drives. The ten plain paints in the garage are free; these are bought once and kept.
// The looks are in frontend/src/games/speed/engine/cars.ts (PREMIUM_PAINTS).
//
// Price by rarity (1 USDC = 2,000 Gold): uncommon 4,000 Gold; rare 9,000 Gold or 2 USDC; epic 4 USDC only; legendary 6 USDC only.
// Ids are lower-case letters and underscores only: they travel in a wallet memo ("item:<id>").

const RARITIES = {
  uncommon: { gold: 4000, usdc: null },
  rare: { gold: 9000, usdc: '2' },
  epic: { gold: null, usdc: '4' },
  legendary: { gold: null, usdc: '6' },
}

/** [id, rarity] */
const LIST = [
  ['pt_pearl_white', 'uncommon'],
  ['pt_midnight_blue', 'uncommon'],
  ['pt_candy_red', 'rare'],
  ['pt_matte_black', 'rare'],
  ['pt_matte_sage', 'rare'],
  ['pt_liquid_chrome', 'epic'],
  ['pt_gold_leaf', 'epic'],
  ['pt_sunset_flip', 'legendary'],
]

/** { id: { rarity, gold, usdc } } */
const PAINTS = Object.fromEntries(LIST.map(([id, rarity]) => [id, { rarity, ...RARITIES[rarity] }]))

module.exports = { PAINTS, PAINT_IDS: Object.keys(PAINTS) }
