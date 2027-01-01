// The lobby's game list. Adding a game is one row here and one lazy bundle: the lobby never imports a game, so it
// stays light however many there are. A game that is not out is not listed (no placeholders).
import { Car, Crosshair, Footprints, type LucideIcon } from 'lucide-react'
import type { ComponentType } from 'react'
import type { GameId } from './router'

export type GameStatus = 'live' | 'new'

export interface GameDef {
  /** i18n keys: hub.<id>.name and hub.<id>.tag. */
  id: GameId
  icon: LucideIcon
  status: GameStatus
  /** The card's colours (top to bottom) and the colour of its tag. */
  colors: [string, string]
  accent: string
  /** The key art, captured from the game itself (public/hub, made by scripts/make-covers.mjs). */
  cover: string
  /** Wide hero art (desktop) and tall hero art (mobile), rendered from the game itself. */
  heroWide: string
  heroTall: string
  /** A short loop of the game itself, a strip of frames in one picture, played while the pointer rests on the card (not on a phone, not on a slow connection). */
  preview?: { sheet: string; cols: number; rows: number; frames: number; fps: number }
  /** Opens the game. */
  load: () => Promise<{ default: ComponentType }>
  /** Short chips on the card (i18n keys). */
  chips: string[]
  /** Modes the player can pick on the launch sheet, as ids that the game itself understands. */
  modes?: string[]
}

export const GAMES: GameDef[] = [
  {
    id: 'speed',
    icon: Car,
    status: 'live',
    colors: ['#ff7a45', '#c2307a'],
    accent: '#ffd23a',
    cover: 'hub/speed.webp',
    heroWide: 'hub/speed-hero.webp',
    heroTall: 'hub/speed-hero-m.webp',
    preview: { sheet: 'hub/speed-flip.webp', cols: 6, rows: 5, frames: 24, fps: 10 },
    load: () => import('../games/speed/SpeedApp'),
    chips: ['hub.chip.racing3d', 'hub.chip.drift'],
    modes: ['speed', 'items', 'trial'],
  },
  {
    id: 'blast',
    icon: Crosshair,
    status: 'new',
    colors: ['#7c3aed', '#db2777'],
    accent: '#8ef6ff',
    cover: 'hub/blast.webp',
    heroWide: 'hub/blast-hero.webp',
    heroTall: 'hub/blast-hero-m.webp',
    load: () => import('../games/blast/BlastApp'),
    chips: [],
  },
  {
    id: 'runner',
    icon: Footprints,
    status: 'live',
    colors: ['#38b6ff', '#5a5bd6'],
    accent: '#7dffb0',
    cover: 'hub/runner.webp',
    heroWide: 'hub/runner-hero.webp',
    heroTall: 'hub/runner-hero-m.webp',
    load: () => import('../apps/RushApp'),
    chips: ['hub.chip.endless', 'hub.chip.usdc'],
  },
]

export const gameById = (id: GameId): GameDef => GAMES.find((g) => g.id === id) ?? GAMES[0]
