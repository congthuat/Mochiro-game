// The garage: cars that are different to drive, not better or worse. Each trades one thing for another (the numbers are chosen so
// that no car is at least as good as another at all four stats, and the autopilot's one-lap spread over all thirty-eight vehicles
// measures about 3.5% on Sakura, 3.8% on Neon and 7.9% on Sài Gòn — the tight track punishes some shapes more), so the car
// is a way to play, not a way to win. Paid vehicles average the same lap as free ones on every track. The server knows the same numbers
// (this file goes into the bundle in backend/lib/speed-engine.js), because a replay has to use the car it was driven in.
import type { CarStats } from './car'

/** The garage: thirty-eight vehicles in seven classes, each a different way to play and none better than another. */
export type BodyId =
  | 'hayate' | 'raijin' | 'kaminari' | 'kiriko' | 'mizuchi' | 'tsubame' | 'kurokage' | 'oni' | 'shirogane' | 'taifu' | 'honoo'
  | 'akatsuki' | 'aomi' | 'gekko' | 'haruka' | 'ginga' | 'raiden' | 'ronin' | 'kaen' | 'yamabiko' | 'tanuki'
  | 'senpu' | 'ryusei' | 'musashi' | 'ogosoka' | 'kazemoto' | 'tabibito' | 'daichi' | 'mamoru' | 'akari'
  | 'fadil' | 'luxa' | 'luxsa' | 'vf3' | 'vf3plus' | 'vf9' | 'vf9cabrio'
export type CarClass = 'viet' | 'super' | 'sports' | 'classic' | 'legend' | 'moto' | 'heavy'
export const CAR_CLASSES: CarClass[] = ['viet', 'super', 'sports', 'classic', 'legend', 'moto', 'heavy']
/** How the driver sits and how the cockpit is built. Ordinary cars share one; the specials do not. */
export type VehicleKind = 'car' | 'formula' | 'moto' | 'heavy'

export interface CarDef {
  id: BodyId
  class: CarClass
  /** Driving character (filled in below from STYLE_OF); the shop class above is only a shelf. */
  style?: DriveStyle
  stats: CarStats
  kind?: VehicleKind
  /** Model scale in the scene. The first twenty-one share 1.12; a semi and a superbike cannot. */
  scale?: number
  /** Shop item that unlocks it, or null for the free garage. Prices live on the server. */
  shopId?: string
  /** Gold price shown before the shop catalog arrives; the server remains the authority. */
  price?: number
  /** Paint shown before the player dresses this car — every car has its own. */
  defaultPaint: string
}

