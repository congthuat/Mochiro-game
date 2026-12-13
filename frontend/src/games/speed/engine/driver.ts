// The hero at the wheel: the Mochiro character the player picked, wearing the costume and pieces they wear,
// seated in the car. It is the same model and the same dressing as on the home podium.
import type * as THREE from 'three'
import { createFittingAvatar } from '../../../runner/fitting-scene'
import { CHARACTERS, type CharacterId } from '../../../runner/config'
import { COSTUME_BY_ID } from '../../../runner/costumes'
import { piecesOf } from '../../../runner/accessory-pieces'
import { getRunnerClientId } from '../../../lib/runnerApi'
import { fetchShop } from '../../../lib/shopApi'

export interface Driver {
  root: THREE.Object3D
  update: (dt: number, speed01: number, boosting: boolean, steer: number) => void
  dispose: () => void
}

function chosenHero(): CharacterId {
  try {
    const saved = JSON.parse(localStorage.getItem('arcrush.settings') || '{}') as { character?: string }
    if (saved.character && saved.character in CHARACTERS) return saved.character as CharacterId
  } catch {
    /* use the default */
  }
  return 'kai'
}

export async function loadDriver(): Promise<Driver | null> {
  const hero = chosenHero()
  let costume: string | null = null
  let worn: Parameters<typeof piecesOf>[0]
  try {
    const shop = await fetchShop(getRunnerClientId())
    costume = shop?.costumes?.[hero] ?? null
    worn = shop?.slots?.[hero]
  } catch {
    /* a guest, or the network is down: the hero drives in their own clothes */
  }
  const avatar = createFittingAvatar(hero, costume && COSTUME_BY_ID[costume] ? costume : null, piecesOf(worn))
  const ok = await avatar.ready
  if (!ok) {
    avatar.dispose()
    return null
  }
  let time = 0
  return {
    root: avatar.root,
    update(dt, speed01, boosting, steer) {
      time += dt
      avatar.update(dt, { speed01: 0, onGround: true, sliding: false, boosting, laneVelocity: steer * 0.6, time, mode: 'menu' })
      // The hero leans into the wheel.
      avatar.root.rotation.z += (-steer * 0.12 - avatar.root.rotation.z) * Math.min(1, dt * 8)
      void speed01
    },
    dispose: () => avatar.dispose(),
  }
}
