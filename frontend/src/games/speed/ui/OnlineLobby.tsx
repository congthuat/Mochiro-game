// Mochi Speed online: the waiting room and the results table. SpeedApp owns the
// connection (net/online) and the race; this only draws the room snapshot it is
// handed and reports taps back — ready, config, quick chat, start, again, leave.
import { useEffect, useRef, useState } from 'react'
import { Bot, Check, Copy, Crown, Flag, Gauge, Gift, Landmark, Link2, LogOut, Moon, Play, RotateCcw, Snowflake, Store, Sunset, Trophy, WifiOff, Zap, type LucideIcon } from 'lucide-react'
import { useT } from '../../../lib/i18n'
import { paintColour, type Garage } from '../engine/cars'
import { CHAT_KINDS, type RoomSnapshot } from '../net/online'

export interface OnlineLobbyProps {
  /** Sync has failed repeatedly; the room is being rejoined in background. */
  reconnecting?: boolean
  /** My own drift score this race (local only; nobody else's is ever sent). */
  drift?: { total: number; bestChain: number; bestTotal: number | null; newBest: boolean }
  /** Gold the server paid for this online finish, once it answers. */
  earned?: { gold: number; capped: boolean; none: boolean; seasonPoints?: number } | null
  room: RoomSnapshot
  /** My seat in this room (room.seat), or null while it is still unknown. */
  mySeat: string | null
  /** The invite link for this room, shown if copying to the clipboard fails. */
  inviteLink: string
  onReady: (ready: boolean) => void
  onConfig: (patch: { track?: string; mode?: 'speed' | 'items'; bots?: boolean }) => void
  onStart: () => void
  onChat: (kind: number) => void
  onAgain: () => void
  onLeave: () => void
}

const TRACKS_UI: { id: string; icon: LucideIcon }[] = [
  { id: 'sakura', icon: Flag },
  { id: 'neon', icon: Zap },
  { id: 'saigon', icon: Moon },
  { id: 'desert', icon: Sunset },
  { id: 'snow', icon: Snowflake },
  { id: 'heritage', icon: Landmark },
  { id: 'phoco', icon: Store },
]

const fmt = (seconds: number): string => {
  const s = Math.max(0, seconds)
  const m = Math.floor(s / 60)
  return `${m}:${(s % 60).toFixed(2).padStart(5, '0')}`
}

/** A chat kind is one of the CHAT_KINDS i18n keys; tolerate a bare index too. */
const chatKey = (kind: unknown): string => {
  const text = String(kind)
  return text.startsWith('speed.') ? text : `speed.online.chat${text}`
}