export const CAR_DEFS: CarDef[] = [
  // Mid-engine wedge: balanced
  { id: 'hayate', class: 'super', defaultPaint: '#ff5c9a', stats: { top: 45.32, accel: 17.5, grip: 1.04, nitroFill: 1 } },
  // Circuit racer: grip
  { id: 'raijin', class: 'super', defaultPaint: '#ffd23a', stats: { top: 45.25, accel: 17.3, grip: 1.12, nitroFill: 1.06 } },
  // Electric hypercar: it leaps
  { id: 'kaminari', class: 'super', defaultPaint: '#f5f0e1', stats: { top: 44.55, accel: 21.0, grip: 1.02, nitroFill: 1.05 } },
  // V12 grand tourer: top speed
  { id: 'kiriko', class: 'super', defaultPaint: '#7c5cff', stats: { top: 45.6, accel: 16.6, grip: 1.02, nitroFill: 0.98 } },
  // Widebody: a drift fills its nitro like nothing else
  { id: 'mizuchi', class: 'super', defaultPaint: '#2fb7a5', stats: { top: 44.6, accel: 19.0, grip: 1.06, nitroFill: 1.36 } },
  // Track supercar: a little of everything
  { id: 'tsubame', class: 'super', defaultPaint: '#3a6fd8', stats: { top: 45.3, accel: 17.5, grip: 1.05, nitroFill: 1.2 } },
  // Electric super GT
  { id: 'kurokage', class: 'super', defaultPaint: '#23232e', stats: { top: 44.77, accel: 19.2, grip: 1.04, nitroFill: 1.15 } },
  // American V8
  { id: 'oni', class: 'super', defaultPaint: '#c81e1e', stats: { top: 44.89, accel: 18.6, grip: 1.0, nitroFill: 1.1 } },
  // Four-door super saloon
  { id: 'shirogane', class: 'super', defaultPaint: '#e8ecf2', stats: { top: 45.24, accel: 17.0, grip: 1.03, nitroFill: 1.24 } },
  // Super SUV
  { id: 'taifu', class: 'super', defaultPaint: '#1f9d55', stats: { top: 44.83, accel: 18.2, grip: 1.03, nitroFill: 1.18 } },
  // Finned hypercar
  { id: 'honoo', class: 'super', defaultPaint: '#ff6a1a', stats: { top: 45.02, accel: 18.6, grip: 1.09, nitroFill: 1.08 } },
  // Track day coupe
  { id: 'akatsuki', class: 'sports', defaultPaint: '#ff8c42', stats: { top: 45.26, accel: 16.7, grip: 1.14, nitroFill: 1.12 } },
  // Mid-engine sports coupe
  { id: 'aomi', class: 'sports', defaultPaint: '#1a7fd4', stats: { top: 44.83, accel: 19.1, grip: 1.02, nitroFill: 0.9 } },
  // V12 grand coupe
  { id: 'gekko', class: 'sports', defaultPaint: '#c0c8e8', stats: { top: 45.5, accel: 16.8, grip: 1.0, nitroFill: 1.05 } },
  // Targa
  { id: 'haruka', class: 'sports', defaultPaint: '#ffb3c7', stats: { top: 45.07, accel: 18.1, grip: 1.08, nitroFill: 1.16 } },
  // Super saloon
  { id: 'ginga', class: 'sports', defaultPaint: '#4a3aff', stats: { top: 45.33, accel: 16.8, grip: 1.06, nitroFill: 1.18 } },
  // Electric sports saloon
  { id: 'raiden', class: 'sports', defaultPaint: '#ffe14d', stats: { top: 44.9, accel: 19.0, grip: 1.08, nitroFill: 1.05 } },
  // Classic V8 fastback
  { id: 'ronin', class: 'classic', defaultPaint: '#5b3a29', stats: { top: 44.77, accel: 18.6, grip: 1.0, nitroFill: 1.35 } },
  // Drag coupe
  { id: 'kaen', class: 'classic', defaultPaint: '#e63b2e', stats: { top: 44.65, accel: 20.0, grip: 1.0, nitroFill: 0.95 } },
  // Rally hatchback
  { id: 'yamabiko', class: 'classic', defaultPaint: '#2e7d4f', stats: { top: 44.53, accel: 18.4, grip: 1.12, nitroFill: 1.08 } },
  // Pocket rocket
  { id: 'tanuki', class: 'classic', defaultPaint: '#b07a45', stats: { top: 44.69, accel: 18.8, grip: 1.07, nitroFill: 1.13 } },
  // Formula racer: downforce grip above all, modest launch
  { id: 'senpu', class: 'legend', kind: 'formula', scale: 1, shopId: 'car_senpu', price: 12000, defaultPaint: '#00b3c8', stats: { top: 44.6, accel: 16.9, grip: 1.12, nitroFill: 1.18, radius: 1.02, half: 1.02, lengthHalf: 1.95, steerRate: 1.0, driftRate: 0.96, mass: 0.72 } },
  // Endurance prototype: nitro-fed pace, little grip
  { id: 'ryusei', class: 'legend', scale: 1.02, shopId: 'car_ryusei', price: 10000, defaultPaint: '#d4af37', stats: { top: 45.4, accel: 15.6, grip: 1.02, nitroFill: 1.08, radius: 1.05, half: 1.05, lengthHalf: 1.72, steerRate: 1.0, driftRate: 0.94, mass: 0.9 } },
  // Classic muscle hardtop: the launch is the whole car
  { id: 'musashi', class: 'legend', scale: 1.08, shopId: 'car_musashi', price: 7000, defaultPaint: '#8a3324', stats: { top: 44.35, accel: 19.8, grip: 1.0, nitroFill: 1.1, radius: 1.12, half: 1.12, lengthHalf: 1.72, mass: 1.18 } },
  // Luxury limousine: calm pace, generous nitro
  { id: 'ogosoka', class: 'legend', scale: 1.02, shopId: 'car_ogosoka', price: 9000, defaultPaint: '#6b4fa1', stats: { top: 45.0, accel: 16.4, grip: 1.06, nitroFill: 1.2, radius: 1.18, half: 1.18, lengthHalf: 1.82, steerRate: 0.98, driftRate: 0.95, mass: 1.45 } },
  // Racing superbike: narrow and light, top speed on a straight, little grip or nitro
  { id: 'kazemoto', class: 'moto', kind: 'moto', scale: 1.45, shopId: 'car_kazemoto', price: 8000, defaultPaint: '#222831', stats: { top: 45.45, accel: 16.2, grip: 1.04, nitroFill: 0.9, radius: 0.52, half: 0.52, lengthHalf: 1.08, steerRate: 0.92, driftRate: 0.9, mass: 0.34 } },
  // Cruiser motorcycle: relaxed pace, nitro from long drifts
  { id: 'tabibito', class: 'moto', kind: 'moto', scale: 1.32, shopId: 'car_tabibito', price: 6500, defaultPaint: '#c96f2e', stats: { top: 44.9, accel: 16.3, grip: 1.0, nitroFill: 1.37, radius: 0.62, half: 0.62, lengthHalf: 1.12, steerRate: 1.0, driftRate: 0.95, mass: 0.42 } },
  // Container semi: slow hands, a trailer to place, nitro is its party trick
  { id: 'daichi', class: 'heavy', kind: 'heavy', scale: 0.68, shopId: 'car_daichi', price: 15000, defaultPaint: '#31572c', stats: { top: 44.8, accel: 15.8, grip: 1.02, nitroFill: 1.36, radius: 1.08, half: 1.08, lengthHalf: 4.42, steerRate: 0.96, driftRate: 0.93, mass: 4.2, trailer: true } },
  // Fire engine: heavy, planted, grippy for its size
  { id: 'mamoru', class: 'heavy', kind: 'heavy', scale: 0.82, shopId: 'car_mamoru', price: 12000, defaultPaint: '#44546a', stats: { top: 44.7, accel: 16.8, grip: 1.1, nitroFill: 1.16, radius: 1.3, half: 1.3, lengthHalf: 2.68, steerRate: 0.96, driftRate: 0.93, mass: 3.1 } },
  // Double-decker bus: tall, steady, long, nitro-rich
  { id: 'akari', class: 'heavy', kind: 'heavy', scale: 0.78, shopId: 'car_akari', price: 11000, defaultPaint: '#e8e3d8', stats: { top: 44.5, accel: 16.9, grip: 1.0, nitroFill: 1.38, radius: 1.17, half: 1.17, lengthHalf: 3.18, steerRate: 0.95, driftRate: 0.92, mass: 3.4 } },
  // Vinfets Fadil: small hatchback, nimble and grippy, modest top end
  { id: 'fadil', class: 'viet', scale: 1.15, shopId: 'car_fadil', price: 5000, defaultPaint: '#d92626', stats: { top: 44.6, accel: 16.6, grip: 1.13, nitroFill: 1.13, radius: 1.35, half: 0.92, lengthHalf: 1.05, mass: 0.85 } },
  // Vinfets Lux A2.0: big saloon, calm pace, generous nitro
  { id: 'luxa', class: 'viet', scale: 1.03, shopId: 'car_luxa', price: 9000, defaultPaint: '#101418', stats: { top: 44.7, accel: 16.0, grip: 1.09, nitroFill: 1.2, radius: 1.55, half: 1.05, lengthHalf: 1.55, steerRate: 0.97, driftRate: 0.94, mass: 1.25 } },
  // Vinfets Lux SA2.0: seven-seat SUV, planted, slow hands
  { id: 'luxsa', class: 'viet', scale: 1.05, shopId: 'car_luxsa', price: 9500, defaultPaint: '#f2f2f2', stats: { top: 44.7, accel: 16.4, grip: 1.13, nitroFill: 1.15, radius: 1.6, half: 1.1, lengthHalf: 1.55, steerRate: 0.95, driftRate: 0.92, mass: 1.45 } },
  // Vinfets VF3: tiny electric box, instant launch, fills nitro in drifts
  { id: 'vf3', class: 'viet', scale: 1.22, shopId: 'car_vf3', price: 5500, defaultPaint: '#ffd23a', stats: { top: 44.3, accel: 18.9, grip: 1.07, nitroFill: 1.2, radius: 1.25, half: 0.88, lengthHalf: 0.95, mass: 0.72 } },
  // Vinfets VF3 Plus: the same box, a little more of everything except nitro
  { id: 'vf3plus', class: 'viet', scale: 1.2, shopId: 'car_vf3plus', price: 6500, defaultPaint: '#2f8fff', stats: { top: 44.4, accel: 17.3, grip: 1.13, nitroFill: 1.05, radius: 1.28, half: 0.9, lengthHalf: 0.98, mass: 0.76 } },
  // Vinfets VF9: flagship electric SUV, instant launch, calm top end (replaces Lạc Hồng)
  { id: 'vf9', class: 'viet', scale: 1.02, shopId: 'car_vf9', price: 8500, defaultPaint: '#e03131', stats: { top: 44.5, accel: 19.2, grip: 1.0, nitroFill: 1.18, radius: 1.65, half: 1.15, lengthHalf: 1.6, steerRate: 0.99, driftRate: 0.97, mass: 1.5 } },
  // Vinfets VF9 mui trần: open-top flagship, nitro-rich, a touch loose
  { id: 'vf9cabrio', class: 'viet', scale: 1.02, shopId: 'car_vf9cabrio', price: 11000, defaultPaint: '#7fd4ff', stats: { top: 44.85, accel: 16.9, grip: 1.0, nitroFill: 1.25, radius: 1.6, half: 1.12, lengthHalf: 1.6, steerRate: 0.94, driftRate: 0.92, mass: 1.42 } },
]


