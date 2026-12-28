// Mochi Speed online rooms ("Phòng Đua Online"): a polling relay over the API + database.
//
//   POST /api/speedroom/create { client_id?, look }        → { code, seat, token, room }
//   POST /api/speedroom/join   { code, client_id?, look, token? } → { code, seat, token, room }
//   POST /api/speedroom/quickjoin { client_id?, look, track?, mode? }
//        → { code, seat, token, room, matched }  (a public room, or a new one)
//   GET  /api/speedroom/season?client_id=…         → { season, index, starts_at, ends_at, top, mine } (legacy shape)
//   POST /api/speedroom/sync   { code, token, state?, bots?, itemEvent? } → { room, now }
//   POST /api/speedroom/verify { code, token } → { seat, room, now }  (the WebSocket
//        relay in realtime/ asks who a seat token is, once per socket)
//   POST /api/speedroom/action { code, token, action, ... }               → { room, now }
//   POST /api/speedroom/claim  { code, token, client_id }                 → { counted, gold, prize, place }
//
// Clients sync their car snapshot and read the room back. When the Cloudflare
// relay (realtime/, SpeedRoom) is deployed, snapshots ride a WebSocket at
// 10 Hz and this API drops to a slow presence/results poll; without it the
// same sync endpoint is the relay, at 150 ms while racing. Either way this
// backend is the room's authority: seats, actions, anti-cheat, rewards. The
// room row and one row per seat hold JSON; the rules for what is believed live in
// lib/speedRoom.js. A seat's secret token is returned once, at create/join; the database
// keeps only its SHA-256, and a snapshot never carries it.
//
// Who is seating decides what their look may wear: a signed-in player (Authorization +
// their own client_id) races under their profile name with the inventory they own; a
// guest needs neither and races the free garage. A look naming a bought vehicle, paint,
// costume, accessory or pet the seat does not own is quietly dressed down to the free
// default, at create, join and every look change.
//
// Concurrent syncs are the normal case, so writes are kept apart and conditional: a
// sync writes only its own seat row (the host's bot snapshots ride on the host's seat
// row too), every seat write carries the revision it was read at, and the room row is
// written with its own revision check. A writer who lost a race reloads and reapplies
// its plan instead of overwriting a newer state, a start or a result.
const { Router } = require('express')
const crypto = require('node:crypto')
const { dbQuery } = require('../db/client')
const { authorise } = require('../db/session')
const { ensureShopSchema } = require('../db/ensure')
const { seasonAt, seasonLevel } = require('../lib/seasons')
const { ONLINE_GOLD_PER_DAY, ONLINE_RACES_PER_DAY, onlinePrize } = require('../lib/speedRewards')
const { seasonPoints } = require('../lib/speedMeta')
const { hit } = require('../lib/limits')
const {
  MAX_PLAYERS,
  CODE_RE,
  cleanState,
  acceptState,
  cleanBotStates,
  cleanItemEvent,
  acceptItemEvent,
  ownedLook,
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
      // Matchmaking finds public lobby rooms without scanning every room row.
      await dbQuery(
        `CREATE INDEX IF NOT EXISTS speed_rooms_public_idx
           ON speed_rooms ((data->>'public'), (data->>'status'), updated_at DESC)`
      )
    })().catch((error) => {
      tablesReady = null
      throw error
    })
  }
  return tablesReady
}

// ----------------------------------------------------------- rate limits --
const recent = new Map()
/** When each seat last wrote its row, for the write throttle in
 *  lib/speedRoom.js (shouldWriteSeat). Per instance; a seat landing on a
 *  fresh instance writes once more than the budget, which is harmless. */
const lastWrite = new Map()
const ipOf = (req) => String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim()
/** Syncs and actions are rationed per seat token in memory (a database
 *  counter per sync would cost the query the throttle saves): the client
 *  polls at ~6.7 Hz racing, so 45 in five seconds is headroom, not a
 *  target. The rare, abusable operations (create/join/quickjoin/claim) use
 *  the database-backed limiter in lib/limits.js instead, which holds
 *  across every serverless instance. */
const seatKey = (kind, req) =>
  `${kind}:${String(req.body?.code || '').toUpperCase()}:${hashToken(String(req.body?.token || '')).slice(0, 16)}`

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

/**
 * Writes one seat row only if it is still at `expectedRev` (-1 for a seat that must
 * not exist yet). The row it writes carries the next revision. False means somebody
 * else wrote this seat first and the plan must be reapplied on fresh data.
 */
