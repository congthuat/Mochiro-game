// Online rooms for Mochi Speed. The backend (Vercel + Neon) owns the room — seats,
// actions, anti-cheat, rewards — and this client creates/joins/quick-joins it over the
// normal API. Car snapshots prefer the WebSocket relay on the Cloudflare worker
// (realtime/, 10 Hz while racing, HTTP poll drops to a slow presence/results beat);
// until that worker is deployed — or whenever the socket drops — the same snapshots
// ride the HTTP poll instead (1 s lobby, 150 ms racing, 1.5 s done; slower hidden,
// solo, or backing off after failures). Either way it keeps
// an estimate of the server's clock so
// the countdown can be anchored to the room's `goAt` on every machine at once. A round trip can
// take several poll intervals, so up to two syncs may be in flight at once (pipelined) rather
// than letting one slow answer throttle the update rate to its own latency.
import { api } from '../../../lib/api'
import { getRunnerClientId, writeHeaders } from '../../../lib/runnerApi'
import type { Garage } from '../engine/cars'
import type { RacerSnapshot } from '../engine/race'

/** How a player's car looks: the garage choice. Older clients may still
 * send a `driver` field; the server validates and stores it, this client
 * ignores it — vehicles carry no driver or pet. */
export type Look = Garage

/** One car's state on the wire; bot states also carry the bot's id. */
export type CarSnapshot = RacerSnapshot & { id?: string | number }

/** A bomb, slick or rocket another player just used, to be spawned in this machine's simulation. */
export interface ItemEvent {
  /** Per sender, counting up; apply each id once. On the relay this is the
   *  server-issued sequence (also sent as `seq`); the sender's own id is
   *  only how the server recognises a resend. */
  id: number
  seq?: number
  /** The sender's own event id, the same on both transports; receivers dedupe on it. */
  clientId?: number | string
  kind: 'bomb' | 'slick' | 'rocket'
  x: number
  z: number
  h: number
  /** Race time it was used at. */
  t: number
}

export interface ChatEvent {
  id: number
  /** Index into CHAT_KINDS. */
  kind: number
  at: number
}

export interface PlayerSnapshot {
  seat: string
  name: string
  look: Look
  ready: boolean
  host: boolean
  connected: boolean
  state: CarSnapshot | null
  finished: boolean
  finishTime: number | null
  chat: ChatEvent | null
  itemEvent: ItemEvent | null
  /** The whole live relay queue, when the server sends it (newer servers). */
  itemEvents?: ItemEvent[]
}

export type RoomStatus = 'lobby' | 'countdown' | 'racing' | 'done'

export interface RoomResult {
  seat: string
  name: string
  place: number
  /** Finish time in seconds, or null for a car that did not finish. */
  time: number | null
  finished: boolean
}

export interface RoomSnapshot {
  code: string
  status: RoomStatus
  /** A public quick-join room (matchmaking seats strangers, starts itself). */
  public?: boolean
  /** Server time (ms) a public room starts itself, while the clock runs. */
  autoStartAt?: number | null
  /** The host's seat, or null in the moment a room has none. */
  host: string | null
  track: string
  mode: 'speed' | 'items'
  /** Whether bots fill the grid up to six cars. */
  bots: boolean
  /** The race seed; null while the room is still in the lobby. */
  seed: number | null
  /** Server time (ms) the lights go out; null while the room is still in the lobby. */
  goAt: number | null
  laps: number
  players: PlayerSnapshot[]
  botStates: CarSnapshot[]
  results: RoomResult[] | null
}

export type RoomAction = 'ready' | 'config' | 'start' | 'chat' | 'leave' | 'again' | 'look'

/** What one sync sends up. `bots` is only present when this machine hosts and simulates them. */
export interface OnlineSyncState {
  state: CarSnapshot | null
  bots?: CarSnapshot[]
  itemEvent: ItemEvent | null
}

/** The eight canned chat lines, as i18n keys; the index is what travels as `chat.kind`. */
export const CHAT_KINDS = [
  'speed.online.chat0',
  'speed.online.chat1',
  'speed.online.chat2',
  'speed.online.chat3',
  'speed.online.chat4',
  'speed.online.chat5',
  'speed.online.chat6',
  'speed.online.chat7',
] as const

/** A room request that failed. `code` is the server's error ('nocode', 'full', 'started', …) or 'network'. */
export class OnlineError extends Error {
  readonly code: string
  readonly status: number

  constructor(code: string, status = 0) {
    super(code)
    this.code = code
    this.status = status
  }

  /** The same code under the server's field name. */
  get error(): string {
    return this.code
  }
}

export interface OnlineCallbacks {
  /** Every fresh room snapshot: create/join/action answers and each successful sync. */
  onRoom?: (room: RoomSnapshot, meta: { failures: number }) => void
  /**
   * A background sync failed. `failures` counts consecutive failures; the poll keeps its cadence
   * through network trouble and only stops for good when the room itself is gone (401/403/404).
   * Foreground calls (create/join/action) throw OnlineError instead of landing here.
   */
  onError?: (code: string, failures: number, terminal?: boolean) => void
}