/**
 * Driving character, 2026-12-28: the old garage differed on four numbers with top speed
 * squeezed into 3%, so swapping cars was felt nowhere. Six archetypes now also set brake,
 * nitro power, drift grip/retention and yaw, and top speed is stretched around the same
 * mean (44.9 m/s) so a hyper really is faster in a straight line and pays for it in brake
 * and hands. Balance CI still holds the clean lap spread and paid-vs-free edge: character,
 * not pay-to-win. Per-car wobble comes from the car's own grip/nitroFill so no two cars in
 * an archetype are clones.
 */
export type DriveStyle = 'street' | 'grip' | 'drift' | 'power' | 'hyper' | 'tank'
export const DRIVE_STYLES: DriveStyle[] = ['street', 'grip', 'drift', 'power', 'hyper', 'tank']
const ARCHETYPE: Record<DriveStyle, Required<Pick<CarStats, 'brake' | 'nitroPower' | 'driftGrip' | 'driftRetention' | 'steerRate' | 'driftRate'>>> = {
  street: { brake: 43, nitroPower: 0.97, driftGrip: 2.65, driftRetention: 0.968, steerRate: 1.02, driftRate: 1.0 },
  grip: { brake: 46, nitroPower: 0.88, driftGrip: 2.95, driftRetention: 0.95, steerRate: 1.04, driftRate: 0.98 },
  drift: { brake: 41, nitroPower: 1.02, driftGrip: 2.35, driftRetention: 0.985, steerRate: 1.03, driftRate: 1.06 },
  power: { brake: 40, nitroPower: 1.07, driftGrip: 2.5, driftRetention: 0.97, steerRate: 1.0, driftRate: 1.02 },
  hyper: { brake: 42, nitroPower: 1.04, driftGrip: 2.8, driftRetention: 0.962, steerRate: 0.99, driftRate: 0.99 },
  tank: { brake: 39, nitroPower: 1.0, driftGrip: 2.9, driftRetention: 0.972, steerRate: 0.97, driftRate: 0.98 },
}
const STYLE_OF: Record<BodyId, DriveStyle> = {
  hayate: 'street', raijin: 'grip', kaminari: 'power', kiriko: 'hyper', mizuchi: 'drift',
  tsubame: 'street', kurokage: 'power', oni: 'power', shirogane: 'street', taifu: 'tank',
  honoo: 'hyper', akatsuki: 'grip', aomi: 'power', gekko: 'hyper', haruka: 'street',
  ginga: 'power', raiden: 'power', ronin: 'drift', kaen: 'drift', yamabiko: 'grip',
  tanuki: 'street', senpu: 'grip', ryusei: 'hyper', musashi: 'power', ogosoka: 'tank',
  kazemoto: 'hyper', tabibito: 'drift', daichi: 'tank', mamoru: 'tank', akari: 'tank',
  fadil: 'street', luxa: 'street', luxsa: 'tank', vf3: 'street', vf3plus: 'grip',
  vf9: 'tank', vf9cabrio: 'street',
}
export const styleOf = (id: string): DriveStyle => STYLE_OF[id as BodyId] ?? 'street'
const clampN = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v))
for (const def of CAR_DEFS) {
  const style = STYLE_OF[def.id]
  const a = ARCHETYPE[style]
  const base = def.stats
  def.style = style
  def.stats = {
    ...base,
    // Stretch the old 44.3-45.65 top band around its mean: about 44.0-46.0 m/s now.
    top: Math.round((44.9 + (base.top - 44.9) * 1.5) * 100) / 100,
    brake: Math.round(clampN(a.brake + (base.grip - 1.05) * 20, 30, 54) * 10) / 10,
    nitroPower: Math.round(clampN(a.nitroPower + (base.nitroFill - 1.1) * 0.12, 0.8, 1.25) * 100) / 100,
    driftGrip: Math.round(clampN(a.driftGrip + (base.grip - 1.05) * 1.2, 1.7, 3.6) * 100) / 100,
    driftRetention: Math.round(clampN(a.driftRetention + (base.nitroFill - 1.1) * 0.02, 0.93, 0.995) * 1000) / 1000,
    // Specials keep their own hands (a semi, a superbike); ordinary cars take the archetype's.
    steerRate: base.steerRate ?? a.steerRate,
    driftRate: base.driftRate ?? a.driftRate,
  }
}

