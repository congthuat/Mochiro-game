// Mochi Speed online rooms: the pure rules, with no database in sight.
//
// The route (routes/speedroom.js) is a polling relay: clients sync a snapshot of their
// car a few times a second and read everyone else's back. Everything that decides what
// is believed — a look, a car snapshot, a host change, the end of a race — lives here so
// it can be tested without Postgres. The functions below mutate the room/player objects
// they are handed (the route loads fresh copies from the database on every request) and
// report what changed, so the route knows what to write back.
const crypto = require('node:crypto')
const { COSTUMES } = require('./costumes')
const { ACCESSORIES } = require('./accessories')
const { LOOKS } = require('./catalog')
const { PAINTS } = require('./paints')
const { VEHICLES } = require('./vehicles')
const { TRACK_INFO, projectOnTrack } = require('./speedTracks')

const MAX_PLAYERS = 6
const LAPS = 3
const COUNTDOWN_MS = 4200
/** In the lobby, a player who has not been seen for this long is dropped from the room. */
const LOBBY_STALE_MS = 20_000
/** Mid-race, this long without a sync reads as disconnected, and a silent host is replaced. */
const DISCONNECT_MS = 6_000
/** The race is called this long after the first finisher, however many are still out. */
const FINISH_GRACE_MS = 20_000
/** And no race runs longer than this past the green light. */
const RACE_MAX_MS = 6 * 60_000
const CHAT_GAP_MS = 1500
const CHAT_KINDS = 8
/** A chat bubble / item event stops being relayed after this long, so a late joiner is not
 *  greeted by old bubbles or hit by a bomb thrown before they arrived. */
const CHAT_RELAY_MS = 12_000
const ITEM_RELAY_MS = 15_000
/** Item events: one held item at a time and a pickup row every ~260 m bounds honest use
 *  well under this; the gap and the per-race quota are the anti-spam line. */
const ITEM_GAP_MS = 1000
const ITEMS_PER_RACE = 20
const ITEM_QUEUE_MAX = 4
/** Each queued event gets its own relay window in the snapshot, so a poller sees every
 *  event once instead of only whichever landed last. */
const ITEM_RELAY_STEP_MS = 1500
/** Fastest believable ground speed (top speed ~46 m/s, boost and nitro on top). */
const MAX_SPEED = 68
/** A public quick-join room starts itself this long after two or more racers
 *  are all ready — long enough for one or two more to be matched in, short
 *  enough that nobody waits on a host who went to make tea. */
const AUTO_START_MS = 8_000

const TRACKS = new Set(Object.keys(TRACK_INFO))
const MODES = new Set(['speed', 'items'])
const ITEMS = new Set(['bomb', 'slick', 'shield', 'gas', 'rocket'])
const ITEM_EVENT_KINDS = new Set(['bomb', 'slick', 'rocket'])

// The thirty-eight garage vehicles (frontend/src/games/speed/engine/cars.ts). A look naming any
// other car is quietly replaced with the default rather than refused: cosmetics must
// never keep a player out of a room. The bought vehicles are in lib/vehicles.js;
// the first twenty-one are the free garage.
const FREE_CARS = [
  'hayate', 'raijin', 'kaminari', 'kiriko', 'mizuchi', 'tsubame', 'kurokage', 'oni',
  'shirogane', 'taifu', 'honoo', 'akatsuki', 'aomi', 'gekko', 'haruka', 'ginga',
  'raiden', 'ronin', 'kaen', 'yamabiko', 'tanuki',
]
const SPECIAL_CARS = Object.values(VEHICLES).map((v) => v.body)
const CARS = new Set([...FREE_CARS, ...SPECIAL_CARS])
const FINISH_STYLES = new Set(['gloss', 'matte', 'metallic', 'chrome'])
const STRIPE_KINDS = new Set(['none', 'twin', 'centre', 'offset', 'side', 'arc', 'usdc'])
const GLASS_TINTS = new Set(['clear', 'smoke', 'midnight', 'rose', 'mint', 'amber'])

const DEFAULT_LOOK = {
  car: 'hayate',
  paint: '#ff5c9a',
  stripe: '#ffffff',
  livery: { stripes: 'none', colour: '#ffffff', number: 0 },
  finishStyle: 'gloss',
  glass: 'clear',
  underglow: 'none',
  driver: { hero: 'kai', costume: null, head: null, back: null, face: null, pet: null },
}

const HEX_RE = /^#[0-9a-fA-F]{6}$/