async function upsertPlayer(code, player, expectedRev) {
  const { seat, ...data } = player
  data.rev = expectedRev + 1
  player.rev = data.rev
  const { rows } = await dbQuery(
    `INSERT INTO speed_room_players (code, seat, data) VALUES ($1, $2, $3::jsonb)
     ON CONFLICT (code, seat) DO UPDATE SET data = EXCLUDED.data, updated_at = now()
       WHERE COALESCE((speed_room_players.data->>'rev')::int, 0) = $4
     RETURNING seat`,
    [code, seat, JSON.stringify(data), expectedRev]
  )
  return rows.length > 0
}

async function deletePlayer(code, seat, expectedRev) {
  const { rows } = await dbQuery(
    `DELETE FROM speed_room_players
      WHERE code = $1 AND seat = $2 AND COALESCE((data->>'rev')::int, 0) = $3
      RETURNING seat`,
    [code, seat, expectedRev]
  )
  return rows.length > 0
}

/**
 * Load a room, let `plan(room, players)` decide, and write the decision back. The plan
 * says whether to save the room row, which seats to upsert/delete, whether the room is
 * finished with, and what to answer. Seat writes go first, each conditional on the
 * revision it was read at; the room row follows, conditional on its own. Any lost race
 * reloads and plans again, so the plan must only depend on what it is handed (and be
 * safe to reapply over its own earlier seat writes).
 */
async function mutateRoom(code, plan) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const loaded = await loadRoom(code)
    if (!loaded) return { notFound: true }
    const { room, players } = loaded
    const expectedRev = Number(room.rev) || 0
    const seatRevs = new Map(players.map((p) => [p.seat, Number(p.rev) || 0]))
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
    let conflict = false
    for (const seat of step.deletes || []) {
      if (seatRevs.has(seat) && !(await deletePlayer(code, seat, seatRevs.get(seat)))) conflict = true
    }
    if (!conflict) {
      for (const player of step.upserts || []) {
        const expected = seatRevs.has(player.seat) ? seatRevs.get(player.seat) : -1
        if (!(await upsertPlayer(code, player, expected))) conflict = true
      }
    }
    if (conflict) continue
    if (step.saveRoom && !(await saveRoom(code, room, expectedRev))) continue
    return step
  }
  return { conflict: true }
}

/** Rooms nobody has touched for two hours, swept when a new one is created. A room with
 *  a player still syncing is alive however old its room row is. Orphan seat rows (their
 *  room already gone) go too. */
async function sweepOldRooms() {
  const stale = `SELECT r.code FROM speed_rooms r
    WHERE r.updated_at < now() - interval '2 hours'
      AND NOT EXISTS (
        SELECT 1 FROM speed_room_players p
         WHERE p.code = r.code AND p.updated_at >= now() - interval '2 hours')`
  await dbQuery(`DELETE FROM speed_room_players WHERE code IN (${stale})`)
  await dbQuery(`DELETE FROM speed_rooms WHERE code IN (${stale})`)
  await dbQuery(
    `DELETE FROM speed_room_players p
      WHERE p.updated_at < now() - interval '2 hours'
        AND NOT EXISTS (SELECT 1 FROM speed_rooms r WHERE r.code = p.code)`
  )
}

// -------------------------------------------------------------- identity --
/** Inventory ids a look can wear; the rest of the inventory never leaves the server. */
const LOOK_ITEM_RE = /^(car_|pt_|cs_|ac_|pet_)/
async function loadOwned(clientId) {
  try {
    if (!(await ensureShopSchema())) return new Set()
    const { rows } = await dbQuery(
      'SELECT item_id FROM runner_inventory WHERE client_id = $1 AND qty > 0',
      [clientId]
    )
    return new Set(rows.map((r) => r.item_id).filter((id) => LOOK_ITEM_RE.test(id)))
  } catch (error) {
    console.error('[speedroom] inventory load failed, dressing as a guest', error?.message ?? error)
    return new Set()
  }
}

/**
 * Who is seating: a signed-in player races under their profile name with what they own
 * (a bad session is refused outright), anyone else is a guest with a server-made name
 * and the free garage. The client never supplies the name or the inventory.
 */
