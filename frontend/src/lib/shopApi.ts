// The shop: what is for sale, what the player owns, and the calls that change it. The server is
// the only authority on prices and inventory; this file only asks and shows.
import { api } from './api'
import { writeHeaders } from './runnerApi'

export type BoostId = 'head' | 'magnet' | 'shield' | 'double' | 'ghost' | 'revive'
export type LookId = 'pet_cat' | 'pet_dog' | 'pet_bunny' | 'pet_fox' | 'pet_panda' | 'pet_duck' | 'pet_penguin' | 'pet_dragon' | 'pet_whale' | 'pet_mochi' | 'trail_blocks' | 'trail_stable' | 'trail_gold' | 'trail_neon' | 'trail_petals' | 'trail_commits' | 'trail_peg' | 'trail_lotus' | 'trail_rings' | 'trail_chains' | 'trail_bolts' | 'trail_stardust' | 'trail_embers' | 'trail_neonsign' | 'trail_lantern' | 'pet_coin' | 'pet_node'
export type LookSlot = 'trail' | 'pet'

export const BOOST_IDS: BoostId[] = ['head', 'magnet', 'shield', 'double', 'ghost', 'revive']
export const LOOK_IDS: LookId[] = ['trail_blocks', 'trail_stable', 'trail_gold', 'trail_neon', 'trail_petals', 'trail_commits', 'trail_peg', 'trail_lotus', 'trail_rings', 'trail_chains', 'trail_bolts', 'trail_stardust', 'trail_embers', 'trail_neonsign', 'trail_lantern', 'pet_coin', 'pet_node', 'pet_cat', 'pet_dog', 'pet_bunny', 'pet_fox', 'pet_panda', 'pet_duck', 'pet_penguin', 'pet_dragon', 'pet_whale', 'pet_mochi']

/** How a costume is paid for: a null price is a currency it does not accept. */
export interface CostumeEntry {
  collection: 'mochiro' | 'builder' | 'stable' | 'viet' | 'circle' | 'chain' | 'speed' | 'cosmos' | 'myth' | 'city'
  rarity: 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary'
  gold: number | null
  usdc: string | null
  /** A limited costume: on sale only while `open` (from/to in ms, UTC); null for an everyday one. */
  season?: { open: boolean; from: number; to: number } | null
}

/** An accessory sold on its own: it goes in the head, back or face slot of a hero. */
export interface AccessoryEntry {
  slot: 'head' | 'back' | 'face'
  rarity: 'common' | 'uncommon' | 'rare'
  gold: number
  usdc: string | null
}

export interface ShopCatalog {
  accessories?: Record<string, AccessoryEntry>
  /** Finishes for the cars of Mochi Speed; a null Gold price means USDC only. */
  paints?: Record<string, { rarity: string; gold: number | null; usdc: string | null }>
  /** Special Mochi Speed vehicles, bought once with Gold. */
  vehicles?: Record<string, { body: string; gold: number; usdc: string | null }>
  maxLoadout: number
  costumes?: Record<string, CostumeEntry>
  /** The costume of the day: its Gold price is `gold` (was `was`) until `ends` (ms, midnight UTC). */
  featured?: { id: string; gold: number; was: number; ends: number }
  boosts: Record<string, { gold: number; usdc: string; qty: number }>
  looks: Record<string, { slot: LookSlot; gold: number; usdc: string; exclusive?: boolean }>
  bundles: Record<string, { gold: number; usdc: string; grants: Record<string, number> }>
}

export interface ShopState {
  catalog: ShopCatalog
  bank: number
  inventory: Record<string, number>
  loadout: BoostId[]
  equipped: { trail: LookId | null; pet: LookId | null }
  /** The costume each hero wears (hero id to costume id). */
  costumes?: Record<string, string>
  /** The accessory in each slot of each hero. */
  slots?: Record<string, Partial<Record<'head' | 'back' | 'face', string>>>
}

export interface ShopResult {
  state: ShopState | null
  error: string | null
}

async function json<T>(response: Response): Promise<T | null> {
  if (!(response.headers.get('content-type') ?? '').includes('json')) return null
  try {
    return (await response.json()) as T
  } catch {
    return null
  }
}

export async function fetchShop(clientId: string): Promise<ShopState | null> {
  try {
    const response = await fetch(`${api('shop')}?client_id=${encodeURIComponent(clientId)}`, { headers: writeHeaders() })
    if (!response.ok) return null
    return await json<ShopState>(response)
  } catch {
    return null
  }
}

async function post(path: string, clientId: string, body: Record<string, unknown>): Promise<ShopResult> {
  try {
    const response = await fetch(api(`shop/${path}`), {
      method: 'POST',
      headers: writeHeaders(),
      body: JSON.stringify({ client_id: clientId, ...body }),
    })
    const data = await json<{ state?: ShopState; error?: string }>(response)
    if (!response.ok) return { state: data?.state ?? null, error: data?.error ?? (response.status === 401 ? 'auth' : 'server') }
    return { state: data?.state ?? null, error: null }
  } catch {
    return { state: null, error: 'offline' }
  }
}

export const buyShopItem = (clientId: string, item: string) => post('buy', clientId, { item })
export const saveLoadout = (clientId: string, boosts: BoostId[]) => post('loadout', clientId, { boosts })
export const wearCostume = (clientId: string, hero: string, costume: string | null) => post('wear', clientId, { hero, costume })
export const wearPiece = (clientId: string, hero: string, slot: 'head' | 'back' | 'face', item: string | null) => post('slot', clientId, { hero, slot, item })
export const equipLook = (clientId: string, slot: LookSlot, item: LookId | null) => post('equip', clientId, { slot, item })

/** A pack the wallet understands, for paying `item` in USDC: the same flow as a Gold top-up. */
export function itemPack(id: string, usdc: string) {
  // A gift is `gift:<item>:<recipient, URI-encoded>`; everything else is an item for the buyer.
  const gift = /^gift:([a-z0-9_]{2,24}):(.+)$/.exec(id)
  if (gift) {
    let to = ''
    try {
      to = decodeURIComponent(gift[2])
    } catch {
      to = gift[2]
    }
    return { id, usdc, arc: 0, bonus: 0, item: gift[1], gift: to }
  }
  return { id: `item:${id}`, usdc, arc: 0, bonus: 0, item: id }
}
