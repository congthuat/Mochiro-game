import puppeteer from 'puppeteer'
const query = process.argv[2] ?? 'track=sakura&car=daichi&camera=cockpit&quality=high&kind=speed&at=12&head=ac_wizard_hat'
const out = process.argv[3] ?? '/tmp/diag-daichi.png'
const browser = await puppeteer.launch({ headless: 'shell', protocolTimeout: 300000, args: ['--no-sandbox','--disable-setuid-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader','--mute-audio'] })
const page = await browser.newPage()
await page.setViewport({ width: 1920, height: 945 })
page.on('pageerror', (e) => console.log('pageerror', e.message))
await page.goto(`http://127.0.0.1:5199/harness.html?${query}`, { waitUntil: 'domcontentloaded', timeout: 90000 })
try { await page.waitForFunction(() => window.__harness?.ready(90), { timeout: 150000, polling: 500 }) } catch { console.log('ready timeout') }
await page.evaluate(() => { window.__harness.game.timeScale = 1 })
await new Promise((r) => setTimeout(r, 2000))
await page.screenshot({ path: out })
const report = await page.evaluate(async () => {
  const THREE = await import('/@fs/home/hatch/workspace/projects/mochiro-game/frontend/node_modules/three/build/three.module.js')
  const game = window.__harness.game
  const world = game.world
  const cam = world.camera
  const hud = window.__harness.hud()
  const chain = (o) => { const names = []; for (let p = o; p && names.length < 8; p = p.parent) names.push(p.name || p.type); return names.join(' < ') }
  const ray = new THREE.Raycaster()
  ray.far = 60
  const hits = {}
  for (const [label, x, y] of [['center',0,0],['up',0,0.45],['upLeft',-0.5,0.45],['upRight',0.5,0.45],['midLeft',-0.6,0],['low',0,-0.5]]) {
    ray.setFromCamera(new THREE.Vector2(x, y), cam)
    const found = ray.intersectObjects(world.scene.children, true)
      .filter((h) => { for (let p = h.object; p; p = p.parent) if (!p.visible) return false; return true })
      .slice(0, 4)
      .map((h) => ({ d: +h.distance.toFixed(2), name: h.object.name || h.object.type, chain: chain(h.object), mat: (Array.isArray(h.object.material) ? h.object.material[0] : h.object.material)?.name ?? '' }))
    hits[label] = found
  }
  // player view state
  const views = [...world.views.values()].map((v) => ({ body: v.bodyId, kind: v.kind, shellMeshes: v.shellMeshes?.length, shellVisible: v.shellMeshes?.filter((o) => o.visible).length, glassVisible: v.glass?.filter((o) => o.visible).length, cockpitVisible: v.cockpit?.group.visible ?? null, interiorVisible: v.interior?.filter((o) => o.visible).length, cabin: v.cabin }))
  return { hud: hud && { kmh: hud.kmh, place: hud.place, phase: hud.phase, time: hud.time }, camPos: cam.position.toArray().map((n) => +n.toFixed(2)), camFov: cam.fov, hits, views }
})
console.log(JSON.stringify(report, null, 1))
await browser.close()