// Who sits in the car: a hero in their wardrobe, pet in the passenger seat. Every id
// is checked against the real catalogues, slot by slot; anything else becomes null
// (or the default hero), so a look can never name a costume that does not exist.
// An older client sends no driver at all and simply gets the default hero.
const HEROES = new Set(['kai', 'mika', 'bjorn', 'nyx', 'rin', 'tim', 'ezgi', 'jeremy'])
function cleanDriver(raw) {
  const d = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const piece = (id, slot) => (typeof id === 'string' && ACCESSORIES[id]?.slot === slot ? id : null)
  return {
    hero: HEROES.has(d.hero) ? d.hero : 'kai',
    costume: typeof d.costume === 'string' && COSTUMES[d.costume] ? d.costume : null,
    head: piece(d.head, 'head'),
    back: piece(d.back, 'back'),
    face: piece(d.face, 'face'),
    pet: typeof d.pet === 'string' && LOOKS[d.pet]?.slot === 'pet' ? d.pet : null,
  }
}
// A bought finish id (pt_gold_leaf and friends) rather than a plain colour. The garage's
// premium ids carry an underscore, so it is allowed here alongside letters, digits, '-'.
const PREMIUM_RE = /^[a-z0-9_-]{1,24}$/

/** A paint/stripe/underglow value: a hex colour or a premium finish id, else the fallback. */
function cleanColour(value, fallback, allowNone) {
  if (typeof value !== 'string') return fallback
  if (HEX_RE.test(value)) return value.toLowerCase()
  if (value === 'none') return allowNone ? 'none' : fallback
  if (PREMIUM_RE.test(value)) return value
  return fallback
}

/** Whatever the client sent as its car's look, made safe field by field. Never throws. */
function cleanLook(raw) {
  const look = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const livery = look.livery && typeof look.livery === 'object' && !Array.isArray(look.livery) ? look.livery : {}
  const number = Math.round(Number(livery.number))
  return {
    car: CARS.has(look.car) ? look.car : DEFAULT_LOOK.car,
    paint: cleanColour(look.paint, DEFAULT_LOOK.paint, false),
    stripe: cleanColour(look.stripe, DEFAULT_LOOK.stripe, false),
    livery: {
      stripes: STRIPE_KINDS.has(livery.stripes) ? livery.stripes : 'none',
      colour: typeof livery.colour === 'string' && HEX_RE.test(livery.colour)
        ? livery.colour.toLowerCase()
        : DEFAULT_LOOK.livery.colour,
      number: Number.isFinite(number) && number >= 0 && number <= 99 ? number : 0,
    },
    finishStyle: FINISH_STYLES.has(look.finishStyle) ? look.finishStyle : DEFAULT_LOOK.finishStyle,
    glass: GLASS_TINTS.has(look.glass) ? look.glass : DEFAULT_LOOK.glass,
    underglow: cleanColour(look.underglow, DEFAULT_LOOK.underglow, true),
    driver: cleanDriver(look.driver),
  }
}

/**
 * A cleaned look with everything the player has not bought taken off: a bought vehicle,
 * a premium paint, a costume, an accessory or a pet they do not own falls back to the
 * free default for that slot. `owned` is the set of inventory item ids (empty for a
 * guest, who therefore races the free garage). Hex colours, finish styles, glass,
 * underglow colours and liveries are free to pick and pass through.
 */
function ownedLook(raw, owned) {
  const look = cleanLook(raw)
  // Lạc Hồng was replaced by the VF9: its owners keep the car under the new name.
  const has = (id) => Boolean(owned && (owned.has(id) || (id === 'car_vf9' && (owned.has('car_lachong') || owned.has('car_vinbus')))))
  if (SPECIAL_CARS.includes(look.car) && !has(`car_${look.car}`)) look.car = DEFAULT_LOOK.car
  const paint = (value, fallback) =>
    HEX_RE.test(value) || value === 'none' || (PAINTS[value] && has(value)) ? value : fallback
  look.paint = paint(look.paint, DEFAULT_LOOK.paint)
  look.stripe = paint(look.stripe, DEFAULT_LOOK.stripe)
  look.underglow = paint(look.underglow, DEFAULT_LOOK.underglow)
  const d = look.driver
  if (d.costume && !has(d.costume)) d.costume = null
  for (const slot of ['head', 'back', 'face']) if (d[slot] && !has(d[slot])) d[slot] = null
  if (d.pet && !has(d.pet)) d.pet = null
  return look
}

const finite = (v) => typeof v === 'number' && Number.isFinite(v)

