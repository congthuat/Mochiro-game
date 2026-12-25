// Anonymous usage events. No player id, wallet or name ever goes in one: a random id for this
// browser session, an event name from a fixed list, and a few small numbers. Players can turn it
// off in Settings, and a browser that sends Do Not Track sends nothing at all.
import { api } from './api'

export type EventName =
  | 'app_open'
  | 'run_start'
  | 'run_end'
  | 'panel_open'
  | 'purchase'
  | 'claim'
  | 'gift_sent'
  | 'ghost_pick'
  | 'team_action'
  | 'client_error'
  | 'speed_lobby'
  | 'speed_start'
  | 'speed_cup_start'
  | 'speed_cup_finish'
  | 'speed_finish'

type Props = Record<string, string | number | boolean | null>

const MAX_ERRORS_PER_SESSION = 5
let enabled = typeof navigator !== 'undefined' && navigator.doNotTrack !== '1'
let queue: { name: EventName; props?: Props }[] = []
let timer: number | null = null
let errors = 0
let session = ''

function sessionId(): string {
  if (session) return session
  try {
    const stored = sessionStorage.getItem('arcrush.sid')
    if (stored) return (session = stored)
    session = Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => b.toString(16).padStart(2, '0')).join('')
    sessionStorage.setItem('arcrush.sid', session)
  } catch {
    session = Math.random().toString(36).slice(2, 14).padEnd(12, '0')
  }
  return session
}

export function setAnalyticsEnabled(on: boolean): void {
  enabled = on && !(typeof navigator !== 'undefined' && navigator.doNotTrack === '1')
  if (!enabled) queue = []
}

function flush(): void {
  if (timer !== null) {
    window.clearTimeout(timer)
    timer = null
  }
  if (!enabled || queue.length === 0) return
  const body = JSON.stringify({ sid: sessionId(), events: queue.slice(0, 20) })
  queue = queue.slice(20)
  try {
    const url = api('events')
    // sendBeacon survives the page closing; fetch is the fallback.
    if (!(navigator.sendBeacon && navigator.sendBeacon(url, new Blob([body], { type: 'application/json' })))) {
      void fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => undefined)
    }
  } catch {
    // Analytics must never break the game.
  }
  if (queue.length) timer = window.setTimeout(flush, 1000)
}

export function track(name: EventName, props?: Props): void {
  if (!enabled || typeof window === 'undefined') return
  queue.push({ name, props })
  if (queue.length >= 10) flush()
  else if (timer === null) timer = window.setTimeout(flush, 4000)
}

/** Sends crashes as events, a handful per session, with no stack and no URL. */
export function installErrorReporting(): () => void {
  const report = (msg: unknown, where?: string) => {
    if (errors >= MAX_ERRORS_PER_SESSION) return
    errors += 1
    track('client_error', { msg: String(msg ?? 'unknown').slice(0, 160), where: (where ?? '').split('/').pop()?.slice(0, 60) ?? '' })
  }
  const onError = (event: ErrorEvent) => report(event.message, event.filename)
  const onRejection = (event: PromiseRejectionEvent) => report((event.reason as Error | undefined)?.message ?? event.reason, 'promise')
  // The page runs under a report-only Content-Security-Policy (see vercel.json). Every violation a
  // real visitor hits is counted here, so the policy can be tightened from facts, not guesses.
  const onPolicy = (event: SecurityPolicyViolationEvent) => {
    const blocked = event.blockedURI ? event.blockedURI.replace(/^(\w+:\/\/[^/]+).*/, '$1').slice(0, 60) : 'inline'
    report(`csp ${event.effectiveDirective} ${blocked}`, 'csp')
  }
  document.addEventListener('securitypolicyviolation', onPolicy)
  const onHide = () => {
    if (document.visibilityState === 'hidden') flush()
  }
  window.addEventListener('error', onError)
  window.addEventListener('unhandledrejection', onRejection)
  document.addEventListener('visibilitychange', onHide)
  window.addEventListener('pagehide', flush)
  return () => {
    window.removeEventListener('error', onError)
    window.removeEventListener('unhandledrejection', onRejection)
    document.removeEventListener('securitypolicyviolation', onPolicy)
    document.removeEventListener('visibilitychange', onHide)
    window.removeEventListener('pagehide', flush)
  }
}
