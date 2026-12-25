// Dev-only visual harness: boots the real SpeedGame with query params so a
// headless browser can screenshot exact states (track / car / camera / garage)
// instead of clicking through the hub. Not imported by the app, so it never
// ships; vite dev serves harness.html at the root.
//
//   /harness.html?track=saigon&car=hayate&camera=cockpit&quality=high
//   /harness.html?garage=1&car=ronin
//   /harness.html?track=neon&camera=far&drive=14   (autopilot seconds before shot)
//   /harness.html?screen=home|quick|cup|season|garage|board|online|quests|settings|help|pause
//     (the real SpeedApp lobby screens; &lang=en, &car=ronin, &track=neon,
//      &car=ronin picks the showcase car)
import { SpeedGame, type Hud } from './src/games/speed/engine/game'
import { DEFAULT_GARAGE, type BodyId } from './src/games/speed/engine/cars'
import type { Quality } from './src/games/speed/engine/world'

const q = new URLSearchParams(location.search)
const screen = q.get('screen')
if (screen) {
  // The lobby screens are React: seed a plausible player, then mount the real
  // SpeedApp on the asked-for screen. No session, so no API calls leave here.
  try {
    localStorage.setItem('arcrush.lang', q.get('lang') ?? 'vi')
    localStorage.setItem('arcrush.name', q.get('name') ?? 'Makoto')
    localStorage.setItem('arcrush.guest', '1')
    if (q.get('car') || q.get('paint') || q.get('livery')) {
      const garage = JSON.parse(localStorage.getItem('mochiro.speed.garage') || '{}') as Record<string, unknown>
      if (q.get('car')) garage.car = q.get('car')
      if (q.get('paint')) garage.paint = q.get('paint')
      if (q.get('livery')) garage.livery = { stripes: q.get('livery'), colour: q.get('liveryColour') ?? '#69db7c', number: Number(q.get('number') ?? '17') }
      localStorage.setItem('mochiro.speed.garage', JSON.stringify(garage))
    }
    if (q.get('track')) localStorage.setItem('mochiro.speed.track', q.get('track')!)
    // Onboarding card only when asked (&onboard=1); other screens stay clean.
    if (q.get('onboard') === '1') localStorage.removeItem('mochiro.speed.onboarded')
    else localStorage.setItem('mochiro.speed.onboarded', '1')
    if (q.get('difficulty')) localStorage.setItem('mochiro.speed.difficulty', q.get('difficulty')!)
    if (q.get('mode')) localStorage.setItem('mochiro.speed.mode', q.get('mode')!)
    if (q.get('quality')) {
      const settings = JSON.parse(localStorage.getItem('arcrush.settings') || '{}') as Record<string, unknown>
      settings.quality = q.get('quality')
      localStorage.setItem('arcrush.settings', JSON.stringify(settings))
    }
    if (q.get('fps') === '1') {
      const settings = JSON.parse(localStorage.getItem('arcrush.settings') || '{}') as Record<string, unknown>
      settings.showFps = true
      localStorage.setItem('arcrush.settings', JSON.stringify(settings))
    }
  } catch {
    /* storage may be unavailable; the screens still render */
  }
  document.getElementById('hud')?.remove()
  document.getElementById('tag')?.remove()
  document.getElementById('game')?.remove()
  const root = document.createElement('div')
  document.body.appendChild(root)
  void (async () => {
    const [{ createElement }, { createRoot }, { default: SpeedApp }, { setLang }] = await Promise.all([
      import('react'),
      import('react-dom/client'),
      import('./src/games/speed/SpeedApp'),
      import('./src/lib/i18n'),
    ])
    // The engine's static imports may have read the language before the seed.
    setLang((q.get('lang') ?? 'vi') as 'vi' | 'en')
    createRoot(root).render(
      createElement(SpeedApp, {
        initialScreen: screen as never,
      }),
    )
    ;(window as unknown as { __harness: unknown }).__harness = {
      ready: () => !!document.querySelector('.ar-sp-home, .ar-sp-panel, .ar-sp-garage, .ar-sp-menu'),
      hud: () => null,
    }
  })()
} else {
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
game.setGarage({
  ...DEFAULT_GARAGE,
  car,
  ...(q.get('paint') ? { paint: q.get('paint')! } : {}),
  ...(q.get('livery') ? { livery: { stripes: q.get('livery') as never, colour: q.get('liveryColour') ?? '#69db7c', number: Number(q.get('number') ?? '17') } } : {}),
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
}