/**
 * One car snapshot as relayed between clients, or null when it cannot be believed at all
 * (missing fields, absurd positions or speeds, a finish time no real race produces).
 * Plausibility against the clock and the previous snapshot is acceptState's job.
 */
function cleanState(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const { t, x, z, h, vx, vz, dist, lap, tier } = raw
  if (![t, x, z, h, vx, vz, dist, lap, tier].every(finite)) return null
  if (Math.abs(x) > 2000 || Math.abs(z) > 2000) return null
  if (Math.hypot(vx, vz) > MAX_SPEED + 4) return null
  if (dist < 0 || dist > 20_000) return null
  if (lap < 0 || lap > 9) return null
  if (tier < 0 || tier > 3) return null
  const finished = raw.finished === true
  let finishTime = null
  if (finished) {
    if (!finite(raw.finishTime) || raw.finishTime < 50 || raw.finishTime > 400) return null
    finishTime = raw.finishTime
  }
  return {
    t,
    x,
    z,
    h,
    vx,
    vz,
    dist,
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

/**
 * Whether a cleaned snapshot may replace the previous one. The server knows the track,
 * so a snapshot has to agree with it: the position must sit on the road at the arc
 * distance `dist` claims, the clock caps how much ground can have been covered, the
 * previous snapshot caps how far the car can have moved or progressed since, progress
 * never runs backwards beyond a respawn's slack, and a finish needs the full race
 * distance, the laps, and a time the track allows. During the countdown the car is on
 * the grid: no distance, no lap, no speed, no finish can be claimed yet.
 * `ctx` is { now, goAt, status, track }.
 */
function acceptState(prev, prevAt, next, { now, goAt, status, track }) {
  if (!next) return false
  if (status !== 'countdown' && status !== 'racing') return false
  const info = TRACK_INFO[track]
  const elapsed = goAt != null ? (now - goAt) / 1000 : 0
  // The snapshot's own race clock must be near the server's: a pipelined sync can lag a
  // moment, but a state from seconds ago (or from the future) is not this race's present.
  if (next.t < elapsed - 4 || next.t > elapsed + 1.5) return false
  if (status === 'countdown' || elapsed < 0) {
    if (next.finished || next.dist > 5 || next.lap > 0) return false
    if (Math.hypot(next.vx, next.vz) > 3) return false
  }
  // Ground covered is capped by the clock since the green light (grid offset included).
  if (next.dist > MAX_SPEED * Math.max(0, elapsed) + 30) return false
  if (next.finished) {
    if (!info) return false
    // A finish is the whole race: distance, laps and a believable time, all three.
    if (next.dist < info.length * LAPS - 30) return false
    if (next.lap < LAPS) return false
    if (next.finishTime < info.minFinishS) return false
    if (goAt != null && now < goAt + (next.finishTime - 2) * 1000) return false
    if (Math.abs(next.finishTime - next.t) > 5 && !(prev && prev.finished)) return false
  }
  // Position and claimed distance must describe the same place on this track.
  if (info) {
    const at = projectOnTrack(track, next.x, next.z)
    if (!at || at.off > 25) return false
    const claimed = ((next.dist % info.length) + info.length) % info.length
    let arcGap = Math.abs(at.arc - claimed)
    arcGap = Math.min(arcGap, info.length - arcGap)
    // 40 m covers the back of a semi-truck grid (dist still clamped to 0 there).
    if (arcGap > 40) return false
  }
  if (prev && prevAt) {
    const dt = Math.max(0, (now - prevAt) / 1000)
    // No teleport allowance beyond a respawn's few metres to the middle of the road.
    if (Math.hypot(next.x - prev.x, next.z - prev.z) > MAX_SPEED * dt + 6) return false
    if (next.dist - prev.dist > MAX_SPEED * dt + 8) return false
    // Progress is monotone up to a respawn / a reversed crossing of the line.
    if (next.dist < prev.dist - 30) return false
    if (next.lap < prev.lap - 1) return false
    if (next.t < prev.t - 0.01) return false
    // A finished car stays finished, with the time it finished in.
    if (prev.finished && (!next.finished || Math.abs(next.finishTime - prev.finishTime) > 0.5)) return false
  } else if (elapsed < 2) {
    // The first state of a race is a grid slot, not halfway round the lap.
    if (next.dist > 30 || next.lap > 1) return false
  }
  return true
}

/** A bot or item-event id: a short string, or a small integer. Anything else is dropped. */
function cleanId(value) {
  if (typeof value === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(value)) return value
  if (Number.isInteger(value) && value >= 0 && value <= 9999) return value
  return null
}

/**
 * The host's bot snapshots, cleaned one by one. Bots are the grid fillers the room
 * agreed on: ids `bot-0` … `bot-(expected-1)` and no more, so a host cannot invent
 * extra cars or rename one. A bot whose new snapshot is refused keeps its previous
 * one (it freezes briefly rather than vanishing); a bot with no believable snapshot
 * at all is left out.
 */
function cleanBotStates(raw, prevBots, prevAt, ctx) {
  if (!Array.isArray(raw)) return null
  const expected = Math.max(0, Math.min(MAX_PLAYERS, Math.floor(ctx.expectedBots ?? 0)))
  const prevById = new Map((Array.isArray(prevBots) ? prevBots : []).map((b) => [String(b.id), b]))
  const out = []
  const seen = new Set()
  for (const entry of raw) {
    if (out.length >= expected) break
    const id = entry && typeof entry === 'object' ? cleanId(entry.id) : null
    const slot = typeof id === 'string' && /^bot-(\d+)$/.test(id) ? Number(id.slice(4)) : -1
    if (slot < 0 || slot >= expected || seen.has(id)) continue
    seen.add(id)
    const prev = prevById.get(id) || null
    const state = cleanState(entry)
    if (acceptState(prev, prevAt, state, ctx)) out.push({ id, ...state })
    else if (prev) out.push(prev)
  }
  return out
}

/** An item just used (a bomb dropped, a rocket fired), for the other clients to apply once. */
function cleanItemEvent(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const id = cleanId(raw.id)
  if (id === null || !ITEM_EVENT_KINDS.has(raw.kind)) return null
  if (![raw.x, raw.z, raw.h, raw.t].every(finite)) return null
  if (Math.abs(raw.x) > 2000 || Math.abs(raw.z) > 2000) return null
  return { id, kind: raw.kind, x: raw.x, z: raw.z, h: raw.h, t: raw.t }
}

/**
 * Whether a cleaned item event may join the sender's relay queue, and if so queues it
 * with a server-issued sequence number (the `id` other clients dedupe on; the sender's
 * own id is kept only to recognise a resend). Refused: the wrong mode or moment, a
 * resend of an event already queued, a position nowhere near the sender's car, a race
 * time that is not now, or a sender over the gap/quota/queue limits. The queue is
 * append-only within a race — a new event never overwrites one still being relayed.
 */
function acceptItemEvent(player, event, { now, goAt, status, mode }) {
  if (!event || mode !== 'items' || status !== 'racing' || goAt == null) return false
  const elapsed = (now - goAt) / 1000
  if (event.t < elapsed - 5 || event.t > elapsed + 1.5) return false
  if (!player.state) return false
  if (Math.hypot(event.x - player.state.x, event.z - player.state.z) > 35) return false
  player.itemQueue = Array.isArray(player.itemQueue) ? player.itemQueue : []
  player.seenItemIds = Array.isArray(player.seenItemIds) ? player.seenItemIds : []
  if (player.seenItemIds.some((id) => String(id) === String(event.id))) return false
  if (now - (player.lastItemAt || 0) < ITEM_GAP_MS) return false
  if ((player.itemCount || 0) >= ITEMS_PER_RACE) return false
  const live = player.itemQueue.filter((e) => now - (e.at || 0) < ITEM_RELAY_MS)
  if (live.length >= ITEM_QUEUE_MAX) return false
  player.itemSeq = (player.itemSeq || 0) + 1
  const relayFrom = live.length ? Math.max(now, live[live.length - 1].relayFrom + ITEM_RELAY_STEP_MS) : now
  live.push({
    id: player.itemSeq,
    clientId: event.id,
    kind: event.kind,
    x: event.x,
    z: event.z,
    h: event.h,
    t: event.t,
    at: now,
    relayFrom,
  })
  player.itemQueue = live
  player.seenItemIds = [...player.seenItemIds, event.id].slice(-64)
  player.lastItemAt = now
  player.itemCount = (player.itemCount || 0) + 1
  return true
}

/** Final standings: finishers by time, then everyone else by ground covered. */
function computeResults(players) {
  const rows = players.map((p) => ({
    seat: p.seat,
    name: p.name,
    finished: Boolean(p.state && p.state.finished),
    time: p.state && p.state.finished ? p.state.finishTime : null,
    dist: p.state ? p.state.dist : 0,
    joinedAt: p.joinedAt || 0,
  }))
  rows.sort((a, b) => {
    if (a.finished !== b.finished) return a.finished ? -1 : 1
    if (a.finished && a.time !== b.time) return a.time - b.time
    if (!a.finished && a.dist !== b.dist) return b.dist - a.dist
    return a.joinedAt - b.joinedAt
  })
  return rows.map((r, i) => ({ seat: r.seat, name: r.name, place: i + 1, time: r.time, finished: r.finished }))
}

/**
 * The results the server itself verified, for paying Gold: every seat's
 * place from computeResults (which reads only states acceptState let in —
 * distance, laps, clock and position all checked), whether that seat really
 * finished, and the signed-in owner who may claim. Guests (owner null) and
 * DNFs are listed so the route can refuse them explicitly. Internal: owner
 * never goes in a snapshot.
 */
function verifiedResults(room, players) {
  const bySeat = new Map(players.map((p) => [p.seat, p]))
  return computeResults(players).map((r) => ({
    ...r,
    owner: bySeat.get(r.seat)?.owner ?? null,
    car: bySeat.get(r.seat)?.look?.car ?? null,
    humans: players.length,
    track: room.track,
    mode: room.mode,
  }))
}

/** One online race's identity for exactly-once claims: room + green-light time. */
const raceKeyOf = (code, room) => (room && room.goAt ? `${code}:${room.goAt}` : null)

const earliest = (players) =>
  players.reduce((best, p) => (!best || (p.joinedAt || 0) < (best.joinedAt || 0) ? p : best), null)

/** Bot snapshots live on the host's seat row, not the room row: the host syncs them
 *  with its own car, so relaying bots never needs a second write or a revision race.
 *  Whoever takes over as host starts with none until their first sync as host. */
const clearBots = (player) => {
  if (!player) return
  player.botStates = []
  player.botAt = null
}

/**
 * The passage of time, applied to a room: stale lobby players drop out, a silent host is
 * replaced (in the lobby, mid-race, and after the finish, so `again` always has a host
 * who is actually here), the countdown turns into the race, and the race ends. A racer
 * who has gone silent does not hold the finish open: once everyone still connected has
 * finished, the race is done and the silent are DNF. Returns the seats that were
 * removed, whether the room row itself changed, and the seat whose bot snapshots were
 * cleared on taking over as host (`clearedBots`), so the route writes that seat back —
 * an in-memory clear alone would resurrect the old bots on the next load.
 */
function advanceRoom(room, players, now) {
  const removed = []
  let roomChanged = false
  let clearedBots = null
  let started = false

  if (room.status === 'lobby') {
    for (let i = players.length - 1; i >= 0; i -= 1) {
      if (now - (players[i].lastSeen || 0) > LOBBY_STALE_MS) removed.push(players.splice(i, 1)[0].seat)
    }
    if (!players.some((p) => p.seat === room.host)) {
      const next = earliest(players)
      room.host = next ? next.seat : null
      clearBots(next)
      clearedBots = next ? next.seat : null
      roomChanged = true
    }
    // Public quick-join rooms start themselves: once two or more connected
    // racers are all ready the clock runs (AUTO_START_MS, so matchmaking can
    // still seat a latecomer), and anyone unreadying stops it. A lone racer
    // waits — bots fill the grid, but a season race needs a second human —
    // and the host can still start by hand against the bots. Silent unready
    // seats are dropped at the start, exactly as a manual start drops them.
    if (room.public) {
      const connected = players.filter((p) => now - (p.lastSeen || 0) <= DISCONNECT_MS)
      const allReady = connected.length >= 2 && connected.every((p) => p.ready)
      if (allReady && !room.autoStartAt) {
        room.autoStartAt = now + AUTO_START_MS
        roomChanged = true
      } else if (!allReady && room.autoStartAt) {
        room.autoStartAt = null
        roomChanged = true
      }
      if (room.autoStartAt && now >= room.autoStartAt && allReady) {
        for (let i = players.length - 1; i >= 0; i -= 1) {
          if (!players[i].ready && now - (players[i].lastSeen || 0) > DISCONNECT_MS) {
            removed.push(players.splice(i, 1)[0].seat)
          }
        }
        resetRace(room, players)
        for (const p of players) p.chat = null
        room.status = 'countdown'
        room.seed = ((now ^ (room.createdAt || 0)) >>> 0) % 2 ** 31
        room.goAt = now + COUNTDOWN_MS
        room.laps = LAPS
        room.autoStartAt = null
        roomChanged = true
        started = true
      }
    }
  }

  if (room.status === 'countdown' || room.status === 'racing' || room.status === 'done') {
    const host = players.find((p) => p.seat === room.host)
    if (!host || now - (host.lastSeen || 0) > DISCONNECT_MS) {
      const next = earliest(players.filter((p) => now - (p.lastSeen || 0) <= DISCONNECT_MS))
      if (next && next.seat !== room.host) {
        room.host = next.seat
        clearBots(next)
        clearedBots = next.seat
        roomChanged = true
      }
    }
    if (room.status === 'countdown' && room.goAt != null && now >= room.goAt) {
      room.status = 'racing'
      roomChanged = true
    }
  }

  if (room.status === 'racing' && room.goAt != null) {
    const finishTimes = players.filter((p) => p.state && p.state.finished).map((p) => p.state.finishTime)
    const active = players.filter(
      (p) => (p.state && p.state.finished) || now - (p.lastSeen || 0) <= DISCONNECT_MS
    )
    const allFinished =
      finishTimes.length > 0 && active.length > 0 && active.every((p) => p.state && p.state.finished)
    const graceOver = finishTimes.length > 0 && now >= room.goAt + Math.min(...finishTimes) * 1000 + FINISH_GRACE_MS
    if (allFinished || graceOver || now > room.goAt + RACE_MAX_MS) {
      room.status = 'done'
      room.results = computeResults(players)
      roomChanged = true
    }
  }

  return { removed, roomChanged, clearedBots, started }
}

function resetRace(room, players) {
  room.seed = null
  room.goAt = null
  room.results = null
  // Rooms written before bots moved onto the host's seat may still carry these.
  delete room.botStates
  delete room.botAt
  for (const p of players) {
    p.state = null
    p.stateAt = null
    p.itemEvent = null
    p.itemQueue = []
    p.itemCount = 0
    p.lastItemAt = 0
    // itemSeq and seenItemIds deliberately survive: client ids and the sequence other
    // clients dedupe on are monotonic for the life of the seat, not of one race.
    clearBots(p)
  }
}

/**
 * One lobby/race action from a seated player. `opts.seed` and `opts.chatId` are supplied
 * by the route (the randomness lives there), and `opts.owned` is the caller's inventory
 * set for a look change (empty for a guest). Returns { error, status } for a refused
 * action, otherwise { removed, empty } — empty when the last player left and the room
 * should be deleted — plus `clearedBots` when a leaving host hands over (see advanceRoom).
 */
function applyAction(room, players, seat, body, now, opts = {}) {
  const me = players.find((p) => p.seat === seat)
  if (!me) return { error: 'bad_token', status: 401 }
  const isHost = room.host === seat
  const action = body && typeof body === 'object' ? body.action : null

  switch (action) {
    case 'ready':
      if (room.status === 'lobby') me.ready = body.ready === true
      return { removed: [], empty: false }
    case 'config': {
      if (!isHost) return { error: 'not_host', status: 403 }
      if (room.status !== 'lobby') return { error: 'bad_status', status: 409 }
      if (TRACKS.has(body.track)) room.track = body.track
      if (MODES.has(body.mode)) room.mode = body.mode
      if (typeof body.bots === 'boolean') room.bots = body.bots
      return { removed: [], empty: false }
    }
    case 'start': {
      if (!isHost) return { error: 'not_host', status: 403 }
      if (room.status !== 'lobby' || players.length < 1) return { error: 'bad_status', status: 409 }
      // Nobody is dragged into a race they did not agree to: every other player
      // who is actually here must be ready. A silent seat (tab closed, phone
      // locked) does not block the room — and it does not start either: it is
      // removed here rather than sitting on the grid as a DNF that holds the
      // finish open. Ready seats stay even if briefly silent.
      const waiting = players.some(
        (p) => p.seat !== seat && !p.ready && now - (p.lastSeen || 0) <= DISCONNECT_MS
      )
      if (waiting) return { error: 'not_ready', status: 409 }
      const removed = []
      for (let i = players.length - 1; i >= 0; i -= 1) {
        const p = players[i]
        if (p.seat !== seat && !p.ready && now - (p.lastSeen || 0) > DISCONNECT_MS) {
          removed.push(players.splice(i, 1)[0].seat)
        }
      }
      resetRace(room, players)
      for (const p of players) p.chat = null
      room.autoStartAt = null
      room.status = 'countdown'
      room.seed = Number.isInteger(opts.seed) ? opts.seed : 0
      room.goAt = now + COUNTDOWN_MS
      room.laps = LAPS
      return { removed, empty: false }
    }
    case 'chat': {
      if (!Number.isInteger(body.kind) || body.kind < 0 || body.kind >= CHAT_KINDS) {
        return { error: 'bad_chat', status: 400 }
      }
      // Reapplying a plan that already wrote this chat (a lost revision race) is not spam.
      if (opts.chatId && me.chat?.id === opts.chatId) return { removed: [], empty: false }
      if (now - (me.chatAt || 0) < CHAT_GAP_MS) return { error: 'slow_down', status: 429 }
      me.chat = { id: opts.chatId || `${seat}-${now}`, kind: body.kind, at: now }
      me.chatAt = now
      return { removed: [], empty: false }
    }
    case 'look':
      me.look = ownedLook(body.look, opts.owned)
      me.owned = opts.owned ? [...opts.owned] : []
      return { removed: [], empty: false }
    case 'leave': {
      const at = players.findIndex((p) => p.seat === seat)
      players.splice(at, 1)
      if (!players.length) {
        room.host = null
        return { removed: [seat], empty: true }
      }
      let clearedBots = null
      if (room.host === seat) {
        const next = earliest(players)
        room.host = next.seat
        clearBots(next)
        clearedBots = next.seat
      }
      return { removed: [seat], empty: false, clearedBots }
    }
    case 'again': {
      if (!isHost) return { error: 'not_host', status: 403 }
      if (room.status !== 'done') return { error: 'bad_status', status: 409 }
      resetRace(room, players)
      room.autoStartAt = null
      room.status = 'lobby'
      for (const p of players) {
        p.ready = false
        p.chat = null
      }
      return { removed: [], empty: false }
    }
    default:
      return { error: 'bad_action', status: 400 }
  }
}

/** A fresh room in the lobby, waiting for its host to pick a track and start. */
function newRoom(hostSeat, now, opts = {}) {
  return {
    status: 'lobby',
    host: hostSeat,
    track: TRACKS.has(opts.track) ? opts.track : 'sakura',
    mode: MODES.has(opts.mode) ? opts.mode : 'speed',
    bots: opts.bots !== false,
    // Public rooms are matchmaking's: quick-join seats strangers in them and
    // they start themselves. Private rooms (the default) are invite-only.
    public: opts.public === true,
    autoStartAt: null,
    seed: null,
    goAt: null,
    laps: LAPS,
    results: null,
    createdAt: now,
    rev: 0,
  }
}

/**
 * A fresh seat. `tokenHash` is the SHA-256 of the secret handed to the player; the
 * secret itself is never stored and never appears in a snapshot. `owner` is the
 * signed-in profile id or null for a guest, and `owned` the inventory ids the look was
 * checked against — both internal, neither appears in a snapshot.
 */
function newPlayer({ name, look, tokenHash, now, owner = null, owned = null }) {
  return {
    tokenHash,
    name,
    owner,
    owned: owned ? [...owned] : [],
    look: ownedLook(look, owned),
    ready: false,
    lastSeen: now,
    joinedAt: now,
    state: null,
    stateAt: null,
    chat: null,
    chatAt: 0,
    itemEvent: null,
    itemQueue: [],
    itemSeq: 0,
    seenItemIds: [],
    itemCount: 0,
    lastItemAt: 0,
    // Only the host's are relayed (see clearBots); everyone else's stay empty.
    botStates: [],
    botAt: null,
    rev: 0,
  }
}

/** The room as clients see it. Internal fields (token hashes, revisions, the owner's
 *  profile id and inventory) stay behind, and every look is re-checked against what
 *  its owner had bought, so a stored look can never show more than was paid for. */
function snapshotRoom(code, room, players, now) {
  const staleAfter = room.status === 'lobby' ? LOBBY_STALE_MS : DISCONNECT_MS
  const seated = [...players].sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0))
  const host = players.find((p) => p.seat === room.host)
  return {
    code,
    status: room.status,
    public: room.public === true,
    autoStartAt: room.autoStartAt ?? null,
    host: room.host,
    track: room.track,
    mode: room.mode,
    bots: Boolean(room.bots),
    seed: room.seed ?? null,
    goAt: room.goAt ?? null,
    laps: LAPS,
    players: seated.map((p) => {
      const chat = p.chat && now - p.chat.at < CHAT_RELAY_MS ? p.chat : null
      const queue = (Array.isArray(p.itemQueue) ? p.itemQueue : []).filter(
        (e) => now - (e.at || 0) < ITEM_RELAY_MS
      )
      // clientId is the sender's own event id: the WebSocket relay delivers the
      // same event under it, and receivers dedupe on it across both transports.
      const relay = (e) => ({ id: e.id, seq: e.id, clientId: e.clientId ?? e.id, kind: e.kind, x: e.x, z: e.z, h: e.h, t: e.t })
      // One event at a time in `itemEvent` (the shape older clients apply), each in
      // its own window; `itemEvents` carries the whole live queue for newer clients.
      const head = queue.find((e) => now >= (e.relayFrom || 0) && now < (e.relayFrom || 0) + ITEM_RELAY_STEP_MS)
      return {
        seat: p.seat,
        name: p.name,
        look: ownedLook(p.look, new Set(Array.isArray(p.owned) ? p.owned : [])),
        ready: Boolean(p.ready),
        host: p.seat === room.host,
        connected: now - (p.lastSeen || 0) <= staleAfter,
        state: p.state || null,
        finished: Boolean(p.state && p.state.finished),
        finishTime: p.state && p.state.finished ? p.state.finishTime : null,
        chat: chat ? { id: chat.id, kind: chat.kind, at: chat.at } : null,
        itemEvent: head ? relay(head) : null,
        itemEvents: queue.map(relay),
      }
    }),
    botStates: host && Array.isArray(host.botStates) ? host.botStates : [],
    results: room.results ?? null,
  }
}

