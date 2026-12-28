// Inventory writes for the shop. Every grant is one SQL statement so it either happens fully or
// not at all, and a purchase paid for twice (a double tap, a retried request) never grants twice.
const { dbQuery } = require('../db/client')
const { MAX_STACK } = require('./catalog')

/** The grants of a purchase split the way the SQL wants them. */
function splitGrants(grants) {
  return {
    stack: JSON.stringify(grants.filter((g) => g.stack).map(({ item, qty }) => ({ item, qty }))),
    once: JSON.stringify(grants.filter((g) => !g.stack).map(({ item }) => ({ item }))),
  }
}

// The two inserts shared by the Gold and the USDC purchase. `pay` is the CTE that proves the
// purchase went through, so nothing is granted unless it returned a row.
const GRANT_CTES = (payName, stackParam, onceParam, clientParam) => `
  stk AS (
    INSERT INTO runner_inventory (client_id, item_id, qty)
    SELECT ${clientParam}, g.item, g.qty FROM ${payName}, jsonb_to_recordset(${stackParam}::jsonb) AS g(item text, qty int)
    ON CONFLICT (client_id, item_id)
    DO UPDATE SET qty = LEAST(${MAX_STACK}, runner_inventory.qty + EXCLUDED.qty), updated_at = NOW()
    RETURNING 1
  ),
  oncefold AS (
    INSERT INTO runner_inventory (client_id, item_id, qty)
    SELECT ${clientParam}, g.item, 1 FROM ${payName}, jsonb_to_recordset(${onceParam}::jsonb) AS g(item text)
    ON CONFLICT (client_id, item_id) DO NOTHING
    RETURNING 1
  )`

/**
 * Buys `itemId` with Gold. Returns { bank } on success, null when the player cannot pay (or
 * already owns the one-off look). The debit, the grant, the receipt and the ledger line are one
 * statement.
 */
async function buyWithGold(clientId, itemId, gold, grants, ownedGuard) {
  const { stack, once } = splitGrants(grants)
  const { rows } = await dbQuery(
    `WITH pay AS (
       UPDATE runner_profiles SET bank = bank - $2::bigint, updated_at = NOW()
        WHERE client_id = $1 AND bank >= $2::bigint
          AND ($6::text IS NULL OR NOT EXISTS (SELECT 1 FROM runner_inventory WHERE client_id = $1 AND item_id = $6))
       RETURNING bank
     ),${GRANT_CTES('pay', '$3', '$4', '$1')},
     pur AS (
       INSERT INTO runner_purchases (client_id, item_id, qty, currency, gold)
       SELECT $1, $5, 1, 'gold', $2::bigint FROM pay RETURNING id
     ),
     led AS (
       INSERT INTO runner_ledger (client_id, delta, reason, balance)
       SELECT $1, -$2::bigint, 'shop:' || $5, (SELECT bank FROM pay) FROM pay RETURNING id
     )
     SELECT (SELECT bank FROM pay) AS bank`,
    [clientId, gold, stack, once, itemId, ownedGuard]
  )
  const bank = rows[0]?.bank
  return bank === null || bank === undefined ? null : { bank: Number(bank) }
}

/**
 * Grants a purchase paid for in USDC. Idempotent on the transaction hash: the receipt row is
 * the lock, so calling it again for the same payment changes nothing. Returns true when this call
 * granted the items, false when that payment had already been granted.
 */
async function grantUsdcPurchase(clientId, itemId, usdc, txHash, grants) {
  const { stack, once } = splitGrants(grants)
  const { rows } = await dbQuery(
    `WITH pur AS (
       INSERT INTO runner_purchases (client_id, item_id, qty, currency, usdc, tx_hash)
       VALUES ($1, $2, 1, 'usdc', $3, $4)
       ON CONFLICT (tx_hash) DO NOTHING
       RETURNING id
     ),${GRANT_CTES('pur', '$5', '$6', '$1')}
     SELECT (SELECT id FROM pur) AS id`,
    [clientId, itemId, usdc, txHash, stack, once]
  )
  return rows[0]?.id !== null && rows[0]?.id !== undefined
}

