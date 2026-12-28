// Your data: delete the account and everything tied to it.
//
//   POST /api/privacy/delete   { client_id, confirm: 'DELETE' }
//
// Removes the profile, runs, tickets, inventory, claims, experience, ghost, gifts, team seat, the
// sign-in account and its sessions. Money records (the Gold ledger, purchases and top-ups) must be
// kept, so they stay but lose the link to the person: the client id becomes an opaque "deleted:" id.
const { Router } = require('express')
const { dbQuery } = require('../db/client')
const { authorise } = require('../db/session')
const { ensureShopSchema } = require('../db/ensure')
const { hit } = require('../lib/limits')

const router = Router()
router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store')
  next()
})

/** Every table that holds something about one client id: [table, column]. */
const OWNED = [
  ['runner_runs', 'client_id'],
  ['runner_tickets', 'client_id'],
  ['runner_inventory', 'client_id'],
  ['runner_claims', 'client_id'],
  ['runner_season_xp', 'client_id'],
  ['runner_hero_xp', 'client_id'],
  ['runner_ghosts', 'client_id'],
  ['runner_hero_costume', 'client_id'],
  ['runner_hero_slots', 'client_id'],
  ['runner_gifts', 'to_client'],
  ['runner_gifts', 'from_client'],
  ['runner_reports', 'reporter'],
  ['players', 'client_id'],
  ['runs', 'client_id'],
  ['runner_profiles', 'client_id'],
]
/** Financial records: kept, but made anonymous. */
const ANONYMISED = [
  ['runner_ledger', 'client_id'],
  ['runner_purchases', 'client_id'],
  ['runner_topups', 'client_id'],
  ['payment_orders', 'client_id'],
]

router.post('/delete', async (req, res) => {
  const clientId = String(req.body?.client_id ?? '').trim()
  if (clientId.length < 6 || clientId.length > 80 || req.body?.confirm !== 'DELETE') return res.status(400).json({ error: 'confirm_required' })
  try {
    if (!(await ensureShopSchema())) return res.status(503).json({ error: 'privacy_unavailable' })
    const auth = await authorise(req, clientId)
    if (!auth.ok) return res.status(401).json({ error: auth.error })
    if (!(await hit(`delete:${clientId}`, 3, 86_400)).ok) return res.status(429).json({ error: 'slow_down' })

    // Leave the team first so it is handed on (or closed) the way "leave" does.
    const seat = await dbQuery('SELECT team_id FROM runner_team_members WHERE client_id = $1', [clientId])
    if (seat.rows[0]) {
      const teamId = seat.rows[0].team_id
      await dbQuery('DELETE FROM runner_team_members WHERE client_id = $1', [clientId])
      const left = await dbQuery('SELECT COUNT(*)::int AS n FROM runner_team_members WHERE team_id = $1', [teamId])
      if (left.rows[0].n === 0) await dbQuery('DELETE FROM runner_teams WHERE id = $1', [teamId])
      else
        await dbQuery(
          `UPDATE runner_teams SET owner = (SELECT client_id FROM runner_team_members WHERE team_id = $1 ORDER BY joined_at ASC LIMIT 1)
            WHERE id = $1 AND owner = $2`,
          [teamId, clientId]
        )
    }
    const opaque = `deleted:${(await dbQuery(`SELECT substr(md5($1 || now()::text), 1, 12) AS id`, [clientId])).rows[0].id}`
    for (const [table, column] of ANONYMISED) await dbQuery(`UPDATE ${table} SET ${column} = $2 WHERE ${column} = $1`, [clientId, opaque]).catch(() => undefined)
    for (const [table, column] of OWNED) await dbQuery(`DELETE FROM ${table} WHERE ${column} = $1`, [clientId]).catch(() => undefined)
    await dbQuery('DELETE FROM runner_rate WHERE key LIKE $1', [`%:${clientId}%`]).catch(() => undefined)

    // The sign-in account and its sessions (wallet clients are "arc:<address>").
    const address = clientId.startsWith('arc:') ? clientId.slice(4) : null
    if (address) {
      const account = await dbQuery('SELECT id FROM arc_accounts WHERE LOWER(address) = LOWER($1)', [address])
      if (account.rows[0]) {
        await dbQuery('DELETE FROM arc_sessions WHERE account_id = $1', [account.rows[0].id])
        await dbQuery('DELETE FROM arc_accounts WHERE id = $1', [account.rows[0].id])
      }
      await dbQuery('DELETE FROM arc_challenges WHERE LOWER(address) = LOWER($1)', [address]).catch(() => undefined)
    }
    res.json({ deleted: true })
  } catch (error) {
    console.error('[privacy] delete failed', error)
    res.status(500).json({ error: 'delete_failed' })
  }
})

module.exports = router