// Room codes avoid the characters people misread aloud: no 0/O, 1/I/L.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const CODE_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/

/** A six-character room code, drawing each character with `randInt(max)`. */
function makeCode(randInt) {
  let code = ''
  for (let i = 0; i < 6; i += 1) code += CODE_ALPHABET[randInt(CODE_ALPHABET.length)]
  return code
}

const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex')

/** The seat a secret token belongs to, or null. Compared in constant time per player. */
function seatForToken(players, token) {
  if (typeof token !== 'string' || token.length < 32 || token.length > 128) return null
  const given = Buffer.from(hashToken(token), 'hex')
  for (const p of players) {
    if (typeof p.tokenHash !== 'string') continue
    const stored = Buffer.from(p.tokenHash, 'hex')
    if (stored.length === given.length && crypto.timingSafeEqual(stored, given)) return p.seat
  }
  return null
}

/**
 * Whether a sync must write its seat row now. The relay's cost is queries:
 * every sync loads the room (1 query) and used to write its seat (1 more),
 * so a six-human race at the old 8 Hz cost ~96 queries/s against Postgres.
 * The client now syncs racing at ~6.7 Hz and the seat write is throttled to
 * one per 180 ms (the sync that is skipped still answers from the state it
 * loaded; other racers see this car at most a beat later, and remote cars
 * are interpolated/extrapolated on their machines). Lobby presence only
 * needs a write every few seconds (stale is 20 s), and a finished state or
 * an item event is always written at once. Budget after: racing ~10
 * queries/s per racer (~60/s for a full room, -37%), lobby ~1.25/s.
 */
