// Mochiro wallet on Arc testnet: balance, activity, and Arc top-ups paid in testnet USDC.
//
// Same model as the Makoto payment wallet: the player sends native USDC (Arc's gas token,
// 18 decimals) from the wallet they signed in with to the Mochiro treasury, then hands the
// transaction hash to /topup. Nothing is credited on the client's word — the server reads
// the transaction and its receipt straight from Arc and checks, in order:
//
//   • the transaction succeeded on Arc testnet (chain id 5042002);
//   • it came FROM the signed-in account's own address;
//   • it went TO the treasury;
//   • it paid at least the pack's price;
//   • it carries the Mochiro top-up memo in its data field, so a transfer made to the same
//     treasury for anything else (another app, a plain gift) can never be cashed in here;
//   • it is recent (48 h), and it has never been used before (tx hash is the primary key).
//
// The insert of the top-up row, the bank credit and the ledger line happen in ONE statement,
// so a hash can never be marked used without the Arc landing, or credited twice.
const { Router } = require('express')
const { formatEther, parseEther, getAddress, isAddress, toUtf8String } = require('ethers')
const { dbQuery } = require('../db/client')
const { authorise } = require('../db/session')
const { ensureShopSchema } = require('../db/ensure')
const { priceOf, grantsFor, passId } = require('../lib/catalog')
const { seasonAt } = require('../lib/seasons')
const { randomBytes } = require('node:crypto')
const { grantUsdcPurchase } = require('../lib/inventory')
const { giftable, giftFromTx, profileByName } = require('../lib/gifts')

const router = Router()
router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store')
  next()
})

const CHAIN = {
  chainId: 5042002,
  chainHex: '0x4cef52',
  chainName: 'Arc Testnet',
  rpc: 'https://rpc.testnet.arc.io',
  explorer: 'https://explorer.testnet.arc.io',
  faucet: 'https://faucet.circle.com',
  currency: { name: 'USDC', symbol: 'USDC', decimals: 18 },
}
const RPC_URLS = [(process.env.ARC_RPC_URL || '').trim(), CHAIN.rpc].filter(Boolean)

// The owner's Arc treasury (same one the Makoto payment wallet uses). Override per deploy.
const TREASURY = (() => {
  const raw = (process.env.MOCHIRO_TREASURY || process.env.TREASURY_ADDRESS || '').trim()
  return isAddress(raw) ? getAddress(raw) : getAddress('0x16299b74c616994eaecb9b20e37d369d5d62586b')
})()

/** USDC → Arc packs. Bigger packs carry a bonus; prices are whole testnet USDC. */
const PACKS = [
  { id: 'p1', usdc: '1', arc: 2000, bonus: 0 },
  { id: 'p5', usdc: '5', arc: 11000, bonus: 10 },
  { id: 'p10', usdc: '10', arc: 24000, bonus: 20 },
  { id: 'p20', usdc: '20', arc: 52000, bonus: 30 },
]
/**
 * A shop item paid for in USDC rides the same rails as a Gold top-up (same treasury, same memo
 * prefix, same checks on the transaction), with a pack id of "item:<id>" and nothing credited
 * to the bank: the items land in the inventory instead.
 */
/** Hands over a USDC purchase: to the buyer, or to the player a gift is for (the buyer if they are gone). */
async function deliverItem(clientId, pack, hash) {
  if (pack.gift) {
    const to = await profileByName(pack.gift)
    if (to && to.client_id !== clientId) {
      const { rows } = await dbQuery('SELECT name FROM runner_profiles WHERE client_id = $1', [clientId])
      await giftFromTx(clientId, rows[0]?.name ?? 'Runner', to.client_id, pack.item, pack.usdc, hash, '')
      return
    }
  }
  await grantUsdcPurchase(clientId, pack.item, pack.usdc, hash, grantsFor(pack.item))
}

