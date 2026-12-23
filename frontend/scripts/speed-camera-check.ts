// Dev-only check: the four race cameras (far / near / cockpit / hood), the C
// key, the saved choice, and the drift-score HUD, photographed with the
// autopilot driving. Needs the dev server on :5173. Run with:
//   bun scripts/speed-camera-check.ts
import { launch } from 'puppeteer'
import { mkdirSync } from 'node:fs'

mkdirSync('.browser-check', { recursive: true })
const browser = await launch({
  headless: 'shell',
  args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--no-sandbox', '--mute-audio'],
})
let failures = 0
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
try {
const page = await browser.newPage()
await page.setViewport({ width: 1280, height: 720 })
await page.evaluateOnNewDocument(() => {
  localStorage.setItem('arcrush.guest', '1')
  localStorage.setItem('arcrush.settings', JSON.stringify({ quality: 'medium', master: 0, music: 0, sfx: 0 }))
  localStorage.removeItem('mochiro.speed.camera')
})
const errors: string[] = []
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
page.on('pageerror', (e) => errors.push(String(e)))
await page.goto('http://localhost:5173/#/speed', { waitUntil: 'domcontentloaded', timeout: 90000 })
await page.waitForFunction(() => !!(window as unknown as { __speed?: unknown }).__speed, { timeout: 60000 })
await wait(2500) // models in
await page.evaluate(() => {
  const game = (window as unknown as { __speed: { begin: (m: string) => void; autopilot: boolean; timeScale: number } }).__speed
  game.autopilot = true
  game.timeScale = 2
  game.begin('speed')
})
await wait(6000) // countdown + up to speed
const state = () =>
  page.evaluate(() => {
    const game = (window as unknown as { __speed: Record<string, never> }).__speed as unknown as {
      world: { cameraMode: string; camera: { position: { x: number; y: number; z: number }; fov: number; near: number } }
      race: { player: { car: { x: number; z: number; drifting: boolean } } }
      driftScore: { pending: number; total: number }
    }
    const car = game.race.player.car
    const cam = game.world.camera.position
    return {
      mode: game.world.cameraMode,
      saved: localStorage.getItem('mochiro.speed.camera'),
      camDist: Math.hypot(cam.x - car.x, cam.z - car.z),
      fov: Math.round(game.world.camera.fov),
      near: game.world.camera.near,
      drifting: car.drifting,
      driftPending: Math.round(game.driftScore.pending),
      driftTotal: game.driftScore.total,
      driftPanel: !!document.querySelector('.ar-sp-drift'),
      cameraButton: !!document.querySelector('.ar-sp-top .ar-sp-round'),
    }
  })
const check = (name: string, ok: boolean, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`)
  if (!ok) failures += 1
}
console.log('far   ', JSON.stringify(await state()))
await page.screenshot({ path: '.browser-check/camera-far.png' })
for (const want of ['near', 'cockpit', 'hood', 'far']) {
  await page.keyboard.press('c')
  // Wait for the swoop itself to finish (camBlend back to 1 in the wanted
  // mode), not a guessed fixed sleep: slow machines swoop slower.
  await page.waitForFunction(
    (mode) => {
      const game = (window as unknown as { __speed?: { world: { cameraMode: string; cameraBlend: number } } }).__speed
      return !!game && game.world.cameraMode === mode && game.world.cameraBlend >= 1
    },
    { timeout: 90000, polling: 500 },
    want,
  )
  const s = await state()
  console.log(want.padEnd(6), JSON.stringify(s))
  check(`camera: C cycles to ${want} and saves it`, s.mode === want && s.saved === want)
  if (want === 'cockpit') check('camera: cockpit eye is inside the car', s.camDist < 1.6 && s.near < 0.2, `dist=${s.camDist.toFixed(2)} near=${s.near}`)
  if (want === 'hood') check('camera: hood eye is over the nose', s.camDist > 1.2 && s.camDist < 2.6, `dist=${s.camDist.toFixed(2)}`)
  await page.screenshot({ path: `.browser-check/camera-${want}.png` })
}
const end = await state()
check('drift HUD: panel present while racing', end.driftPanel)
check('camera: on-screen button present', end.cameraButton)
console.log(`console errors: ${errors.length}`)
if (errors.length) console.log('   ', errors.slice(0, 5).join(' | '))
} finally {
  // Always close — a failed check must not leave an orphan Chrome behind.
  await Promise.race([browser.close(), wait(10000)])
  const proc = browser.process()
  if (proc && !proc.killed) proc.kill('SIGKILL')
}
if (failures > 0) process.exit(1)
console.log('all speed camera checks passed')