/**
 * The garage's first five cars, which are gone from the garage but not from the board: a run driven in one of them is still
 * played again with its numbers, so it stays on the board.
 */
const LEGACY: Record<string, CarStats> = {
  mochi: { top: 45, accel: 17, grip: 1, nitroFill: 1, radius: 1.65, half: 1.05, lengthHalf: 1.15, mass: 1 },
  daifuku: { top: 45.2, accel: 16.8, grip: 1.1, nitroFill: 1.05, radius: 1.65, half: 1.05, lengthHalf: 1.15, mass: 1 },
  ramune: { top: 46, accel: 15.2, grip: 0.95, nitroFill: 0.95, radius: 1.65, half: 1.05, lengthHalf: 1.15, mass: 1 },
  taiyaki: { top: 44.2, accel: 19.5, grip: 1, nitroFill: 1, radius: 1.5, half: 0.95, lengthHalf: 1.0, mass: 0.9 },
  dango: { top: 44.8, accel: 16.5, grip: 0.98, nitroFill: 1.35, radius: 1.65, half: 1.05, lengthHalf: 1.15, mass: 1 },
  // Lạc Hồng, the generic Vietnamese SUV replaced by the real Vinfets VF9: old runs still replay.
  lachong: { top: 44.6, accel: 18.6, grip: 1.0, nitroFill: 1.05, radius: 1.65, half: 1.05, lengthHalf: 1.15, mass: 1 },
  // The Vinfets bus, removed 2026-12-25 at the owner's word: old runs still replay, owners wake up in a VF9.
  vinbus: { top: 44.3, accel: 17.0, grip: 1.02, nitroFill: 1.39, radius: 1.35, half: 1.25, lengthHalf: 3.6, mass: 3.2 },
}

