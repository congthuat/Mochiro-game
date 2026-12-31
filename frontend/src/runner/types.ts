// Shared types for Mochiro (endless runner).
import type { CharacterId, DifficultyId, MissionId } from './config'

export type Phase = 'boot' | 'loading' | 'menu' | 'playing' | 'paused' | 'gameover' | 'spectate'

export type Quality = 'auto' | 'low' | 'medium' | 'high'
export type ResolvedQuality = 'low' | 'medium' | 'high'

export interface Settings {
  character: CharacterId
  difficulty: DifficultyId
  master: number
  music: number
  sfx: number
  quality: Quality
  shake: boolean
  showFps: boolean
  /** Short vibrations for coins, hits and power-ups (phones that support them). */
  haptics: boolean
  /** No screen shake or camera kicks, and the menus stop animating. */
  reduceMotion: boolean
  /** The touch buttons swap sides: lanes on the right, jump and slide on the left. */
  leftHanded: boolean
  /** Anonymous usage counts (no names, no wallet) that help improve the game. */
  analytics: boolean
}

export type PowerKind =
  | 'shield'
  | 'magnet'
  | 'boost'
  | 'double'
  | 'ghost'
  | 'invert'
  | 'fog'
  | 'heavy'

export type ObstacleKind = 'low' | 'tall' | 'car' | 'bus' | 'ramp' | 'tunnel' | 'truck' | 'laserLow' | 'laserHigh' | 'mover'

/** Timed set pieces that take over the road for a few seconds. */
export type RunEventKind = 'goldRush' | 'rushHour' | 'rockslide'

export interface RunEventHud {
  kind: RunEventKind
  /** 'incoming' while the content is still on its way down the road. */
  phase: 'incoming' | 'active'
  /** 0 … 1 through the active part. */
  progress: number
  /** Whole seconds left (incoming: until it arrives; active: until it ends). */
  seconds: number
}

export interface HudState {
  /** The ghost being raced: its name and how far ahead of you it is, in metres (negative: behind). */
  ghostRace?: { name: string; delta: number } | null
  score: number
  best: number
  coins: number
  distance: number
  speed: number
  topSpeed: number
  multiplier: number
  combo: number
  bestCombo: number
  shield: boolean
  magnet: number
  boost: number
  double: number
  ghost: number
  invert: number
  fog: number
  heavy: number
  shieldHits: number
  fps: number
  /** Median frame time (ms), measured on raw frame times. */
  frameMs: number
  /** p95 frame time (ms): the hitches the median hides. */
  p95Ms: number
  tierName: string
  /** i18n key for the tier, so the HUD chip follows the player's language. */
  tierKey: string
  /** The zone the run is in — see BIOMES in config.ts. */
  biome: string
  /** Which zone of this round's journey is on screen (1-based) and how many a round holds. */
  zoneIndex: number
  zoneTotal: number
  /** Whole rounds (every zone once) completed, and how far into this one (0..1). */
  lap: number
  lapProgress: number
  /** Where each zone after the first begins on the journey bar (0..1), for this round. */
  journeyTicks: number[]
  /** Danger meter, 0 (clean) … 1 (the run is over). Crashes fill it, clean running drains it. */
  heat: number
  /** True while a continue is still available this run. */
  canRevive: boolean
  reviveCost: number
  missions: MissionProgress[]
  /** The live road event, if any — see Runner.updateEvents. */
  event: RunEventHud | null
  /** Bộ ấn Di Sản: this week's lantern seals plus the lifetime frame tier. */
  seals: SealHud
}

export interface SealHud {
  /** Zone ids collected this week, in seal order. */
  got: string[]
  /** Seals in the weekly set (5). */
  total: number
  /** Seals collected across every week — the cumulative mission. */
  lifetime: number
  /** Cosmetic frame tier from lifetime: 0 none, 1 bronze, 2 silver, 3 gold. */
  tier: number
}

export interface MissionProgress {
  id: MissionId
  target: number
  progress: number
  done: boolean
  reward: number
}

export interface RunSummary {
  score: number
  coins: number
  distance: number
  topSpeed: number
  bestCombo: number
  duration: number
  shieldHits: number
  record: boolean
  nearMisses: number
  missions: MissionProgress[]
  /** Coins earned from completed missions, already included in `coins`. */
  missionCoins: number
  /** The danger meter filled, rather than a single hazard ending the run. */
  busted: boolean
  difficulty: DifficultyId
  /** A continue has been spent this run, so the offer is gone. */
  revived: boolean
  /** What a continue would have cost. */
  reviveCost: number
}

/** Fired the instant a coin or power-up is banked, for HUD feedback. */
export interface PickupEvent {
  id: number
  kind: 'coin' | 'power'
  amount: number
  combo: number
  multiplier: number
  multiplierUp: boolean
  power: PowerKind | null
  harmful: boolean
  /** Collected, but shrugged off by a ward — the banner says so instead of the hazard. */
  warded: boolean
}

export interface ToastMsg {
  id: number
  text: string
  kind: 'info' | 'good' | 'warn' | 'power'
}

export interface ProgressState {
  pct: number
  label: string
}

export interface ArcBrand {
  name: string
  symbol: string | null
  description: string
  tags: string[]
  website: string | null
  x_handle: string | null
  followers: number | null
  /** Same-origin path for the logo image, or null when the catalog was unreachable. */
  logo: string | null
  degraded: boolean
}

export interface RunnerProfile {
  id: number
  client_id: string
  name: string
  best_score: number
  total_score: number
  total_coins: number
  best_distance: number
  best_combo: number
  runs: number
}

export interface LeaderboardEntry {
  id: number
  name: string
  score: number
  coins: number
  distance_m: number
  top_speed: number
  best_combo: number
  duration_s: number
  difficulty?: 'easy' | 'normal' | 'hard'
  created_at: string
}

export interface GlobalStats {
  runs: number
  coins: number
  best_score: number
  best_distance: number
}

export interface RunSubmission {
  score: number
  coins: number
  distance_m: number
  top_speed: number
  best_combo: number
  duration_s: number
  difficulty: 'easy' | 'normal' | 'hard'
  /** The hero played: the server scales its coin cap for a hero whose coins count extra. */
  hero?: string
  /** The run as [distance, lane, height] triples every 0.25 s, sent with a new personal best. */
  ghost?: number[]
}
