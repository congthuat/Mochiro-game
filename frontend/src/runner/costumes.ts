// The costume looks: one data row per costume (colours, prints, accessories). Pure cosmetics.
//
// The ids, rarities and prices live on the server (backend/lib/costumes.js, which sells them) and
// a backend test keeps the two lists in step. This file only says what each costume looks like;
// costume-dress.ts paints it over a hero and accessories.ts builds the 3D pieces.
// Design rules (docs/plans/mochiro-costume-collection.md): cosmetic only, readable from behind,
// one main feature per costume, never hide the face, marks only as flat colour and shape.

export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary'
export type CollectionId = 'mochiro' | 'builder' | 'stable' | 'viet' | 'circle' | 'chain'
export const COLLECTION_IDS: CollectionId[] = ['mochiro', 'builder', 'stable', 'viet', 'circle', 'chain']
export const RARITY_ORDER: Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary']

/** What is painted on the chest or the back. */
export type PrintDef =
  | { kind: 'text'; text: string; color: string; size?: number; bg?: string }
  | { kind: 'ring'; color: string; inner?: string }
  | { kind: 'arrow'; dir: 'up' | 'down'; color: string; bg: string }
  | { kind: 'face'; color: string }
  | { kind: 'moons'; color: string }
  | { kind: 'hex'; color: string }
  | { kind: 'apron'; color: string; dot?: string }
  | { kind: 'patches'; colors: string[] }
  | { kind: 'coin'; color: string; text: string; bg?: string }
  | { kind: 'ticker'; color: string }
  | { kind: 'rings'; color: string }
  | { kind: 'bowl'; color: string; bg: string }
  | { kind: 'code'; color: string }
  | { kind: 'frames'; colors: string[] }
  | { kind: 'scales'; color: string }
  | { kind: 'stripes'; color: string }
  | { kind: 'parachute'; color: string; color2: string }

export type AccessoryKind =
  | 'cap'
  | 'ears'
  | 'bunny'
  | 'chef'
  | 'sleepcap'
  | 'hardhat'
  | 'helmet'
  | 'crown'
  | 'headphones'
  | 'goggles'
  | 'visor'
  | 'halo'
  | 'archalo'
  | 'cape'
  | 'obi'
  | 'bow'
  | 'lanyard'
  | 'tie'
  | 'pauldrons'
  | 'streaks'
  | 'roundcap'
  | 'nonla'
  | 'wizard'
  | 'whalehood'
  | 'lanterns'
  | 'lantern'
  | 'banhmi'
  | 'pouch'
  | 'dragon'
  | 'scarf'
  | 'backring'
  | 'orbit'
  | 'pickaxe'
  | 'diamonds'
  | 'key'

/** One 3D piece. `glow` makes it self-lit (a headphone ring, a halo). */
export interface AccessoryDef {
  kind: AccessoryKind
  color: string
  color2?: string
  glow?: boolean
}

export interface CostumeSpec {
  id: string
  collection: CollectionId
  /** Jacket, shirt or hood. `trim` is the cuffs, the hem and the neck. */
  top: string
  trim: string
  bottom: string
  shoes: string
  sleeves?: 'long' | 'short'
  legs?: 'long' | 'shorts'
  /** A stripe down the outside of each leg. */
  legStripe?: string
  /** A light the costume gives off (self-lit colour on the cloth). */
  glow?: string
  front?: PrintDef
  back?: PrintDef
  accessories?: AccessoryDef[]
}

const c = (spec: CostumeSpec): CostumeSpec => spec