export function OnlineLobby({ reconnecting, drift, earned, room, mySeat, inviteLink, onReady, onConfig, onStart, onChat, onAgain, onLeave }: OnlineLobbyProps) {
  const t = useT()
  const [copied, setCopied] = useState(false)
  const [showLink, setShowLink] = useState(false)
  // Chat bubbles live ~4s from when this screen first sees them (chat.at is the
  // sender's clock, so receipt time is the one that cannot lie). A ticking clock
  // re-renders so bubbles fade on their own.
  const [now, setNow] = useState(() => Date.now())
  const chatSeen = useRef(new Map<string, number>())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(timer)
  }, [])
  useEffect(() => {
    for (const player of room.players) {
      if (!player.chat) continue
      const key = `${player.seat}:${player.chat.id}`
      if (!chatSeen.current.has(key)) chatSeen.current.set(key, Date.now())
    }
  }, [room])

  const headingRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true })
  }, [room.status])
  const me = room.players.find((player) => player.seat === mySeat)
  const isHost = mySeat != null && (room.host === mySeat || !!me?.host)
  const othersNotReady = room.players.some((player) => player.seat !== mySeat && player.connected && !player.ready)
  const emptySlots = Math.max(0, 6 - room.players.length)
  const botsOn = !!room.bots

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(inviteLink)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2200)
    } catch {
      // No clipboard permission (or an old browser): show the link to copy by hand.
      setShowLink(true)
    }
  }

  const carName = (look: Garage | null | undefined): string => {
    const car = (look as Partial<Garage> | null | undefined)?.car
    if (!car) return ''
    const name = t(`speed.car.${car}`)
    return name === `speed.car.${car}` ? car : name
  }
  const paintDot = (look: Garage | null | undefined): string => {
    const paint = (look as Partial<Garage> | null | undefined)?.paint
    return paint ? paintColour(paint) : '#868e96'
  }
  const bubble = (player: RoomSnapshot['players'][number]): string | null => {
    if (!player.chat) return null
    const seenAt = chatSeen.current.get(`${player.seat}:${player.chat.id}`)
    if (seenAt == null || now - seenAt > 4000) return null
    // A bubble that was already old when the snapshot arrived stays hidden.
    if (typeof player.chat.at === 'number' && player.chat.at > 1e12 && Date.now() - player.chat.at > 6000) return null
    return t(chatKey(player.chat.kind))
  }

  if (room.status === 'done') {
    return (
      <div className="ar-sp-menu">
        <div className="ar-sp-card ar-sp-online-card" role="dialog" aria-modal="true" aria-label={t('speed.online.results')}>
          <h1 ref={headingRef} tabIndex={-1}>{t('speed.online.results')}</h1>
          <p className="ar-sp-on-sub">
            {t(`speed.track.${room.track}`)} · {t(`speed.mode.${room.mode}`)}
          </p>
          {reconnecting && (
            <p className="ar-sp-on-error" role="status" aria-live="polite">
              {t('speed.online.disconnected')} — {t('speed.online.connecting')}
            </p>
          )}
          {room.results ? (
            <ol className="ar-sp-on-results">
              {[...room.results]
                .sort((a, b) => a.place - b.place)
                .map((result) => (
                  <li key={result.seat} className={result.seat === mySeat ? 'is-you' : ''}>
                    <b>{result.place}</b>
                    <span>
                      {result.name}
                      {result.seat === mySeat && <small> · {t('speed.you')}</small>}
                    </span>
                    <em>{result.finished ? fmt(result.time ?? 0) : t('speed.online.dnf')}</em>
                  </li>
                ))}
            </ol>
          ) : (
            <p className="ar-sp-on-sub">{t('speed.online.waitResults')}</p>
          )}
          {earned && (earned.seasonPoints ?? 0) > 0 && (
            <p className="ar-sp-earned is-season"><Trophy size={15} /> {t('speed.season.earned', { n: earned.seasonPoints ?? 0 })}</p>
          )}
          {earned && earned.gold > 0 ? (
            <p className="ar-sp-earned">{t('speed.online.earned', { n: earned.gold.toLocaleString() })}</p>
          ) : earned && earned.capped ? (
            <p className="ar-sp-on-note">{t('speed.online.earnedCap')}</p>
          ) : earned && earned.none ? (
            <p className="ar-sp-on-note">{t('speed.online.earnedNone')}</p>
          ) : (
            <p className="ar-sp-on-note">{t('speed.online.noGold')}</p>
          )}
          {drift && drift.total > 0 && (
            <p className="ar-sp-on-sub">
              {t('speed.driftScore')}: <b>{drift.total.toLocaleString()}</b>
              {drift.bestChain > 0 && (
                <>
                  {' · '}
                  {t('speed.driftChain')}: {drift.bestChain.toLocaleString()}
                </>
              )}
              {drift.newBest && (
                <>
                  {' · '}
                  <b>{t('speed.driftNewBest')}</b>
                </>
              )}
            </p>
          )}
          {isHost ? (
            <button type="button" className="ar-sp-go" onClick={onAgain}>
              <RotateCcw size={22} /> {t('speed.again')}
            </button>
          ) : (
            <p className="ar-sp-on-note">{t('speed.online.waitAgain')}</p>
          )}
          <button type="button" className="ar-sp-on-leave" onClick={onLeave}>
            <LogOut size={18} /> {t('speed.online.leave')}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="ar-sp-menu">
      <div className="ar-sp-card ar-sp-online-card" role="dialog" aria-label={t('speed.online.title')}>
        {reconnecting && (
          <p className="ar-sp-on-error" role="status" aria-live="polite">
            {t('speed.online.disconnected')} — {t('speed.online.connecting')}
          </p>
        )}
        <p className="ar-sp-on-code-label">{t('speed.online.codeLabel')}</p>
        <div className="ar-sp-on-code-row">
          <b className="ar-sp-on-code">{room.code}</b>
          <button type="button" className="ar-sp-on-copy" onClick={() => void copyLink()}>
            {copied ? <Check size={20} /> : <Copy size={20} />}
            {copied ? t('speed.online.copied') : t('speed.online.copyLink')}
          </button>
        </div>
        {room.public ? (
          <p className="ar-sp-on-sub">
            <span className="ar-sp-on-public"><Zap size={14} /> {t('speed.online.public')}</span>{' '}
            {room.players.length < 2 ? t('speed.online.waitingRacer') : t('speed.online.quickTag')}
          </p>
        ) : (
          <p className="ar-sp-on-sub">{t('speed.online.inviteHint')}</p>
        )}
        {room.public && room.autoStartAt ? (
          <p className="ar-sp-on-autostart" role="status">
            {t('speed.online.autoStart', { n: Math.max(0, Math.min(8, Math.ceil((room.autoStartAt - now) / 1000))) })}
          </p>
        ) : null}
        {showLink && (
          <label className="ar-sp-on-link">
            <Link2 size={16} />
            <input
              readOnly
              value={inviteLink}
              aria-label={t('speed.online.copyLink')}
              onFocus={(event) => event.currentTarget.select()}
            />
          </label>
        )}

        <div className="ar-sp-on-players" aria-label={t('speed.online.players', { n: room.players.length })}>
          {room.players.map((player) => {
            const text = bubble(player)
            return (
              <div
                key={player.seat}
                className={`ar-sp-on-slot${player.seat === mySeat ? ' is-you' : ''}${player.connected ? '' : ' is-off'}`}
              >
                <i className="ar-sp-on-dot" style={{ background: paintDot(player.look) }} aria-hidden="true" />
                <div className="ar-sp-on-who">
                  <b>
                    {player.name}
                    {player.seat === mySeat && <small> · {t('speed.you')}</small>}
                    {(player.host || player.seat === room.host) && (
                      <span className="ar-sp-on-host">
                        <Crown size={13} /> {t('speed.online.host')}
                      </span>
                    )}
                  </b>
                  <small>{carName(player.look)}</small>
                  {text && <span className="ar-sp-on-bubble">{text}</span>}
                </div>
                {player.connected ? (
                  <span className={`ar-sp-on-ready${player.ready ? ' is-on' : ''}`}>
                    {player.ready ? t('speed.online.ready') : t('speed.online.notReady')}
                  </span>
                ) : (
                  <span className="ar-sp-on-ready is-off">
                    <WifiOff size={14} /> {t('speed.online.disconnected')}
                  </span>
                )}
              </div>
            )
          })}
          {Array.from({ length: emptySlots }, (_, index) => (
            <div key={`empty-${index}`} className="ar-sp-on-slot is-empty">
              {botsOn ? <Bot size={22} aria-hidden="true" /> : <i className="ar-sp-on-dot is-empty" aria-hidden="true" />}
              <div className="ar-sp-on-who">
                <b>{botsOn ? t('speed.online.bot') : t('speed.online.waiting')}</b>
              </div>
            </div>
          ))}
        </div>

        <div className="ar-sp-on-config">
          <div className="ar-sp-on-seg is-tracks" role="radiogroup" aria-label={t('speed.track')}>
            {TRACKS_UI.map(({ id, icon: Icon }) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={room.track === id}
                className={room.track === id ? 'is-on' : ''}
                disabled={!isHost}
                onClick={() => onConfig({ track: id })}
              >
                <Icon size={18} /> {t(`speed.track.${id}`)}
              </button>
            ))}
          </div>
          <div className="ar-sp-on-seg" role="radiogroup" aria-label={t('speed.mode')}>
            <button
              type="button"
              role="radio"
              aria-checked={room.mode === 'speed'}
              className={room.mode === 'speed' ? 'is-on' : ''}
              disabled={!isHost}
              onClick={() => onConfig({ mode: 'speed' })}
            >
              <Gauge size={18} /> {t('speed.mode.speed')}
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={room.mode === 'items'}
              className={room.mode === 'items' ? 'is-on' : ''}
              disabled={!isHost}
              onClick={() => onConfig({ mode: 'items' })}
            >
              <Gift size={18} /> {t('speed.mode.items')}
            </button>
          </div>
          <button
            type="button"
            className={`ar-sp-on-bots${botsOn ? ' is-on' : ''}`}
            aria-pressed={botsOn}
            disabled={!isHost}
            onClick={() => onConfig({ bots: !botsOn })}
          >
            <Bot size={20} /> {t('speed.online.bots')}
            <b>{botsOn ? t('speed.online.on') : t('speed.online.off')}</b>
          </button>
          {!isHost && <p className="ar-sp-on-note">{t('speed.online.hostPicks')}</p>}
        </div>

        <div className="ar-sp-on-chat" aria-label={t('speed.online.chat')}>
          {CHAT_KINDS.map((kind, index) => (
            <button key={kind} type="button" onClick={() => onChat(index)}>
              {t(kind)}
            </button>
          ))}
        </div>

        <div className="ar-sp-on-actions">
          <button
            type="button"
            className={`ar-sp-on-ready-btn${me?.ready ? ' is-on' : ''}`}
            aria-pressed={!!me?.ready}
            onClick={() => onReady(!me?.ready)}
          >
            <Check size={22} /> {me?.ready ? t('speed.online.cancelReady') : t('speed.online.imReady')}
          </button>
          {isHost && (
            <button type="button" className="ar-sp-go ar-sp-on-start" disabled={room.players.length < 1 || othersNotReady} onClick={onStart}>
              <Play size={22} /> {t('speed.online.start')}
            </button>
          )}
        </div>
        {isHost && othersNotReady && <p className="ar-sp-on-note">{t('speed.online.startWarn')}</p>}
        <p className="ar-sp-on-note">{t('speed.online.noGold')}</p>
        {!isHost && <p className="ar-sp-on-note">{t('speed.online.waitHost')}</p>}
        <button type="button" className="ar-sp-on-leave" onClick={onLeave}>
          <LogOut size={18} /> {t('speed.online.leave')}
        </button>
      </div>
    </div>
  )
}
