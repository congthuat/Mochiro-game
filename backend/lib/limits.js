// Rate limits that live in the database, so they hold across every serverless instance (a counter
// in a function's memory only ever sees the share of traffic that function happens to get).
//
//   const { ok } = await hit(`teams:create:${clientId}`, 3, 86_400)   // 3 a day
//
// A counter is one row: a window start and a count. The window restarts when it has run out.
// If the database itself is failing, the limiter lets the request through: a limiter that takes
// the game down is worse than the abuse it prevents (routes that matter still do their own checks).
const { dbQuery } = require('../db/client')
const { ensureShopSchema } = require('../db/ensure')

/** The address a request came from (Vercel puts the real one first in x-forwarded-for). */
function clientIp(req) {
  const forwarded = String(req.headers?.['x-forwarded-for'] || '').split(',')[0].trim()
  return (forwarded || req.socket?.remoteAddress || 'unknown').slice(0, 64)
}

/** Counts one hit on `key`; `ok` is false once the window already held `limit` hits. */
async function hit(key, limit, windowSec) {
  try {
    if (!(await ensureShopSchema())) return { ok: true, n: 0 }
    const { rows } = await dbQuery(
      `INSERT INTO runner_rate AS r (key, window_start, n) VALUES ($1, NOW(), 1)
       ON CONFLICT (key) DO UPDATE SET
         n = CASE WHEN r.window_start < NOW() - make_interval(secs => $2) THEN 1 ELSE r.n + 1 END,
         window_start = CASE WHEN r.window_start < NOW() - make_interval(secs => $2) THEN NOW() ELSE r.window_start END
       RETURNING n`,
      [key, windowSec]
    )
    // Old counters leave on their own: one request in two hundred sweeps a day's worth.
    if (Math.random() < 0.005) await dbQuery(`DELETE FROM runner_rate WHERE window_start < NOW() - INTERVAL '2 days'`).catch(() => undefined)
    const n = Number(rows[0]?.n ?? 1)
    return { ok: n <= limit, n }
  } catch (error) {
    console.error('[limits] check failed, letting the request through', error?.message ?? error)
    return { ok: true, n: 0 }
  }
}

/**
 * Takes up to `amount` from a daily allowance of `cap` (Gold or XP a player can earn in a day) and
 * returns how much was granted. Fails open like `hit`.
 */
async function takeDaily(clientId, what, amount, cap) {
  if (amount <= 0) return 0
  try {
    if (!(await ensureShopSchema())) return amount
    const day = new Date().toISOString().slice(0, 10)
    const { rows } = await dbQuery(
      `WITH old AS (SELECT n FROM runner_rate WHERE key = $1),
       up AS (
         INSERT INTO runner_rate AS r (key, window_start, n) VALUES ($1, NOW(), LEAST($2::int, $3::int))
         ON CONFLICT (key) DO UPDATE SET n = LEAST(r.n + $2::int, $3::int)
         RETURNING n
       )
       SELECT (SELECT n FROM up) AS now_n, COALESCE((SELECT n FROM old), 0) AS was_n`,
      [`${what}:${clientId}:${day}`, Math.round(amount), cap]
    )
    return Math.max(0, Number(rows[0]?.now_n ?? amount) - Number(rows[0]?.was_n ?? 0))
  } catch (error) {
    console.error('[limits] daily allowance failed, granting in full', error?.message ?? error)
    return amount
  }
}

module.exports = { clientIp, hit, takeDaily }
