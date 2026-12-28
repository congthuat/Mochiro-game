// Shared setup for the API tests. They need a real Postgres: set TEST_DATABASE_URL to an empty
// database (CI does) after running `node scripts/migrate.js` on it. Without it the database tests
// are skipped, so `bun test` still works on a laptop with no database.
const url = process.env.TEST_DATABASE_URL || ''
if (url) {
  // The route modules read their database settings when they load, so this has to come first.
  process.env.POSTGRES_URL = url
  delete process.env.DATABASE_URL
}

const { createRequire } = require('node:module')
const req = createRequire(__filename)

exports.enabled = Boolean(url)

/** An Express app with the game's routes mounted the way the platform mounts them (/api/<file>). */
exports.startApp = async function startApp() {
  const express = req('express')
  const app = express()
  app.use(express.json({ limit: '200kb' }))
  const routes = ['auth', 'economy', 'runner', 'shop', 'gifts', 'teams', 'progress', 'ghosts', 'events', 'reports', 'privacy', 'review', 'speed', 'speedroom', 'friends', 'wallet']
  for (const name of routes) app.use(`/api/${name}`, req(`../routes/${name}`))
  // Sign-in challenges are rationed per address; a test database starts every run clean.
  await req('../db/client').dbQuery('DELETE FROM arc_challenges')
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s))
  })
  const base = `http://127.0.0.1:${server.address().port}`
  return { base, close: () => server.close() }
}

/** Signs a fresh random wallet in and returns what a client needs to call the write routes. */
exports.newPlayer = async function newPlayer(base, name) {
  const { Wallet } = req('ethers')
  const { dbQuery } = req('../db/client')
  const wallet = Wallet.createRandom()
  const call = async (path, body, token) => {
    const response = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
    return { status: response.status, body: await response.json().catch(() => null) }
  }
  const nonce = (await call('/api/auth/nonce', { address: wallet.address })).body
  const verified = (await call('/api/auth/verify', { address: wallet.address, message: nonce.message, signature: await wallet.signMessage(nonce.message) })).body
  const clientId = `arc:${wallet.address.toLowerCase()}`
  await call('/api/economy/daily', { client_id: clientId }, verified.token)
  const uniqueName = `${name}${Math.floor(Math.random() * 90000 + 10000)}`
  await dbQuery('UPDATE runner_profiles SET name = $2, bank = 20000 WHERE client_id = $1', [clientId, uniqueName])
  return {
    clientId,
    name: uniqueName,
    token: verified.token,
    post: (path, body) => call(path, { client_id: clientId, ...body }, verified.token),
    get: (path) => call(path, null, verified.token),
    sql: (text, params) => dbQuery(text, params),
  }
}
