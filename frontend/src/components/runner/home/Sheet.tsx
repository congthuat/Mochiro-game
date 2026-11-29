import { useEffect, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { useT } from '../../../lib/i18n'

/** A bottom sheet over the home screen: closes on the backdrop, the X and Escape. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const t = useT()
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div
      className="ar-home-sheet-back"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="ar-home-sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="ar-home-sheet-grip" aria-hidden="true" />
        <div className="ar-home-sheet-head">
          <h2>{title}</h2>
          <button type="button" className="ar-home-close ar-home-candy" onClick={onClose} aria-label={t('home.close')}>
            <X size={24} strokeWidth={3} />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}