function shouldWriteSeat({ now, lastWriteAt = 0, status, force = false, finished = false }) {
  if (force || finished) return true
  const gap = status === 'lobby' ? 4_000 : status === 'done' ? 2_500 : 180
  return now - lastWriteAt >= gap
}

/** Sliding-window rate limit over a caller-owned Map; true when this hit is over the line. */
function hitLimit(map, key, max, windowMs, now) {
  const list = (map.get(key) || []).filter((t) => now - t < windowMs)
  list.push(now)
  map.set(key, list)
  if (map.size > 5000) {
    for (const [k, v] of map) if (!v.some((t) => now - t < windowMs)) map.delete(k)
  }
  return list.length > max
}

module.exports = {
  MAX_PLAYERS,
  LAPS,
  COUNTDOWN_MS,
  LOBBY_STALE_MS,
  DISCONNECT_MS,
  FINISH_GRACE_MS,
  RACE_MAX_MS,
  CHAT_GAP_MS,
  ITEM_GAP_MS,
  ITEMS_PER_RACE,
  ITEM_QUEUE_MAX,
  TRACKS,
  MODES,
  CARS,
  FREE_CARS,
  SPECIAL_CARS,
  DEFAULT_LOOK,
  CODE_ALPHABET,
  CODE_RE,
  cleanLook,
  ownedLook,
  cleanState,
  acceptState,
  cleanBotStates,
  cleanItemEvent,
  acceptItemEvent,
  computeResults,
  verifiedResults,
  raceKeyOf,
  advanceRoom,
  applyAction,
  newRoom,
  newPlayer,
  snapshotRoom,
  makeCode,
  hashToken,
  seatForToken,
  hitLimit,
  shouldWriteSeat,
  AUTO_START_MS,
}
