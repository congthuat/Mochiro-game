// Captures the lobby's key art from the games themselves. Needs the dev server (and backend) running and a Chromium
// with WebGL (playwright-core). Usage: bun covers.mjs <outDir>
import { chromium } from 'playwright-core'
import fs from 'fs'
const out = process.argv[2] || '/tmp/pw/covers'
fs.mkdirSync(out, { recursive: true })
const session = fs.existsSync('/tmp/pw/session.json') ? JSON.parse(fs.readFileSync('/tmp/pw/session.json', 'utf8')) : null
const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--use-gl=angle', '--ignore-gpu-blocklist']
const b = await chromium.launch({ args })

async function webp(png, file) {
  const page = await b.newPage()
  const url = await page.evaluate(async (data) => {
    const img = new Image()
    img.src = data
    await img.decode()
    const c = document.createElement('canvas')
    c.width = 640
    c.height = 640
    const ctx = c.getContext('2d')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, 640, 640)
    return c.toDataURL('image/webp', 0.86)
  }, 'data:image/png;base64,' + png.toString('base64'))
  fs.writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'))
  await page.close()
}

// ---- Mochi Speed: the neon track, mid-race, with the game's own screen furniture hidden
{
  const ctx = await b.newContext({ viewport: { width: 900, height: 900 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  await page.addInitScript(() => { localStorage.setItem('arcrush.guest', '1'); localStorage.setItem('arcrush.lang', 'en'); localStorage.setItem('mochiro.speed.track', 'neon'); localStorage.setItem('mochiro.speed.mode', 'items'); localStorage.setItem('arcrush.settings', JSON.stringify({ quality: 'high', master: 0, music: 0, sfx: 0 })) })
  await page.goto('http://localhost:5173/#/speed', { waitUntil: 'domcontentloaded', timeout: 90000 })
  await page.waitForSelector('.ar-sp-card', { timeout: 90000 })
  await page.addStyleTag({ content: '.ar-sp-top,.ar-sp-dash,.ar-sp-pad,.ar-sp-flash,.ar-sp-count,.ar-sp-item,.ar-sp-lines,.ar-sp-vignette,.ar-sp-card,.ar-sp-menu{display:none!important} body > *:not(#root){display:none!important}' })
  await page.waitForTimeout(2500)
  await page.evaluate(() => { window.__speed.begin('items') })
  await page.evaluate(() => { window.__speed.autopilot = true; window.__speed.timeScale = 3 })
  for (let i = 0; i < 8; i += 1) {
    await page.waitForTimeout(2200)
    fs.writeFileSync(`${out}/speed-${i}.png`, await page.screenshot())
  }
  await ctx.close()
}

// ---- Mochi Run: your hero running, in the costume you wear
if (session) {
  const ctx = await b.newContext({ viewport: { width: 760, height: 900 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  await page.addInitScript(([s]) => {
    localStorage.setItem('arcrush.session', JSON.stringify({ token: s.token, account: s.raw.account }))
    localStorage.setItem('arcrush.settings', JSON.stringify({ quality: 'high', master: 0, music: 0, sfx: 0, character: 'kai' }))
    localStorage.setItem('arcrush.lang', 'en')
  }, [session])
  await page.goto('http://localhost:5173/#/runner', { waitUntil: 'domcontentloaded', timeout: 90000 })
  await page.waitForFunction(() => window.__stage && window.__stage.slots?.every?.((x) => x.ready), null, { timeout: 150000 })
  await page.waitForTimeout(1500)
  const click = (re) => page.evaluate((src) => { const r = new RegExp(src, 'i'); const bt = [...document.querySelectorAll('button')].find((x) => r.test(x.textContent || '')); if (bt) bt.click(); return !!bt }, re)
  await click('^\\s*close\\s*$')
  await page.waitForTimeout(1200)
  await click('play!')
  await page.addStyleTag({ content: '.ar-hud,.ar-toasts,.ar-coach,body > *:not(#root){display:none!important}' })
  for (let i = 0; i < 6; i += 1) {
    await page.waitForTimeout(3200)
    fs.writeFileSync(`${out}/runner-${i}.png`, await page.screenshot())
  }
  await ctx.close()
}
// a mosaic to choose from
{
  const files = fs.readdirSync(out).filter((f) => /^(speed|runner)-\d\.png$/.test(f)).sort()
  const page = await b.newPage()
  const url = await page.evaluate(async (list) => {
    const c = document.createElement('canvas')
    const w = 300
    c.width = w * 4
    c.height = w * Math.ceil(list.length / 4)
    const ctx = c.getContext('2d')
    for (let i = 0; i < list.length; i += 1) {
      const img = new Image()
      img.src = list[i]
      await img.decode()
      ctx.drawImage(img, (i % 4) * w, Math.floor(i / 4) * w, w, w * (img.height / img.width))
    }
    return c.toDataURL('image/png')
  }, files.map((f) => 'data:image/png;base64,' + fs.readFileSync(`${out}/${f}`).toString('base64')))
  fs.writeFileSync(`${out}/mosaic.png`, Buffer.from(url.split(',')[1], 'base64'))
}
await b.close()
console.log('done')
