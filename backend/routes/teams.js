// Teams: a small crew that runs together toward a weekly coin goal.
//
//   GET  /api/teams?client_id=…   → { team, top }  (your team with its members, and the best teams this week)
//   POST /api/teams/create        { client_id, name }
//   POST /api/teams/join          { client_id, code }
//   POST /api/teams/leave         { client_id }
//   POST /api/teams/claim         { client_id }    (the weekly team reward, once the goal is reached)
const { Router } = require('express')
const { randomInt } = require('node:crypto')
const { dbQuery } = require('../db/client')
const { authorise } = require('../db/session')
const { ensureShopSchema } = require('../db/ensure')
const { grantItems, payGold } = require('../lib/inventory')
const { communityWeek } = require('../lib/seasons')
const { hit } = require('../lib/limits')
const { nameBlocked } = require('../lib/moderation')

const router = Router()
router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store')
  next()
})

const MAX_MEMBERS = 20
/** Coins the whole team must collect in a week; every member who ran that week gets the reward. */
const TEAM_GOAL = 40_000
const TEAM_REWARD = { gold: 1500, items: [{ item: 'shield', qty: 2 }] }
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

const cleanClientId = (value) => {
  const id = String(value ?? '').trim()
  return id.length >= 6 && id.length <= 80 ? id : null
}
const cleanTeamName = (value) => String(value ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 20)
const makeCode = () => Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('')

async function myTeamId(clientId) {
  const { rows } = await dbQuery('SELECT team_id FROM runner_team_members WHERE client_id = $1', [clientId])
  return rows[0]?.team_id ?? null
}

/** Coins each member collected on verified runs since Monday. */
async function weekCoins(teamId, weekStart) {
  const { rows } = await dbQuery(
    `SELECT m.client_id, COALESCE(p.name, 'Runner') AS name, t.owner = m.client_id AS is_owner,
            COALESCE((SELECT SUM(r.coins) FROM runner_runs r WHERE r.client_id = m.client_id AND r.verified = true AND r.created_at >= $2), 0)::bigint AS coins
       FROM runner_team_members m
       JOIN runner_teams t ON t.id = m.team_id
       LEFT JOIN runner_profiles p ON p.client_id = m.client_id
      WHERE m.team_id = $1
      ORDER BY coins DESC, m.joined_at ASC`,
    [teamId, new Date(weekStart)]
  )
  return rows.map((r) => ({ name: r.name, coins: Number(r.coins), owner: r.is_owner === true, me: false, clientId: r.client_id }))
}

async function topTeams(weekStart) {
  const { rows } = await dbQuery(
    `SELECT t.id, t.name, COUNT(DISTINCT m.client_id)::int AS members,
            COALESCE(SUM(r.coins) FILTER (WHERE r.verified = true AND r.created_at >= $1), 0)::bigint AS coins
       FROM runner_teams t
       JOIN runner_team_members m ON m.team_id = t.id
       LEFT JOIN runner_runs r ON r.client_id = m.client_id
      GROUP BY t.id, t.name
      ORDER BY coins DESC, t.id ASC
      LIMIT 10`,
    [new Date(weekStart)]
  )
  return rows.map((r, i) => ({ rank: i + 1, id: Number(r.id), name: r.name, members: r.members, coins: Number(r.coins) }))
}

async function teamState(clientId) {
  const week = communityWeek()
  const top = await topTeams(week.start)
  const teamId = await myTeamId(clientId)
  if (!teamId) return { team: null, top, goal: TEAM_GOAL, reward: TEAM_REWARD, week: week.key }
  const info = (await dbQuery('SELECT id, name, code, owner FROM runner_teams WHERE id = $1', [teamId])).rows[0]
  const members = await weekCoins(teamId, week.start)
  const total = members.reduce((sum, m) => sum + m.coins, 0)
  const claimed = (await dbQuery('SELECT 1 FROM runner_claims WHERE client_id = $1 AND claim_key = $2', [clientId, `team:${week.key}`])).rows.length > 0
  const mine = members.find((m) => m.clientId === clientId)
  return {
    team: {
      id: Number(info.id),
      name: info.name,
      code: info.code,
      members: members.map(({ clientId: id, ...m }) => ({ ...m, me: id === clientId })),
      weekCoins: total,
      reached: total >= TEAM_GOAL,
      joined: (mine?.coins ?? 0) > 0,
      claimed,
      rank: top.find((t) => t.id === Number(info.id))?.rank ?? null,
    },
    top,
    goal: TEAM_GOAL,
    reward: TEAM_REWARD,
    week: week.key,
  }
}

router.get('/', async (req, res) => {
  const clientId = cleanClientId(req.query.client_id)
  if (!clientId) return res.status(400).json({ error: 'invalid_client_id' })
  try {
    if (!(await ensureShopSchema())) return res.status(503).json({ error: 'teams_unavailable' })
    res.json(await teamState(clientId))
  } catch (error) {
    console.error('[teams] state failed', error)
    res.status(500).json({ error: 'teams_unavailable' })
  }
})

