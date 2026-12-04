// One check for every owner-only route (summary of events, reports, held runs). The key is the
// ANALYTICS_ADMIN_KEY environment variable. Without it the routes do not exist at all.
const { timingSafeEqual } = require('node:crypto')

/** 'off' when no key is configured, 'bad' for a missing or wrong key, 'ok' otherwise. */
function adminState(req) {
  const secret = process.env.ANALYTICS_ADMIN_KEY
  if (!secret) return 'off'
  const header = String(req.headers?.authorization ?? '').replace(/^Bearer\s+/i, '') || String(req.headers?.['x-admin-key'] ?? '')
  const given = header || String(req.query?.key ?? req.body?.key ?? '')
  const a = Buffer.from(given)
  const b = Buffer.from(secret)
  return a.length === b.length && timingSafeEqual(a, b) ? 'ok' : 'bad'
}

/** Express guard: sends the right answer itself and returns false when the caller may not continue. */
function requireAdmin(req, res) {
  const state = adminState(req)
  if (state === 'off') res.status(404).json({ error: 'not_found' })
  else if (state === 'bad') res.status(403).json({ error: 'forbidden' })
  return state === 'ok'
}

module.exports = { adminState, requireAdmin }
