// What the fitting room and the thumbnail renderer share: the lights, the podium, the camera framing
// and the way a hero is built for them. Both show one hero facing the camera, as on the home podium.
import * as THREE from 'three'
import { CHARACTERS, HERO_COLORS, type CharacterId } from './config'
import { ModelAvatar } from './model'
import { COSTUME_BY_ID, type AccessoryDef } from './costumes'

export type FitView = 'front' | 'back' | 'head'

/** A hero built for the fitting room (faces the camera at rotation 0), wearing `costume` if given. */
export function createFittingAvatar(id: CharacterId, costume: string | null, pieces: AccessoryDef[] = []): ModelAvatar {
  const spec = CHARACTERS[id]
  return new ModelAvatar({
    url: spec.model,
    height: spec.modelHeight,
    facing: spec.modelFacing + Math.PI,
    recolor: spec.recolor,
    gear: spec.gear,
    hideNodes: spec.hideNodes,
    persona: spec.persona,
    sleeve: spec.persona ? spec.outfit : undefined,
    costume: costume ? COSTUME_BY_ID[costume] ?? null : null,
    pieces,
  })
}

/** Lights like the home stage's, so a costume looks the same here as on the podium. */
export function addFittingLights(scene: THREE.Scene): void {
  scene.add(new THREE.HemisphereLight(0xdff0ff, 0x5c6b80, 1.05))
  const key = new THREE.DirectionalLight(0xfff3da, 1.85)
  key.position.set(3.2, 6.4, 4.6)
  scene.add(key)
  const rim = new THREE.DirectionalLight(0x9fd8ff, 0.85)
  rim.position.set(-3.4, 3.2, -5.2)
  scene.add(rim)
  const fill = new THREE.DirectionalLight(0xffffff, 0.4)
  fill.position.set(-2.4, 1.6, 4)
  scene.add(fill)
  // From behind, so the back of a costume is lit as well as the front.
  const back = new THREE.DirectionalLight(0xffffff, 0.7)
  back.position.set(0, 3, -5)
  scene.add(back)
}

/** A candy-coloured podium in the hero's colour, with a white rim, like the home screen's. */
export function buildPodium(id: CharacterId): THREE.Group {
  const group = new THREE.Group()
  const colour = new THREE.Color(HERO_COLORS[id])
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.98, 1.06, 0.2, 48),
    new THREE.MeshStandardMaterial({ color: colour.clone().offsetHSL(0, 0, -0.08), roughness: 0.55 })
  )
  base.position.y = -0.1
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.05, 48), new THREE.MeshStandardMaterial({ color: colour, roughness: 0.5 }))
  top.position.y = 0.0
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.94, 0.035, 10, 64), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }))
  rim.rotation.x = Math.PI / 2
  rim.position.y = 0.02
  group.add(base, top, rim)
  return group
}

/**
 * Puts the camera where it shows the whole hero (hat included), or just the head close up, for a
 * canvas of this aspect ratio. `height` is the hero's model height.
 */
export function frameHero(camera: THREE.PerspectiveCamera, height: number, view: FitView, aspect: number, room = 1.34): void {
  const fov = THREE.MathUtils.degToRad(camera.fov)
  if (view === 'head') {
    // The head and the hat above it: about 0.62 of the hero's height.
    const span = height * 0.62
    const dist = Math.max(span / 2 / Math.tan(fov / 2), span / 2 / (Math.tan(fov / 2) * aspect))
    camera.position.set(0, height * 0.86, dist)
    camera.lookAt(0, height * 0.84, 0)
    return
  }
  // The whole hero plus the podium under the feet and room above for a tall hat.
  const span = height * room
  const dist = Math.max(span / 2 / Math.tan(fov / 2), (height * 0.95) / 2 / (Math.tan(fov / 2) * aspect))
  camera.position.set(0, height * 0.58, dist)
  camera.lookAt(0, height * 0.5, 0)
}
