// Screenshot the real game through the dev harness (frontend/harness.html).
// No cockpit/visual change ships without looking at these pictures — the
// 2026-12-22 cockpit shipped twice on projection numbers alone and the user
// sent both back. One-off setup, like the other browser checks:
//   bun add -d puppeteer        # downloads a headless Chrome build
//   PORT=5199 BASE_PATH=/ bun run dev   (separate terminal)
// Usage: node scripts/speed-shoot.mjs <outDir> <name>=<query>[@WxH] [...]
//   node scripts/speed-shoot.mjs shots "sakura=track=sakura&car=hayate&camera=cockpit&quality=low&kind=trial&at=6"
//   node scripts/speed-shoot.mjs shots "phone=track=sakura&camera=cockpit@390x844"
import puppeteer from 'puppeteer'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const [outDir, ...specs] = process.argv.slice(2)
if (!outDir || specs.length === 0) {
  console.error('usage: node shoot.mjs <outDir> <name>=<query>[@WxH] [...]')
  process.exit(2)
}
mkdirSync(outDir, { recursive: true })
const BASE = process.env.HARNESS_BASE ?? 'http://127.0.0.1:5199'

const browser = await puppeteer.launch({
  headless: 'shell',
  protocolTimeout: 300000,
  args: [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--enable-unsafe-swiftshader',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--mute-audio',
  ],
})

for (const spec of specs) {
  const eq = spec.indexOf('=')
  const name = spec.slice(0, eq)
  let query = spec.slice(eq + 1)
  let width = 1280
  let height = 720
  const at = query.match(/@(\d+)x(\d+)$/)
  if (at) {
    width = Number(at[1])
    height = Number(at[2])
    query = query.slice(0, at.index)
  }
  const page = await browser.newPage()
  await page.setViewport({ width, height, deviceScaleFactor: 1 })
  const errors = []
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  const url = `${BASE}/harness.html?${query}`
  const t0 = Date.now()
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 90000 })
  const minKmh = Number(new URLSearchParams(query).get('minKmh') ?? '90')
  try {
    await page.waitForFunction((k) => window.__harness?.ready(k), { timeout: 120000, polling: 500 }, minKmh)
  } catch {
    console.log(`  ! ${name}: ready() timed out, shooting anyway`)
  }
  // Back to real time so the cluster and HUD numbers can be compared, then
  // let models/textures settle and the camera blend finish.
  await page.evaluate(() => {
    if (window.__harness?.game) window.__harness.game.timeScale = 1
  })
  await new Promise((r) => setTimeout(r, 2500))
  const hud = await page.evaluate(() => {
    const h = window.__harness?.hud()
    return h ? { kmh: h.kmh, place: h.place, phase: h.phase, camera: h.camera, track: h.track, count: h.count, time: h.time } : null
  })
  const path = resolve(outDir, `${name}.png`)
  await page.screenshot({ path })
  console.log(`${name}: ${path} hud=${JSON.stringify(hud)} ${Date.now() - t0}ms${errors.length ? ` ERRORS: ${errors.slice(0, 3).join(' | ')}` : ''}`)
  await page.close()
}
await browser.close()