// Poll cadence by status. Racing at 150 ms (~6.7 Hz) with the server's seat
// write throttle keeps a full room near 60 queries/s against Postgres
// (was ~96 at 8 Hz with a write per sync); remote cars are interpolated
// and extrapolated between snapshots, so the beat is not visible.
const SYNC_MS: Record<RoomStatus, number> = { lobby: 1000, countdown: 200, racing: 150, done: 1500 }
// With the WebSocket relay carrying snapshots, the HTTP poll only keeps presence
// (the server drops a seat silent for 6 s mid-race), room changes and results:
// lobby/done changes arrive by relay nudge, so these beats can be slow.
const SYNC_MS_WS: Record<RoomStatus, number> = { lobby: 3000, countdown: 1000, racing: 2000, done: 3000 }
const WS_SEND_MS = 100

/**
 * Where the snapshot relay lives. Default: the same Cloudflare worker as the Run
 * game — but it only speaks Speed once the updated realtime/ is deployed, so the
 * client probes /speed-health first and stays on polling until it answers.
 * VITE_SPEED_WS_URL overrides ('' or 'off' disables); in dev, localStorage
 * 'mochiro.speedWs' points at a local `wrangler dev`.
 */
const PROD_WS_SERVER = 'https://mochiro-race.nguyencongthuat2.workers.dev'
export function speedWsServer(): string {
  const fromEnv = (import.meta.env.VITE_SPEED_WS_URL as string | undefined)?.trim()
  if (fromEnv !== undefined && fromEnv !== '') return fromEnv === 'off' ? '' : fromEnv.replace(/\/$/, '')
  if (import.meta.env.DEV) {
    try {
      const local = window.localStorage.getItem('mochiro.speedWs')
      if (local) return local === 'off' ? '' : local.replace(/\/$/, '')
    } catch {
      /* storage unavailable */
    }
  }
  return PROD_WS_SERVER
}

let wsProbe: { at: number; ok: boolean } | null = null
async function probeSpeedWs(base: string): Promise<boolean> {
  if (wsProbe && Date.now() - wsProbe.at < 60_000) return wsProbe.ok
  let ok = false
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 3000)
    const res = await fetch(`${base}/speed-health`, { signal: controller.signal })
    clearTimeout(timer)
    const data = (await res.json().catch(() => null)) as { speed?: unknown } | null
    ok = res.ok && data?.speed === true
  } catch {
    ok = false
  }
  wsProbe = { at: Date.now(), ok }
  return ok
}

/**
 * The seat is remembered for this tab session, so a refresh or a crashed tab
 * can reclaim it (the server's join accepts the seat token in any status).
 * sessionStorage, not localStorage: closing the tab ends the claim, and the
 * token never outlives the session it was issued in.
 */