async function resolveIdentity(req, clientId) {
  if (!req.headers.authorization) {
    return { name: `Khách ${crypto.randomInt(1000, 10000)}`, owner: null, owned: new Set() }
  }
  const { ok, error } = await authorise(req, clientId)
  if (!ok) return { error }
  const [{ rows }, owned] = await Promise.all([
    dbQuery('SELECT name FROM runner_profiles WHERE client_id = $1', [clientId]),
    loadOwned(clientId),
  ])
  const name = rows[0]?.name && rows[0].name !== 'Runner'
    ? String(rows[0].name).slice(0, 24)
    : `Racer ${String(clientId).slice(-4).toUpperCase()}`
  return { name, owner: clientId, owned }
}

const cleanCode = (value) => {
  const code = typeof value === 'string' ? value.trim().toUpperCase() : ''
  return CODE_RE.test(code) ? code : null
}
const makeSeat = () => crypto.randomBytes(4).toString('hex')
const makeToken = () => crypto.randomBytes(32).toString('hex')

// --------------------------------------------------------------- routes --
/** Creates a room and seats its host. Null only if ten codes in a row collided. */
async function createRoom(who, look, now, opts = {}) {
  const seat = makeSeat()
  const token = makeToken()
  const player = {
    seat,
    ...newPlayer({
      name: who.name,
      look,
      tokenHash: hashToken(token),
      now,
      owner: who.owner,
      owned: who.owned,
    }),
  }
  // Quick-join seats arrive ready: the room starts itself once a second
  // racer is ready too, nobody has to find the ready button first.
  if (opts.autoReady) player.ready = true
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const code = makeCode((max) => crypto.randomInt(max))
    const room = newRoom(seat, now, opts)
    const { rows } = await dbQuery(
      'INSERT INTO speed_rooms (code, data) VALUES ($1, $2::jsonb) ON CONFLICT (code) DO NOTHING RETURNING code',
      [code, JSON.stringify(room)]
    )
    if (!rows.length) continue
    await upsertPlayer(code, player, -1)
    lastWrite.set(`${code}:${seat}`, now)
    return { code, seat, token, room: snapshotRoom(code, room, [player], now) }
  }
  return null
}

/**
 * Seats `who` in an existing room (or reclaims their seat with its token).
 * Returns { seat, token, resumed, room } or { error, status } / { notFound }
 * / { conflict }. `opts.autoReady` readies a fresh seat (quick-join);
 * `opts.blockOwner` refuses a second seat for an owner already in the room
 * (matchmaking must not seat one account twice and call it two humans).
 */
