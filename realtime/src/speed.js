// Mochi Speed WebSocket relay core: transport only, no room authority.
//
// The Neon backend (backend/routes/speedroom.js) still owns the room: seats,
// actions, countdown, results, anti-cheat verdicts and Gold. This relay only
// moves the per-car snapshots that used to ride the 150 ms HTTP poll, so a
// racing room stops costing ~60 Postgres queries a second. A seat proves
// itself once, at hello, with the same secret token the backend issued; the
// Worker asks the backend who that token is (POST /api/speedroom/verify) and
// never stores the token.
//
// What is believed here is deliberately a subset of backend/lib/speedRoom.js:
// shape, speed and teleport caps on states, the item gap/quota/dedupe rules.
// Anything this relay lets through still has to pass the backend's full
// acceptState (track projection, clock, finish rules) on the client's slow
// HTTP sync before it can affect results or rewards, and clients only apply
// bot states from the seat their HTTP snapshot says is host.

const MAX_SPEED = 68
const ITEM_GAP_MS = 1000
const ITEMS_PER_RACE = 20
const ITEM_WINDOW_MS = 6 * 60_000
const MAX_BOTS = 5
const MSG_PER_SECOND = 25
const ITEM_KINDS = new Set(['bomb', 'slick', 'rocket'])
const ITEMS = new Set(['bomb', 'slick', 'shield', 'gas', 'rocket'])

const finite = (v) => typeof v === 'number' && Number.isFinite(v)
const isRecord = (v) => typeof v === 'object' && v !== null && !Array.isArray(v)

/** One car snapshot, cleaned the way the backend cleans it, or null. */
export function cleanSpeedState(raw) {
  if (!isRecord(raw)) return null
  const { t, x, z, h, vx, vz, dist, lap, tier } = raw
  if (![t, x, z, h, vx, vz, dist, lap, tier].every(finite)) return null
  if (Math.abs(x) > 2000 || Math.abs(z) > 2000) return null
  if (Math.hypot(vx, vz) > MAX_SPEED + 4) return null
  if (dist < 0 || dist > 20_000 || lap < 0 || lap > 9 || tier < 0 || tier > 3) return null
  const finished = raw.finished === true
  let finishTime = null
  if (finished) {
    if (!finite(raw.finishTime) || raw.finishTime < 50 || raw.finishTime > 400) return null
    finishTime = raw.finishTime
  }
  return {
    t, x, z, h, vx, vz, dist,
    lap: Math.floor(lap),
    drift: raw.drift === true,
    tier,
    boost: raw.boost === true,
    nitroOn: raw.nitroOn === true,
    shield: raw.shield === true,
    item: ITEMS.has(raw.item) ? raw.item : null,
    finished,
    finishTime,
  }
}

/** The host's bot snapshots: ids bot-0…bot-4 only, each cleaned like a car. */
export function cleanSpeedBots(raw) {
  if (!Array.isArray(raw)) return null
  const out = []
  const seen = new Set()
  for (const entry of raw) {
    if (out.length >= MAX_BOTS) break
    const id = isRecord(entry) && typeof entry.id === 'string' ? entry.id : null
    const slot = id && /^bot-(\d+)$/.test(id) ? Number(id.slice(4)) : -1
    if (slot < 0 || slot >= MAX_BOTS || seen.has(id)) continue
    const state = cleanSpeedState(entry)
    if (!state) continue
    seen.add(id)
    out.push({ id, ...state })
  }
  return out.length ? out : null
}

export function cleanSpeedItemEvent(raw) {
  if (!isRecord(raw) || !ITEM_KINDS.has(raw.kind)) return null
  const id = raw.id
  const idOk =
    (typeof id === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(id)) ||
    (Number.isInteger(id) && id >= 0 && id <= 9999)
  if (!idOk || ![raw.x, raw.z, raw.h, raw.t].every(finite)) return null
  if (Math.abs(raw.x) > 2000 || Math.abs(raw.z) > 2000) return null
  return { id, kind: raw.kind, x: raw.x, z: raw.z, h: raw.h, t: raw.t }
}

/**
 * One Speed room's relay. `io`: { now, send(ws,msg), close(ws,code,reason),
 * verify(token) → Promise<{seat}|null> }. Sockets are opaque handles.
 */
export class SpeedRoomCore {
  constructor(code, io) {
    this.code = code
    this.io = io
    this.peers = new Map() // ws -> peer
    this.bySeat = new Map() // seat -> ws
  }

  get idle() {
    return this.peers.size === 0
  }

  connect(ws) {
    this.peers.set(ws, {
      seat: null,
      helloAt: this.io.now(),
      msgTimes: [],
      state: null,
      stateAt: 0,
      lastItemAt: 0,
      itemTimes: [],
      seenItemIds: [],
      lastNudgeAt: 0,
    })
  }

  closed(ws) {
    const peer = this.peers.get(ws)
    if (!peer) return
    this.peers.delete(ws)
    if (peer.seat && this.bySeat.get(peer.seat) === ws) {
      this.bySeat.delete(peer.seat)
      this.broadcast({ type: 'presence', seat: peer.seat, connected: false }, null)
    }
  }

