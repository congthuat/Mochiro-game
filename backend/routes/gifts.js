// Gifts between players.
//
//   GET  /api/gifts/lookup?name=…   → { exists, name }          (is there a player with that name?)
//   GET  /api/gifts?client_id=…     → { inbox, sentToday, limit } (what is waiting for you)
//   POST /api/gifts/send            { client_id, to_name, item, note }  (pays in Gold)
//   POST /api/gifts/claim           { client_id, id }
// A gift paid for in USDC arrives through the wallet confirmation (routes/wallet.js).
const { Router } = require('express')
const { dbQuery } = require('../db/client')
const { authorise } = require('../db/session')
const { ensureShopSchema } = require('../db/ensure')
const { BOOST_IDS } = require('../lib/catalog')
const { grantItems } = require('../lib/inventory')
const G = require('../lib/gifts')
const { hit } = require('../lib/limits')
const { textBlocked } = require('../lib/moderation')

const router = Router()
router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store')
  next()
})

const cleanClientId = (value) => {
  const id = String(value ?? '').trim()
  return id.length >= 6 && id.length <= 80 ? id : null
}
const isStack = (item) => BOOST_IDS.includes(item)

router.get('/lookup', async (req, res) => {
  try {
    const found = await G.profileByName(req.query.name)
    res.json({ exists: Boolean(found), name: found?.name ?? null })
  } catch (error) {
    console.error('[gifts] lookup failed', error)
    res.status(500).json({ error: 'lookup_failed' })
  }
})

router.get('/', async (req, res) => {
  const clientId = cleanClientId(req.query.client_id)
  if (!clientId) return res.status(400).json({ error: 'invalid_client_id' })
  try {
    if (!(await ensureShopSchema())) return res.json({ inbox: [], sentToday: 0, limit: G.DAILY_LIMIT })
    res.json({ inbox: await G.inbox(clientId), sentToday: await G.sentToday(clientId), limit: G.DAILY_LIMIT })
  } catch (error) {
    console.error('[gifts] inbox failed', error)
    res.status(500).json({ error: 'gifts_unavailable' })
  }
})

router.post('/send', async (req, res) => {
  const clientId = cleanClientId(req.body?.client_id)
  if (!clientId) return res.status(400).json({ error: 'invalid_client_id' })
  try {
    if (!(await ensureShopSchema())) return res.status(503).json({ error: 'gifts_unavailable' })
    const { ok, error } = await authorise(req, clientId)
    if (!ok) return res.status(401).json({ error })
    if (!(await hit(`gift:send:${clientId}`, 30, 3600)).ok) return res.status(429).json({ error: 'slow_down' })
    const item = String(req.body?.item ?? '')
    const note = G.cleanNote(req.body?.note)
    if (textBlocked(note)) return res.status(400).json({ error: 'note_not_allowed' })
    const price = G.giftable(item)
    if (!price) return res.status(400).json({ error: 'not_giftable' })
    // A gift paid in Gold needs a Gold price: an epic or legendary costume is a USDC gift only.
    if (price.gold === null) return res.status(400).json({ error: 'usdc_only' })
    const to = await G.profileByName(req.body?.to_name)
    if (!to) return res.status(404).json({ error: 'no_such_player' })
    if (to.client_id === clientId) return res.status(400).json({ error: 'not_yourself' })
    if ((await G.sentToday(clientId)) >= G.DAILY_LIMIT) return res.status(429).json({ error: 'daily_limit' })
    const { rows } = await dbQuery('SELECT name FROM runner_profiles WHERE client_id = $1', [clientId])
    const fromName = rows[0]?.name ?? 'Runner'
    const sent = await G.sendGoldGift(clientId, fromName, to.client_id, item, price.gold, note)
    if (!sent) return res.status(402).json({ error: 'not_enough_coins' })
    res.json({ sent: item, to: to.name, bank: sent.bank })
  } catch (error) {
    console.error('[gifts] send failed', error)
    res.status(500).json({ error: 'gift_failed' })
  }
})

router.post('/claim', async (req, res) => {
  const clientId = cleanClientId(req.body?.client_id)
  if (!clientId) return res.status(400).json({ error: 'invalid_client_id' })
  try {
    if (!(await ensureShopSchema())) return res.status(503).json({ error: 'gifts_unavailable' })
    const { ok, error } = await authorise(req, clientId)
    if (!ok) return res.status(401).json({ error })
    if (!(await hit(`gift:claim:${clientId}`, 60, 60)).ok) return res.status(429).json({ error: 'slow_down' })
    const claimed = await G.claimGift(clientId, Number(req.body?.id))
    if (!claimed) return res.status(409).json({ error: 'already_claimed' })
    await grantItems(clientId, claimed.grants.map(({ item, qty }) => ({ item, qty })), isStack)
    res.json({ claimed: claimed.item, inbox: await G.inbox(clientId) })
  } catch (error) {
    console.error('[gifts] claim failed', error)
    res.status(500).json({ error: 'claim_failed' })
  }
})

module.exports = router
