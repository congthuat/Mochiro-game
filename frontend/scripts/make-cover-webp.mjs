import { chromium } from 'playwright-core'
import fs from 'fs'
const b = await chromium.launch({ args: ['--no-sandbox'] })
const page = await b.newPage()
const conv = async (src, dst, crop) => {
  const url = await page.evaluate(async ([data, rect]) => {
    const img = new Image(); img.src = data; await img.decode()
    const c = document.createElement('canvas'); c.width = 640; c.height = 640
    const ctx = c.getContext('2d'); ctx.imageSmoothingQuality = 'high'
    const [x, y, w, h] = rect || [0, 0, img.width, img.height]
    ctx.drawImage(img, x, y, w, h, 0, 0, 640, 640)
    return c.toDataURL('image/webp', 0.85)
  }, ['data:image/png;base64,' + fs.readFileSync(src).toString('base64'), crop])
  fs.writeFileSync(dst, Buffer.from(url.split(',')[1], 'base64'))
  console.log(dst, fs.statSync(dst).size)
}
const out = '/home/user/app/Mochiro-game/frontend/public/hub'
await conv('/tmp/pw/covers/speed-0.png', out + '/speed.webp', null)
await conv('/tmp/pw/covers/runner-best.png', out + '/runner.webp', [0, 130, 760, 760])
await b.close()