function resolvePack(id) {
  const fixed = PACKS.find((p) => p.id === id)
  if (fixed) return fixed
  const match = /^item:([a-z0-9_]{2,24})$/.exec(String(id ?? ''))
  const price = match ? priceOf(match[1]) : null
  // A Gold-only costume has no USDC price, so it cannot be paid for this way.
  if (price && price.usdc !== null) return { id: `item:${match[1]}`, usdc: price.usdc, arc: 0, bonus: 0, item: match[1] }
  // gift:<item>:<recipient name, URI-encoded>: the same price, delivered to another player.
  const gift = /^gift:([a-z0-9_]{2,24}):([^:]{2,120})$/.exec(String(id ?? ''))
  const giftPrice = gift ? giftable(gift[1]) : null
  if (!giftPrice || giftPrice.usdc === null) return null
  let to = ''
  try {
    to = decodeURIComponent(gift[2])
  } catch {
    return null
  }
  return { id: String(id), usdc: giftPrice.usdc, arc: 0, bonus: 0, item: gift[1], gift: to }
}
const MEMO_PREFIX = 'mochiro-topup:'
const MAX_AGE_S = 48 * 3600

const ORDER_TTL_MS = 48 * 3600_000
const ORDER_ID_RE = /^[0-9a-f]{16}$/

/**
 * The pack an order snapshot delivers. A season pass bought at the end of one
 * season and confirmed after the rollover grants the new season's pass — the
 * old one would unlock nothing. Everything else (a limited costume whose
 * window closed, a price that moved) delivers exactly what was validated.
 */
function packFromOrder(order) {
  let item = order.item ?? null
  if (item && /^pass_s\d+$/.test(item)) item = passId()
  return {
    id: order.pack,
    usdc: String(order.usdc),
    arc: Number(order.arc ?? 0),
    bonus: 0,
    ...(item ? { item } : {}),
    ...(order.gift ? { gift: order.gift } : {}),
  }
}

/** An order is good for a payment mined no later than its expiry. */
const orderExpired = (order, blockTimeS) => blockTimeS * 1000 > new Date(order.expires_at).getTime()

/** The order id a memo carries, or null for a pre-order memo (pack:nonce). */
function memoOrderId(memo) {
  const rest = memo.startsWith(MEMO_PREFIX) ? memo.slice(MEMO_PREFIX.length) : ''
  return ORDER_ID_RE.test(rest) ? rest : null
}

async function loadOrder(orderId) {
  if (!ORDER_ID_RE.test(String(orderId ?? ''))) return null
  const { rows } = await dbQuery('SELECT * FROM payment_orders WHERE order_id = $1', [orderId])
  return rows[0] ?? null
}


// ------------------------------------------------------------------- rpc --
class RpcError extends Error {}

async function rpc(method, params) {
  let lastError = null
  for (const url of RPC_URLS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
          signal: AbortSignal.timeout(10_000),
        })
        if (!response.ok) throw new RpcError(`rpc ${response.status}`)
        const body = await response.json()
        if (body.error) throw new RpcError(body.error.message || 'rpc error')
        return body.result
      } catch (error) {
        lastError = error
        if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 400))
      }
    }
  }
  throw lastError ?? new RpcError('rpc unavailable')
}

async function explorer(path) {
  const response = await fetch(`${CHAIN.explorer}/api/v2/${path}`, { signal: AbortSignal.timeout(10_000) })
  if (!response.ok) throw new Error(`explorer ${response.status}`)
  return response.json()
}

const HASH_RE = /^0x[0-9a-f]{64}$/
const lower = (value) => (typeof value === 'string' ? value.toLowerCase() : '')

function memoOf(input) {
  if (typeof input !== 'string' || input.length < 4 || input === '0x') return ''
  try {
    return toUtf8String(input).slice(0, 80)
  } catch {
    return ''
  }
}

// --------------------------------------------------------------- config --
router.get('/config', (_req, res) => {
  res.json({ ...CHAIN, treasury: TREASURY, packs: PACKS, memoPrefix: MEMO_PREFIX })
})

