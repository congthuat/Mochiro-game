// The cars are six supercars by vinish.dev (CC BY 4.0, see public/speed/supercars/CREDITS.md), each in two sizes: a light one for
// the race and the full one for the garage (scripts/supercars/make-supercars.mjs makes both). They are dressed here: the paint gets
// a clear coat and a reflection of the room, glass becomes glass, lamps glow, and the paint and the rims take the colours the
// player chose. Their materials have names ("Paint_Silver", "Alloy", "LED"), so this is a matter of finding them by name.
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

export type Lod = 'race' | 'garage'

/** What each car calls its paint and its rims. A car with a second paint (a stripe) keeps it as it is. */
const LOOK: Record<string, { paint: string; rims: string[] }> = {
  hayate: { paint: 'Paint_Silver', rims: ['Gold'] },
  raijin: { paint: 'Paint_Race_White', rims: ['Alloy_Black'] },
  kaminari: { paint: 'Paint_Arctic', rims: ['Alloy', 'Alloy_Black'] },
  kiriko: { paint: 'Paint_Midnight', rims: ['Chrome', 'Alloy'] },
  mizuchi: { paint: 'Paint_Drift_Purple', rims: ['Alloy', 'Alloy_Black'] },
  tsubame: { paint: 'Paint_Acid', rims: ['Alloy_Black'] },
}

export const MODEL_IDS = Object.keys(LOOK)
/** The rivals drive the garage's cars too. */
export const RIVAL_MODELS = ['raijin', 'kaminari', 'kiriko', 'mizuchi', 'tsubame', 'hayate']

const cache = new Map<string, THREE.Object3D>()
const loading = new Map<string, Promise<void>>()
const SCALE = 1.12

export const modelFor = (body: string): string => (LOOK[body] ? body : 'hayate')
export const hasModel = (body: string, lod: Lod = 'race'): boolean => cache.has(`${modelFor(body)}:${lod}`)

function load(id: string, lod: Lod): Promise<void> {
  const key = `${id}:${lod}`
  let p = loading.get(key)
  if (!p) {
    p = new GLTFLoader()
      .loadAsync(`${import.meta.env.BASE_URL}speed/supercars/${id}-${lod}.glb`)
      .then((gltf) => void cache.set(key, gltf.scene))
      .catch(() => undefined)
    loading.set(key, p)
  }
  return p
}

/** Loads the race size of every car once. Never rejects: a car that fails to load is drawn the plain way instead. */
export function preloadCars(): Promise<void> {
  return Promise.all(MODEL_IDS.map((id) => load(id, 'race'))).then(() => undefined)
}

/** Loads the full size of one car, for the garage. */
export function loadGarageCar(body: string): Promise<void> {
  return load(modelFor(body), 'garage')
}

const LAMPS = new Set(['LED', 'LED_Red', 'Lamp_Amber', 'Lens_Red'])

export interface ModelCar {
  root: THREE.Group
  wheels: THREE.Object3D[]
  front: THREE.Object3D[]
  /** Half the length, half the width and the height of the car, in metres. */
  half: number
  halfWidth: number
  height: number
  /** The wheel's radius, in metres, for rolling it at the speed of the car. */
  wheelRadius: number
  /** How bright the lamps are. */
  setGlow: (value: number) => void
}

export interface Dressing {
  paint?: string
  rims?: string
  /** The reflection of a room, for the paint, the alloy and the glass. */
  env?: THREE.Texture | null
  /** How strongly it is reflected (less on a night track). */
  envScale?: number
  /** A plainer, cheaper paint for slow devices. */
  simple?: boolean
}

/** A fresh copy of a car, dressed. Without `look` the car keeps its own colours (a rival). */
export function makeModelCar(body: string, lod: Lod, look?: Dressing): ModelCar | null {
  const id = modelFor(body)
  const source = cache.get(`${id}:${lod}`) ?? cache.get(`${id}:race`)
  if (!source) return null
  const names = LOOK[id]
  const clone = source.clone(true)
  const box = new THREE.Box3().setFromObject(clone)
  const size = box.getSize(new THREE.Vector3())
  const centre = box.getCenter(new THREE.Vector3())
  clone.position.set(-centre.x, -box.min.y, -centre.z)
  const holder = new THREE.Group()
  holder.add(clone)
  holder.scale.setScalar(SCALE)
  const root = new THREE.Group()
  root.add(holder)

  // Every material of the model is shared by its meshes; the car gets its own copy of each, so two cars can differ.
  const copies = new Map<string, THREE.Material>()
  const lamps: THREE.MeshStandardMaterial[] = []
  const dress = (original: THREE.Material, onWheel: boolean): THREE.Material => {
    const key = `${onWheel ? 'w' : 'b'}:${original.uuid}`
    const known = copies.get(key)
    if (known) return known
    const base = original as THREE.MeshStandardMaterial
    const name = base.name
    let m: THREE.MeshStandardMaterial
    const isPaint = name.startsWith('Paint_')
    if (isPaint && !look?.simple) {
      // Paint has no texture, so a clear coat over its colour is all it needs.
      const coated = new THREE.MeshPhysicalMaterial({ color: base.color.clone(), metalness: Math.max(base.metalness, 0.45), roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.07 })
      coated.name = name
      m = coated
    } else {
      m = base.clone()
    }
    if (look?.paint && name === names.paint) m.color = new THREE.Color(look.paint)
    if (look?.rims && onWheel && names.rims.includes(name)) m.color = new THREE.Color(look.rims)
    if (look?.env) {
      m.envMap = look.env
      m.envMapIntensity = (isPaint ? 1.15 : /Chrome|Alloy|Gold|Mirror/.test(name) ? 1.3 : name === 'Glass' ? 1.4 : 0.7) * (look.envScale ?? 1)
    }
    if (name === 'Glass' || name === 'Glass_Dark') {
      m.transparent = true
      m.opacity = name === 'Glass' ? 0.42 : 0.7
      m.depthWrite = false
      m.roughness = 0.05
      m.metalness = 0.3
    }
    if (LAMPS.has(name)) {
      if (name === 'Lens_Red') m.emissive = new THREE.Color(0xff1a1a)
      lamps.push(m)
    }
    copies.set(key, m)
    return m
  }

  const wheels: THREE.Object3D[] = []
  const front: THREE.Object3D[] = []
  let wheelRadius = 0.35
  clone.traverse((o) => {
    if (/^Wheel_/.test(o.name)) {
      o.rotation.order = 'YXZ'
      wheels.push(o)
      if (/^Wheel_F/.test(o.name)) front.push(o)
    }
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    let onWheel = false
    for (let p: THREE.Object3D | null = mesh; p; p = p.parent) if (/^Wheel_/.test(p.name)) onWheel = true
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map((m) => dress(m, onWheel)) : dress(mesh.material, onWheel)
  })
  if (wheels[0]) {
    const w = new THREE.Box3().setFromObject(wheels[0]).getSize(new THREE.Vector3())
    wheelRadius = (Math.max(w.y, w.z) / 2) * SCALE
  }
  const glow = (value: number): void => {
    for (const m of lamps) m.emissiveIntensity = m.name === 'Lens_Red' ? value * 0.55 : value
  }
  glow(1)
  return {
    root,
    wheels,
    front,
    half: (size.z * SCALE) / 2,
    halfWidth: (size.x * SCALE) / 2,
    height: size.y * SCALE,
    wheelRadius,
    setGlow: glow,
  }
}