/** The size of each car's body: how wide it is for a wall, and how big a circle it is to another car. Not a stat: a bigger car is not better. */
export const SIZES: Record<'compact' | 'normal' | 'wide', { radius: number; half: number; lengthHalf: number; mass: number }> = {
  compact: { radius: 1.5, half: 0.95, lengthHalf: 1.0, mass: 0.9 },
  normal: { radius: 1.65, half: 1.05, lengthHalf: 1.15, mass: 1 },
  wide: { radius: 1.8, half: 1.15, lengthHalf: 1.22, mass: 1.14 },
}
const WIDE: string[] = ['mizuchi', 'taifu', 'oni', 'shirogane', 'ginga', 'kaen', 'ronin']
const COMPACT: string[] = ['tanuki', 'yamabiko']
export function sizeOf(id: string): 'compact' | 'normal' | 'wide' {
  return WIDE.includes(id) ? 'wide' : COMPACT.includes(id) ? 'compact' : 'normal'
}

export const CARS: Record<string, CarStats> = {
  ...LEGACY,
  ...Object.fromEntries(CAR_DEFS.map((c) => [c.id, c.stats.radius ? { ...c.stats } : { ...c.stats, ...SIZES[sizeOf(c.id)] }])),
}
export const CAR_IDS = CAR_DEFS.map((c) => c.id)
export const CAR_DEF_BY_ID: Record<string, CarDef> = Object.fromEntries(CAR_DEFS.map((c) => [c.id, c]))
export const vehicleKind = (id: string): VehicleKind => CAR_DEF_BY_ID[id]?.kind ?? 'car'
export const vehicleScale = (id: string): number => CAR_DEF_BY_ID[id]?.scale ?? 1.12

