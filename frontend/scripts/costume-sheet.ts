// Dev-only: a screenshot of every costume on a hero (default Sam), for a contact-sheet check that
// each one fits, keeps the face and has no clipping. Needs the dev server (`bun run dev`) and
// puppeteer, like the other checks here.
//
//   bun run scripts/costume-sheet.ts [hero] [front|back]
import { launch } from 'puppeteer'
import { mkdirSync } from 'node:fs'
import { COSTUME_IDS } from '../src/runner/costumes'

const hero = process.argv[2] || 'kai'
const view = process.argv[3] === 'back' ? 'back' : 'front'
const BASE = process.env.BASE_PATH?.trim() || '/'
const URL = `http://localhost:${process.env.PORT || 5173}${BASE.endsWith('/') ? BASE : `${BASE}/`}`
mkdirSync('.browser-check/costumes', { recursive: true })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

const browser = await launch({ headless: 'shell', args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--no-sandbox', '--mute-audio'] })
const page = await browser.newPage()
await page.setViewport({ width: 560, height: 820, deviceScaleFactor: 2 })
await page.evaluateOnNewDocument(() => {
  localStorage.setItem('arcrush.guest', '1')
  localStorage.setItem('arcrush.settings', JSON.stringify({ quality: 'low', master: 0, music: 0, sfx: 0 }))
})
await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 90000 })
type Stage = { select: (id: string, notify: boolean) => void; setCostumes: (worn: Record<string, string>) => void; slots: { id: string; ready: boolean; spin: number; hop: number; burstT: number; avatar: { facing: number; debugFacing: (radians: number) => void; _front?: number } }[] }
await page.waitForFunction(() => {
  const stage = (window as never as { __stage?: Stage }).__stage
  return Boolean(stage?.slots.every((slot) => slot.ready))
}, { timeout: 150000 })
// The daily-reward sheet covers the stage on a fresh visit.
await page.evaluate(() => document.querySelectorAll('button').forEach((b) => /^\s*close\s*$/i.test(b.textContent ?? '') && b.click()))
await sleep(800)

for (const id of COSTUME_IDS) {
  await page.evaluate(
    (costume, who, side) => {
      const stage = (window as never as { __stage: Stage }).__stage
      stage.select(who, false)
      stage.setCostumes({ [who]: costume })
      const slot = stage.slots.find((s) => s.id === who)
      if (slot) {
        slot.spin = 0
        slot.hop = 0
        slot.burstT = 0
        // The model's own facing turned half way round shows the back.
        slot.avatar._front ??= slot.avatar.facing
        slot.avatar.debugFacing(slot.avatar._front + (side === 'back' ? Math.PI : 0))
      }
    },
    id,
    hero,
    view
  )
  await sleep(1800)
  await page.screenshot({ path: `.browser-check/costumes/${hero}-${view}-${id}.png`, clip: { x: 223, y: 165, width: 120, height: 150 } })
  console.log(`  ${id}`)
}
await browser.close()
console.log(`${COSTUME_IDS.length} costumes on ${hero} (${view}) in .browser-check/costumes`)
