// Friends: your code and a link to send, a box to type a friend's code, and the friends' own bests side by side.
// A link from a friend ("#/friend/CODE") lands here with the code already read and asks before it adds anyone.
import { useCallback, useEffect, useState } from 'react'
import { Check, Copy, Share2, UserMinus, UserPlus } from 'lucide-react'
import { formatNumber, useT } from '../../lib/i18n'
import { addFriend, fetchFriends, friendLink, removeFriend, type Friend, type FriendList } from '../../lib/friendsApi'
import { getRunnerClientId, lookupInvite } from '../../lib/runnerApi'
import { copyText } from '../../lib/shareCard'
import { sfx } from '../sfx'
import { shareLink } from '../share'
import { go } from '../router'

const time = (ms: number | null): string => {
  if (ms === null) return '—'
  const s = ms / 1000
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`
}

export function FriendsPanel({ signedIn, incoming }: { signedIn: boolean; incoming: string | null }) {
  const t = useT()
  const [list, setList] = useState<FriendList | 'loading' | 'failed'>('loading')
  const [code, setCode] = useState('')
  const [note, setNote] = useState<{ good: boolean; text: string } | null>(null)
  const [pending, setPending] = useState<{ code: string; name: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const clientId = getRunnerClientId()

  const load = useCallback(async () => {
    const next = signedIn ? await fetchFriends(clientId) : null
    setList(next ?? 'failed')
  }, [signedIn, clientId])

  useEffect(() => {
    if (signedIn) void load()
  }, [signedIn, load])

  // A friend's link names someone: show who before anything is added.
  useEffect(() => {
    if (!incoming || !signedIn) return
    let alive = true
    void lookupInvite(incoming).then((found) => alive && found && setPending({ code: incoming.toUpperCase(), name: found.name }))
    return () => {
      alive = false
    }
  }, [incoming, signedIn])

  const add = async (value: string) => {
    if (busy || !value.trim()) return
    setBusy(true)
    const result = await addFriend(clientId, value)
    setBusy(false)
    if (result.ok) {
      sfx.claim()
      setNote({ good: true, text: t(result.already ? 'hub.friends.already' : 'hub.friends.added', { name: result.name }) })
      setCode('')
      setPending(null)
      if (incoming) window.history.replaceState(null, '', window.location.pathname + window.location.search + '#/rank')
      void load()
    } else {
      sfx.no()
      const key = `hub.friends.err.${result.error}`
      const text = t(key)
      setNote({ good: false, text: text === key ? t('hub.err.failed') : text })
    }
  }

  const remove = async (friend: Friend) => {
    if (await removeFriend(clientId, friend.code)) {
      sfx.tap()
      void load()
    }
  }

  if (!signedIn) {
    return (
      <div className="hb-panel">
        <p>{t('hub.friends.signin')}</p>
        <button type="button" className="hb-btn is-primary" onClick={() => go('runner')}>
          {t('hub.signin')}
        </button>
      </div>
    )
  }

  const mine = list !== 'loading' && list !== 'failed' ? list.code : null
  const link = mine ? friendLink(mine) : ''
  const send = async () => {
    if (!mine) return
    const outcome = await shareLink('Mochiro', t('hub.friends.shareText'), link)
    if (outcome === 'copied') setNote({ good: true, text: t('hub.friends.linkCopied') })
    else if (outcome === 'failed') setNote({ good: false, text: t('hub.err.failed') })
  }
  const copy = async () => {
    if (!mine) return
    if (await copyText(mine)) {
      setCopied(true)
      sfx.tap()
      window.setTimeout(() => setCopied(false), 1600)
    }
  }
  const sorted = list !== 'loading' && list !== 'failed' ? [...list.friends].sort((a, b) => b.best_score - a.best_score) : []

  return (
    <>
      {pending && (
        <div className="hb-panel hb-ask" role="dialog" aria-label={t('hub.friends.confirm', { name: pending.name })}>
          <p>
            <strong>{t('hub.friends.confirm', { name: pending.name })}</strong>
          </p>
          <div className="hb-ask-row">
            <button type="button" className="hb-btn is-buy" disabled={busy} onClick={() => void add(pending.code)}>
              <UserPlus size={20} /> {t('hub.friends.add')}
            </button>
            <button type="button" className="hb-btn" onClick={() => setPending(null)}>
              {t('hub.friends.skip')}
            </button>
          </div>
        </div>
      )}
      <div className="hb-panel hb-mycode">
        <small>{t('hub.friends.code')}</small>
        <div className="hb-codebox">
          <b>{mine ?? '—'}</b>
          <button type="button" className="hb-round" aria-label={t('hub.friends.copy')} onClick={() => void copy()} disabled={!mine}>
            {copied ? <Check size={20} /> : <Copy size={20} />}
          </button>
        </div>
        <button type="button" className="hb-btn is-primary" onClick={() => void send()} disabled={!mine}>
          <Share2 size={22} /> {t('hub.friends.share')}
        </button>
      </div>
      <form
        className="hb-panel hb-addrow"
        onSubmit={(event) => {
          event.preventDefault()
          void add(code)
        }}
      >
        <input
          value={code}
          onChange={(event) => setCode(event.target.value.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 10))}
          placeholder={t('hub.friends.placeholder')}
          aria-label={t('hub.friends.placeholder')}
          inputMode="text"
          autoCapitalize="characters"
          autoComplete="off"
        />
        <button type="submit" className="hb-btn is-buy" disabled={busy || code.length < 3}>
          <UserPlus size={20} /> {t('hub.friends.add')}
        </button>
      </form>
      {note && <p className={`hb-note ${note.good ? 'is-good' : 'is-bad'}`}>{note.text}</p>}
      {list === 'loading' && <p className="hb-note">{t('speed.sending')}</p>}
      {list === 'failed' && <p className="hb-note">{t('speed.sendFail')}</p>}
      {list !== 'loading' && list !== 'failed' && sorted.length === 0 && <p className="hb-note">{t('hub.friends.empty')}</p>}
      {sorted.length > 0 && (
        <ol className="hb-rows hb-friends">
          {sorted.map((f, i) => (
            <li key={f.code} className={i < 3 ? `is-top is-${i + 1}` : ''}>
              <b>{i + 1}</b>
              <span>
                {f.name}
                <small>
                  {t('hub.friends.stats', { run: formatNumber(f.best_score), sakura: time(f.speed.sakura), neon: time(f.speed.neon), saigon: time(f.speed.saigon) })}
                </small>
              </span>
              <button type="button" className="hb-round" aria-label={t('hub.friends.remove', { name: f.name })} onClick={() => void remove(f)}>
                <UserMinus size={18} />
              </button>
            </li>
          ))}
        </ol>
      )}
    </>
  )
}