const SEAT_KEY = 'mochiro.speed.seat'
export interface SavedSeat { code: string; seat: string; token: string; at: number }
export function savedSeat(): SavedSeat | null {
  try {
    const raw = sessionStorage.getItem(SEAT_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<SavedSeat> | null
    if (!parsed || typeof parsed.code !== 'string' || typeof parsed.token !== 'string' || !parsed.code || !parsed.token) return null
    if (typeof parsed.at !== 'number' || Date.now() - parsed.at > 2 * 3600_000) return null
    return { code: parsed.code, seat: String(parsed.seat ?? ''), token: parsed.token, at: parsed.at }
  } catch {
    return null
  }
}
function rememberSeat(seat: SavedSeat | null): void {
  try {
    if (seat) sessionStorage.setItem(SEAT_KEY, JSON.stringify(seat))
    else sessionStorage.removeItem(SEAT_KEY)
  } catch {
    /* private mode: rejoin simply will not survive a refresh */
  }
}

/** Forgets the remembered seat — but only the one named: leaving (or losing)
 *  one room must never erase a newer seat in another room. */
export function clearSavedSeat(code?: string | null, token?: string | null): void {
  const saved = savedSeat()
  if (!saved) return
  if (code != null && saved.code !== code) return
  if (token != null && saved.token !== token) return
  rememberSeat(null)
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const numOrNull = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** A room snapshot off the wire, checked field by field. Anything malformed
 *  (a proxy's error page parsed as JSON, a half-deployed server) is null,
 *  never a snapshot the lobby then crashes drawing. */
export function cleanRoom(raw: unknown): RoomSnapshot | null {
  if (!isRecord(raw)) return null
  const status = raw.status
  if (status !== 'lobby' && status !== 'countdown' && status !== 'racing' && status !== 'done') return null
  if (typeof raw.code !== 'string' || !raw.code || !Array.isArray(raw.players)) return null
  const cleanItem = (v: unknown): ItemEvent | null =>
    isRecord(v) && typeof v.id === 'number' && (v.kind === 'bomb' || v.kind === 'slick' || v.kind === 'rocket')
      ? { ...(v as unknown as ItemEvent), id: typeof v.seq === 'number' ? v.seq : v.id }
      : null
  const players: PlayerSnapshot[] = []
  for (const entry of raw.players) {
    if (!isRecord(entry) || (typeof entry.seat !== 'string' && typeof entry.seat !== 'number')) continue
    const look = isRecord(entry.look) ? entry.look : {}
    players.push({
      seat: String(entry.seat),
      name: typeof entry.name === 'string' ? entry.name : '',
      look: { ...look, car: typeof look.car === 'string' ? look.car : 'hayate' } as Look,
      ready: !!entry.ready,
      host: !!entry.host,
      connected: entry.connected !== false,
      state: isRecord(entry.state) ? (entry.state as unknown as CarSnapshot) : null,
      finished: !!entry.finished,
      finishTime: numOrNull(entry.finishTime),
      chat: isRecord(entry.chat) && typeof entry.chat.id === 'number' ? (entry.chat as unknown as ChatEvent) : null,
      itemEvent: cleanItem(entry.itemEvent),
      itemEvents: Array.isArray(entry.itemEvents) ? entry.itemEvents.map(cleanItem).filter((e): e is ItemEvent => !!e) : undefined,
    })
  }
  const results = Array.isArray(raw.results)
    ? raw.results
        .filter((r): r is Record<string, unknown> => isRecord(r) && (typeof r.seat === 'string' || typeof r.seat === 'number') && typeof r.place === 'number')
        .map((r) => ({
          seat: String(r.seat),
          name: typeof r.name === 'string' ? r.name : '',
          place: r.place as number,
          time: numOrNull(r.time),
          finished: !!r.finished,
        }))
    : null
  return {
    code: raw.code,
    status,
    public: raw.public === true,
    autoStartAt: numOrNull(raw.autoStartAt),
    host: typeof raw.host === 'string' || typeof raw.host === 'number' ? String(raw.host) : null,
    track: typeof raw.track === 'string' ? raw.track : 'sakura',
    mode: raw.mode === 'items' ? 'items' : 'speed',
    bots: !!raw.bots,
    seed: numOrNull(raw.seed),
    goAt: numOrNull(raw.goAt),
    laps: typeof raw.laps === 'number' && raw.laps > 0 ? raw.laps : 3,
    players,
    botStates: Array.isArray(raw.botStates) ? (raw.botStates.filter(isRecord) as unknown as CarSnapshot[]) : [],
    results,
  }
}

export class OnlineRoom {
  private readonly callbacks: OnlineCallbacks
  private codeValue: string | null = null
  private seatValue: string | null = null
  private token: string | null = null
  private roomValue: RoomSnapshot | null = null
  /** Server clock minus this machine's, from the median of the last few round trips. */
  private offset = 0
  private offsetSamples: number[] = []
  private failuresValue = 0
  private timer: ReturnType<typeof setTimeout> | null = null
  /** Syncs sent and not yet answered; capped at two so a slow relay pipelines. */
  private inFlight = 0
  /** Sequence number of the last sync sent, and of the newest answer applied. Answers
   *  can land out of order once syncs overlap; one older than the newest applied is
   *  dropped instead of rewinding the room. */
  private syncSeq = 0
  private appliedSeq = 0
  /** When the last sync was sent, so sends keep the poll interval between them. */
  private lastSentAt = 0
  private generation = 0
  private getState: (() => OnlineSyncState | null) | null = null
  /** Item events drained from the game but not yet acknowledged by a successful sync. */
  private pendingItemEvents: ItemEvent[] = []
  /** The pending event riding on a sync right now, and that sync's sequence number.
   *  An event rides on one sync at a time: it is resent only after that sync fails,
   *  and only that sync's success acknowledges it. */
  private itemEventInFlight: { id: number; seq: number } | null = null
  /** When each pending item event was first drained, so a refused one cannot block the queue. */
  private pendingItemAt = new Map<number, number>()
  // -- WebSocket relay (optional accelerator; polling is the fallback) --
  private ws: WebSocket | null = null
  private wsReady = false
  private wsBackoffMs = 2000
  private wsReconnectTimer: ReturnType<typeof setTimeout> | null = null
  private wsSendTimer: ReturnType<typeof setInterval> | null = null
  private wsTick = 0
  /** Freshest relayed state per seat, overlaid on slower HTTP snapshots. */
  private wsStates = new Map<string, CarSnapshot>()
  private wsBots: CarSnapshot[] | null = null
  private lastEmitAt = 0
  private emitTimer: ReturnType<typeof setTimeout> | null = null
  private lastNudgePollAt = 0

  constructor(callbacks: OnlineCallbacks = {}) {
    this.callbacks = callbacks
  }

  get code(): string | null {
    return this.codeValue
  }

  get seat(): string | null {
    return this.seatValue
  }

  /** The last room snapshot seen, or null before create/join. */
  get room(): RoomSnapshot | null {
    return this.roomValue
  }

  /** Consecutive failed syncs; 0 when the last one landed. */
  get failures(): number {
    return this.failuresValue
  }

  /** Which transport is carrying snapshots right now. */
  get transport(): 'websocket' | 'polling' {
    return this.wsReady ? 'websocket' : 'polling'
  }

  get isHost(): boolean {
    return !!this.roomValue?.players.find((p) => String(p.seat) === String(this.seatValue))?.host
  }

  /** The server's clock as best this machine knows it (ms). Exact enough to share a countdown. */
  serverNow(): number {
    return Date.now() + this.offset
  }

  /** Opens a room and takes the host seat. Throws OnlineError on failure. */
  async create(look: Look): Promise<{ code: string; seat: string; room: RoomSnapshot }> {
    return this.enter('create', { client_id: getRunnerClientId(), look })
  }

  /**
   * Quick-join: the server seats us in a public lobby that is waiting, or
   * opens a new public room with our preferred track/mode for the next
   * arrival. Bots fill the grid and the room starts itself once two racers
   * are ready. Throws OnlineError on failure.
   */
  async quickJoin(look: Look, prefer: { track?: string; mode?: 'speed' | 'items' } = {}): Promise<{ code: string; seat: string; room: RoomSnapshot }> {
    return this.enter('quickjoin', { client_id: getRunnerClientId(), look, ...prefer })
  }

  /** Joins a room by its code. Throws OnlineError ('nocode' | 'full' | 'started' | …) on failure. */
  async join(code: string, look: Look): Promise<{ code: string; seat: string; room: RoomSnapshot }> {
    const clean = code.trim().toUpperCase()
    const saved = savedSeat()
    const resume = saved && saved.code === clean ? { token: saved.token } : {}
    return this.enter('join', { client_id: getRunnerClientId(), code: clean, look, ...resume })
  }

  private async enter(path: 'create' | 'join' | 'quickjoin', body: Record<string, unknown>): Promise<{ code: string; seat: string; room: RoomSnapshot }> {
    this.stop()
    const generation = this.generation
    this.pendingItemEvents = []
    this.itemEventInFlight = null
    this.failuresValue = 0
    let data: Record<string, unknown>
    try {
      data = await this.post(path, body, 8000)
    } catch (error) {
      // A join the server refused for good (no such room, seat token dead)
      // retires the remembered seat for that room, so the next visit does
      // not try to reclaim a seat that no longer exists.
      if (path === 'join' && error instanceof OnlineError && (error.status === 401 || error.status === 403 || error.status === 404)) {
        clearSavedSeat(typeof body.code === 'string' ? body.code : null)
      }
      throw error
    }
    // Left (or superseded) while the answer was in flight: do not resurrect
    // a seat the player already walked away from.
    if (generation !== this.generation) throw new OnlineError('cancelled')
    const room = cleanRoom(data.room)
    if (!room || (typeof data.code !== 'string' && typeof data.code !== 'number') || (typeof data.seat !== 'string' && typeof data.seat !== 'number') || typeof data.token !== 'string' || !data.token) {
      throw new OnlineError('server')
    }
    this.codeValue = String(data.code)
    this.seatValue = String(data.seat)
    this.token = data.token
    rememberSeat({ code: this.codeValue, seat: this.seatValue, token: this.token, at: Date.now() })
    this.roomValue = this.overlayWs(room)
    this.callbacks.onRoom?.(this.roomValue, { failures: 0 })
    return { code: this.codeValue, seat: this.seatValue, room: this.roomValue }
  }

  /** One room action (ready/config/start/chat/again/look/…); resolves with the fresh room. */
  async action(action: RoomAction, payload: Record<string, unknown> = {}): Promise<RoomSnapshot> {
    if (!this.codeValue || !this.token) throw new OnlineError('nocode')
    const generation = this.generation
    const code = this.codeValue
    const token = this.token
    let data: Record<string, unknown>
    try {
      data = await this.post('action', { code, token, action, ...payload }, 8000)
    } catch (error) {
      if (generation === this.generation && error instanceof OnlineError && (error.status === 401 || error.status === 403 || error.status === 404)) {
        this.dropSeat(code, token)
        this.callbacks.onError?.(error.code, this.failuresValue + 1, true)
      }
      throw error
    }
    const room = cleanRoom(data.room)
    if (!room) throw new OnlineError('server')
    // The room was left (or replaced) while this was in flight: the answer
    // belongs to a room nobody is in any more, so it changes nothing here.
    if (generation !== this.generation || this.codeValue !== code) return room
    this.roomValue = this.overlayWs(room)
    this.callbacks.onRoom?.(this.roomValue, { failures: this.failuresValue })
    // Ready/start/config/chat changed the room over HTTP; tell relay peers to
    // poll once now instead of at their slow beat.
    this.wsSend({ type: 'nudge' })
    return this.roomValue
  }

  /** The seat is gone for good: stop polling and forget exactly this seat. */
  private dropSeat(code: string | null, token: string | null): void {
    this.stop()
    if (this.codeValue === code) {
      this.codeValue = null
      this.seatValue = null
      this.token = null
      this.roomValue = null
    }
    clearSavedSeat(code, token)
    this.pendingItemEvents = []
    this.itemEventInFlight = null
  }

  /** Forgets the remembered seat if it is this room's (terminal errors). */
  forgetSeat(): void {
    clearSavedSeat(this.codeValue, this.token)
  }


  setReady(ready: boolean): Promise<RoomSnapshot> {
    return this.action('ready', { ready })
  }

  /** Host only: pick the track, mode and bot count while in the lobby. */
  config(config: { track?: string; mode?: 'speed' | 'items'; bots?: boolean }): Promise<RoomSnapshot> {
    return this.action('config', { ...config })
  }

  /** Host only: starts the countdown; the room comes back with `goAt` and `seed`. */
  start(): Promise<RoomSnapshot> {
    return this.action('start')
  }

  /** Sends one of the canned lines (index into CHAT_KINDS). */
  chat(kind: number): Promise<RoomSnapshot> {
    return this.action('chat', { kind })
  }

  setLook(look: Look): Promise<RoomSnapshot> {
    return this.action('look', { look })
  }

  /**
   * Claims the Gold for a finished online race. The server pays on its own
   * verified results (never a claimed place), exactly once per room race,
   * inside the daily online cap. Resolves the raw answer for the lobby to
   * dress; a guest seat simply gets the refusal.
   */
  async claim(): Promise<Record<string, unknown>> {
    if (!this.codeValue || !this.token) throw new OnlineError('nocode')
    return this.post('claim', { code: this.codeValue, token: this.token, client_id: getRunnerClientId() }, 8000)
  }

  /** Back to the lobby for another race. */
  again(): Promise<RoomSnapshot> {
    return this.action('again')
  }

  /** Leaves the room and stops polling, whether or not the server heard about it. */
  async leave(): Promise<void> {
    const code = this.codeValue
    const token = this.token
    // Local state goes first, synchronously: a slow leave answer must not
    // clear a newer room entered meanwhile, and the remembered seat is
    // forgotten only if it is still this room's.
    this.stop()
    this.codeValue = null
    this.seatValue = null
    this.token = null
    this.roomValue = null
    this.pendingItemEvents = []
    this.itemEventInFlight = null
    clearSavedSeat(code, token)
    if (!code || !token) return
    try {
      await this.post('action', { code, token, action: 'leave' }, 3000)
    } catch {
      /* the seat times out on the server; leaving locally is what matters */
    }
  }

  /**
   * Starts polling. `getState` is asked for this car's state at each send (null in the lobby,
   * when there is nothing to send but presence); `onRoom`, when given, replaces the constructor's.
   * Sends keep the poll interval between them and at most two syncs are in flight at once, so a
   * round trip slower than the interval pipelines instead of dropping beats; a beat that finds
   * both slots busy is skipped, and the next answer frees a slot for an immediate send.
   */
  startSync(getState: () => OnlineSyncState | null, onRoom?: OnlineCallbacks['onRoom']): void {
    if (onRoom) this.callbacks.onRoom = onRoom
    this.getState = getState
    this.generation += 1
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.lastSentAt = 0
    this.pump(this.generation)
    this.startWs(this.generation)
  }

  /** Stops polling. Answers already in flight are ignored when they land. */
  stop(): void {
    this.generation += 1
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.getState = null
    this.closeWs()
    this.wsStates.clear()
    this.wsBots = null
  }

  private schedule(generation: number, delay: number): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => this.pump(generation), delay)
  }

  /** Sends a sync now if a slot is free and the interval since the last send has passed;
   *  otherwise arranges the next attempt (the timer, or the next answer freeing a slot). */
  private pump(generation: number): void {
    if (generation !== this.generation || !this.getState || !this.codeValue || !this.token) return
    if (this.inFlight >= 2) return
    // A hidden tab is not watching: poll slowly (presence only) instead of
    // burning relay queries at race cadence. The race clock keeps running
    // on the server either way, and fallback AI covers the car meanwhile.
    const hidden = typeof document !== 'undefined' && document.hidden
    const status = this.roomValue?.status ?? 'lobby'
    let base = this.wsReady ? SYNC_MS_WS[status] : SYNC_MS[status]
    // Alone with bots there is nobody to relay to: presence pace is enough.
    if (status === 'racing' && (this.roomValue?.players.length ?? 0) <= 1) base = Math.max(base, 1000)
    // Failures back the poll off instead of hammering a struggling relay;
    // the next success resets the cadence (failuresValue back to 0).
    if (this.failuresValue > 0) base = Math.min(4000, base * 2 ** Math.min(3, this.failuresValue))
    const interval = hidden ? Math.max(base, status === 'racing' || status === 'countdown' ? 500 : 4000) : base
    const wait = this.lastSentAt ? interval - (Date.now() - this.lastSentAt) : 0
    if (wait > 0) {
      this.schedule(generation, wait)
      return
    }
    this.lastSentAt = Date.now()
    this.inFlight += 1
    const seq = (this.syncSeq += 1)
    void this.syncOnce(generation, seq)
    this.schedule(generation, interval)
  }

  private async syncOnce(generation: number, seq: number): Promise<void> {
    let carriedItemEventId: number | null = null
    try {
      const mine = this.collectMine()
      const body: Record<string, unknown> = { code: this.codeValue, token: this.token }
      if (mine?.state) body.state = mine.state
      if (mine?.bots) body.bots = mine.bots
      // The head event rides only when no other sync is already carrying it, so it can
      // never land on the server twice out of order or be acknowledged by the wrong answer.
      const head = this.pendingItemEvents[0]
      if (head && this.itemEventInFlight?.id !== head.id) {
        body.itemEvent = head
        carriedItemEventId = head.id
        this.itemEventInFlight = { id: head.id, seq }
      }
      const data = await this.post('sync', body, 4000)
      if (generation !== this.generation) return
      // The event rode along and the server answered: it does not need sending again,
      // even when this answer's snapshot is too old to apply.
      if (carriedItemEventId !== null) {
        this.pendingItemEvents = this.pendingItemEvents.filter((e) => e.id !== carriedItemEventId)
      }
      if (seq <= this.appliedSeq) return
      const room = cleanRoom(data.room)
      if (!room) throw new OnlineError('server')
      this.appliedSeq = seq
      this.failuresValue = 0
      this.roomValue = this.overlayWs(room)
      this.lastEmitAt = Date.now()
      this.callbacks.onRoom?.(this.roomValue, { failures: 0 })
    } catch (error) {
      if (generation !== this.generation) return
      // 'busy' is a lost write race on the server, answered by the next sync; not an error,
      // and the event it carried stays pending for that sync.
      if (error instanceof OnlineError && error.status === 409) return
      const terminal =
        error instanceof OnlineError && (error.status === 401 || error.status === 403 || error.status === 404)
      // A failure older than the newest applied answer says nothing about the relay now.
      if (!terminal && seq <= this.appliedSeq) return
      this.failuresValue += 1
      const code = error instanceof OnlineError ? error.code : 'network'
      // The room is gone or the seat is not ours any more: polling on would
      // never recover, and the remembered seat must not be reclaimed later.
      if (terminal && generation === this.generation) this.dropSeat(this.codeValue, this.token)
      this.callbacks.onError?.(code, this.failuresValue, terminal)
    } finally {
      this.inFlight -= 1
      if (this.itemEventInFlight?.seq === seq) this.itemEventInFlight = null
      // A freed slot may let the next sync go now instead of at the next beat. Pump the
      // current generation, not this sync's: polling may have restarted while this sync
      // was in flight and found both slots busy, leaving nothing else to wake it.
      this.pump(this.generation)
    }
  }


  // ---------------------------------------------------------- ws relay --
  /** Asks the game for this car's state, queueing any item event it drains. */
  private collectMine(): OnlineSyncState | null {
    const mine = this.getState?.() ?? null
    if (mine?.itemEvent) {
      this.pendingItemEvents.push(mine.itemEvent)
      this.pendingItemAt.set(mine.itemEvent.id, Date.now())
    }
    // An event both transports refused (too old, over quota) must not block
    // the queue head forever; after 6 s it is dropped, like the server's
    // own 5 s freshness window would refuse it anyway.
    const cutoff = Date.now() - 6000
    this.pendingItemEvents = this.pendingItemEvents.filter((e) => (this.pendingItemAt.get(e.id) ?? 0) > cutoff)
    return mine
  }

  /** Fresher relayed states over a slower HTTP snapshot, seat by seat. */
  private overlayWs(room: RoomSnapshot): RoomSnapshot {
    if (!this.wsStates.size && !this.wsBots) return room
    for (const player of room.players) {
      const relayed = this.wsStates.get(player.seat)
      if (relayed && (!player.state || relayed.t >= player.state.t)) player.state = relayed
    }
    if (this.wsBots?.length) {
      const relayedT = Math.max(...this.wsBots.map((b) => b.t ?? 0))
      const snapshotT = room.botStates.length ? Math.max(...room.botStates.map((b) => b.t ?? 0)) : -1
      if (relayedT >= snapshotT) room.botStates = this.wsBots
    }
    return room
  }

  /** onRoom, coalesced: relay merges can land 50×/s in a full room. */
  private emitRoom(immediate = false): void {
    if (!this.roomValue) return
    const wait = 100 - (Date.now() - this.lastEmitAt)
    if (immediate || wait <= 0) {
      if (this.emitTimer) clearTimeout(this.emitTimer)
      this.emitTimer = null
      this.lastEmitAt = Date.now()
      this.callbacks.onRoom?.(this.roomValue, { failures: this.failuresValue })
      return
    }
    if (!this.emitTimer) {
      this.emitTimer = setTimeout(() => {
        this.emitTimer = null
        this.emitRoom(true)
      }, wait)
    }
  }

  private wsSend(msg: Record<string, unknown>): void {
    if (this.ws && this.wsReady && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(msg))
      } catch {
        /* the close handler falls back to polling */
      }
    }
  }

  private closeWs(): void {
    if (this.wsReconnectTimer) clearTimeout(this.wsReconnectTimer)
    this.wsReconnectTimer = null
    if (this.wsSendTimer) clearInterval(this.wsSendTimer)
    this.wsSendTimer = null
    if (this.emitTimer) clearTimeout(this.emitTimer)
    this.emitTimer = null
    const ws = this.ws
    this.ws = null
    this.wsReady = false
    if (ws) {
      ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null
      try {
        ws.close()
      } catch {
        /* already closed */
      }
    }
  }

  /**
   * Connects the snapshot relay if it is deployed. Any failure — probe says
   * no, socket refused, hello rejected, drop mid-race — leaves polling in
   * charge and retries with backoff while the room is open, so deploying the
   * worker later is picked up without a reload.
   */
  private startWs(generation: number): void {
    const base = speedWsServer()
    if (!base || !this.codeValue || !this.token || typeof WebSocket === 'undefined') return
    const code = this.codeValue
    const token = this.token
    void probeSpeedWs(base).then((ok) => {
      if (generation !== this.generation || this.codeValue !== code || this.ws) return
      if (!ok) return this.scheduleWsReconnect(generation)
      let ws: WebSocket
      try {
        ws = new WebSocket(`${base.replace(/^http/, 'ws')}/speed-ws?code=${encodeURIComponent(code)}`)
      } catch {
        return this.scheduleWsReconnect(generation)
      }
      this.ws = ws
      ws.onopen = () => {
        try {
          ws.send(JSON.stringify({ type: 'hello', token }))
        } catch {
          /* close handler retries */
        }
      }
      ws.onmessage = (event) => {
        if (generation !== this.generation || this.ws !== ws) return
        let msg: Record<string, unknown>
        try {
          const parsed = JSON.parse(String(event.data)) as unknown
          if (!isRecord(parsed)) return
          msg = parsed
        } catch {
          return
        }
        if (msg.type === 'welcome') {
          this.wsReady = true
          this.wsBackoffMs = 2000
          this.wsSend({ type: 'ping', t: Date.now() })
          this.startWsSendLoop(generation)
          // Presence and room changes are fresh over HTTP; take one slow
          // beat from here instead of the racing poll cadence.
          this.lastSentAt = 0
          this.pump(generation)
        } else if (msg.type === 'pong') {
          if (typeof msg.t === 'number' && typeof msg.now === 'number') {
            this.offsetSamples.push(msg.now - (msg.t + Date.now()) / 2)
            if (this.offsetSamples.length > 7) this.offsetSamples.shift()
            const sorted = [...this.offsetSamples].sort((a, b) => a - b)
            this.offset = sorted[Math.floor(sorted.length / 2)]
          }
        } else if (msg.type === 'ack') {
          if (typeof msg.itemId === 'number') {
            this.pendingItemEvents = this.pendingItemEvents.filter((e) => e.id !== msg.itemId)
            this.pendingItemAt.delete(msg.itemId)
          }
        } else if (msg.type === 'peer') {
          this.onWsPeer(msg)
        } else if (msg.type === 'presence' || msg.type === 'nudge') {
          this.nudgePoll(generation)
        }
      }
      const dropped = () => {
        if (this.ws !== ws) return
        this.ws = null
        const wasReady = this.wsReady
        this.wsReady = false
        if (this.wsSendTimer) clearInterval(this.wsSendTimer)
        this.wsSendTimer = null
        if (generation !== this.generation) return
        // Polling resumes at full cadence immediately; the relay retries
        // in the background.
        if (wasReady) {
          this.lastSentAt = 0
          this.pump(generation)
        }
        this.scheduleWsReconnect(generation)
      }
      ws.onclose = dropped
      ws.onerror = dropped
    })
  }

  private scheduleWsReconnect(generation: number): void {
    if (generation !== this.generation || !this.getState || this.wsReconnectTimer) return
    const delay = this.wsBackoffMs
    this.wsBackoffMs = Math.min(30_000, this.wsBackoffMs * 2)
    this.wsReconnectTimer = setTimeout(() => {
      this.wsReconnectTimer = null
      this.startWs(generation)
    }, delay)
  }

  /** 10 Hz snapshot sends while the race runs; a clock ping otherwise. */
  private startWsSendLoop(generation: number): void {
    if (this.wsSendTimer) clearInterval(this.wsSendTimer)
    this.wsTick = 0
    this.wsSendTimer = setInterval(() => {
      if (generation !== this.generation || !this.wsReady) return
      this.wsTick += 1
      if (this.wsTick % 50 === 0) this.wsSend({ type: 'ping', t: Date.now() })
      const status = this.roomValue?.status
      if (status !== 'countdown' && status !== 'racing') return
      if (typeof document !== 'undefined' && document.hidden) return
      const mine = this.collectMine()
      if (!mine?.state && !this.pendingItemEvents.length) return
      const msg: Record<string, unknown> = { type: 'sync' }
      if (mine?.state) msg.state = mine.state
      if (mine?.bots) msg.bots = mine.bots
      // The head event rides every tick until the relay acks it (it dedupes);
      // the slow HTTP sync carries it too, for the backend's own record.
      if (this.pendingItemEvents[0]) msg.itemEvent = this.pendingItemEvents[0]
      this.wsSend(msg)
    }, WS_SEND_MS)
  }

  /** A relayed snapshot from another seat, merged into the room. */
  private onWsPeer(msg: Record<string, unknown>): void {
    const room = this.roomValue
    if (!room || typeof msg.seat !== 'string') return
    const seat = msg.seat
    if (seat === this.seatValue) return
    const player = room.players.find((p) => p.seat === seat)
    if (!player) return // a seat our HTTP snapshot has not met yet; its poll will
    let changed = false
    let immediate = false
    if (isRecord(msg.state) && typeof msg.state.t === 'number') {
      const prev = this.wsStates.get(seat)
      if (!prev || msg.state.t >= prev.t - 0.01) {
        const state = msg.state as unknown as CarSnapshot
        this.wsStates.set(seat, state)
        player.state = state
        player.connected = true
        changed = true
      }
    }
    // Bot states are the host's word, whoever relayed them.
    if (seat === room.host && Array.isArray(msg.bots)) {
      this.wsBots = msg.bots.filter(isRecord) as unknown as CarSnapshot[]
      room.botStates = this.wsBots
      changed = true
    }
    if (isRecord(msg.itemEvent) && (msg.itemEvent.kind === 'bomb' || msg.itemEvent.kind === 'slick' || msg.itemEvent.kind === 'rocket')) {
      const event = msg.itemEvent as unknown as ItemEvent
      const key = String(event.clientId ?? event.id)
      player.itemEvents = player.itemEvents ?? []
      if (!player.itemEvents.some((e) => String(e.clientId ?? e.id) === key)) {
        player.itemEvents = [...player.itemEvents.slice(-7), event]
        changed = true
        immediate = true
      }
    }
    if (changed) this.emitRoom(immediate)
  }

  /** One HTTP poll now (room changed / someone arrived), at most 2×/s. */
  private nudgePoll(generation: number): void {
    const now = Date.now()
    if (now - this.lastNudgePollAt < 500) return
    this.lastNudgePollAt = now
    this.lastSentAt = 0
    this.pump(generation)
  }

  private async post(path: string, body: Record<string, unknown>, timeoutMs = 8000): Promise<Record<string, unknown>> {
    const sentAt = Date.now()
    let response: Response
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null
    try {
      response = await fetch(api(`speedroom/${path}`), {
        method: 'POST',
        headers: writeHeaders(),
        body: JSON.stringify(body),
        signal: controller?.signal,
      })
    } catch {
      // Offline, DNS, or our own timeout abort: all the same to the caller —
      // the relay did not answer in time and the next sync tries again.
      throw new OnlineError('network')
    } finally {
      if (timer) clearTimeout(timer)
    }
    const receivedAt = Date.now()
    let data: Record<string, unknown> = {}
    try {
      const parsed = (await response.json()) as unknown
      if (isRecord(parsed)) data = parsed
    } catch {
      /* a non-JSON answer is a server error below */
    }
    if (typeof data.now === 'number' && Number.isFinite(data.now)) {
      // The server stamped `now` somewhere inside the round trip; the midpoint is the fair guess.
      this.offsetSamples.push(data.now - (sentAt + receivedAt) / 2)
      if (this.offsetSamples.length > 7) this.offsetSamples.shift()
      const sorted = [...this.offsetSamples].sort((a, b) => a - b)
      this.offset = sorted[Math.floor(sorted.length / 2)]
    }
    if (!response.ok) throw new OnlineError(typeof data.error === 'string' ? data.error : 'server', response.status)
    return data
  }
}