// --------------------------------------------------------- balance+activity --
// Short cache so a few players opening the panel at once do not hammer the RPC.
const accountCache = new Map()
const ACCOUNT_TTL_MS = 8_000

router.get('/account/:address', async (req, res) => {
  const raw = String(req.params.address || '')
  if (!isAddress(raw)) return res.status(400).json({ error: 'invalid_address' })
  const address = getAddress(raw)
  const key = lower(address)
  const cached = accountCache.get(key)
  if (cached && Date.now() - cached.at < ACCOUNT_TTL_MS && req.query.fresh !== '1') return res.json(cached.value)

  try {
    const [wei, history] = await Promise.all([
      rpc('eth_getBalance', [address, 'latest']),
      explorer(`addresses/${address}/transactions`).catch(() => null),
    ])
    const treasury = lower(TREASURY)
    const txs = (history?.items ?? []).slice(0, 15).map((t) => {
      const from = lower(t.from?.hash)
      const to = lower(t.to?.hash)
      const memo = memoOf(t.raw_input)
      const direction = from === key && to === key ? 'self' : from === key ? 'out' : 'in'
      const types = Array.isArray(t.transaction_types) ? t.transaction_types : []
      const kind =
        memo.startsWith(MEMO_PREFIX) && to === treasury
          ? 'topup'
          : types.includes('contract_call') || types.includes('contract_creation') || t.to?.is_contract
            ? 'contract'
            : 'transfer'
      return {
        hash: t.hash,
        time: t.timestamp,
        from: t.from?.hash ?? null,
        to: t.to?.hash ?? null,
        direction,
        kind,
        method: kind === 'contract' ? t.method ?? null : null,
        value: t.value ? formatEther(BigInt(t.value)) : '0',
        fee: t.fee?.value ? formatEther(BigInt(t.fee.value)) : null,
        ok: t.status === 'ok' || t.result === 'success',
      }
    })
    const value = { address, wei: BigInt(wei).toString(), usdc: formatEther(BigInt(wei)), txs, historyOk: history !== null }
    accountCache.set(key, { at: Date.now(), value })
    if (accountCache.size > 500) accountCache.delete(accountCache.keys().next().value)
    res.json(value)
  } catch (error) {
    console.error('[wallet] account read failed', error?.message ?? error)
    res.status(502).json({ error: 'arc_unreachable' })
  }
})

// ----------------------------------------------------------------- topup --
const cleanClientId = (value) => {
  const id = String(value ?? '').trim()
  return id.length >= 6 && id.length <= 80 ? id : null
}