  broadcast(msg, except) {
    for (const ws of this.peers.keys()) {
      if (ws !== except && this.peers.get(ws).seat) this.io.send(ws, msg)
    }
  }

  async message(ws, text) {
    const peer = this.peers.get(ws)
    if (!peer || typeof text !== 'string' || text.length > 16_384) return
    const now = this.io.now()
    peer.msgTimes = peer.msgTimes.filter((t) => now - t < 1000)
    if (peer.msgTimes.length >= MSG_PER_SECOND) return
    peer.msgTimes.push(now)
    let msg
    try {
      msg = JSON.parse(text)
    } catch {
      return
    }
    if (!isRecord(msg)) return

    if (!peer.seat) {
      if (msg.type !== 'hello' || typeof msg.token !== 'string') {
        this.io.close(ws, 4001, 'hello')
        return
      }
      const who = await this.io.verify(msg.token).catch(() => null)
      // The socket may have gone (or been replaced) while the backend answered.
      if (this.peers.get(ws) !== peer) return
      if (!who || typeof who.seat !== 'string' || !who.seat) {
        this.io.close(ws, 4001, 'bad_token')
        return
      }
      const previous = this.bySeat.get(who.seat)
      if (previous && previous !== ws) {
        // A refreshed tab reclaims its seat; the old socket is done.
        this.peers.delete(previous)
        this.io.close(previous, 4002, 'replaced')
      }
      peer.seat = who.seat
      this.bySeat.set(who.seat, ws)
      this.io.send(ws, { type: 'welcome', seat: who.seat, now: this.io.now() })
      this.broadcast({ type: 'presence', seat: who.seat, connected: true }, ws)
      return
    }

    if (msg.type === 'ping') {
      this.io.send(ws, { type: 'pong', t: finite(msg.t) ? msg.t : null, now })
      return
    }
    if (msg.type === 'nudge') {
      // "The room changed over HTTP (ready/start/chat…) — poll once now."
      // Rate-limited: the worst a nudge can do is cost each peer one poll.
      if (now - peer.lastNudgeAt < 500) return
      peer.lastNudgeAt = now
      this.broadcast({ type: 'nudge', seat: peer.seat }, ws)
      return
    }
    if (msg.type !== 'sync') return

    const out = { type: 'peer', seat: peer.seat, now }
    const state = cleanSpeedState(msg.state)
    if (state && this.acceptState(peer, state, now)) {
      peer.state = state
      peer.stateAt = now
      out.state = state
    }
    const bots = cleanSpeedBots(msg.bots)
    if (bots) out.bots = bots
    const event = cleanSpeedItemEvent(msg.itemEvent)
    if (event) {
      const verdict = this.acceptItem(peer, event, now)
      // Ack accepted and duplicate alike: either way the sender can stop
      // resending; the backend's own dedupe covers the HTTP copy.
      if (verdict !== 'refused') this.io.send(ws, { type: 'ack', itemId: event.id })
      if (verdict === 'accepted') out.itemEvent = { ...event, clientId: event.id }
    }
    if (out.state || out.bots || out.itemEvent) this.broadcast(out, ws)
  }

  /** Teleport / progress caps against the previous relayed snapshot. */
  acceptState(peer, next, now) {
    const prev = peer.state
    if (!prev) return true
    // A new race resets the clock and the grid: forget the old race's caps.
    if (next.t < prev.t - 5) {
      peer.itemTimes = []
      peer.seenItemIds = []
      peer.lastItemAt = 0
      return true
    }
    if (next.t < prev.t - 0.01) return false
    const dt = Math.max(0, (now - peer.stateAt) / 1000)
    if (Math.hypot(next.x - prev.x, next.z - prev.z) > MAX_SPEED * dt + 6) return false
    if (next.dist - prev.dist > MAX_SPEED * dt + 8) return false
    if (next.dist < prev.dist - 30) return false
    if (prev.finished && (!next.finished || Math.abs(next.finishTime - prev.finishTime) > 0.5)) return false
    return true
  }

  acceptItem(peer, event, now) {
    if (peer.seenItemIds.some((id) => String(id) === String(event.id))) return 'duplicate'
    if (!peer.state) return 'refused'
    if (Math.hypot(event.x - peer.state.x, event.z - peer.state.z) > 35) return 'refused'
    if (Math.abs(event.t - peer.state.t) > 5) return 'refused'
    if (now - peer.lastItemAt < ITEM_GAP_MS) return 'refused'
    peer.itemTimes = peer.itemTimes.filter((t) => now - t < ITEM_WINDOW_MS)
    if (peer.itemTimes.length >= ITEMS_PER_RACE) return 'refused'
    peer.seenItemIds = [...peer.seenItemIds, event.id].slice(-64)
    peer.lastItemAt = now
    peer.itemTimes.push(now)
    return 'accepted'
  }
}
