// The player's face in the lobby: their hero in the costume they wear (the baked costume
// portrait), falling back to initials until the shop state loads or if no costume is worn.
import { monogram } from '../components/runner/AuthGate'

export function Avatar({ label, size = 46, costume }: { label: string; size?: number; costume?: string | null }) {
  if (costume) {
    return (
      <span className="hb-face is-costume" style={{ width: size, height: size }} aria-hidden="true">
        <img src={`${import.meta.env.BASE_URL}costumes/${costume}.webp`} alt="" width={size} height={size} />
      </span>
    )
  }
  const mark = monogram(label || '?')
  return (
    <span className="hb-face" style={{ width: size, height: size, fontSize: size * 0.42, ['--tone' as string]: `hsl(${mark.hue} 68% 52%)` }} aria-hidden="true">
      {mark.text}
    </span>
  )
}
