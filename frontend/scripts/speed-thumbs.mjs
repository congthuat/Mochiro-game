// Render one garage thumbnail per car into public/speed/thumbs/<id>.webp,
// from the real garage view in the dev harness. Run when cars/models change,
// then `node scripts/speed-model-hashes.mjs` to refresh the cache hashes.
//   PORT=5199 BASE_PATH=/ bun run dev   (separate terminal)
//   node scripts/speed-thumbs.mjs [carId ...]
import puppeteer from 'puppeteer'
import { mkdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const outDir = resolve(here, '../public/speed/thumbs')
mkdirSync(outDir, { recursive: true })
const BASE = process.env.HARNESS_BASE ?? 'http://127.0.0.1:5199'

// Car ids from the catalogue source, so a new car cannot be forgotten here.
const carsSource = readFileSync(resolve(here, '../src/games/speed/engine/cars.ts'), 'utf8')
const catalogue = carsSource.slice(carsSource.indexOf('export const CAR_DEFS'), carsSource.indexOf('export const CARS'))
const defs = [...catalogue.matchAll(/\{ id: '([a-z0-9_]+)'[^}]*defaultPaint: '(#[0-9a-fA-F]+)'/g)]
const paintOf = Object.fromEntries(defs.map((m) => [m[1], m[2]]))
const allIds = defs.map((m) => m[1])
const ids = process.argv.slice(2).length ? process.argv.slice(2) : allIds
console.log(`rendering ${ids.length} thumbnails`)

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
const page = await browser.newPage()
await page.setViewport({ width: 800, height: 560, deviceScaleFactor: 1 })
for (const id of ids) {
  const t0 = Date.now()
  await page.goto(`${BASE}/harness.html?garage=1&car=${id}&quality=low&paint=${encodeURIComponent(paintOf[id] ?? '#c0c8e8')}`, { waitUntil: 'domcontentloaded', timeout: 90000 })
  await page.evaluate(() => {
    document.getElementById('tag')?.remove()
    document.getElementById('hud')?.remove()
  })
  // Model fetch + first frames on swiftshader are slow; the garage camera is
  // static, so a generous settle beats shooting a placeholder.
  // A blank floor compresses to ~3 KB; a real car is well above that. Keep
  // waiting and re-shooting until the model is actually in frame.
  for (let attempt = 0; attempt < 6; attempt += 1) {
    await new Promise((r) => setTimeout(r, attempt === 0 ? 9000 : 6000))
    await page.screenshot({
      path: resolve(outDir, `${id}.webp`),
      type: 'webp',
      quality: 82,
      clip: { x: 70, y: 84, width: 660, height: 300 },
    })
    if (statSync(resolve(outDir, `${id}.webp`)).size > 5000) break
    console.log(`  ${id}: still blank, waiting for the model…`)
  }
  console.log(`  ${id} (${Math.round((Date.now() - t0) / 1000)}s)`)
}
await browser.close()
console.log('done — now run: node scripts/speed-model-hashes.mjs')
