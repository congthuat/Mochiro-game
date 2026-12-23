// The share sheet of a finished race: the picture, and three ways out (the phone's share sheet, save, copy the link).
// Mochi Run has its own; this one carries its own small stylesheet (speed.css), so opening it does not pull in that game's.
import { useEffect, useRef, useState } from 'react'
import { Check, Copy, Download, Loader2, Share2, X } from 'lucide-react'
import { useT } from '../../../lib/i18n'
import { canShareImage, copyText, saveImage, sendImage } from '../../../lib/shareCard'

export type ShareState = { status: 'making' } | { status: 'ready'; blob: Blob; url: string } | { status: 'error' }

export function ShareSheet({ state, text, link, onToast, onClose }: { state: ShareState; text: string; link: string; onToast: (key: string) => void; onClose: () => void }) {
  const t = useT()
  const [copied, setCopied] = useState(false)
  const closeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null
    closeRef.current?.focus({ preventScroll: true })
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      previouslyFocused?.focus?.({ preventScroll: true })
    }
    // onClose is stable enough for the sheet's lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const [sending, setSending] = useState(false)
  const ready = state.status === 'ready' ? state : null
  const canSend = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  const send = async () => {
    if (!ready || sending) return
    setSending(true)
    const outcome = await sendImage(ready.blob, text, link)
    setSending(false)
    if (outcome === 'failed' || outcome === 'unsupported') onToast('share.failed')
  }
  const copy = async () => {
    if (await copyText(`${text} ${link}`)) {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } else onToast('share.failed')
  }

  return (
    <div className="ar-sp-share-back" role="presentation" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div className="ar-sp-share" role="dialog" aria-modal="true" aria-label={t('speed.share')}>
        <button ref={closeRef} type="button" className="ar-sp-share-x" onClick={onClose} aria-label={t('speed.close')}>
          <X size={22} />
        </button>
        {state.status === 'making' && (
          <p className="ar-sp-share-wait">
            <Loader2 size={22} className="ar-sp-spin" /> {t('share.making')}
          </p>
        )}
        {state.status === 'error' && <p className="ar-sp-share-wait">{t('share.error')}</p>}
        {ready && <img src={ready.url} alt="" className="ar-sp-share-img" />}
        <div className="ar-sp-share-row">
          {ready && canSend && canShareImage(ready.blob) && (
            <button type="button" className="ar-sp-go" onClick={() => void send()} disabled={sending}>
              <Share2 size={22} /> {t('share.send')}
            </button>
          )}
          {ready && (
            <button
              type="button"
              className="ar-sp-ghost"
              onClick={() => {
                saveImage(ready.url)
                onToast('share.saved')
              }}
            >
              <Download size={20} /> {t('share.save')}
            </button>
          )}
          <button type="button" className="ar-sp-ghost" onClick={() => void copy()}>
            {copied ? <Check size={20} /> : <Copy size={20} />} {t('share.copyLink')}
          </button>
        </div>
      </div>
    </div>
  )
}