export const COSTUMES: CostumeSpec[] = [
  // ------------------------------------------------------------ 1. Mochiro --
  c({ id: 'cs_pink_mochi_hoodie', collection: 'mochiro', top: '#ffb7d5', trim: '#fff1e2', bottom: '#f7e9dc', shoes: '#ffffff', front: { kind: 'face', color: '#7a3b52' }, accessories: [{ kind: 'ears', color: '#ffb7d5', color2: '#ffe3ef' }] }),
  c({ id: 'cs_matcha_mochi', collection: 'mochiro', top: '#9bd98c', trim: '#fff4e0', bottom: '#fff4e0', shoes: '#f4f0e6', front: { kind: 'face', color: '#2f5a2a' } }),
  c({ id: 'cs_cream_cloud_tee', collection: 'mochiro', top: '#fff4e0', trim: '#d9d9de', bottom: '#d9d9de', shoes: '#ffffff', sleeves: 'short', legs: 'shorts', accessories: [{ kind: 'bunny', color: '#fff4e0', color2: '#ffc4dc' }] }),
  c({ id: 'cs_taro_mochi', collection: 'mochiro', top: '#fff4e0', trim: '#b79be8', bottom: '#b79be8', shoes: '#ffffff', sleeves: 'short', front: { kind: 'apron', color: '#b79be8', dot: '#fff4e0' }, accessories: [{ kind: 'roundcap', color: '#b79be8', color2: '#fff4e0' }] }),
  c({ id: 'cs_mango_raincoat', collection: 'mochiro', top: '#ffc857', trim: '#1f9e96', bottom: '#1f9e96', shoes: '#4caf6a', back: { kind: 'text', text: 'MOCHI', color: '#1f9e96', size: 0.34 } }),
  c({ id: 'cs_peach_mochi', collection: 'mochiro', top: '#ffb08a', trim: '#fff1e2', bottom: '#8a5a44', shoes: '#fff1e2', accessories: [{ kind: 'bow', color: '#ff7aa5' }] }),
  c({ id: 'cs_chef_mochi', collection: 'mochiro', top: '#ffffff', trim: '#ffb7d5', bottom: '#4a4a55', shoes: '#ffffff', front: { kind: 'apron', color: '#ffb7d5', dot: '#ffffff' }, accessories: [{ kind: 'chef', color: '#ffffff', color2: '#ff7aa5' }] }),
  c({ id: 'cs_mochi_pyjamas', collection: 'mochiro', top: '#25306b', trim: '#ffe28a', bottom: '#25306b', shoes: '#ffb7d5', front: { kind: 'moons', color: '#ffe28a' }, back: { kind: 'moons', color: '#ffe28a' }, accessories: [{ kind: 'sleepcap', color: '#25306b', color2: '#ffe28a' }] }),
  c({ id: 'cs_sakura_kimono', collection: 'mochiro', top: '#ffd6e6', trim: '#ff8fb8', bottom: '#ffd6e6', shoes: '#fff1e2', front: { kind: 'moons', color: '#ff8fb8' }, accessories: [{ kind: 'obi', color: '#e85a8f' }] }),
  c({ id: 'cs_golden_mochi', collection: 'mochiro', top: '#fff4e0', trim: '#f5b400', bottom: '#f5d77a', shoes: '#f5b400', glow: '#f5b400', front: { kind: 'face', color: '#8a5a00' }, accessories: [{ kind: 'cape', color: '#f5b400', color2: '#fff4e0' }, { kind: 'crown', color: '#fff4e0', color2: '#f5b400' }] }),

  // ---------------------------------------------------------- 2. Arc Builder --
  c({ id: 'cs_gm_hoodie', collection: 'builder', top: '#0a1e3d', trim: '#ffffff', bottom: '#1b2f52', shoes: '#ffffff', back: { kind: 'text', text: 'gm', color: '#ffffff', size: 0.5 } }),
  c({ id: 'cs_testnet_tee', collection: 'builder', top: '#9aa0aa', trim: '#6e7480', bottom: '#6b6a55', shoes: '#3a3d46', sleeves: 'short', legs: 'shorts', front: { kind: 'text', text: 'TESTNET', color: '#ffffff', size: 0.2 }, back: { kind: 'text', text: 'ONLY', color: '#ffffff', size: 0.3 } }),
  c({ id: 'cs_hackathon_bomber', collection: 'builder', top: '#ff8a3d', trim: '#1c1c22', bottom: '#1c1c22', shoes: '#ff8a3d', front: { kind: 'patches', colors: ['#2f8fff', '#ffffff', '#2fcb70'] } }),
  c({ id: 'cs_night_shift_dev', collection: 'builder', top: '#14161c', trim: '#2f8fff', bottom: '#14161c', shoes: '#2f8fff', glow: '#2f8fff', accessories: [{ kind: 'headphones', color: '#14161c', color2: '#4da3ff', glow: true }] }),
  c({ id: 'cs_code_review_shirt', collection: 'builder', top: '#8fb4f0', trim: '#4f7fd0', bottom: '#3b4a6b', shoes: '#ffffff', sleeves: 'short', front: { kind: 'hex', color: '#ffffff' }, accessories: [{ kind: 'lanyard', color: '#2f8fff', color2: '#ffffff' }] }),
  c({ id: 'cs_node_station', collection: 'builder', top: '#e8f03a', trim: '#8a8f1a', bottom: '#3b3f4a', shoes: '#3a3d46', back: { kind: 'patches', colors: ['#1c1c22', '#2fcb70', '#1c1c22'] }, accessories: [{ kind: 'hardhat', color: '#ffd23a', color2: '#ffffff' }] }),
  c({ id: 'cs_block_guard', collection: 'builder', top: '#0f2a5c', trim: '#4da3ff', bottom: '#0f2a5c', shoes: '#4da3ff', front: { kind: 'hex', color: '#4da3ff' }, back: { kind: 'hex', color: '#4da3ff' }, accessories: [{ kind: 'visor', color: '#4da3ff' }] }),
  c({ id: 'cs_gasless_hero', collection: 'builder', top: '#2775ca', trim: '#ff8a3d', bottom: '#1b4f8f', shoes: '#ff8a3d', accessories: [{ kind: 'cape', color: '#ff8a3d', color2: '#2775ca' }, { kind: 'goggles', color: '#ff8a3d' }] }),
  c({ id: 'cs_finality_flash', collection: 'builder', top: '#e6fbff', trim: '#19e3ff', bottom: '#19c6e3', shoes: '#ffffff', glow: '#19e3ff', accessories: [{ kind: 'streaks', color: '#19e3ff', glow: true }] }),
  c({ id: 'cs_arc_architect', collection: 'builder', top: '#1d4fa8', trim: '#f5b400', bottom: '#163b80', shoes: '#f5b400', glow: '#f5b400', back: { kind: 'hex', color: '#f5b400' }, accessories: [{ kind: 'cape', color: '#163b80', color2: '#f5b400' }, { kind: 'archalo', color: '#f5b400', glow: true }] }),

  // ---------------------------------------------------------- 3. USDC Stable --
  c({ id: 'cs_usdc_blue_tee', collection: 'stable', top: '#2775ca', trim: '#ffffff', bottom: '#1b4f8f', shoes: '#ffffff', sleeves: 'short', front: { kind: 'ring', color: '#ffffff', inner: '#2775ca' } }),
  c({ id: 'cs_one_to_one_jacket', collection: 'stable', top: '#2775ca', trim: '#ffffff', bottom: '#ffffff', shoes: '#2775ca', back: { kind: 'text', text: '1:1', color: '#ffffff', size: 0.5 } }),
  c({ id: 'cs_dollar_cap', collection: 'stable', top: '#16264a', trim: '#2775ca', bottom: '#16264a', shoes: '#2775ca', sleeves: 'short', accessories: [{ kind: 'cap', color: '#16264a', color2: '#2fcb70' }] }),
  c({ id: 'cs_treasury_teller', collection: 'stable', top: '#8a8f99', trim: '#2775ca', bottom: '#4b5160', shoes: '#262a33', accessories: [{ kind: 'tie', color: '#2775ca' }] }),
  c({ id: 'cs_on_ramp', collection: 'stable', top: '#2fcb70', trim: '#2775ca', bottom: '#1b4f8f', shoes: '#ffffff', front: { kind: 'arrow', dir: 'up', color: '#ffffff', bg: '#2775ca' } }),
  c({ id: 'cs_off_ramp', collection: 'stable', top: '#2775ca', trim: '#ffffff', bottom: '#1b4f8f', shoes: '#ffffff', front: { kind: 'arrow', dir: 'down', color: '#2775ca', bg: '#ffffff' } }),
  c({ id: 'cs_mint_master', collection: 'stable', top: '#2775ca', trim: '#f5b400', bottom: '#8a5a2a', shoes: '#f5b400', front: { kind: 'apron', color: '#f5b400', dot: '#2775ca' }, accessories: [{ kind: 'goggles', color: '#f5b400' }] }),
  c({ id: 'cs_reserve_guard', collection: 'stable', top: '#2775ca', trim: '#c9d2dc', bottom: '#1b4f8f', shoes: '#c9d2dc', front: { kind: 'coin', color: '#c9d2dc', text: 'V', bg: '#1b4f8f' }, accessories: [{ kind: 'helmet', color: '#c9d2dc', color2: '#2775ca' }] }),
  c({ id: 'cs_stable_streak', collection: 'stable', top: '#3d8fe6', trim: '#ffffff', bottom: '#2775ca', shoes: '#ffffff', legStripe: '#ffffff', glow: '#2775ca', front: { kind: 'ticker', color: '#ffffff' } }),
  c({ id: 'cs_peg_keeper', collection: 'stable', top: '#dfe6ee', trim: '#2775ca', bottom: '#2775ca', shoes: '#c9d2dc', glow: '#4da3ff', front: { kind: 'text', text: '1:1', color: '#2775ca', size: 0.3 }, accessories: [{ kind: 'pauldrons', color: '#c9d2dc', color2: '#2775ca' }, { kind: 'halo', color: '#4da3ff', glow: true }] }),

  // ------------------------------------------------------------ 4. Viet Arc --
  c({ id: 'cs_ao_dai_blue', collection: 'viet', top: '#2775ca', trim: '#ffffff', bottom: '#ffffff', shoes: '#ffffff', front: { kind: 'stripes', color: '#ffffff' } }),
  c({ id: 'cs_builder_non_la', collection: 'viet', top: '#e8dcb8', trim: '#2f8f4a', bottom: '#2f8f4a', shoes: '#e8dcb8', front: { kind: 'hex', color: '#2f8f4a' }, accessories: [{ kind: 'nonla', color: '#e8d9a8', color2: '#2775ca' }] }),
  c({ id: 'cs_ao_ba_ba_mochi', collection: 'viet', top: '#ffb7d5', trim: '#2f8f4a', bottom: '#2f8f4a', shoes: '#3a3d46', sleeves: 'short', front: { kind: 'face', color: '#7a3b52' } }),
  c({ id: 'cs_pho_runner', collection: 'viet', top: '#ffffff', trim: '#d9342b', bottom: '#3b3f4a', shoes: '#d9342b', front: { kind: 'bowl', color: '#d9342b', bg: '#fff4e0' } }),
  c({ id: 'cs_banh_mi_courier', collection: 'viet', top: '#ffc233', trim: '#8a5a2a', bottom: '#3b4a6b', shoes: '#8a5a2a', accessories: [{ kind: 'banhmi', color: '#e8b866', color2: '#2fcb70' }] }),
  c({ id: 'cs_xe_om_mochi', collection: 'viet', top: '#2f8f4a', trim: '#1c1c22', bottom: '#1c1c22', shoes: '#1c1c22', back: { kind: 'text', text: 'XE ÔM', color: '#ffffff', size: 0.3 }, accessories: [{ kind: 'helmet', color: '#2f8f4a', color2: '#ffffff' }] }),
  c({ id: 'cs_red_tet_ao_dai', collection: 'viet', top: '#d9342b', trim: '#f5b400', bottom: '#f5b400', shoes: '#f5b400', front: { kind: 'text', text: 'Tết', color: '#f5b400', size: 0.34 }, accessories: [{ kind: 'pouch', color: '#d9342b', color2: '#f5b400' }] }),
  c({ id: 'cs_mid_autumn_lantern', collection: 'viet', top: '#ff8a3d', trim: '#ffe28a', bottom: '#7a3b1f', shoes: '#ffe28a', front: { kind: 'moons', color: '#ffe28a' }, accessories: [{ kind: 'lantern', color: '#ff5a3d', color2: '#ffe28a', glow: true }] }),
  c({ id: 'cs_hoi_an_night', collection: 'viet', top: '#f5c84a', trim: '#d9342b', bottom: '#8a3b1f', shoes: '#d9342b', glow: '#ffb347', accessories: [{ kind: 'lanterns', color: '#ff7a3d', glow: true }] }),
  c({ id: 'cs_dragon_of_viet', collection: 'viet', top: '#d9342b', trim: '#f5b400', bottom: '#a31f18', shoes: '#f5b400', glow: '#f5b400', front: { kind: 'scales', color: '#f5b400' }, accessories: [{ kind: 'dragon', color: '#f5b400', color2: '#d9342b', glow: true }] }),

  // ------------------------------------------------------------- 5. Circle --
  c({ id: 'cs_ring_tee', collection: 'circle', top: '#ffffff', trim: '#d9d9de', bottom: '#9aa0aa', shoes: '#ffffff', sleeves: 'short', front: { kind: 'ring', color: '#20b2aa' } }),
  c({ id: 'cs_blue_ring_hoodie', collection: 'circle', top: '#20b2aa', trim: '#ffffff', bottom: '#1b5f5a', shoes: '#ffffff', front: { kind: 'ring', color: '#ffffff' } }),
  c({ id: 'cs_mint_scarf', collection: 'circle', top: '#9fe3c4', trim: '#9aa0aa', bottom: '#6b6f78', shoes: '#ffffff', accessories: [{ kind: 'scarf', color: '#9fe3c4', color2: '#ffffff' }] }),
  c({ id: 'cs_double_ring_jacket', collection: 'circle', top: '#14264a', trim: '#ffffff', bottom: '#14264a', shoes: '#ffffff', front: { kind: 'rings', color: '#ffffff' } }),
  c({ id: 'cs_geometric_knit', collection: 'circle', top: '#e8dcc4', trim: '#1c1c22', bottom: '#1c1c22', shoes: '#1c1c22', front: { kind: 'hex', color: '#1c1c22' }, back: { kind: 'hex', color: '#1c1c22' } }),
  c({ id: 'cs_arc_curve_tracksuit', collection: 'circle', top: '#ffffff', trim: '#2f8fff', bottom: '#ffffff', shoes: '#2f8fff', legStripe: '#2f8fff', front: { kind: 'stripes', color: '#2f8fff' } }),
  c({ id: 'cs_boardroom_suit', collection: 'circle', top: '#3a3d46', trim: '#ffffff', bottom: '#2b2d34', shoes: '#14161c', accessories: [{ kind: 'tie', color: '#20b2aa' }] }),
  c({ id: 'cs_crystal_raincoat', collection: 'circle', top: '#bfe9ff', trim: '#ffffff', bottom: '#9fd0f0', shoes: '#ffffff', glow: '#bfe9ff', back: { kind: 'ring', color: '#ffffff' } }),
  c({ id: 'cs_golden_cycle', collection: 'circle', top: '#ffffff', trim: '#f5b400', bottom: '#f5d77a', shoes: '#f5b400', glow: '#f5b400', front: { kind: 'ring', color: '#f5b400' }, accessories: [{ kind: 'backring', color: '#f5b400', glow: true }] }),
  c({ id: 'cs_perfect_circle', collection: 'circle', top: '#dfe6ee', trim: '#9aa0aa', bottom: '#c9d2dc', shoes: '#ffffff', glow: '#dfe6ee', front: { kind: 'ring', color: '#9aa0aa' }, accessories: [{ kind: 'orbit', color: '#9fd0f0' }] }),

  // ------------------------------------------------------ 6. Chain Culture --
  c({ id: 'cs_gm_gn_tee', collection: 'chain', top: '#14161c', trim: '#ffffff', bottom: '#3b3f4a', shoes: '#ffffff', sleeves: 'short', front: { kind: 'text', text: 'gm', color: '#ffffff', size: 0.5 }, back: { kind: 'text', text: 'gn', color: '#ffffff', size: 0.5 } }),
  c({ id: 'cs_hodl_hoodie', collection: 'chain', top: '#8a8f99', trim: '#ff8a3d', bottom: '#4b5160', shoes: '#ff8a3d', back: { kind: 'text', text: 'HODL', color: '#ff8a3d', size: 0.4 } }),
  c({ id: 'cs_airdrop_tee', collection: 'chain', top: '#ffffff', trim: '#d9342b', bottom: '#8aa0c0', shoes: '#ffffff', sleeves: 'short', legs: 'shorts', front: { kind: 'parachute', color: '#d9342b', color2: '#ffffff' } }),
  c({ id: 'cs_block_miner', collection: 'chain', top: '#2775ca', trim: '#ffd23a', bottom: '#2775ca', shoes: '#8a5a2a', sleeves: 'short', front: { kind: 'apron', color: '#ffd23a', dot: '#2775ca' }, accessories: [{ kind: 'hardhat', color: '#ffd23a', color2: '#ffffff' }, { kind: 'pickaxe', color: '#c9d2dc' }] }),
  c({ id: 'cs_wallet_wizard', collection: 'chain', top: '#7a4fd1', trim: '#f5b400', bottom: '#4b2f8a', shoes: '#f5b400', front: { kind: 'patches', colors: ['#f5b400', '#ffffff', '#f5b400'] }, accessories: [{ kind: 'wizard', color: '#7a4fd1', color2: '#f5b400' }] }),
  c({ id: 'cs_nft_collector', collection: 'chain', top: '#e8dcc4', trim: '#8a5a2a', bottom: '#6b5a44', shoes: '#8a5a2a', front: { kind: 'frames', colors: ['#ff7aa5', '#4da3ff', '#2fcb70', '#f5b400'] } }),
  c({ id: 'cs_whale', collection: 'chain', top: '#3d8fe6', trim: '#ffffff', bottom: '#1b5fa8', shoes: '#ffffff', accessories: [{ kind: 'whalehood', color: '#3d8fe6', color2: '#9fd0f0' }] }),
  c({ id: 'cs_diamond_hands', collection: 'chain', top: '#d8f4ff', trim: '#7fd4ff', bottom: '#bfe9ff', shoes: '#7fd4ff', glow: '#7fd4ff', accessories: [{ kind: 'diamonds', color: '#7fd4ff' }] }),
  c({ id: 'cs_gasless_ghost', collection: 'chain', top: '#f2fff6', trim: '#2fcb70', bottom: '#d8f5e2', shoes: '#2fcb70', glow: '#2fcb70', front: { kind: 'text', text: '0 gas', color: '#2fcb70', size: 0.3 }, accessories: [{ kind: 'streaks', color: '#2fcb70', glow: true }] }),
  c({ id: 'cs_anonymous_founder', collection: 'chain', top: '#14161c', trim: '#f5b400', bottom: '#14161c', shoes: '#f5b400', glow: '#f5b400', back: { kind: 'code', color: '#f5b400' }, accessories: [{ kind: 'cape', color: '#14161c', color2: '#f5b400' }, { kind: 'key', color: '#f5b400' }] }),
]

export const COSTUME_BY_ID: Record<string, CostumeSpec> = Object.fromEntries(COSTUMES.map((spec) => [spec.id, spec]))

export const COSTUME_IDS: string[] = COSTUMES.map((spec) => spec.id)

export const isCostumeId = (id: string): boolean => Object.prototype.hasOwnProperty.call(COSTUME_BY_ID, id)

/** A colour swatch of the costume for its card: the jacket and the trousers. */
export function costumeSwatch(id: string): { top: string; trim: string; bottom: string } {
  const spec = COSTUME_BY_ID[id]
  return spec ? { top: spec.top, trim: spec.trim, bottom: spec.bottom } : { top: '#cccccc', trim: '#ffffff', bottom: '#999999' }
}
