// Gifts: one player pays for an item and another claims it from an inbox.
// Gold gifts are a single atomic statement (debit + gift row + ledger). A USDC gift is created when
// the payment is confirmed, keyed on the transaction hash so it can never be created twice.
const { dbQuery } = require('../db/client')
const { priceOf, grantsFor } = require('./catalog')

const NOTE_MAX = 80
const DAILY_LIMIT = 10

/** Items a player may give: boosts, looks and bundles. The season pass and season rewards stay personal. */
function giftable(itemId) {
  const price = priceOf(itemId)
  return price !== null && price.kind !== 'pass' ? price : null
}

const cleanNote = (value) => String(value ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, NOTE_MAX)

/** The profile a player name belongs to (case-insensitive, exact). */
async function profileByName(name) {
  const clean = String(name ?? '').trim()
  // Every new profile is called "Runner" until its owner picks a name, so that name points at nobody.
  if (clean.length < 2 || clean.length > 40 || clean.toLowerCase() === 'runner') return null
  const { rows } = await dbQuery('SELECT client_id, name FROM runner_profiles WHERE LOWER(name) = LOWER($1) LIMIT 1', [clean])
  return rows[0] ?? null
}

async function sentToday(clientId) {
  const { rows } = await dbQuery(
    `SELECT COUNT(*)::int AS n FROM runner_gifts WHERE from_client = $1 AND created_at > NOW() - INTERVAL '24 hours'`,
    [clientId]
  )
  return rows[0]?.n ?? 0
}

/** Pays `gold` from the sender's bank and leaves the gift in the recipient's inbox. Null if they cannot pay. */
async function sendGoldGift(fromClient, fromName, toClient, itemId, gold, note) {
  const { rows } = await dbQuery(
    `WITH pay AS (
       UPDATE runner_profiles SET bank = bank - $5::bigint, updated_at = NOW()
        WHERE client_id = $1 AND bank >= $5::bigint RETURNING bank
     ),
     gift AS (
       INSERT INTO runner_gifts (from_client, from_name, to_client, item_id, note, currency)
       SELECT $1, $2, $3, $4, $6, 'gold' FROM pay RETURNING id
     ),
     led AS (
       INSERT INTO runner_ledger (client_id, delta, reason, balance)
       SELECT $1, -$5::bigint, 'gift:' || $4, (SELECT bank FROM pay) FROM pay RETURNING id
     )
     SELECT (SELECT bank FROM pay) AS bank, (SELECT id FROM gift) AS id`,
    [fromClient, fromName, toClient, itemId, gold, note]
  )
  const row = rows[0]
  return row?.id ? { id: Number(row.id), bank: Number(row.bank) } : null
}

/** A confirmed USDC payment for a gift. Idempotent on the hash. Returns true when this call created it. */
async function giftFromTx(fromClient, fromName, toClient, itemId, usdc, txHash, note) {
  const { rows } = await dbQuery(
    `WITH pur AS (
       INSERT INTO runner_purchases (client_id, item_id, qty, currency, usdc, tx_hash)
       VALUES ($1, $4, 1, 'usdc', $5, $6) ON CONFLICT (tx_hash) DO NOTHING RETURNING id
     )
     INSERT INTO runner_gifts (from_client, from_name, to_client, item_id, note, currency, tx_hash)
     SELECT $1, $2, $3, $4, $7, 'usdc', $6 FROM pur RETURNING id`,
    [fromClient, fromName, toClient, itemId, usdc, txHash, note]
  )
  return rows.length > 0
}

async function inbox(clientId) {
  const { rows } = await dbQuery(
    `SELECT id, from_name, item_id, note, created_at FROM runner_gifts
      WHERE to_client = $1 AND claimed_at IS NULL ORDER BY id DESC LIMIT 50`,
    [clientId]
  )
  return rows.map((r) => ({ id: Number(r.id), from: r.from_name, item: r.item_id, note: r.note, at: r.created_at }))
}

/** Marks the gift claimed (the lock) and returns what the recipient should receive, or null. */
async function claimGift(clientId, id) {
  const { rows } = await dbQuery(
    `UPDATE runner_gifts SET claimed_at = NOW() WHERE id = $1 AND to_client = $2 AND claimed_at IS NULL RETURNING item_id`,
    [id, clientId]
  )
  const item = rows[0]?.item_id
  return item ? { item, grants: grantsFor(item) ?? [] } : null
}

module.exports = { NOTE_MAX, DAILY_LIMIT, giftable, cleanNote, profileByName, sentToday, sendGoldGift, giftFromTx, inbox, claimGift }
