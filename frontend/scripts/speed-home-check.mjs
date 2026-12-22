// Navigation check for the Speed lobby: every door out of the home comes back
// to it, pause/results never leave the game, and an invite link still lands in
// the online room entry. Drives the real SpeedApp through the dev harness.
//   bun add -d puppeteer        (one-off, like speed-shoot.mjs)
//   PORT=5199 BASE_PATH=/ bun run dev   (separate terminal)
//   node scripts/speed-home-check.mjs
import puppeteer from 'puppeteer'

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

// Deep link: ?room=CODE lands in the online entry with the code filled in.
await page.goto(`${BASE}/?room=ABC123#/speed`, { waitUntil: 'domcontentloaded', timeout: 90000 })
check('invite link opens online entry', await waitFor('.ar-sp-on-join input', 60000))
const code = await page.evaluate(() => document.querySelector('.ar-sp-on-join input')?.value ?? '')
check('invite code prefilled', code === 'ABC123')
await clickText('Về sảnh Speed')
check('online entry backs to Speed home', await waitFor('.ar-sp-home-nav', 90000))

check('no page errors', errors.length === 0)
if (errors.length) console.log(errors.slice(0, 5).join('\n'))
await browser.close()
process.exit(failures ? 1 : 0)
