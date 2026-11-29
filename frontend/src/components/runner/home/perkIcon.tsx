import { ArrowLeftRight, Coins, HeartPulse, Hourglass, Magnet, Rocket, Shield, ShieldPlus, type LucideIcon } from 'lucide-react'

/** Every ability has its own glyph, so heroes can be told apart without reading a line. */
const PERK_ICONS: Record<string, LucideIcon> = {
  shieldStart: Shield,
  longPower: Hourglass,
  badImmunity: ShieldPlus,
  quickLane: ArrowLeftRight,
  wideMagnet: Magnet,
  longBoost: Rocket,
  bounceBack: HeartPulse,
  goldRush: Coins,
}

export function PerkGlyph({ id, size = 22 }: { id: string; size?: number }) {
  const Icon = PERK_ICONS[id] ?? Shield
  return <Icon size={size} aria-hidden="true" />
}