// Checked BEFORE the player signs anything: a pack the server would refuse after the
// transaction lands (unknown item, Gold-only item, stale season pass) must never be paid for.
// Validating also snapshots the pack into a payment order (48 h): the memo carries the order
// id and /topup delivers from the snapshot, so a season rollover or a closed costume window
// between signing and confirming cannot strand a paid transaction.
router.post('/validate', async (req, res) => {
  const clientId = cleanClientId(req.body?.client_id)
  const pack = resolvePack(req.body?.pack)
  if (!clientId) return res.status(400).json({ error: 'invalid_client_id' })
  if (!pack) return res.status(400).json({ error: 'unknown_pack' })
  try {
    const { ok, error } = await authorise(req, clientId)
    if (!ok) return res.status(401).json({ error })
    if (!(await ensureShopSchema())) return res.status(503).json({ error: 'offline' })
    const orderId = randomBytes(8).toString('hex')
    const expiresAt = new Date(Date.now() + ORDER_TTL_MS)
    await dbQuery(
      `INSERT INTO payment_orders (order_id, client_id, pack, item, gift, usdc, arc, season_key, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [orderId, clientId, pack.id, pack.item ?? null, pack.gift ?? null, pack.usdc, pack.arc, seasonAt().key, expiresAt]
    )
    res.json({ ok: true, pack: pack.id, usdc: pack.usdc, item: pack.item ?? null, orderId, memo: `${MEMO_PREFIX}${orderId}`, expiresAt: expiresAt.toISOString() })
  } catch (error) {
    console.error('[wallet] validate failed', error?.message ?? error)
    res.status(500).json({ error: 'server_error' })
  }
})

router.post('/topup', async (req, res) => {
  const clientId = cleanClientId(req.body?.client_id)
  const hash = lower(String(req.body?.tx_hash ?? '').trim())
  if (!clientId) return res.status(400).json({ error: 'invalid_client_id' })
  if (!HASH_RE.test(hash)) return res.status(400).json({ error: 'invalid_hash' })
  // The pack comes from the payment order snapshot when there is one; the body
  // pack is only the legacy path for payments signed before orders existed.
  let order = null
  let pack = resolvePack(req.body?.pack)

  try {
    const { ok, account, error } = await authorise(req, clientId)
    if (!ok) return res.status(401).json({ error })
    if (await ensureShopSchema()) {
      order = await loadOrder(req.body?.order_id)
      if (order && order.client_id !== clientId) return res.status(409).json({ error: 'order_not_yours' })
      if (order) pack = packFromOrder(order)
    }

    // Already used? Same owner → idempotent success; anyone else → refused.
    const existing = await dbQuery('SELECT client_id, arc FROM runner_topups WHERE tx_hash = $1', [hash])
    if (existing.rows[0]) {
      if (existing.rows[0].client_id !== clientId) return res.status(409).json({ error: 'tx_used' })
      // An item payment that landed but was never granted (a crash in between) is finished here.
      if (!pack && (await ensureShopSchema())) {
        const { rows } = await dbQuery('SELECT * FROM payment_orders WHERE tx_hash = $1', [hash])
        if (rows[0]) pack = packFromOrder(rows[0])
      }
      if (pack?.item && (await ensureShopSchema())) {
        await deliverItem(clientId, pack, hash)
      }
      return res.json({ status: 'confirmed', credited: Number(existing.rows[0].arc), item: pack?.item ?? null, duplicate: true })
    }

    let tx
    let receipt
    try {
      ;[tx, receipt] = await Promise.all([rpc('eth_getTransactionByHash', [hash]), rpc('eth_getTransactionReceipt', [hash])])
    } catch {
      return res.json({ status: 'pending' })
    }
    if (!tx || !receipt) {
      // Arc's RPC forgets old transactions; the explorer still knows them. A payment it has
      // seen long ago can never be credited, so say so instead of leaving the player waiting.
      const known = await explorer(`transactions/${hash}`).catch(() => null)
      const seen = known?.timestamp ? Date.parse(known.timestamp) / 1000 : NaN
      if (Number.isFinite(seen) && Date.now() / 1000 - seen > MAX_AGE_S) return res.status(400).json({ error: 'tx_too_old' })
      return res.json({ status: 'pending' })
    }
    if (receipt.status !== '0x1') return res.status(400).json({ error: 'tx_failed' })
    if (tx.chainId && Number(BigInt(tx.chainId)) !== CHAIN.chainId) return res.status(400).json({ error: 'wrong_chain' })
    if (lower(tx.from) !== lower(account.address)) return res.status(400).json({ error: 'wrong_sender' })
    if (lower(tx.to) !== lower(TREASURY)) return res.status(400).json({ error: 'wrong_recipient' })
    const memo = memoOf(tx.input)
    if (!memo.startsWith(MEMO_PREFIX)) return res.status(400).json({ error: 'no_memo' })
    const memoOrder = memoOrderId(memo)
    if (memoOrder && order?.order_id !== memoOrder) {
      order = await loadOrder(memoOrder)
      if (!order) return res.status(400).json({ error: 'unknown_order' })
      if (order.client_id !== clientId) return res.status(409).json({ error: 'order_not_yours' })
      pack = packFromOrder(order)
    }
    if (!pack) return res.status(400).json({ error: 'unknown_pack' })
    if (BigInt(tx.value) < parseEther(pack.usdc)) return res.status(400).json({ error: 'amount_low' })

    const block = await rpc('eth_getBlockByNumber', [receipt.blockNumber, false]).catch(() => null)
    const blockTime = block?.timestamp ? Number(BigInt(block.timestamp)) : null
    if (blockTime === null) return res.json({ status: 'pending' })
    if (Date.now() / 1000 - blockTime > MAX_AGE_S) return res.status(400).json({ error: 'tx_too_old' })
    if (order && orderExpired(order, blockTime)) return res.status(400).json({ error: 'order_expired' })

    const usdc = formatEther(BigInt(tx.value))
    if (pack.item && !(await ensureShopSchema())) return res.json({ status: 'pending' })
    const { rows } = await dbQuery(
      `WITH t AS (
         INSERT INTO runner_topups (tx_hash, client_id, address, pack, usdc, arc, block_number)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (tx_hash) DO NOTHING
         RETURNING tx_hash
       ), p AS (
         INSERT INTO runner_profiles (client_id, name, bank)
         SELECT $2, 'Runner', $6 FROM t
         ON CONFLICT (client_id) DO UPDATE SET bank = runner_profiles.bank + EXCLUDED.bank, updated_at = NOW()
         RETURNING bank
       ), l AS (
         INSERT INTO runner_ledger (client_id, delta, reason, balance)
         SELECT $2, $6, 'topup:' || $4, (SELECT bank FROM p) FROM t
         RETURNING id
       )
       SELECT (SELECT bank FROM p) AS bank, (SELECT COUNT(*) FROM l) AS logged`,
      [hash, clientId, lower(account.address), pack.id, usdc, pack.arc, Number(BigInt(receipt.blockNumber))]
    )
    if (rows[0]?.bank === null || rows[0]?.bank === undefined) {
      // Lost a race with a second request for the same hash: same owner means it landed.
      const again = await dbQuery('SELECT client_id, arc FROM runner_topups WHERE tx_hash = $1', [hash])
      if (again.rows[0]?.client_id === clientId) return res.json({ status: 'confirmed', credited: Number(again.rows[0].arc), item: pack.item ?? null, duplicate: true })
      return res.status(409).json({ error: 'tx_used' })
    }
    if (order) {
      await dbQuery(
        `UPDATE payment_orders SET status = 'delivered', tx_hash = $2, delivered_at = NOW() WHERE order_id = $1`,
        [order.order_id, hash]
      )
    }
    if (pack.item) await deliverItem(clientId, pack, hash)
    res.json({ status: 'confirmed', credited: pack.arc, item: pack.item ?? null, bank: Number(rows[0].bank) })
  } catch (error) {
    console.error('[wallet] topup failed', error?.message ?? error)
    res.status(500).json({ error: 'server_error' })
  }
})

/** The player's own top-up receipts (newest first). */
router.get('/topups', async (req, res) => {
  const clientId = cleanClientId(req.query.client_id)
  if (!clientId) return res.status(400).json({ error: 'invalid_client_id' })
  try {
    const { ok, error } = await authorise(req, clientId)
    if (!ok) return res.status(401).json({ error })
    const { rows } = await dbQuery(
      `SELECT tx_hash, pack, usdc, arc, created_at FROM runner_topups WHERE client_id = $1 ORDER BY created_at DESC LIMIT 20`,
      [clientId]
    )
    res.json({ topups: rows.map((r) => ({ ...r, arc: Number(r.arc), usdc: String(r.usdc) })) })
  } catch (error) {
    console.error('[wallet] topups failed', error?.message ?? error)
    res.status(500).json({ error: 'server_error' })
  }
})

router.__test = { resolvePack, packFromOrder, orderExpired, memoOrderId }
module.exports = router