/** Paint and stripe colours a player can pick (cosmetic only). */
/** A finish bought in the shop (the ids and prices are in backend/lib/paints.js): how the paint shines as well as its colour. */
export interface PaintFinish {
  colour: string
  metalness: number
  roughness: number
  clearcoat: number
  clearcoatRoughness: number
  iridescence?: number
  sheen?: number
}
export const PREMIUM_PAINTS: Record<string, PaintFinish> = {
  pt_pearl_white: { colour: '#f4f1ea', metalness: 0.35, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.04, sheen: 1 },
  pt_midnight_blue: { colour: '#0d2766', metalness: 0.78, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.03 },
  pt_candy_red: { colour: '#c4122f', metalness: 0.92, roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.02 },
  pt_matte_black: { colour: '#16181d', metalness: 0.2, roughness: 0.8, clearcoat: 0, clearcoatRoughness: 0.5 },
  pt_matte_sage: { colour: '#8aa58e', metalness: 0.15, roughness: 0.74, clearcoat: 0, clearcoatRoughness: 0.5 },
  pt_liquid_chrome: { colour: '#dfe3ea', metalness: 1, roughness: 0.05, clearcoat: 0.2, clearcoatRoughness: 0.05 },
  pt_gold_leaf: { colour: '#e6b53d', metalness: 1, roughness: 0.2, clearcoat: 0.6, clearcoatRoughness: 0.08 },
  pt_sunset_flip: { colour: '#c43a8f', metalness: 0.7, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.03, iridescence: 1 },
}
export const PREMIUM_IDS = Object.keys(PREMIUM_PAINTS)
/** The colour a garage paint stands for (a hex, or a bought finish). */
export const paintColour = (paint: string): string => PREMIUM_PAINTS[paint]?.colour ?? paint

