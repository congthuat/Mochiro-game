import { useSyncExternalStore } from 'react'
import { getCoinUrl, subscribeCoin } from '../../runner/arc'

/**
 * The Gold coin: the Arc mark struck into gold. It shows the very coin the runner collects
 * (the same artwork, so the interface and the world always match), and a drawn gold coin with the
 * arch while the mark is still loading.
 */
export function GoldCoin({ size = 24, className = '' }: { size?: number; className?: string }) {
  const url = useSyncExternalStore(subscribeCoin, getCoinUrl, () => null)
  if (url) {
    return <img src={url} width={size} height={size} alt="" aria-hidden="true" className={`ar-goldcoin ${className}`} style={{ width: size, height: size }} draggable={false} />
  }
  return (
    <svg viewBox="0 0 40 40" width={size} height={size} aria-hidden="true" className={`ar-goldcoin ${className}`}>
      <defs>
        <radialGradient id="ar-gc-field" cx="35%" cy="30%" r="80%">
          <stop offset="0" stopColor="#ffe58a" />
          <stop offset="0.6" stopColor="#f8c637" />
          <stop offset="1" stopColor="#e0a21c" />
        </radialGradient>
      </defs>
      <circle cx="20" cy="20" r="19" fill="#d9901a" />
      <circle cx="20" cy="20" r="16.4" fill="url(#ar-gc-field)" stroke="#fff0b0" strokeWidth="1.2" />
      <path d="M10.5 26.5 Q20 6 29.5 26.5 M14.6 21.4 H25.4" fill="none" stroke="#fff6c9" strokeWidth="3.4" strokeLinecap="butt" transform="translate(0 0.8)" />
      <path d="M10.5 26.5 Q20 6 29.5 26.5 M14.6 21.4 H25.4" fill="none" stroke="#8a5200" strokeWidth="3.4" strokeLinecap="butt" />
    </svg>
  )
}