/** Takes one of each boost out of the inventory; returns the ones that were really there. One statement. */
async function consumeBoosts(clientId, ids) {
  const unique = [...new Set(ids)]
  if (!unique.length) return []
  const { rows } = await dbQuery(
    `UPDATE runner_inventory SET qty = qty - 1, updated_at = NOW()
      WHERE client_id = $1 AND item_id = ANY($2::text[]) AND qty > 0 RETURNING item_id`,
    [clientId, unique]
  )
  const taken = new Set(rows.map((r) => r.item_id))
  return unique.filter((id) => taken.has(id))
}

/**
 * Puts reward items in the inventory: boosts add up (to the cap), a look is owned once.
 * `items` is [{ item, qty }]; unknown ids are the caller's business. One statement, so a
 * reward is granted whole or not at all.
 */
async function grantItems(clientId, items, isStack) {
  if (!items.length) return
  const { stack, once } = splitGrants(items.map(({ item, qty }) => ({ item, qty, stack: isStack(item) })))
  await dbQuery(
    `WITH stk AS (
       INSERT INTO runner_inventory (client_id, item_id, qty)
       SELECT $1, g.item, g.qty FROM jsonb_to_recordset($2::jsonb) AS g(item text, qty int)
       ON CONFLICT (client_id, item_id)
       DO UPDATE SET qty = LEAST(${MAX_STACK}, runner_inventory.qty + EXCLUDED.qty), updated_at = NOW()
       RETURNING 1
     ), oncefold AS (
       INSERT INTO runner_inventory (client_id, item_id, qty)
       SELECT $1, g.item, 1 FROM jsonb_to_recordset($3::jsonb) AS g(item text)
       ON CONFLICT (client_id, item_id) DO NOTHING
       RETURNING 1
     )
     SELECT 1`,
    [clientId, stack, once]
  )
}

/**
 * Adds Gold to a bank (creating the profile if needed) with its ledger line, in one
 * statement: the bank can never move without the ledger saying why, or the other way
 * round. Returns the new bank.
 */
async function payGold(clientId, gold, reason) {
  const { rows } = await dbQuery(
    `WITH paid AS (
       INSERT INTO runner_profiles (client_id, name, bank) VALUES ($1, 'Runner', $2::bigint)
       ON CONFLICT (client_id) DO UPDATE SET bank = runner_profiles.bank + $2::bigint, updated_at = NOW()
       RETURNING bank
     ), led AS (
       INSERT INTO runner_ledger (client_id, delta, reason, balance)
       SELECT $1, $2::bigint, $3, bank FROM paid RETURNING id
     )
     SELECT bank FROM paid`,
    [clientId, gold, reason]
  )
  return Number(rows[0]?.bank ?? 0)
}

/**
 * Claims a progression reward atomically: the claim row, the items, the Gold and the
 * ledger line are ONE statement, so a database hiccup can never record the claim
 * without paying it (the player would retry into already_claimed and lose the reward).
 * Returns true when this call claimed and paid, false when it was already claimed.
 */
async function claimReward(clientId, key, reward, isStack) {
  const items = (reward.items ?? []).map(({ item, qty }) => ({ item, qty: qty ?? 1, stack: isStack(item) }))
  const { stack, once } = splitGrants(items)
  const gold = Math.max(0, Math.floor(reward.gold ?? 0))
  const { rows } = await dbQuery(
    `WITH claim AS (
       INSERT INTO runner_claims (client_id, claim_key) VALUES ($1, $2)
       ON CONFLICT DO NOTHING RETURNING claim_key
     ),${GRANT_CTES('claim', '$3', '$4', '$1')},
     paid AS (
       INSERT INTO runner_profiles (client_id, name, bank)
       SELECT $1, 'Runner', $5::bigint FROM claim WHERE $5::bigint > 0
       ON CONFLICT (client_id) DO UPDATE SET bank = runner_profiles.bank + $5::bigint, updated_at = NOW()
       RETURNING bank
     ),
     led AS (
       INSERT INTO runner_ledger (client_id, delta, reason, balance)
       SELECT $1, $5::bigint, $6, bank FROM paid RETURNING id
     )
     SELECT EXISTS (SELECT 1 FROM claim) AS claimed`,
    [clientId, key, stack, once, gold, `claim:${key}`]
  )
  return rows[0]?.claimed === true
}

module.exports = { buyWithGold, grantUsdcPurchase, consumeBoosts, grantItems, payGold, claimReward }
