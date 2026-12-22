// Dev-only visual harness: boots the real SpeedGame with query params so a
// headless browser can screenshot exact states (track / car / camera / garage)
// instead of clicking through the hub. Not imported by the app, so it never
// ships; vite dev serves harness.html at the root.
//
//   /harness.html?track=saigon&car=hayate&camera=cockpit&quality=high&pet=pet_dog
//   /harness.html?garage=1&car=ronin
//   /harness.html?track=neon&camera=far&drive=14   (autopilot seconds before shot)
import { SpeedGame, type Hud } from './src/games/speed/engine/game'
import { DEFAULT_GARAGE, type BodyId } from './src/games/speed/engine/cars'
import type { Quality } from './src/games/speed/engine/world'

const q = new URLSearchParams(location.search)
const track = q.get('track') ?? 'sakura'
const car = (q.get('car') ?? 'hayate') as BodyId
const camera = q.get('camera') ?? 'cockpit'
const quality = (q.get('quality') ?? 'high') as Quality
const garage = q.get('garage') === '1'
const menu = q.get('menu') === '1'

try {
  localStorage.setItem('mochiro.speed.camera', camera)
  localStorage.setItem('arcrush.guest', '1')
} catch {
  /* storage may be unavailable; the harness still runs */
}

const canvas = document.getElementById('game') as HTMLCanvasElement
const hudEl = document.getElementById('hud')!
const tagEl = document.getElementById('tag')!
tagEl.textContent = `${track} · ${car} · ${garage ? 'garage' : camera} · ${quality}`

let lastHud: Hud | null = null
const game = new SpeedGame(canvas, {
  quality,
  track,
  playerName: 'Makoto',
  onHud: (hud) => {
    lastHud = hud
    hudEl.innerHTML = `${hud.kmh} <small>km/h HUD · ${hud.place}/${hud.total}</small>`
  },
})
game.setGarage({ ...DEFAULT_GARAGE, car })
game.setDriverLook({
  hero: 'kai',
  costume: null,
  head: null,
  back: null,
  face: null,
  pet: q.get('pet') ?? 'pet_dog',
})
game.setMuted(true)
game.autopilot = true
game.timeScale = Number(q.get('timeScale') ?? '8')

if (garage) {
  game.setGarageView(true)
} else if (!menu) {
  game.begin((q.get('kind') as 'speed' | 'items' | 'trial') ?? 'speed')
}

;(window as unknown as { __harness: unknown }).__harness = {
  game,
  hud: () => lastHud,
  /** True once the race is running at speed (or the garage/menu is up). */
  ready: (minKmh = 60) => {
    if (garage || menu) return true
    const at = Number(q.get('at') ?? '0')
    if (at > 0) return !!lastHud && lastHud.phase === 'racing' && lastHud.time >= at
    return !!lastHud && lastHud.phase === 'racing' && lastHud.kmh >= minKmh
  },
}
