// A round badge with the player's initials, in a colour taken from the name: the lobby belongs to no game, so it shows no game's character.
import { monogram } from '../components/runner/AuthGate'

export function Avatar({ label, size = 46 }: { label: string; size?: number }) {
  const mark = monogram(label || '?')
  return (
    <span className="hb-face" style={{ width: size, height: size, fontSize: size * 0.42, ['--tone' as string]: `hsl(${mark.hue} 68% 52%)` }} aria-hidden="true">
      {mark.text}
    </span>
  )
}