export const PAINTS = ['#ff5c9a', '#ff4d6d', '#e03131', '#ff922b', '#ffd43b', '#a9e34b', '#69db7c', '#20c997', '#2dd4bf', '#22b8cf', '#4dabf7', '#4263eb', '#9775fa', '#b197fc', '#e599f7', '#f1f3f5', '#868e96', '#343a40']
/** Rim colours (the field is still called stripe: it is what the plain fallback car wears as its stripe). */
export const STRIPES = ['#ffffff', '#c0c6d4', '#343a40', '#14161c', '#e6b53d', '#b87333', '#1b2a5e', '#ff4d5e', '#ff5c9a', '#2dd4bf']

/** How any paint colour shines, free to pick; the bought finishes above are their own colours on top. */
export type FinishStyle = 'gloss' | 'matte' | 'metallic' | 'chrome'
export const FINISH_STYLES: FinishStyle[] = ['gloss', 'matte', 'metallic', 'chrome']
export function styleFinish(style: FinishStyle, colour: string): PaintFinish {
  switch (style) {
    case 'matte': return { colour, metalness: 0.15, roughness: 0.78, clearcoat: 0, clearcoatRoughness: 0.5 }
    case 'metallic': return { colour, metalness: 0.9, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.06 }
    case 'chrome': return { colour, metalness: 1, roughness: 0.07, clearcoat: 0.4, clearcoatRoughness: 0.04 }
    default: return { colour, metalness: 0.45, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06 }
  }
}

/** Glass tints: colour and how dark the cabin sits behind it. */
export const GLASS_TINTS: { id: string; colour: string; opacity: number }[] = [
  { id: 'clear', colour: '#a9c9dc', opacity: 0.42 },
  { id: 'smoke', colour: '#4a5568', opacity: 0.66 },
  { id: 'midnight', colour: '#1c2438', opacity: 0.8 },
  { id: 'rose', colour: '#e8a7c3', opacity: 0.5 },
  { id: 'mint', colour: '#9fd8c9', opacity: 0.5 },
  { id: 'amber', colour: '#e8c98a', opacity: 0.52 },
]
/** Underglow colours; 'none' is no glow. */
export const UNDERGLOWS = ['none', '#19e3ff', '#ff4d9a', '#9775fa', '#69db7c', '#ffd43b', '#ff6b35', '#ffffff']
export const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)

export interface Garage {
  car: BodyId
  paint: string
  stripe: string
  livery: Livery
  finishStyle: FinishStyle
  glass: string
  underglow: string
}

export type Stripes = 'none' | 'twin' | 'centre' | 'offset' | 'side' | 'arc' | 'usdc'
export const STRIPE_KINDS: Stripes[] = ['none', 'twin', 'centre', 'offset', 'side', 'arc', 'usdc']
export const LIVERY_COLOURS = ['#ffffff', '#14161c', '#ffd23a', '#ff4d5e', '#ff922b', '#69db7c', '#2dd4bf', '#2f8fff', '#9775fa', '#ff5c9a']
/** What goes on top of the paint: stripes down the hood and roof, and a number in a roundel on each door. */
export interface Livery {
  stripes: Stripes
  colour: string
  /** 0 for none, otherwise 1 to 99. */
  number: number
}
export const NO_LIVERY: Livery = { stripes: 'none', colour: LIVERY_COLOURS[0], number: 0 }