function write(handler) {
  return async (req, res) => {
    const clientId = cleanClientId(req.body?.client_id)
    if (!clientId) return res.status(400).json({ error: 'invalid_client_id' })
    try {
      if (!(await ensureShopSchema())) return res.status(503).json({ error: 'teams_unavailable' })
      const { ok, error } = await authorise(req, clientId)
      if (!ok) return res.status(401).json({ error })
      if (!(await hit(`teams:${clientId}`, 120, 60)).ok) return res.status(429).json({ error: 'slow_down' })
      const outcome = await handler(clientId, req.body ?? {})
      if (outcome?.error) return res.status(outcome.status ?? 400).json({ error: outcome.error })
      res.json({ ...(outcome ?? {}), state: await teamState(clientId) })
    } catch (error) {
      console.error('[teams] write failed', error)
      res.status(500).json({ error: 'team_failed' })
    }
  }
}

router.post(
  '/create',
  write(async (clientId, body) => {
    const name = cleanTeamName(body.name)
    if (name.length < 3) return { error: 'name_too_short' }
    if (nameBlocked(name)) return { error: 'name_not_allowed' }
    // Making and dropping teams over and over only fills the table: a few a day is plenty.
    if (!(await hit(`teams:create:${clientId}`, 3, 86_400)).ok) return { error: 'slow_down', status: 429 }
    if (await myTeamId(clientId)) return { error: 'already_in_team', status: 409 }
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const { rows } = await dbQuery('INSERT INTO runner_teams (name, code, owner) VALUES ($1, $2, $3) RETURNING id', [name, makeCode(), clientId])
        await dbQuery('INSERT INTO runner_team_members (client_id, team_id) VALUES ($1, $2)', [clientId, rows[0].id])
        return { created: name }
      } catch (error) {
        if (error?.code !== '23505') throw error
        // A taken name ends here; a code clash is rare, so try a new code.
        const taken = await dbQuery('SELECT 1 FROM runner_teams WHERE LOWER(name) = LOWER($1)', [name])
        if (taken.rows[0]) return { error: 'name_taken', status: 409 }
      }
    }
    return { error: 'team_failed', status: 500 }
  })
)

router.post(
  '/join',
  write(async (clientId, body) => {
    const code = String(body.code ?? '').trim().toUpperCase()
    if (!/^[A-Z0-9]{6}$/.test(code)) return { error: 'invalid_code' }
    if (await myTeamId(clientId)) return { error: 'already_in_team', status: 409 }
    const { rows } = await dbQuery('SELECT id FROM runner_teams WHERE code = $1', [code])
    if (!rows[0]) return { error: 'no_such_team', status: 404 }
    const { rows: count } = await dbQuery('SELECT COUNT(*)::int AS n FROM runner_team_members WHERE team_id = $1', [rows[0].id])
    if (count[0].n >= MAX_MEMBERS) return { error: 'team_full', status: 409 }
    await dbQuery('INSERT INTO runner_team_members (client_id, team_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [clientId, rows[0].id])
    return { joined: true }
  })
)

router.post(
  '/leave',
  write(async (clientId) => {
    const teamId = await myTeamId(clientId)
    if (!teamId) return { error: 'not_in_team', status: 409 }
    await dbQuery('DELETE FROM runner_team_members WHERE client_id = $1', [clientId])
    const { rows } = await dbQuery('SELECT COUNT(*)::int AS n FROM runner_team_members WHERE team_id = $1', [teamId])
    if (rows[0].n === 0) await dbQuery('DELETE FROM runner_teams WHERE id = $1', [teamId])
    else {
      // The crew keeps going: hand the team to whoever has been in it the longest.
      await dbQuery(
        `UPDATE runner_teams SET owner = (SELECT client_id FROM runner_team_members WHERE team_id = $1 ORDER BY joined_at ASC LIMIT 1)
          WHERE id = $1 AND owner = $2`,
        [teamId, clientId]
      )
    }
    return { left: true }
  })
)

router.post(
  '/claim',
  write(async (clientId) => {
    const state = await teamState(clientId)
    if (!state.team) return { error: 'not_in_team', status: 409 }
    if (!state.team.reached) return { error: 'goal_not_reached' }
    if (!state.team.joined) return { error: 'not_joined' }
    const { rows } = await dbQuery(
      'INSERT INTO runner_claims (client_id, claim_key) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING claim_key',
      [clientId, `team:${state.week}`]
    )
    if (!rows[0]) return { error: 'already_claimed', status: 409 }
    await grantItems(clientId, TEAM_REWARD.items, () => true)
    await payGold(clientId, TEAM_REWARD.gold, `team:${state.week}`)
    return { reward: TEAM_REWARD }
  })
)

module.exports = router
