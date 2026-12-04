import { useCallback, useEffect, useState } from 'react'
import { Gift } from 'lucide-react'
import { useT } from '../../../lib/i18n'
import { getRunnerClientId } from '../../../lib/runnerApi'
import { ReportButton } from './ReportButton'
import { claimGift, fetchGifts, type GiftEntry } from '../../../lib/socialApi'
import { ItemArt } from '../ShopPanel'
import { Sheet } from './Sheet'

/** Gifts other players sent: open one to put it in your inventory. */
export function GiftInboxSheet({ onChanged, onClose }: { onChanged: () => void; onClose: () => void }) {
  const t = useT()
  const [gifts, setGifts] = useState<GiftEntry[] | null>(null)
  const [busy, setBusy] = useState<number | null>(null)
  const [note, setNote] = useState<string | null>(null)

  const load = useCallback(async () => {
    const data = await fetchGifts(getRunnerClientId())
    setGifts(data?.inbox ?? [])
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const claim = async (gift: GiftEntry) => {
    setBusy(gift.id)
    setNote(null)
    const result = await claimGift(getRunnerClientId(), gift.id)
    setBusy(null)
    if (result.error) setNote(t('gift.claimFailed'))
    else {
      setGifts(result.inbox ?? [])
      setNote(t('gift.claimed', { item: t(`shop.item.${gift.item}`) }))
      onChanged()
    }
  }

  return (
    <Sheet title={t('gift.inbox')} onClose={onClose}>
      {note && <p className="ar-prog-note is-good">{note}</p>}
      {gifts === null ? (
        <p className="ar-hint" style={{ textAlign: 'center', padding: 24 }}>…</p>
      ) : gifts.length === 0 ? (
        <p className="ar-hint" style={{ textAlign: 'center', padding: 24 }}>{t('gift.empty')}</p>
      ) : (
        <div className="ar-prog-list">
          {gifts.map((gift) => (
            <div key={gift.id} className="ar-prog-item">
              <ItemArt id={gift.item} size={44} />
              <span className="ar-prog-itembody">
                <strong>{t(`shop.item.${gift.item}`)}</strong>
                <small className="ar-prog-next">
                  <Gift size={12} style={{ verticalAlign: '-1px' }} /> {t('gift.from', { name: gift.from })}
                </small>
                {gift.note ? <small className="ar-prog-next">“{gift.note}”</small> : null}
              </span>
              <ReportButton kind="gift" target={gift.from} note={gift.note ?? ''} />
              <button type="button" className="ar-prog-claim" disabled={busy !== null} onClick={() => void claim(gift)}>
                {busy === gift.id ? '…' : t('prog.claim')}
              </button>
            </div>
          ))}
        </div>
      )}
    </Sheet>
  )
}
