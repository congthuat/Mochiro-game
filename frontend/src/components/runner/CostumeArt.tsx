import { Sparkles } from 'lucide-react'
import { costumeSwatch } from '../../runner/costumes'

/** A costume's art: its jacket and trousers as a swatch, so a card says what it looks like. */
export function CostumeArt({ id, size = 46 }: { id: string; size?: number }) {
  const swatch = costumeSwatch(id)
  return (
    <span
      className="ar-store-art ar-costume-art"
      style={{ width: size, height: size, ['--top' as string]: swatch.top, ['--trim' as string]: swatch.trim, ['--bottom' as string]: swatch.bottom }}
      aria-hidden="true"
    >
      <Sparkles size={size * 0.34} strokeWidth={2.6} />
    </span>
  )
}
