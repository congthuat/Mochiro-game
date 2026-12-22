// Online rooms for Mochi Speed: a polling relay over the normal API (Vercel + Neon), because the
// Cloudflare worker belongs to the runner game. The room is the server's snapshot of everyone;
// this client creates/joins it, polls it (800 ms in the lobby, 125 ms while racing, 1 s when
// done), sends this car's state with each poll, and keeps an estimate of the server's clock so
// the countdown can be anchored to the room's `goAt` on every machine at once.
import { api } from '../../../lib/api'
import { getRunnerClientId, writeHeaders } from '../../../lib/runnerApi'
import type { Garage } from '../engine/cars'
import type { RacerSnapshot } from '../engine/race'

/** How a player's car looks: exactly the garage choice. */
export type Look = Garage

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
  private syncing = false
  private generation = 0
  private getState: (() => OnlineSyncState | null) | null = null
  /** Item events drained from the game but not yet acknowledged by a successful sync. */
  private pendingItemEvents: ItemEvent[] = []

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
    return this.enter('join', { client_id: getRunnerClientId(), code: code.trim().toUpperCase(), look })
  }

  private async enter(path: 'create' | 'join', body: Record<string, unknown>): Promise<{ code: string; seat: string; room: RoomSnapshot }> {
    this.stop()
    this.pendingItemEvents = []
    this.failuresValue = 0
    const data = await this.post(path, body)
    this.codeValue = String(data.code)
    this.seatValue = String(data.seat)
    this.token = String(data.token)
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
    this.pendingItemEvents = []
  }

  /**
   * Starts polling. `getState` is asked for this car's state at each poll (null in the lobby,
   * when there is nothing to send but presence); `onRoom`, when given, replaces the constructor's.
   * Polls never overlap: a slow answer drops the beats it overran instead of queueing them.
   */
  startSync(getState: () => OnlineSyncState | null, onRoom?: OnlineCallbacks['onRoom']): void {
    if (onRoom) this.callbacks.onRoom = onRoom
    this.getState = getState
    this.generation += 1
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    void this.tick(this.generation)
  }

  /** Stops polling. An answer already in flight is ignored. */
  stop(): void {
    this.generation += 1
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.getState = null
  }

  private async tick(generation: number): Promise<void> {
    if (generation !== this.generation || !this.getState || !this.codeValue || !this.token) return
    const startedAt = Date.now()
    if (!this.syncing) {
      this.syncing = true
      try {
        const mine = this.getState()
        if (mine?.itemEvent) this.pendingItemEvents.push(mine.itemEvent)
        const body: Record<string, unknown> = { code: this.codeValue, token: this.token }
        if (mine?.state) body.state = mine.state
        if (mine?.bots) body.bots = mine.bots
        if (this.pendingItemEvents.length) body.itemEvent = this.pendingItemEvents[0]
        const data = await this.post('sync', body)
        if (generation !== this.generation) return
        // The event rode along and the server answered: it does not need sending again.
        if (body.itemEvent) this.pendingItemEvents.shift()
        this.failuresValue = 0
        const room = data.room as RoomSnapshot
        this.roomValue = room
        this.callbacks.onRoom?.(room, { failures: 0 })
      } catch (error) {
        if (generation !== this.generation) return
        // 'busy' is a lost write race on the server, answered by the next poll; not an error.
        if (error instanceof OnlineError && error.status === 409) {
          this.syncing = false
          const interval = SYNC_MS[this.roomValue?.status ?? 'lobby']
          const elapsed = Date.now() - startedAt
          this.timer = setTimeout(() => void this.tick(generation), elapsed >= interval ? interval : interval - elapsed)
          return
        }
        this.failuresValue += 1
        const code = error instanceof OnlineError ? error.code : 'network'
        this.callbacks.onError?.(code, this.failuresValue)
        // The room is gone or the seat is not ours any more: polling on would never recover.
        if (error instanceof OnlineError && (error.status === 401 || error.status === 403 || error.status === 404)) {
          this.syncing = false
          return
        }
      } finally {
        this.syncing = false
      }
    }
    if (generation !== this.generation || !this.getState) return
    // Keep the cadence on a grid: beats overrun by a slow answer are dropped, not made up.
    const interval = SYNC_MS[this.roomValue?.status ?? 'lobby']
    const elapsed = Date.now() - startedAt
    const delay = elapsed >= interval ? interval : interval - elapsed
    this.timer = setTimeout(() => void this.tick(generation), delay)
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