async function joinRoom(code, who, look, resumeToken, now, opts = {}) {
  let seat = makeSeat()
  let token = makeToken()
  let resumed = false
  const step = await mutateRoom(code, (room, players) => {
    // Housekeeping first: a lobby full of ghosts is not full, and a countdown that
    // has reached its green light is a started race. A public room may also
    // start itself here; then every seat was reset and must be written back.
    const { removed, roomChanged, clearedBots, started } = advanceRoom(room, players, now)
    const housekeeping = {
      saveRoom: roomChanged || removed.length > 0,
      deletes: removed,
      upserts: started ? [...players] : addSeat([], players, clearedBots),
    }
    // Rejoin: the seat's own token (kept in sessionStorage by the client)
    // reclaims the seat in any status — a refresh or a crashed tab mid-race
    // is a return, not a new player. The race clock kept running meanwhile.
    const resumeSeat = seatForToken(players, resumeToken)
    if (resumeSeat) {
      const me = players.find((p) => p.seat === resumeSeat)
      me.lastSeen = now
      // A signed-in return refreshes what the seat may wear; a guest return keeps
      // the look it was seated with (already dressed down when it was stored).
      if (who.owner && who.owner === me.owner) {
        me.owned = [...who.owned]
        me.look = ownedLook(look ?? me.look, who.owned)
      }
      seat = resumeSeat
      token = resumeToken
      resumed = true
      return {
        saveRoom: housekeeping.saveRoom,
        deletes: removed,
        upserts: started ? [...players] : addSeat([me], players, clearedBots),
        room: snapshotRoom(code, room, players, now),
      }
    }
    if (opts.blockOwner && who.owner && players.some((p) => p.owner === who.owner)) {
      return { ...housekeeping, error: 'already', status: 409 }
    }
    if (room.status !== 'lobby') return { ...housekeeping, error: 'started', status: 409 }
    if (players.length >= MAX_PLAYERS) return { ...housekeeping, error: 'full', status: 409 }
    while (players.some((p) => p.seat === seat)) seat = makeSeat()
    const player = {
      seat,
      ...newPlayer({
        name: who.name,
        look,
        tokenHash: hashToken(token),
        now,
        owner: who.owner,
        owned: who.owned,
      }),
    }
    if (opts.autoReady) player.ready = true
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
  if (step.notFound || step.conflict || step.error) return step
  lastWrite.set(`${code}:${seat}`, now)
  return { code, seat, token, resumed, room: step.room }
}

router.post('/create', async (req, res) => {
  try {
    const now = Date.now()
    if (!(await hit(`speedroom:create:${ipOf(req)}`, 10, 600)).ok) {
      return res.status(429).json({ error: 'slow_down' })
    }
    await ensureTables()
    const clientId = typeof req.body?.client_id === 'string' ? req.body.client_id : ''
    const who = await resolveIdentity(req, clientId)
    if (who.error) return res.status(401).json({ error: who.error })
    await sweepOldRooms().catch((error) => console.error('[speedroom] sweep failed', error))
    const made = await createRoom(who, req.body?.look, now)
    if (!made) return res.status(500).json({ error: 'server' })
    return res.json(made)
  } catch (error) {
    console.error('[speedroom] create failed', error)
    res.status(500).json({ error: 'server' })
  }
})

router.post('/join', async (req, res) => {
  try {
    const now = Date.now()
    if (!(await hit(`speedroom:join:${ipOf(req)}`, 40, 600)).ok) {
      return res.status(429).json({ error: 'slow_down' })
    }
    const code = cleanCode(req.body?.code)
    if (!code) return res.status(404).json({ error: 'nocode' })
    await ensureTables()
    const clientId = typeof req.body?.client_id === 'string' ? req.body.client_id : ''
    const who = await resolveIdentity(req, clientId)
    if (who.error) return res.status(401).json({ error: who.error })
    const step = await joinRoom(code, who, req.body?.look, req.body?.token, now)
    if (step.notFound) return res.status(404).json({ error: 'nocode' })
    if (step.conflict) return res.status(409).json({ error: 'busy' })
    if (step.error) return res.status(step.status).json({ error: step.error })
    res.json(step)
  } catch (error) {
    console.error('[speedroom] join failed', error)
    res.status(500).json({ error: 'server' })
  }
})

/**
 * Quick-join: seat the player in a public lobby that is still waiting, or
 * open a new public room (bots on, their preferred track/mode) for the next
 * arrival to match into. Candidates are tried newest-first; one that filled
 * or started in the meantime is skipped, never an error the player sees.
 * Private invite rooms are untouched by matchmaking.
 */
router.post('/quickjoin', async (req, res) => {
  try {
    const now = Date.now()
    if (!(await hit(`speedroom:quickjoin:${ipOf(req)}`, 30, 600)).ok) {
      return res.status(429).json({ error: 'slow_down' })
    }
    await ensureTables()
    const clientId = typeof req.body?.client_id === 'string' ? req.body.client_id : ''
    const who = await resolveIdentity(req, clientId)
    if (who.error) return res.status(401).json({ error: who.error })
    const { rows } = await dbQuery(
      `SELECT code FROM speed_rooms
        WHERE data->>'public' = 'true' AND data->>'status' = 'lobby'
          AND updated_at > now() - interval '10 minutes'
        ORDER BY updated_at DESC LIMIT 8`
    )
    for (const row of rows) {
      const step = await joinRoom(row.code, who, req.body?.look, null, now, {
        autoReady: true,
        blockOwner: true,
      })
      if (step.room) return res.json({ ...step, matched: 'joined' })
      // full / started / already seated / lost a write race: try the next room.
    }
    await sweepOldRooms().catch((error) => console.error('[speedroom] sweep failed', error))
    const made = await createRoom(who, req.body?.look, now, {
      public: true,
      autoReady: true,
      bots: true,
      track: typeof req.body?.track === 'string' ? req.body.track : undefined,
      mode: typeof req.body?.mode === 'string' ? req.body.mode : undefined,
    })
    if (!made) return res.status(500).json({ error: 'server' })
    return res.json({ ...made, matched: 'created' })
  } catch (error) {
    console.error('[speedroom] quickjoin failed', error)
    res.status(500).json({ error: 'server' })
  }
})

/**
 * The season board (legacy shape; the lobby reads /api/speed/season): top 20
 * of the six-week season by total points — online + cup + weekly — plus the
 * caller's row.
 */
router.get('/season', async (req, res) => {
  try {
    await ensureTables()
    if (!(await ensureShopSchema())) return res.status(503).json({ error: 'server' })
    const season = seasonAt()
    const clientId = typeof req.query.client_id === 'string' ? req.query.client_id.trim() : ''
    const { rows } = await dbQuery(
      `SELECT name, points, cup_points, weekly_points, races, wins, client_id,
              (points + cup_points + weekly_points) AS total
         FROM speed_online_season
        WHERE season_key = $1 ORDER BY total DESC, wins DESC, updated_at ASC LIMIT 20`,
      [season.key]
    )
    const top = rows.map((r, i) => ({
      rank: i + 1,
      name: r.name,
      points: Number(r.total),
      online: Number(r.points),
      cup: Number(r.cup_points),
      weekly: Number(r.weekly_points),
      races: Number(r.races),
      wins: Number(r.wins),
      you: clientId !== '' && r.client_id === clientId,
    }))
    let mine = null
    if (clientId.length >= 6 && clientId.length <= 80) {
      const own = await dbQuery(
        `SELECT name, points, cup_points, weekly_points, races, wins,
                (points + cup_points + weekly_points) AS total
           FROM speed_online_season WHERE season_key = $1 AND client_id = $2`,
        [season.key, clientId]
      )
      if (own.rows[0]) {
        const ahead = await dbQuery(
          `SELECT count(*)::int AS n FROM speed_online_season
            WHERE season_key = $1 AND ((points + cup_points + weekly_points) > $2
              OR ((points + cup_points + weekly_points) = $2 AND wins > $3))`,
          [season.key, Number(own.rows[0].total), Number(own.rows[0].wins)]
        )
        mine = {
          rank: ahead.rows[0].n + 1,
          name: own.rows[0].name,
          points: Number(own.rows[0].total),
          online: Number(own.rows[0].points),
          cup: Number(own.rows[0].cup_points),
          weekly: Number(own.rows[0].weekly_points),
          races: Number(own.rows[0].races),
          wins: Number(own.rows[0].wins),
        }
      }
    }
    res.json({ season: season.key, index: season.index, starts_at: season.start, ends_at: season.end, top, mine })
  } catch (error) {
    console.error('[speedroom] season failed', error)
    res.status(500).json({ error: 'server' })
  }
})

/**
 * Who a seat token belongs to, for the WebSocket relay: it verifies a socket
 * once at hello and then fans snapshots out without touching the database.
 * Read-only on purpose — presence (lastSeen) still comes from the client's
 * own slow HTTP sync, so a relay socket alone can never keep a seat alive.
 */
router.post('/verify', async (req, res) => {
  try {
    const now = Date.now()
    const code = cleanCode(req.body?.code)
    if (!code) return res.status(404).json({ error: 'nocode' })
    if (hitLimit(recent, seatKey('verify', req), 30, 60_000, now)) {
      return res.status(429).json({ error: 'slow_down' })
    }
    await ensureTables()
    const loaded = await loadRoom(code)
    if (!loaded) return res.status(404).json({ error: 'nocode' })
    const seat = seatForToken(loaded.players, req.body?.token)
    if (!seat) return res.status(401).json({ error: 'bad_token' })
    res.json({ seat, room: snapshotRoom(code, loaded.room, loaded.players, now), now })
  } catch (error) {
    console.error('[speedroom] verify failed', error)
    res.status(500).json({ error: 'server' })
  }
})

router.post('/sync', async (req, res) => {
  try {
    const now = Date.now()
    const code = cleanCode(req.body?.code)
    if (!code) return res.status(404).json({ error: 'nocode' })
    if (hitLimit(recent, seatKey('sync', req), 45, 5000, now)) {
      return res.status(429).json({ error: 'slow_down' })
    }
    await ensureTables()
    const step = await mutateRoom(code, (room, players) => {
      const seat = seatForToken(players, req.body?.token)
      if (!seat) return { error: 'bad_token', status: 401 }
      const me = players.find((p) => p.seat === seat)
      me.lastSeen = now
      const first = advanceRoom(room, players, now)
      const ctx = { now, goAt: room.goAt, status: room.status, track: room.track }

      let forceWrite = false
      const wasFinished = Boolean(me.state && me.state.finished)
      const state = cleanState(req.body?.state)
      if (state && acceptState(me.state, me.stateAt, state, ctx)) {
        me.state = state
        me.stateAt = now
        // The finish itself is never throttled: results and claims read it.
        if (state.finished && !wasFinished) forceWrite = true
      }
      // Items only exist in items mode, and the queue rules (position, clock, gap,
      // quota, dedupe) live in acceptItemEvent. An accepted event is written at once,
      // never throttled away.
      const itemEvent = cleanItemEvent(req.body?.itemEvent)
      if (itemEvent && acceptItemEvent(me, itemEvent, { ...ctx, mode: room.mode })) {
        forceWrite = true
      }
      // Bots ride on the host's seat row with its own car: no room-row write, no
      // revision race, every sync. Only the grid fillers the room agreed on are
      // believed. A throttled sync skips the seat write as before; the next sync a
      // beat later carries fresher bots anyway.
      if (
        room.host === seat &&
        (room.status === 'countdown' || room.status === 'racing') &&
        Array.isArray(req.body?.bots)
      ) {
        const bots = cleanBotStates(req.body.bots, me.botStates, me.botAt, {
          ...ctx,
          expectedBots: room.bots ? MAX_PLAYERS - players.length : 0,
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
      // The write throttle (see shouldWriteSeat): most syncs only load and
      // answer; the seat row is written a few times a second, not every beat.
      const throttled = !shouldWriteSeat({
        now,
        lastWriteAt: lastWrite.get(`${code}:${seat}`) || 0,
        status: room.status,
        force: forceWrite,
      })
      // A host takeover clears the new host's bots; that seat is written even when
      // this sync's own seat is throttled, or the old bots would reload next request.
      // An auto-started public race reset every seat, so every seat is written.
      const upserts = first.started || second.started ? [...players] : throttled ? [] : [me]
      addSeat(upserts, players, first.clearedBots)
      addSeat(upserts, players, second.clearedBots)
      return {
        saveRoom: roomChanged,
        deletes: removed,
        upserts,
        wroteSeat: upserts.some((p) => p.seat === seat) ? seat : null,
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
    if (hitLimit(recent, seatKey('action', req), 40, 10_000, now)) {
      return res.status(429).json({ error: 'slow_down' })
    }
    await ensureTables()
    // A look change is dressed against the seat owner's inventory as it is now, not
    // as it was when they sat down. The seat's owner is read first (the token proves
    // the seat); guests and unknown seats need no inventory.
    let owned = new Set()
    if (req.body?.action === 'look') {
      const loaded = await loadRoom(code)
      if (!loaded) return res.status(404).json({ error: 'nocode' })
      const seat = seatForToken(loaded.players, req.body?.token)
      const me = seat && loaded.players.find((p) => p.seat === seat)
      if (me?.owner) owned = await loadOwned(me.owner)
    }
    const seed = crypto.randomInt(0, 2 ** 31)
    const chatId = crypto.randomBytes(6).toString('hex')
    const step = await mutateRoom(code, (room, players) => {
      const seat = seatForToken(players, req.body?.token)
      if (!seat) return { error: 'bad_token', status: 401 }
      const me = players.find((p) => p.seat === seat)
      me.lastSeen = now
      const { removed, roomChanged, clearedBots, started } = advanceRoom(room, players, now)
      const outcome = applyAction(room, players, seat, req.body, now, { seed, chatId, owned })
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
      const resetsAll = started || req.body?.action === 'start' || req.body?.action === 'again'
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

/**
 * Pays an online finish, once. The place is the server's own verified
 * results (states acceptState let in: distance, laps, clock, position),
 * never a claim; the seat token proves the seat and the session proves the
 * owner, and they must be the same player. Exactly once per room race via
 * the speed_online_claims primary key, inside a daily Gold cap and a daily
 * counted-race allowance, all in one statement. Bots-only rooms, guest
 * fields and DNFs pay nothing (see lib/speedRewards.js).
 */
router.post('/claim', async (req, res) => {
  try {
    const now = Date.now()
    const code = cleanCode(req.body?.code)
    if (!code) return res.status(404).json({ error: 'nocode' })
    const clientId = typeof req.body?.client_id === 'string' ? req.body.client_id.trim() : ''
    if (clientId.length < 6 || clientId.length > 80) return res.status(400).json({ error: 'invalid_client_id' })
    if (!(await hit(`speedroom:claim:${ipOf(req)}:${code}`, 20, 60)).ok) {
      return res.status(429).json({ error: 'slow_down' })
    }
    await ensureTables()
    if (!(await ensureShopSchema())) return res.status(503).json({ error: 'server' })
    const { ok, error } = await authorise(req, clientId)
    if (!ok) return res.status(401).json({ error })

    let mine = null
    let raceKey = null
    let distinctOwners = 0
    const step = await mutateRoom(code, (room, players) => {
      const seat = seatForToken(players, req.body?.token)
      if (!seat) return { error: 'bad_token', status: 401 }
      const { removed, roomChanged, clearedBots, started } = advanceRoom(room, players, now)
      const housekeeping = {
        saveRoom: roomChanged || removed.length > 0,
        deletes: removed,
        upserts: started ? [...players] : addSeat([], players, clearedBots),
      }
      if (room.status !== 'done') return { ...housekeeping, error: 'not_done', status: 409 }
      raceKey = raceKeyOf(code, room)
      distinctOwners = new Set(players.map((p) => p.owner).filter(Boolean)).size
      mine = verifiedResults(room, players).find((r) => r.seat === seat) || null
      if (!mine || mine.owner !== clientId) return { ...housekeeping, error: 'not_owner', status: 403 }
      return housekeeping
    })
    if (step.notFound) return res.status(404).json({ error: 'nocode' })
    if (step.conflict) return res.status(409).json({ error: 'busy' })
    if (step.error) return res.status(step.status).json({ error: step.error })
    if (!mine || !raceKey) return res.status(409).json({ error: 'not_done' })

    const prize = onlinePrize({ track: mine.track, place: mine.place, humans: distinctOwners, finished: mine.finished })
    const win = mine.place === 1 && mine.finished
    // Season points and car mastery ride the same exactly-once claim: they
    // count a verified finish against another signed-in racer even when the
    // daily Gold cap is already full (points are pride, not currency).
    const points = seasonPoints({ place: mine.place, humans: distinctOwners, finished: mine.finished })
    const xpWanted = 15 + (win ? 15 : 0)
    const today = new Date().toISOString().slice(0, 10)
    const season = seasonAt()
    const { rows } = await dbQuery(
      `WITH claim AS (
         INSERT INTO speed_online_claims (race_key, client_id, place, gold)
         VALUES ($1, $2, $3, 0)
         ON CONFLICT (race_key, client_id) DO NOTHING
         RETURNING race_key
       ),
       racecap AS (
         INSERT INTO runner_rate AS r (key, window_start, n, last_grant)
         SELECT $10, NOW(), 1, 1 FROM claim WHERE $4::int > 0
         ON CONFLICT (key) DO UPDATE SET
           last_grant = CASE WHEN r.n < $11::int THEN 1 ELSE 0 END,
           n = LEAST(r.n + 1, $11::int)
         RETURNING last_grant
       ),
       counted AS (
         SELECT EXISTS (SELECT 1 FROM claim)
           AND COALESCE((SELECT last_grant FROM racecap), 0) > 0 AS ok
       ),
       race AS (
         INSERT INTO speed_races (client_id, track, mode, place, total)
         SELECT $2, $12, 'online', $3, $13 FROM counted WHERE counted.ok
         RETURNING id
       ),
       goldcap AS (
         INSERT INTO runner_rate AS r (key, window_start, n, last_grant)
         SELECT $5, NOW(), LEAST($4::int, $6::int), LEAST($4::int, $6::int) FROM counted WHERE counted.ok
         ON CONFLICT (key) DO UPDATE SET
           last_grant = LEAST(r.n + $4::int, $6::int) - r.n,
           n = LEAST(r.n + $4::int, $6::int)
         RETURNING last_grant
       ),
       paid AS (
         INSERT INTO runner_profiles (client_id, name, bank)
         SELECT $2, 'Runner', last_grant::bigint FROM goldcap WHERE last_grant > 0
         ON CONFLICT (client_id) DO UPDATE SET bank = runner_profiles.bank + EXCLUDED.bank, updated_at = NOW()
         RETURNING bank
       ),
       led AS (
         INSERT INTO runner_ledger (client_id, delta, reason, balance)
         SELECT $2, (SELECT last_grant FROM goldcap)::bigint, $7, bank FROM paid
         RETURNING id
       ),
       xpcap AS (
         INSERT INTO runner_rate AS r (key, window_start, n, last_grant)
         SELECT $8, NOW(), LEAST($14::int, 3000), LEAST($14::int, 3000) FROM counted WHERE counted.ok
         ON CONFLICT (key) DO UPDATE SET
           last_grant = LEAST(r.n + $14::int, 3000) - r.n,
           n = LEAST(r.n + $14::int, 3000)
         RETURNING last_grant
       ),
       seasonxp AS (
         INSERT INTO runner_season_xp (client_id, season_key, xp)
         SELECT $2, $9, last_grant FROM xpcap WHERE last_grant > 0
         ON CONFLICT (client_id, season_key) DO UPDATE SET xp = runner_season_xp.xp + EXCLUDED.xp
         RETURNING xp
       ),
       seasonpts AS (
         INSERT INTO speed_online_season (season_key, client_id, name, points, races, wins)
         SELECT $15, $2, $17, $16::int, 1, $19::int FROM claim WHERE $16::int > 0
         ON CONFLICT (season_key, client_id) DO UPDATE SET
           name = EXCLUDED.name,
           points = speed_online_season.points + EXCLUDED.points,
           races = speed_online_season.races + 1,
           wins = speed_online_season.wins + EXCLUDED.wins,
           updated_at = NOW()
         RETURNING points
       ),
       mastery AS (
         INSERT INTO speed_car_mastery (client_id, car, races, wins, drift_points)
         SELECT $2, $18::text, 1, $19::int, 0 FROM claim WHERE $16::int > 0 AND $18::text IS NOT NULL
         ON CONFLICT (client_id, car) DO UPDATE SET
           races = speed_car_mastery.races + 1,
           wins = speed_car_mastery.wins + EXCLUDED.wins,
           updated_at = NOW()
         RETURNING races
       )
       SELECT EXISTS (SELECT 1 FROM claim) AS claimed,
              (SELECT ok FROM counted) AS counted,
              COALESCE((SELECT last_grant FROM goldcap), 0) AS gold,
              COALESCE((SELECT last_grant FROM xpcap), 0) AS xp,
              (SELECT xp FROM seasonxp) AS season_xp,
              (SELECT bank FROM paid) AS bank,
              COALESCE((SELECT points FROM seasonpts), 0) AS season_points`,
      [
        raceKey, clientId, mine.place, prize,
        `speedonlinegold:${clientId}:${today}`, ONLINE_GOLD_PER_DAY, `speed:online:${mine.place}`,
        `xp:${clientId}:${today}`, season.key,
        `speedonlineraces:${clientId}:${today}`, ONLINE_RACES_PER_DAY,
        mine.track, mine.humans, xpWanted,
        season.key, points, String(mine.name || 'Racer').slice(0, 24), mine.car || null, win ? 1 : 0,
      ]
    )
    const out = rows[0] || {}
    if (!out.claimed) {
      const prior = await dbQuery(
        'SELECT gold FROM speed_online_claims WHERE race_key = $1 AND client_id = $2',
        [raceKey, clientId]
      )
      return res.json({ counted: false, reason: 'already_claimed', place: mine.place, prize, gold: Number(prior.rows[0]?.gold ?? 0), xp: 0, seasonPoints: 0 })
    }
    // Record what was actually paid on the claim row, so a repeated claim
    // can echo it. A separate statement: an UPDATE inside the claim statement
    // cannot see the row its sibling CTE just inserted.
    if (Number(out.gold ?? 0) > 0) {
      await dbQuery('UPDATE speed_online_claims SET gold = $3 WHERE race_key = $1 AND client_id = $2', [raceKey, clientId, Number(out.gold)])
    }
    if (prize === 0) {
      return res.json({
        counted: false,
        reason: !mine.finished ? 'dnf' : 'needs_humans',
        place: mine.place, prize: 0, gold: 0, xp: 0, seasonPoints: 0,
      })
    }
    if (!out.counted) {
      return res.json({ counted: false, reason: 'daily_limit', place: mine.place, prize, gold: 0, xp: 0, seasonPoints: points })
    }
    const xp = Number(out.xp ?? 0)
    const seasonXp = out.season_xp === null || out.season_xp === undefined ? null : Number(out.season_xp)
    res.json({
      counted: true,
      win,
      place: mine.place,
      prize,
      gold: Number(out.gold ?? 0),
      xp,
      level: seasonXp === null ? null : seasonLevel(seasonXp, season),
      bank: out.bank === null || out.bank === undefined ? null : Number(out.bank),
      seasonPoints: points,
    })
  } catch (error) {
    console.error('[speedroom] claim failed', error)
    res.status(500).json({ error: 'server' })
  }
})

module.exports = router
