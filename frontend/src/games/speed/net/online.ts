// Online rooms for Mochi Speed: a polling relay over the normal API (Vercel + Neon), because the
// Cloudflare worker belongs to the runner game. The room is the server's snapshot of everyone;
// this client creates/joins it, polls it (800 ms in the lobby, 125 ms while racing, 1 s when
// done), sends this car's state with each poll, and keeps an estimate of the server's clock so
// the countdown can be anchored to the room's `goAt` on every machine at once. A round trip can
// take several poll intervals, so up to two syncs may be in flight at once (pipelined) rather
// than letting one slow answer throttle the update rate to its own latency.
import { api } from '../../../lib/api'
import { getRunnerClientId, writeHeaders } from '../../../lib/runnerApi'
import type { Garage } from '../engine/cars'
import type { RacerSnapshot } from '../engine/race'
import type { DriverLook } from '../engine/driver-look'

/** How a player's car looks: the garage choice, plus who is sitting in it.
 * `driver` is optional on the wire — an older client sends none and gets the
 * default hero; the server validates every id against the real catalogues. */
export type Look = Garage & { driver?: DriverLook }

/** One car's state on the wire; bot states also carry the bot's id. */
export type CarSnapshot = RacerSnapshot & { id?: string | number }

/** A bomb, slick or rocket another player just used, to be spawned in this machine's simulation. */
export interface ItemEvent {
  /** Per sender, counting up; apply each id once. */
  id: number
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
  onError?: (code: string, failures: number) => void
}

const SYNC_MS: Record<RoomStatus, number> = { lobby: 800, countdown: 125, racing: 125, done: 1000 }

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
    const parsed = JSON.parse(raw) as SavedSeat
    if (!parsed.code || !parsed.token || Date.now() - (parsed.at || 0) > 2 * 3600_000) return null
    return parsed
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

  /** Joins a room by its code. Throws OnlineError ('nocode' | 'full' | 'started' | …) on failure. */
  async join(code: string, look: Look): Promise<{ code: string; seat: string; room: RoomSnapshot }> {
    const clean = code.trim().toUpperCase()
    const saved = savedSeat()
    const resume = saved && saved.code === clean ? { token: saved.token } : {}
    return this.enter('join', { client_id: getRunnerClientId(), code: clean, look, ...resume })
  }

  private async enter(path: 'create' | 'join', body: Record<string, unknown>): Promise<{ code: string; seat: string; room: RoomSnapshot }> {
    this.stop()
    this.pendingItemEvents = []
    this.itemEventInFlight = null
    this.failuresValue = 0
    const data = await this.post(path, body)
    this.codeValue = String(data.code)
    this.seatValue = String(data.seat)
    this.token = String(data.token)
    rememberSeat({ code: this.codeValue, seat: this.seatValue, token: this.token, at: Date.now() })
    const room = data.room as RoomSnapshot
    this.roomValue = room
    this.callbacks.onRoom?.(room, { failures: 0 })
    return { code: this.codeValue, seat: this.seatValue, room }
  }

  /** One room action (ready/config/start/chat/again/look/…); resolves with the fresh room. */
  async action(action: RoomAction, payload: Record<string, unknown> = {}): Promise<RoomSnapshot> {
    if (!this.codeValue || !this.token) throw new OnlineError('nocode')
    const data = await this.post('action', { code: this.codeValue, token: this.token, action, ...payload })
    const room = data.room as RoomSnapshot
    this.roomValue = room
    this.callbacks.onRoom?.(room, { failures: this.failuresValue })
    return room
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

  /** Back to the lobby for another race. */
  again(): Promise<RoomSnapshot> {
    return this.action('again')
  }

  /** Leaves the room and stops polling, whether or not the server heard about it. */
  async leave(): Promise<void> {
    const wasIn = !!this.codeValue && !!this.token
    this.stop()
    if (!wasIn) return
    try {
      await this.post('action', { code: this.codeValue, token: this.token, action: 'leave' })
    } catch {
      /* the seat times out on the server; leaving locally is what matters */
    }
    this.codeValue = null
    this.seatValue = null
    this.token = null
    rememberSeat(null)
    this.pendingItemEvents = []
    this.itemEventInFlight = null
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
  }

  /** Stops polling. Answers already in flight are ignored when they land. */
  stop(): void {
    this.generation += 1
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.getState = null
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
    const interval = SYNC_MS[this.roomValue?.status ?? 'lobby']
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
      const mine = this.getState?.() ?? null
      if (mine?.itemEvent) this.pendingItemEvents.push(mine.itemEvent)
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
      const data = await this.post('sync', body)
      if (generation !== this.generation) return
      // The event rode along and the server answered: it does not need sending again,
      // even when this answer's snapshot is too old to apply.
      if (carriedItemEventId !== null) {
        this.pendingItemEvents = this.pendingItemEvents.filter((e) => e.id !== carriedItemEventId)
      }
      if (seq <= this.appliedSeq) return
      this.appliedSeq = seq
      this.failuresValue = 0
      const room = data.room as RoomSnapshot
      this.roomValue = room
      this.callbacks.onRoom?.(room, { failures: 0 })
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
      this.callbacks.onError?.(code, this.failuresValue)
      // The room is gone or the seat is not ours any more: polling on would never recover.
      if (terminal && generation === this.generation) this.stop()
    } finally {
      this.inFlight -= 1
      if (this.itemEventInFlight?.seq === seq) this.itemEventInFlight = null
      // A freed slot may let the next sync go now instead of at the next beat. Pump the
      // current generation, not this sync's: polling may have restarted while this sync
      // was in flight and found both slots busy, leaving nothing else to wake it.
      this.pump(this.generation)
    }
  }

  private async post(path: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
    const sentAt = Date.now()
    let response: Response
    try {
      response = await fetch(api(`speedroom/${path}`), {
        method: 'POST',
        headers: writeHeaders(),
        body: JSON.stringify(body),
      })
    } catch {
      throw new OnlineError('network')
    }
    const receivedAt = Date.now()
    let data: Record<string, unknown> = {}
    try {
      data = (await response.json()) as Record<string, unknown>
    } catch {
      /* a non-JSON answer is a server error below */
    }
    if (typeof data.now === 'number') {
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
