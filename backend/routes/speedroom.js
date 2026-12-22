// Mochi Speed online rooms ("Phòng Đua Online"): a polling relay over the API + database.
//
//   POST /api/speedroom/create { client_id?, look }        → { code, seat, token, room }
//   POST /api/speedroom/join   { code, client_id?, look }  → { code, seat, token, room }
//   POST /api/speedroom/sync   { code, token, state?, bots?, itemEvent? } → { room, now }
//   POST /api/speedroom/action { code, token, action, ... }               → { room, now }
//
// There is no socket server for this game (the Cloudflare Worker referees the Run game),
// so clients sync their car snapshot a few times a second and read the room back. The
// room row and one row per seat hold JSON; the rules for what is believed live in
// lib/speedRoom.js. A seat's secret token is returned once, at create/join; the database
// keeps only its SHA-256, and a snapshot never carries it.
//
// Concurrent syncs are the normal case, so writes are kept apart: a sync writes only its
// own seat row (the host's bot snapshots ride on the host's seat row too), and the room
// row is written with a revision check — a writer who lost the race reloads and reapplies
// instead of overwriting a start or a result. A sync is one load query plus that one
// seat upsert; the room row is touched only when the room itself changed.
const { Router } = require('express')
const crypto = require('node:crypto')
const { dbQuery } = require('../db/client')
const { authorise } = require('../db/session')
const {
  MAX_PLAYERS,
  CODE_RE,
  cleanState,
  acceptState,
  cleanBotStates,
  cleanItemEvent,
  advanceRoom,
  applyAction,
  newRoom,
  newPlayer,
  snapshotRoom,
  makeCode,
  hashToken,
  seatForToken,
  hitLimit,
} = require('../lib/speedRoom')

const router = Router()
router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store')
  next()
})

// ---------------------------------------------------------------- tables --
// Created on first use, like race_results: the schema sync does not run on production.
let tablesReady = null
function ensureTables() {
  if (!tablesReady) {
    tablesReady = (async () => {
      await dbQuery(`CREATE TABLE IF NOT EXISTS speed_rooms (
        code       text PRIMARY KEY,
        data       jsonb NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now()
      )`)
      await dbQuery(`CREATE TABLE IF NOT EXISTS speed_room_players (
        code       text NOT NULL,
        seat       text NOT NULL,
        data       jsonb NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (code, seat)
      )`)
    })().catch((error) => {
      tablesReady = null
      throw error
    })
  }
  return tablesReady
}

// ----------------------------------------------------------- rate limits --
const recent = new Map()
/** When each seat last wrote its row, so a burst of syncs under 50 ms apart is answered
 *  from memory instead of the database. Per instance; that is enough for a relay. */
const lastWrite = new Map()
const ipOf = (req) => String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim()

// -------------------------------------------------------------- storage --
/** jsonb arrives as an object from Neon; tolerate a string from any other gateway. */
function parseData(value) {
  if (value && typeof value === 'object') return value
  try {
    return JSON.parse(value) || {}
  } catch {
    return {}
  }
}

/** Room and seats in one query: a sync's latency is round trips, so loading must not
 *  spend two of them. `json_agg` arrives parsed from pg and may arrive as a string
 *  through the Surf gateway; parseData tolerates both, for the seats and each seat. */
async function loadRoom(code) {
  const { rows } = await dbQuery(
    `SELECT r.data AS room,
            COALESCE((SELECT json_agg(json_build_object('seat', p.seat, 'data', p.data))
                        FROM speed_room_players p WHERE p.code = r.code), '[]'::json) AS players
       FROM speed_rooms r WHERE r.code = $1`,
    [code]
  )
  if (!rows[0]) return null
  const seats = parseData(rows[0].players)
  return {
    room: parseData(rows[0].room),
    players: (Array.isArray(seats) ? seats : []).map((r) => ({ seat: r.seat, ...parseData(r.data) })),
  }
}

/** Adds a seat to a plan's upserts when it is still seated and not already there —
 *  for the new host whose cleared bot snapshots must reach the database. */
function addSeat(upserts, players, seat) {
  if (!seat || upserts.some((p) => p.seat === seat)) return upserts
  const player = players.find((p) => p.seat === seat)
  if (player) upserts.push(player)
  return upserts
}

