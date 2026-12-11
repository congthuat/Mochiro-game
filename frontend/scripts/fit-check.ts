// Dev-only: dresses every hero in every costume and accessory and reports what could look wrong
// (a piece in front of the face, anything too thin to read, a costume over its triangle budget).
// Needs the dev server (`bun run dev`) and puppeteer, like the other checks here. Exits 1 on any issue.
//
//   bun run scripts/fit-check.ts [hero ...]
import { launch } from 'puppeteer'

const heroes = process.argv.slice(2)
const BASE = process.env.BASE_PATH?.trim() || '/'
const URL = `http://localhost:${process.env.PORT || 5173}${BASE.endsWith('/') ? BASE : `${BASE}/`}`

const browser = await launch({ headless: 'shell', args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--no-sandbox', '--mute-audio'] })
const page = await browser.newPage()
await page.evaluateOnNewDocument(() => {
  localStorage.setItem('arcrush.guest', '1')
  localStorage.setItem('arcrush.settings', JSON.stringify({ quality: 'low', master: 0, music: 0, sfx: 0 }))
})
await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 90000 })
await page.waitForFunction(() => (window as unknown as { __stage?: { slots?: { ready: boolean }[] } }).__stage?.slots?.every((s) => s.ready), { timeout: 150000 })
const result: { hero: string; item: string; kind: string; detail: string }[] = await page.evaluate(async (only: string[]) => {
  const w = window as unknown as { __fitcheck: { checkAll: (c: string[], p: string[], h?: string[]) => Promise<{ hero: string; item: string; kind: string; detail: string }[]> } }
  await import('/src/runner/fit-check.ts')
  const costumes = (await import('/src/runner/costumes.ts')).COSTUME_IDS as string[]
  const pieces = Object.keys((await import('/src/runner/accessory-pieces.ts')).PIECES)
  return w.__fitcheck.checkAll(costumes, pieces, only.length ? only : undefined)
}, heroes)
// The official marks must reach the screen in their own colours (an unlit print is within a few levels).
const brand = await page.evaluate(async () => {
  const w = window as unknown as { __brandcheck: { readBrand: (m: string) => Promise<{ mark: string; unlit: number } | null> } }
  await import('/src/runner/brand-check.ts')
  const marks = ['arc-icon-white', 'arc-icon-navy', 'arc-logo-white', 'arc-logo-navy', 'usdc-token', 'circle-icon', 'circle-icon-white']
  return Promise.all(marks.map((m) => w.__brandcheck.readBrand(m)))
})
await browser.close()
for (const reading of brand) if (reading && reading.unlit > 12) result.push({ hero: '-', item: reading.mark, kind: 'brand', detail: `colour off by ${reading.unlit}` })

const grouped = new Map<string, number>()
for (const issue of result) grouped.set(`${issue.kind}  ${issue.item}: ${issue.detail}`, (grouped.get(`${issue.kind}  ${issue.item}: ${issue.detail}`) ?? 0) + 1)
for (const [line, count] of [...grouped].sort((a, b) => b[1] - a[1])) console.log(`${String(count).padStart(3)}  ${line}`)
console.log(result.length ? `${result.length} issue(s)` : 'fit check clean')
process.exit(result.length ? 1 : 0)
