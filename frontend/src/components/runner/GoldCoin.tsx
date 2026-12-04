import { useSyncExternalStore } from 'react'
import { getCoinUrl, subscribeCoin } from '../../runner/arc'

/**
 * The Gold coin: a gold-rimmed coin carrying the official Arc mark, unchanged. It shows the very
 * coin the runner collects (the same artwork, so the interface and the world always match), and a
 * plain coin without any emblem while the mark is still loading.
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
          <stop offset="0" stopColor="#1d4d80" />
          <stop offset="0.6" stopColor="#0d2a4c" />
          <stop offset="1" stopColor="#061630" />
        </radialGradient>
      </defs>
      <circle cx="20" cy="20" r="19" fill="#d9901a" />
      <circle cx="20" cy="20" r="16.4" fill="url(#ar-gc-field)" stroke="#fff0b0" strokeWidth="1.2" />
    </svg>
  )
}
