// The arcade's game list. Adding a game is one row here and one lazy bundle: the lobby never
// imports a game, so it stays light however many there are.
import { Car, Footprints, Grid3x3, Swords, type LucideIcon } from 'lucide-react'
import type { ComponentType } from 'react'
import type { GameId } from './router'

export type GameStatus = 'live' | 'new' | 'soon'

export interface GameDef {
  /** i18n keys: hub.<id>.name and hub.<id>.tag. */
  id: GameId | 'pop' | 'arena'
  icon: LucideIcon
  status: GameStatus
  /** The card's colours (a gradient from top to bottom) and the colour of its glow. */
  colors: [string, string]
  /** Bright accent for the tag and the button. */
  accent: string
  /** Opens the game. Absent for a game that is not out yet. */
  load?: () => Promise<{ default: ComponentType }>
  /** Short chips on the card (i18n keys). */
  chips: string[]
}

export const GAMES: GameDef[] = [
  {
    id: 'speed',
    icon: Car,
    status: 'new',
    colors: ['#ff7a45', '#c2307a'],
    accent: '#ffd23a',
    load: () => import('../games/speed/SpeedApp'),
    chips: ['hub.chip.racing3d', 'hub.chip.drift'],
  },
  {
    id: 'runner',
    icon: Footprints,
    status: 'live',
    colors: ['#38b6ff', '#5a5bd6'],
    accent: '#7dffb0',
    load: () => import('../apps/RushApp'),
    chips: ['hub.chip.endless', 'hub.chip.usdc'],
  },
  { id: 'pop', icon: Grid3x3, status: 'soon', colors: ['#8d9db8', '#5d6b86'], accent: '#dfe6f2', chips: ['hub.chip.puzzle'] },
  { id: 'arena', icon: Swords, status: 'soon', colors: ['#8d9db8', '#5d6b86'], accent: '#dfe6f2', chips: ['hub.chip.versus'] },
]
