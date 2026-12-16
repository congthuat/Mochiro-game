// "Send this to a friend": the phone's share sheet where there is one, the clipboard where there is not.
import { copyText } from '../lib/shareCard'

export type ShareResult = 'shared' | 'copied' | 'cancelled' | 'failed'

export async function shareLink(title: string, text: string, url: string): Promise<ShareResult> {
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text, url })
      return 'shared'
    } catch (error) {
      if ((error as { name?: string })?.name === 'AbortError') return 'cancelled'
    }
  }
  return (await copyText(`${text} ${url}`)) ? 'copied' : 'failed'
}
