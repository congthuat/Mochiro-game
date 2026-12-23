// Navigation check for the Speed lobby: every door out of the home comes back
// to it, pause/results never leave the game, and an invite link still lands in
// the online room entry. Drives the real SpeedApp through the dev harness.
//   bun add -d puppeteer        (one-off, like speed-shoot.mjs)
//   PORT=5199 BASE_PATH=/ bun run dev   (separate terminal)
//   node scripts/speed-home-check.mjs
import puppeteer from 'puppeteer'
import { mkdirSync } from 'node:fs'

mkdirSync('.browser-check', { recursive: true })

const BASE = process.env.HARNESS_BASE ?? 'http://127.0.0.1:5199'
const browser = await puppeteer.launch({
  headless: 'shell',
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--mute-audio'],
})
const page = await browser.newPage()
await page.setViewport({ width: 1280, height: 720 })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))

let failures = 0
const check = (name, ok) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`)
  if (!ok) failures += 1
}
const has = async (selector) => (await page.$(selector)) !== null
const clickText = async (text) => {
  const clicked = await page.evaluate((needle) => {
    const button = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes(needle))
    if (!button) return false
    button.click()
    return true
  }, text)
  await new Promise((r) => setTimeout(r, 1200))
  return clicked
}
const waitFor = async (selector, timeout = 60000) => {
  try {
    await page.waitForSelector(selector, { timeout })
    return true
  } catch {
    return false
  }
}

try {
await page.goto(`${BASE}/harness.html?screen=home&quality=low`, { waitUntil: 'domcontentloaded', timeout: 90000 })
check('home shows', await waitFor('.ar-sp-home-nav'))
check('home has the Mochiro door', await has('.ar-sp-to-mochiro'))

for (const [label, selector] of [
  ['Đua nhanh', '.ar-sp-track-cards'],
  ['Cài đặt', '.ar-sp-set-group'],
  ['Hướng dẫn chơi', '.ar-sp-help-group'],
  ['Nhiệm vụ hằng ngày', '.ar-sp-panel'],
  ['Bảng xếp hạng', '.ar-sp-seg-3'],
  ['Đua online', '.ar-sp-on-join'],
  ['Gara', '.ar-sp-garage'],
]) {
  check(`open ${label}`, (await clickText(label)) && (await waitFor(selector, 90000)))
  check(`back from ${label} to Speed home`, (await clickText('ảnh Speed')) && (await waitFor('.ar-sp-home-nav', 90000)))
}

// Quality change rebuilds the engine in the lobby and the home still works.
await clickText('Cài đặt')
await clickText('Trung bình')
await new Promise((r) => setTimeout(r, 2500))
check('quality change keeps settings', await has('.ar-sp-set-group'))
await clickText('ảnh Speed')
check('home after quality change', await waitFor('.ar-sp-home-nav', 90000))

// Quick race: pick Neon + items, start, pause, and come back to the Speed home.
await clickText('Đua nhanh')
await clickText('Arc City Neon')
await clickText('Đua đạo cụ')
await clickText('Đua!')
check('race starts (HUD up)', await waitFor('.ar-sp-place', 90000))
await page.keyboard.press('Escape')
check('pause shows', await waitFor('.ar-sp-menu .ar-sp-card', 90000))
const pauseText = await page.evaluate(() => document.querySelector('.ar-sp-menu .ar-sp-card')?.textContent ?? '')
check('pause offers Speed home, not the Mochiro lobby', pauseText.includes('Về sảnh Speed') && !pauseText.includes('Sảnh Mochiro'))
await clickText('Về sảnh Speed')
check('pause returns to Speed home', await waitFor('.ar-sp-home-nav', 90000))

// Portrait phones: the race HUD and touch pad must not overlap at
// 360×740 or 390×844, the flash text must stay on screen, and we keep
// real screenshots of all three sizes as evidence.
const overlapPairs = async () =>
  page.evaluate(() => {
    const selectors = [
      '.ar-sp-place', '.ar-sp-lap', '.ar-sp-minimap', '.ar-sp-drift', '.ar-sp-dash',
      '.ar-sp-item', '.ar-sp-camkey', '.ar-sp-key.is-left', '.ar-sp-key.is-right',
      '.ar-sp-key.is-reset', '.ar-sp-key.is-drift', '.ar-sp-key.is-nitro',
      '.ar-sp-key.is-brake', '.ar-sp-key.is-item',
    ]
    const boxes = selectors
      .map((sel) => {
        const el = document.querySelector(sel)
        if (!el) return null
        const r = el.getBoundingClientRect()
        return r.width && r.height ? { sel, x: r.x, y: r.y, right: r.right, bottom: r.bottom } : null
      })
      .filter(Boolean)
    const bad = []
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const a = boxes[i]
        const b = boxes[j]
        const overlapX = Math.min(a.right, b.right) - Math.max(a.x, b.x)
        const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y)
        if (overlapX > 2 && overlapY > 2) bad.push(`${a.sel} × ${b.sel} (${Math.round(overlapX)}×${Math.round(overlapY)})`)
      }
    }
    return bad
  })
const flashFits = async () =>
  page.evaluate(() => {
    const el = document.createElement('div')
    el.className = 'ar-sp-flash'
    el.dataset.big = '1'
    el.textContent = 'TURBO CỰC ĐẠI — PHUN KÉP NGAY BÂY GIỜ!'
    document.querySelector('.ar-sp')?.appendChild(el)
    const r = el.getBoundingClientRect()
    const fits = r.left >= 0 && r.right <= window.innerWidth
    el.remove()
    return fits
  })

await clickText('Đua nhanh')
await clickText('Đua đạo cụ')
await clickText('Đua!')
check('items race starts for portrait shots', await waitFor('.ar-sp-place', 90000))
await new Promise((r) => setTimeout(r, 2500))
await page.screenshot({ path: '.browser-check/hud-desktop.png' })
check('desktop HUD clusters do not overlap', (await overlapPairs()).length === 0)
for (const [name, width, height] of [['portrait-360x740', 360, 740], ['portrait-390x844', 390, 844]]) {
  // Touch is decided at mount, so each portrait size reloads as a phone and
  // starts its own race — that is also how a real phone arrives here.
  await page.emulate({ viewport: { width, height, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15' })
  await page.goto(`${BASE}/harness.html?screen=quick&quality=low`, { waitUntil: 'domcontentloaded', timeout: 90000 })
  check(`${name}: quick screen`, await waitFor('.ar-sp-quick-go', 90000))
  await clickText('Đua đạo cụ')
  await clickText('Đua!')
  check(`${name}: race starts`, await waitFor('.ar-sp-place', 90000))
  await new Promise((r) => setTimeout(r, 2500))
  const bad = await overlapPairs()
  if (bad.length) console.log('   overlaps:', bad.join('; '))
  check(`${name}: HUD/TouchPad do not overlap`, bad.length === 0)
  check(`${name}: touch pad is up`, await has('.ar-sp-pad'))
  check(`${name}: flash text fits the screen`, await flashFits())
  await page.screenshot({ path: `.browser-check/hud-${name}.png` })
}
await page.keyboard.press('Escape')
await clickText('Về sảnh Speed')
check('portrait race returns to Speed home', await waitFor('.ar-sp-home-nav', 90000))
await page.emulate({ viewport: { width: 1280, height: 720 }, userAgent: 'Mozilla/5.0' })
await page.goto(`${BASE}/harness.html?screen=home&quality=low`, { waitUntil: 'domcontentloaded', timeout: 90000 })
check('desktop home again', await waitFor('.ar-sp-home-nav', 90000))

// Deep link: ?room=CODE lands in the online entry with the code filled in.
await page.goto(`${BASE}/?room=ABC123#/speed`, { waitUntil: 'domcontentloaded', timeout: 90000 })
check('invite link opens online entry', await waitFor('.ar-sp-on-join input', 60000))
const code = await page.evaluate(() => document.querySelector('.ar-sp-on-join input')?.value ?? '')
check('invite code prefilled', code === 'ABC123')
await clickText('Về sảnh Speed')
check('online entry backs to Speed home', await waitFor('.ar-sp-home-nav', 90000))

check('no page errors', errors.length === 0)
if (errors.length) console.log(errors.slice(0, 5).join('\n'))
} catch (error) {
  failures += 1
  console.error('FAIL home check crashed:', error)
} finally {
  // Never leave an orphan Chrome behind, pass or fail.
  await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 10000))])
  const proc = browser.process()
  if (proc && !proc.killed) proc.kill('SIGKILL')
}
process.exit(failures ? 1 : 0)