export const DEFAULT_GARAGE: Garage = { car: 'hayate', paint: PAINTS[0], stripe: STRIPES[0], livery: NO_LIVERY, finishStyle: 'gloss', glass: 'smoke', underglow: 'none' }

export function cleanLivery(raw?: Partial<Livery> | null): Livery {
  const n = Math.round(Number(raw?.number))
  return {
    stripes: STRIPE_KINDS.includes(raw?.stripes as Stripes) ? (raw!.stripes as Stripes) : 'none',
    colour: LIVERY_COLOURS.includes(String(raw?.colour)) || isHex(raw?.colour) ? String(raw!.colour) : LIVERY_COLOURS[0],
    number: Number.isFinite(n) && n >= 1 && n <= 99 ? n : 0,
  }
}

/** Everything about a car's look except which car it is: paint, decal, rims, glass, glow. */
export type GarageLook = Omit<Garage, 'car'>

const cleanLook = (raw?: Partial<Garage> | null): GarageLook => ({
  paint: PAINTS.includes(String(raw?.paint)) || PREMIUM_IDS.includes(String(raw?.paint)) || isHex(raw?.paint) ? String(raw!.paint) : DEFAULT_GARAGE.paint,
  stripe: STRIPES.includes(String(raw?.stripe)) || isHex(raw?.stripe) ? String(raw!.stripe) : DEFAULT_GARAGE.stripe,
  livery: cleanLivery((raw as { livery?: Partial<Livery> } | null)?.livery),
  finishStyle: FINISH_STYLES.includes(raw?.finishStyle as FinishStyle) ? (raw!.finishStyle as FinishStyle) : 'gloss',
  glass: GLASS_TINTS.some((g) => g.id === raw?.glass) ? String(raw!.glass) : 'smoke',
  underglow: UNDERGLOWS.includes(String(raw?.underglow)) || isHex(raw?.underglow) ? String(raw!.underglow) : 'none',
})

export function loadGarage(): Garage {
  try {
    const raw = JSON.parse(localStorage.getItem('mochiro.speed.garage') || 'null') as Partial<Garage> | null
    return {
      // Lạc Hồng owners wake up in the VF9 that replaced it.
      car: (raw?.car as string) === 'lachong' || (raw?.car as string) === 'vinbus' ? 'vf9' : CAR_IDS.includes(raw?.car as BodyId) ? (raw!.car as BodyId) : DEFAULT_GARAGE.car,
      ...cleanLook(raw),
    }
  } catch {
    return { ...DEFAULT_GARAGE }
  }
}

/**
 * Each car's own look, remembered separately: dressing a car up while only
 * previewing it in the garage changes that car's look, never the main car's.
 * The equipped car's look also lives in loadGarage() above (what races use).
 */
export function loadCarLooks(): Partial<Record<BodyId, GarageLook>> {
  try {
    const raw = JSON.parse(localStorage.getItem('mochiro.speed.garage.looks') || 'null') as Record<string, Partial<Garage>> | null
    if (!raw || typeof raw !== 'object') return {}
    const looks: Partial<Record<BodyId, GarageLook>> = {}
    for (const id of CAR_IDS) if (raw[id]) looks[id] = cleanLook(raw[id])
    if (raw.lachong && !looks.vf9) looks.vf9 = cleanLook(raw.lachong)
    if (raw.vinbus && !looks.vf9) looks.vf9 = cleanLook(raw.vinbus)
    return looks
  } catch {
    return {}
  }
}

export function saveCarLook(car: BodyId, look: GarageLook): void {
  try {
    const looks = loadCarLooks()
    looks[car] = look
    localStorage.setItem('mochiro.speed.garage.looks', JSON.stringify(looks))
  } catch {
    /* the look only lasts for this visit */
  }
}

export function saveGarage(garage: Garage): void {
  try {
    localStorage.setItem('mochiro.speed.garage', JSON.stringify(garage))
  } catch {
    /* the choice only lasts for this visit */
  }
}