/** Writes the room row only if nobody else wrote it since `expectedRev` was read. */
async function saveRoom(code, room, expectedRev) {
  room.rev = expectedRev + 1
  const { rows } = await dbQuery(
    `UPDATE speed_rooms SET data = $2::jsonb, updated_at = now()
      WHERE code = $1 AND COALESCE((data->>'rev')::int, 0) = $3
      RETURNING code`,
    [code, JSON.stringify(room), expectedRev]
  )
  return rows.length > 0
}

async function upsertPlayer(code, player) {
  const { seat, ...data } = player
  await dbQuery(
    `INSERT INTO speed_room_players (code, seat, data) VALUES ($1, $2, $3::jsonb)
     ON CONFLICT (code, seat) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
    [code, seat, JSON.stringify(data)]
  )
}

const deletePlayer = (code, seat) =>
  dbQuery('DELETE FROM speed_room_players WHERE code = $1 AND seat = $2', [code, seat])

/**
 * Load a room, let `plan(room, players)` decide, and write the decision back. The plan
 * says whether to save the room row, which seats to upsert/delete, whether the room is
 * finished with, and what to answer. A lost revision race reloads and plans again, so
 * the plan must only depend on what it is handed.
 */
async function mutateRoom(code, plan) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const loaded = await loadRoom(code)
    if (!loaded) return { notFound: true }
    const { room, players } = loaded
    const expectedRev = Number(room.rev) || 0
    const step = plan(room, players)
    if (step.deleteRoom) {
      const { rows } = await dbQuery(
        `DELETE FROM speed_rooms WHERE code = $1 AND COALESCE((data->>'rev')::int, 0) = $2 RETURNING code`,
        [code, expectedRev]
      )
      if (!rows.length) continue
      await dbQuery('DELETE FROM speed_room_players WHERE code = $1', [code])
      return step
    }
    if (step.saveRoom && !(await saveRoom(code, room, expectedRev))) continue
    for (const seat of step.deletes || []) await deletePlayer(code, seat)
    for (const player of step.upserts || []) await upsertPlayer(code, player)
    return step
  }
  return { conflict: true }
}

/** Rooms nobody has touched for two hours, swept when a new one is created. A room with
 *  a player still syncing is alive however old its room row is. */
async function sweepOldRooms() {
  const stale = `SELECT r.code FROM speed_rooms r
    WHERE r.updated_at < now() - interval '2 hours'
      AND NOT EXISTS (
        SELECT 1 FROM speed_room_players p
         WHERE p.code = r.code AND p.updated_at >= now() - interval '2 hours')`
  await dbQuery(`DELETE FROM speed_room_players WHERE code IN (${stale})`)
  await dbQuery(`DELETE FROM speed_rooms WHERE code IN (${stale})`)
}

// ---------------------------------------------------------------- names --
/**
 * Who is seating: a signed-in player races under their profile name (a bad session is
 * refused outright), anyone else is a guest with a server-made name. The client never
 * supplies the name.
 */
async function resolveName(req, clientId) {
  if (!req.headers.authorization) return { name: `Khách ${crypto.randomInt(1000, 10000)}` }
  const { ok, error } = await authorise(req, clientId)
  if (!ok) return { error }
  const { rows } = await dbQuery('SELECT name FROM runner_profiles WHERE client_id = $1', [clientId])
  const name = rows[0]?.name && rows[0].name !== 'Runner'
    ? String(rows[0].name).slice(0, 24)
    : `Racer ${String(clientId).slice(-4).toUpperCase()}`
  return { name }
}

const cleanCode = (value) => {
  const code = typeof value === 'string' ? value.trim().toUpperCase() : ''
  return CODE_RE.test(code) ? code : null
}
const makeSeat = () => crypto.randomBytes(4).toString('hex')
const makeToken = () => crypto.randomBytes(32).toString('hex')

// --------------------------------------------------------------- routes --
router.post('/create', async (req, res) => {
  try {
    const now = Date.now()
    if (hitLimit(recent, 'create:' + ipOf(req), 10, 10 * 60_000, now)) {
      return res.status(429).json({ error: 'slow_down' })
    }
    await ensureTables()
    const clientId = typeof req.body?.client_id === 'string' ? req.body.client_id : ''
    const who = await resolveName(req, clientId)
    if (who.error) return res.status(401).json({ error: who.error })
    await sweepOldRooms().catch((error) => console.error('[speedroom] sweep failed', error))

    const seat = makeSeat()
    const token = makeToken()
    const player = { seat, ...newPlayer({ name: who.name, look: req.body?.look, tokenHash: hashToken(token), now }) }
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const code = makeCode((max) => crypto.randomInt(max))
      const room = newRoom(seat, now)
      const { rows } = await dbQuery(
        'INSERT INTO speed_rooms (code, data) VALUES ($1, $2::jsonb) ON CONFLICT (code) DO NOTHING RETURNING code',
        [code, JSON.stringify(room)]
      )
      if (!rows.length) continue
      await upsertPlayer(code, player)
      lastWrite.set(`${code}:${seat}`, now)
      return res.json({ code, seat, token, room: snapshotRoom(code, room, [player], now) })
    }
    return res.status(500).json({ error: 'server' })
  } catch (error) {
    console.error('[speedroom] create failed', error)
    res.status(500).json({ error: 'server' })
  }
})

router.post('/join', async (req, res) => {
  try {
    const now = Date.now()
    if (hitLimit(recent, 'join:' + ipOf(req), 40, 10 * 60_000, now)) {
      return res.status(429).json({ error: 'slow_down' })
    }
    const code = cleanCode(req.body?.code)
    if (!code) return res.status(404).json({ error: 'nocode' })
    await ensureTables()
    const clientId = typeof req.body?.client_id === 'string' ? req.body.client_id : ''
    const who = await resolveName(req, clientId)
    if (who.error) return res.status(401).json({ error: who.error })

    let seat = makeSeat()
    let token = makeToken()
    let resumed = false
    const step = await mutateRoom(code, (room, players) => {
      // Housekeeping first: a lobby full of ghosts is not full, and a countdown that
      // has reached its green light is a started race.
      const { removed, roomChanged, clearedBots } = advanceRoom(room, players, now)
      const housekeeping = {
        saveRoom: roomChanged || removed.length > 0,
        deletes: removed,
        upserts: addSeat([], players, clearedBots),
      }
      // Rejoin: the seat's own token (kept in sessionStorage by the client)
      // reclaims the seat in any status — a refresh or a crashed tab mid-race
      // is a return, not a new player. The race clock kept running meanwhile.
      const resumeSeat = seatForToken(players, req.body?.token)
      if (resumeSeat) {
        const me = players.find((p) => p.seat === resumeSeat)
        me.lastSeen = now
        seat = resumeSeat
        token = req.body.token
        resumed = true
        return {
          saveRoom: housekeeping.saveRoom,
          deletes: removed,
          upserts: addSeat([me], players, clearedBots),
          room: snapshotRoom(code, room, players, now),
        }
      }
      if (room.status !== 'lobby') return { ...housekeeping, error: 'started', status: 409 }
      if (players.length >= MAX_PLAYERS) return { ...housekeeping, error: 'full', status: 409 }
      while (players.some((p) => p.seat === seat)) seat = makeSeat()
      const player = { seat, ...newPlayer({ name: who.name, look: req.body?.look, tokenHash: hashToken(token), now }) }
      players.push(player)
      if (!room.host) room.host = seat
      // Saving the room row even when nothing else changed is the lock that keeps two
      // simultaneous joins from seating a seventh player.
      return {
        saveRoom: true,
        deletes: removed,
        upserts: addSeat([player], players, clearedBots),
        room: snapshotRoom(code, room, players, now),
      }
    })
    if (step.notFound) return res.status(404).json({ error: 'nocode' })
    if (step.conflict) return res.status(409).json({ error: 'busy' })
    if (step.error) return res.status(step.status).json({ error: step.error })
    lastWrite.set(`${code}:${seat}`, now)
    res.json({ code, seat, token, resumed, room: step.room })
  } catch (error) {
    console.error('[speedroom] join failed', error)
    res.status(500).json({ error: 'server' })
  }
})

router.post('/sync', async (req, res) => {
  try {
    const now = Date.now()
    const code = cleanCode(req.body?.code)
    if (!code) return res.status(404).json({ error: 'nocode' })
    await ensureTables()
    const step = await mutateRoom(code, (room, players) => {
      const seat = seatForToken(players, req.body?.token)
      if (!seat) return { error: 'bad_token', status: 401 }
      const me = players.find((p) => p.seat === seat)
      me.lastSeen = now
      const first = advanceRoom(room, players, now)

      let forceWrite = false
      const state = cleanState(req.body?.state)
      if (state && acceptState(me.state, me.stateAt, state, { now, goAt: room.goAt, status: room.status })) {
        me.state = state
        me.stateAt = now
      }
      const itemEvent = cleanItemEvent(req.body?.itemEvent)
      if (itemEvent && (room.status === 'countdown' || room.status === 'racing')) {
        if (!me.itemEvent || String(me.itemEvent.id) !== String(itemEvent.id)) {
          me.itemEvent = { ...itemEvent, at: now }
          forceWrite = true
        }
      }
      // Bots ride on the host's seat row with its own car: no room-row write, no
      // revision race, every sync. A throttled sync skips the seat write as before;
      // the next sync a beat later carries fresher bots anyway.
      if (room.host === seat && room.status === 'racing' && Array.isArray(req.body?.bots)) {
        const bots = cleanBotStates(req.body.bots, me.botStates, me.botAt, {
          now,
          goAt: room.goAt,
          status: room.status,
        })
        if (bots && JSON.stringify(bots) !== JSON.stringify(me.botStates || [])) {
          me.botStates = bots
          me.botAt = now
        }
      }
      // Applying the snapshot may have finished the race (or the clock may have).
      const second = advanceRoom(room, players, now)
      const removed = [...first.removed, ...second.removed]
      const roomChanged = first.roomChanged || second.roomChanged || removed.length > 0
      const throttled = !forceWrite && now - (lastWrite.get(`${code}:${seat}`) || 0) < 50
      // A host takeover clears the new host's bots; that seat is written even when
      // this sync's own seat is throttled, or the old bots would reload next request.
      const upserts = throttled ? [] : [me]
      addSeat(upserts, players, first.clearedBots)
      addSeat(upserts, players, second.clearedBots)
      return {
        saveRoom: roomChanged,
        deletes: removed,
        upserts,
        wroteSeat: throttled ? null : seat,
        room: snapshotRoom(code, room, players, now),
      }
    })
    if (step.notFound) return res.status(404).json({ error: 'nocode' })
    if (step.conflict) return res.status(409).json({ error: 'busy' })
    if (step.error) return res.status(step.status).json({ error: step.error })
    if (step.wroteSeat) lastWrite.set(`${code}:${step.wroteSeat}`, now)
    res.json({ room: step.room, now })
  } catch (error) {
    console.error('[speedroom] sync failed', error)
    res.status(500).json({ error: 'server' })
  }
})

router.post('/action', async (req, res) => {
  try {
    const now = Date.now()
    const code = cleanCode(req.body?.code)
    if (!code) return res.status(404).json({ error: 'nocode' })
    await ensureTables()
    const seed = crypto.randomInt(0, 2 ** 31)
    const chatId = crypto.randomBytes(6).toString('hex')
    const step = await mutateRoom(code, (room, players) => {
      const seat = seatForToken(players, req.body?.token)
      if (!seat) return { error: 'bad_token', status: 401 }
      const me = players.find((p) => p.seat === seat)
      me.lastSeen = now
      const { removed, roomChanged, clearedBots } = advanceRoom(room, players, now)
      const outcome = applyAction(room, players, seat, req.body, now, { seed, chatId })
      if (outcome.error) {
        return {
          saveRoom: roomChanged || removed.length > 0,
          deletes: removed,
          upserts: addSeat([], players, clearedBots),
          error: outcome.error,
          status: outcome.status,
        }
      }
      const snapshot = snapshotRoom(code, room, players, now)
      if (outcome.empty) return { deleteRoom: true, room: snapshot }
      // Every action saves the room row: it serialises actions against joins and each
      // other, and actions are rare next to syncs. Start/again reset every seat, so
      // every seat row is written; other actions touch only the caller's — plus a new
      // host whose cleared bots must be persisted (advanceRoom or a leaving host).
      const resetsAll = req.body?.action === 'start' || req.body?.action === 'again'
      const upserts = resetsAll ? [...players] : outcome.removed.includes(seat) ? [] : [me]
      addSeat(upserts, players, clearedBots)
      addSeat(upserts, players, outcome.clearedBots)
      return {
        saveRoom: true,
        deletes: [...removed, ...outcome.removed],
        upserts,
        wroteSeat: seat,
        room: snapshot,
      }
    })
    if (step.notFound) return res.status(404).json({ error: 'nocode' })
    if (step.conflict) return res.status(409).json({ error: 'busy' })
    if (step.error) return res.status(step.status).json({ error: step.error })
    if (step.wroteSeat) lastWrite.set(`${code}:${step.wroteSeat}`, now)
    res.json({ room: step.room, now })
  } catch (error) {
    console.error('[speedroom] action failed', error)
    res.status(500).json({ error: 'server' })
  }
})

module.exports = router
