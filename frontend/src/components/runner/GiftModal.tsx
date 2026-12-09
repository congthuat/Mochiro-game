import { useEffect, useState } from 'react'
import { Check, Gift } from 'lucide-react'
import { formatNumber, useT } from '../../lib/i18n'
import { getRunnerClientId } from '../../lib/runnerApi'
import { lookupPlayer, sendGift } from '../../lib/socialApi'
import { GoldCoin } from './GoldCoin'
import { PanelHead } from './RushEconomy'
import { ItemArt } from './ShopPanel'

type Lookup = 'idle' | 'checking' | 'found' | 'missing'

/**
 * Give an item to another player by name: pay in Gold here, or in USDC through the wallet
 * (which opens on its confirmation). The recipient's inbox does the rest.
 */
export function GiftModal({
  item,
  gold,
  usdc,
  bank,
  guest,
  onUsdc,
  onSent,
  onClose,
}: {
  item: string
  /** A null price is a currency this item does not accept (an epic costume is USDC only). */
  gold: number | null
  usdc: string | null
  bank: number
  guest: boolean
  /** Opens the wallet on the USDC payment for this gift. */
  onUsdc: (recipient: string) => void
  onSent: (recipient: string) => void
  onClose: () => void
}) {
  const t = useT()
  const [to, setTo] = useState('')
  const [note, setNote] = useState('')
  const [lookup, setLookup] = useState<Lookup>('idle')
  const [found, setFound] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Checks the name a moment after the player stops typing.
  useEffect(() => {
    const name = to.trim()
    setFound(null)
    if (name.length < 2) {
      setLookup('idle')
      return
    }
    setLookup('checking')
    let live = true
    const timer = window.setTimeout(() => {
      void lookupPlayer(name).then((result) => {
        if (!live) return
        setLookup(result?.exists ? 'found' : 'missing')
        setFound(result?.name ?? null)
      })
    }, 350)
    return () => {
      live = false
      window.clearTimeout(timer)
    }
  }, [to])

  const ready = lookup === 'found' && found !== null
  const send = async () => {
    if (!found) return
    setBusy(true)
    setError(null)
    const result = await sendGift(getRunnerClientId(), found, item, note)
    setBusy(false)
    if (result.error) {
      setError(t(result.error === 'not_enough_coins' ? 'shop.notEnough' : result.error === 'daily_limit' ? 'gift.limit' : 'gift.failed'))
      return
    }
    onSent(found)
  }

  return (
    <div
      className="ar-screen"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="ar-panel ar-modal" style={{ width: 'min(460px, 100%)' }} role="dialog" aria-label={t('gift.title')}>
        <PanelHead icon={<Gift size={22} aria-hidden="true" />} title={t('gift.title')} onClose={onClose} />
        <div className="ar-store-head" style={{ marginTop: 12 }}>
          <ItemArt id={item} size={52} />
          <span className="ar-store-title">
            <strong>{t(`shop.item.${item}`)}</strong>
            <span className="ar-store-sub">{t('gift.for')}</span>
          </span>
        </div>
        <label className="ar-field" style={{ marginTop: 14 }}>
          <span className="ar-hint">{t('gift.to')}</span>
          <input className="ar-input" value={to} maxLength={40} autoFocus placeholder={t('gift.toHint')} onChange={(event) => setTo(event.target.value)} />
        </label>
        <p className="ar-hint" style={{ minHeight: 20, margin: '6px 0 0' }} aria-live="polite">
          {lookup === 'checking' && '…'}
          {lookup === 'found' && (
            <span style={{ color: '#0f7a45' }}>
              <Check size={14} strokeWidth={3} style={{ verticalAlign: '-2px' }} /> {found}
            </span>
          )}
          {lookup === 'missing' && <span style={{ color: '#a1213b' }}>{t('gift.missing')}</span>}
        </p>
        <label className="ar-field" style={{ marginTop: 8 }}>
          <span className="ar-hint">{t('gift.note')}</span>
          <input className="ar-input" value={note} maxLength={80} placeholder={t('gift.noteHint')} onChange={(event) => setNote(event.target.value)} />
        </label>
        {error && <p className="ar-eco-note is-bad">{error}</p>}
        <div className="ar-store-buy" style={{ marginTop: 16 }}>
          {gold !== null && (
            <button type="button" className="ar-btn ar-btn-primary" disabled={!ready || busy || guest || bank < gold} onClick={() => void send()}>
              <GoldCoin size={20} /> {formatNumber(gold)}
            </button>
          )}
          {usdc !== null && (
            <button
              type="button"
              className="ar-btn ar-store-usdc"
              disabled={!ready || busy || guest}
              title={guest ? t('shop.needSignIn') : undefined}
              onClick={() => found && onUsdc(found)}
            >
              {t('shop.usdcPrice', { n: usdc })}
            </button>
          )}
        </div>
        {guest ? <p className="ar-hint">{t('shop.needSignIn')}</p> : gold !== null && bank < gold && <p className="ar-hint">{t('shop.notEnough')}</p>}
        <p className="ar-hint" style={{ marginTop: 10 }}>{t('gift.fine')}</p>
      </div>
    </div>
  )
}
