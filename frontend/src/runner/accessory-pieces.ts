// The accessories sold on their own (backend/lib/accessories.js has the ids, slots and prices). Each is
// one or two pieces from the accessory library, worn in a slot of a hero: head, back or face. A piece in
// a slot replaces the costume's own piece of that kind (costume-dress.ts), so any hat goes on any outfit.
import type { AccessoryDef, AccessoryKind } from './costumes'

export type SlotId = 'head' | 'back' | 'face'
export const SLOT_IDS: SlotId[] = ['head', 'back', 'face']

export interface PieceSpec {
  slot: SlotId
  defs: AccessoryDef[]
}

const piece = (slot: SlotId, ...defs: AccessoryDef[]): PieceSpec => ({ slot, defs })

export const PIECES: Record<string, PieceSpec> = {
  // ---- head
  ac_bunny_band: piece('head', { kind: 'bunny', color: '#ffb7d5', color2: '#ffffff' }),
  ac_chef_hat: piece('head', { kind: 'chef', color: '#ffffff', color2: '#ff9ec4' }),
  ac_cap_navy: piece('head', { kind: 'cap', color: '#14264a', color2: '#ffd23a' }),
  ac_orange_cap: piece('head', { kind: 'roundcap', color: '#ff8a3d', color2: '#ffffff' }),
  ac_hard_hat: piece('head', { kind: 'hardhat', color: '#ffd23a', color2: '#ffffff' }),
  ac_red_headband: piece('head', { kind: 'headband', color: '#d9342b' }),
  ac_non_la: piece('head', { kind: 'nonla', color: '#e8d9a8', color2: '#2775ca' }),
  ac_mochi_ears: piece('head', { kind: 'ears', color: '#fff4f8', color2: '#ffb7d5' }),
  ac_headphones: piece('head', { kind: 'headphones', color: '#7a4fd1', color2: '#ffd23a', glow: true }),
  ac_antenna: piece('head', { kind: 'antenna', color: '#2f8fff', color2: '#9aa0aa' }),
  ac_wizard_hat: piece('head', { kind: 'wizard', color: '#7a4fd1', color2: '#f5b400' }),
  ac_pirate_hat: piece('head', { kind: 'tricorn', color: '#14161c', color2: '#f5b400' }),
  ac_gold_crown: piece('head', { kind: 'crown', color: '#f5b400', color2: '#ffffff' }),
  ac_halo: piece('head', { kind: 'halo', color: '#ffe28a', glow: true }),
  // ---- back
  ac_skateboard: piece('back', { kind: 'skateboard', color: '#ffd23a', color2: '#7a4fd1' }),
  ac_quiver: piece('back', { kind: 'quiver', color: '#8a5a2a', color2: '#e8dcb8' }),
  ac_banh_mi: piece('back', { kind: 'banhmi', color: '#e8b866', color2: '#2fcb70' }),
  ac_pickaxe: piece('back', { kind: 'pickaxe', color: '#c9d2dc' }),
  ac_red_cape: piece('back', { kind: 'cape', color: '#d9342b', color2: '#f5b400' }),
  ac_blue_cape: piece('back', { kind: 'cape', color: '#2f6fd8', color2: '#ffffff' }),
  ac_lantern: piece('back', { kind: 'lantern', color: '#ff5a3d', color2: '#ffe28a', glow: true }),
  ac_gold_ring: piece('back', { kind: 'backring', color: '#f5b400', glow: true }),
  ac_angel_wings: piece('back', { kind: 'wings', color: '#ffffff', color2: '#ffe28a' }),
  ac_fire_wings: piece('back', { kind: 'wings', color: '#ff5a3d', color2: '#ffd23a', glow: true }),
  ac_dragon_ribbon: piece('back', { kind: 'dragon', color: '#52c878', color2: '#ffe08a' }),
  // ---- face
  ac_pilot_goggles: piece('face', { kind: 'goggles', color: '#ffd23a' }),
  ac_night_goggles: piece('face', { kind: 'goggles', color: '#2fcb70' }),
  ac_sun_visor: piece('face', { kind: 'visor', color: '#ffd23a' }),
  ac_snow_goggles: piece('face', { kind: 'goggles', color: '#7fd4ff' }),
  ac_cyber_visor: piece('face', { kind: 'visor', color: '#19e3ff' }),
  ac_neon_visor: piece('face', { kind: 'visor', color: '#ff4fa5' }),
}

/** Which slot an accessory kind sits in, for a costume's own pieces. Body pieces (tie, scarf...) are never replaced. */
const KIND_SLOT: Partial<Record<AccessoryKind, SlotId>> = {
  cap: 'head', roundcap: 'head', ears: 'head', bunny: 'head', chef: 'head', sleepcap: 'head', hardhat: 'head', helmet: 'head',
  crown: 'head', nonla: 'head', wizard: 'head', whalehood: 'head', kabuto: 'head', tricorn: 'head', hood: 'head', headband: 'head',
  halo: 'head', archalo: 'head', headphones: 'head', antenna: 'head', lanterns: 'head',
  cape: 'back', wings: 'back', banhmi: 'back', quiver: 'back', skateboard: 'back', lantern: 'back', backring: 'back', pickaxe: 'back', dragon: 'back',
  goggles: 'face', visor: 'face',
}

export const slotOfKind = (kind: AccessoryKind): SlotId | null => KIND_SLOT[kind] ?? null
export const isPieceId = (id: string): boolean => Object.prototype.hasOwnProperty.call(PIECES, id)

/** The accessory defs of the pieces a hero wears ({ head, back, face } ids), in slot order. */
export function piecesOf(slots: Partial<Record<SlotId, string>> | undefined): AccessoryDef[] {
  if (!slots) return []
  return SLOT_IDS.flatMap((slot) => (slots[slot] ? PIECES[slots[slot] as string]?.defs ?? [] : []))
}
