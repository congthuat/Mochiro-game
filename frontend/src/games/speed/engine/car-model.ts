// The cars are twenty-one cars by vinish.dev (CC BY 4.0, see public/speed/supercars/CREDITS.md), each in two sizes: a light one for
// the race and the full one for the garage (scripts/supercars/make-supercars.mjs makes both). They are dressed here: the paint gets
// a clear coat and a reflection of the room, glass becomes glass, lamps glow, and the paint and the rims take the colours the
// player chose. Their materials have names ("Paint_Silver", "Alloy", "LED"), so this is a matter of finding them by name.
import * as THREE from 'three'
import { addLivery } from './livery'
import type { Livery, PaintFinish } from './cars'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { CAR_IDS } from './cars'

export type Lod = 'race' | 'garage'

/** The ids of the cars that have a model. */
export const MODEL_IDS: string[] = [...CAR_IDS]

/** `count` different cars for the other seats on the grid, none of them the player's own. */
export function pickRivals(exclude: string, count: number): string[] {
  const pool = MODEL_IDS.filter((id) => id !== exclude)
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  return pool.slice(0, count)
}

const cache = new Map<string, THREE.Object3D>()
const loading = new Map<string, Promise<void>>()
/** The paint of each car that the player's colour replaces: the Paint_* material with the most surface (a second one is a stripe or a roof). */
const mainPaint = new Map<string, string>()
const SCALE = 1.12

export const modelFor = (body: string): string => (MODEL_IDS.includes(body) ? body : 'hayate')
export const hasModel = (body: string, lod: Lod = 'race'): boolean => cache.has(`${modelFor(body)}:${lod}`)

function biggestPaint(scene: THREE.Object3D): string | null {
  const area = new Map<string, number>()
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh || Array.isArray(mesh.material) || !mesh.material.name.startsWith('Paint_')) return
    const g = mesh.geometry
    area.set(mesh.material.name, (area.get(mesh.material.name) ?? 0) + (g.index ? g.index.count : g.getAttribute('position').count))
  })
  return [...area.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null
}

function load(id: string, lod: Lod): Promise<void> {
  const key = `${id}:${lod}`
  let p = loading.get(key)
  if (!p) {
    p = new GLTFLoader()
      .loadAsync(`${import.meta.env.BASE_URL}speed/supercars/${id}-${lod}.glb`)
      .then((gltf) => {
        cache.set(key, gltf.scene)
        const paint = biggestPaint(gltf.scene)
        if (paint && !mainPaint.has(id)) mainPaint.set(id, paint)
      })
      .catch(() => undefined)
    loading.set(key, p)
  }
  return p
}

/** Loads the race size of these cars. Never rejects: a car that fails to load is drawn the plain way instead. */
export function loadCars(ids: string[]): Promise<void> {
  return Promise.all([...new Set(ids.map(modelFor))].map((id) => load(id, 'race'))).then(() => undefined)
}

/** Loads the full size of one car, for the garage. */
export function loadGarageCar(body: string): Promise<void> {
  return load(modelFor(body), 'garage')
}

/** The wheel's own face: Alloy, Gold, Chrome. (Alloy_Dark is the barrel behind it.) */
const isRim = (name: string): boolean => /^(Alloy|Gold|Chrome)/.test(name) && name !== 'Alloy_Dark'

/** Surfaces laid on top of the paint at the same depth: they are drawn in front of it so the paint does not show through. */
const isOverlay = (name: string, mainName: string | undefined): boolean => name === 'Carbon' || name === 'Gap' || name === 'Arch' || name === 'Plate' || name === 'Plate_Back' || (name.startsWith('Paint_') && name !== mainName)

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
  /** Stripes and a number on the paint. */
  livery?: Livery
  /** A bought finish for the main paint: it shines its own way. */
  finish?: PaintFinish
}

// Light enough to read as a cabin through the glass: near-black panels behind near-black glass
// merged into one solid black band along the side of the car.
const interiorMats = {
  tub: new THREE.MeshStandardMaterial({ color: 0x454b59, roughness: 0.9, metalness: 0 }),
  seat: new THREE.MeshStandardMaterial({ color: 0x64496e, roughness: 0.85, metalness: 0 }),
  seatTrim: new THREE.MeshStandardMaterial({ color: 0xff8fb8, roughness: 0.7, metalness: 0 }),
  dash: new THREE.MeshStandardMaterial({ color: 0x525a6b, roughness: 0.8, metalness: 0.1 }),
  skin: new THREE.MeshStandardMaterial({ color: 0xfff1dd, roughness: 0.8, metalness: 0 }),
  suit: new THREE.MeshStandardMaterial({ color: 0x1f8a8a, roughness: 0.75, metalness: 0 }),
}

/** A plain cabin that fills the glass: floor tub, dash, console, two seats, steering wheel and a driver. */
function makeInterior(glass: THREE.Box3, size: THREE.Vector3, paint?: string): THREE.Group {
  const g = new THREE.Group()
  const w = glass.max.x - glass.min.x
  const h = glass.max.y - glass.min.y
  const l = glass.max.z - glass.min.z
  const cx = (glass.min.x + glass.max.x) / 2
  const cz = (glass.min.z + glass.max.z) / 2
  const floorY = glass.min.y - 0.28
  const box = (mat: THREE.Material, sx: number, sy: number, sz: number, x: number, y: number, z: number, rx = 0): THREE.Mesh => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat)
    m.position.set(x, y, z)
    m.rotation.x = rx
    g.add(m)
    return m
  }
  // Floor tub and an underbody pan, so the road never shows through the cabin or the wheel arches.
  // Everything stays well inside the glass box: the glass tapers towards the roof, the nose and the
  // tail, so parts sized to the box itself poked through the glass and read as black streaks on the body.
  box(interiorMats.tub, w * 0.86, 0.1, l * 0.88, cx, floorY, cz)
  box(interiorMats.tub, size.x * SCALE * 0.8, 0.16, size.z * SCALE * 0.9, 0, 0.16, 0)
  // Door cards sit below the window line like real ones, and the rear shelf is narrow and set
  // forward of the tail glass, which narrows a lot where it meets the quarters.
  for (const side of [-1, 1]) box(interiorMats.dash, 0.06, h * 0.55, l * 0.64, cx + side * w * 0.39, glass.min.y + h * 0.02, cz + l * 0.03)
  box(interiorMats.dash, w * 0.66, 0.08, 0.32, cx, glass.min.y + h * 0.16, glass.min.z + Math.max(0.36, l * 0.15))
  // Dash across the front of the glass, with a centre console running back between the seats.
  box(interiorMats.dash, w * 0.78, 0.24, 0.36, cx, glass.min.y + 0.08, glass.max.z - 0.36)
  box(interiorMats.dash, 0.3, 0.2, l * 0.42, cx, floorY + 0.22, cz + l * 0.08)
  const seatZ = cz - l * 0.14
  for (const side of [-1, 1]) {
    const x = cx + side * w * 0.23
    box(interiorMats.seat, w * 0.3, 0.14, 0.52, x, floorY + 0.2, seatZ + 0.12)
    box(interiorMats.seat, w * 0.3, h * 0.95, 0.14, x, floorY + 0.2 + h * 0.44, seatZ - 0.18, -0.22)
    box(interiorMats.seatTrim, w * 0.18, 0.16, 0.12, x, glass.max.y - Math.max(h * 0.2, 0.14), seatZ - 0.3, -0.22)
  }
  // Steering wheel in front of the driver (left seat, +x), tilted like a real one, on its column.
  const driverX = cx + w * 0.23
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.028, 8, 20), interiorMats.dash)
  wheel.position.set(driverX, glass.min.y + h * 0.42, glass.max.z - 0.62)
  wheel.rotation.x = -0.45
  g.add(wheel)
  const column = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.4, 8), interiorMats.dash)
  column.position.set(driverX, glass.min.y + h * 0.3, glass.max.z - 0.48)
  column.rotation.x = Math.PI / 2 - 0.45
  g.add(column)
  // The driver: torso leaning on the seat back, round head with little ears, helmet stripe in the paint.
  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), interiorMats.suit)
  torso.scale.set(1, 1.25, 0.8)
  torso.position.set(driverX, floorY + 0.52, seatZ - 0.02)
  torso.rotation.x = -0.18
  g.add(torso)
  const headR = Math.max(0.13, h * 0.3)
  const head = new THREE.Mesh(new THREE.SphereGeometry(headR, 14, 12), interiorMats.skin)
  head.position.set(driverX, glass.max.y - headR * 1.05, seatZ - 0.06)
  g.add(head)
  const helmet = new THREE.Mesh(
    new THREE.SphereGeometry(headR * 1.04, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
    new THREE.MeshStandardMaterial({ color: paint ?? '#ff8fb8', roughness: 0.35, metalness: 0.2, side: THREE.DoubleSide }),
  )
  helmet.position.copy(head.position)
  helmet.rotation.x = -0.25
  g.add(helmet)
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(headR * 0.38, headR * 0.9, 8), interiorMats.skin)
    ear.position.set(driverX + side * headR * 0.62, head.position.y + headR * 0.55, seatZ - 0.06)
    ear.rotation.z = -side * 0.35
    g.add(ear)
  }
  return g
}

/** A fresh copy of a car, dressed. Without `look` the car keeps its own colours (a rival). */
export function makeModelCar(body: string, lod: Lod, look?: Dressing): ModelCar | null {
  const id = modelFor(body)
  const source = cache.get(`${id}:${lod}`) ?? cache.get(`${id}:race`)
  if (!source) return null
  const main = mainPaint.get(id)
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
    if (look?.paint && name === main) {
      m.color = new THREE.Color(look.paint)
      const f = look.finish
      if (f && 'clearcoat' in m) {
        const p = m as THREE.MeshPhysicalMaterial
        p.metalness = f.metalness
        p.roughness = f.roughness
        p.clearcoat = f.clearcoat
        p.clearcoatRoughness = f.clearcoatRoughness
        p.iridescence = f.iridescence ?? 0
        if (f.iridescence) p.iridescenceIOR = 1.6
        p.sheen = f.sheen ?? 0
        if (f.sheen) p.sheenColor = new THREE.Color('#ffffff')
      }
    }
    if (look?.rims && onWheel && isRim(name)) m.color = new THREE.Color(look.rims)
    if (isOverlay(name, main)) {
      m.polygonOffset = true
      m.polygonOffsetFactor = -2
      m.polygonOffsetUnits = -2
    }
    if (look?.env) {
      m.envMap = look.env
      m.envMapIntensity = (isPaint ? 1.15 : /Chrome|Alloy|Gold|Mirror/.test(name) ? 1.3 : name === 'Glass' ? 1.4 : 0.7) * (look.envScale ?? 1)
    }
    if (name === 'Glass' || name === 'Glass_Dark') {
      // The models' glass colour is near black, and drawn double-sided at high opacity it became a
      // solid black band along the cabin and across the tail. A blue-grey tint at lower opacity
      // reads as glass: the driver and seats show through, softly.
      m.transparent = true
      m.color = new THREE.Color(name === 'Glass' ? 0xa9c9dc : 0x7190a8)
      m.opacity = name === 'Glass' ? 0.34 : 0.52
      m.depthWrite = false
      m.roughness = 0.08
      m.metalness = 0.1
      m.side = THREE.DoubleSide
    }
    // The shell is a single surface: from some angles you would see straight through the car where the
    // inside faces are culled. Drawing both sides keeps the body solid (the interior below fills the cabin).
    if (isPaint || name === 'Plastic' || name === 'Carbon') m.side = THREE.DoubleSide
    if (LAMPS.has(name)) {
      if (name === 'Lens_Red') m.emissive = new THREE.Color(0xff1a1a)
      lamps.push(m)
    }
    copies.set(key, m)
    return m
  }

  const wheels: THREE.Object3D[] = []
  const front: THREE.Object3D[] = []
  const paintMeshes: THREE.Mesh[] = []
  const glassMeshes: THREE.Mesh[] = []
  let hasInterior = false
  let wheelRadius = 0.35
  const wheelNodes: THREE.Object3D[] = []
  clone.traverse((o) => {
    if (/^Wheel_/.test(o.name)) wheelNodes.push(o)
    if (o.name === 'Steering_Wheel') hasInterior = true
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    let onWheel = false
    for (let p: THREE.Object3D | null = mesh; p; p = p.parent) if (/^Wheel_/.test(p.name)) onWheel = true
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map((m) => dress(m, onWheel)) : dress(mesh.material, onWheel)
    if (!Array.isArray(mesh.material) && mesh.material.name === main) paintMeshes.push(mesh)
    if (!Array.isArray(mesh.material) && /^Glass/.test(mesh.material.name)) glassMeshes.push(mesh)
  })
  // The right-hand wheels carry a baked half-turn (rotation.y = PI) so the rim faces out. Writing the
  // spin/steer straight onto the wheel node overwrote that half-turn on the front right (rim turned
  // inwards, wheel looked tilted) and spun the right wheels backwards. So each wheel keeps its baked
  // transform untouched inside two plain pivots: the outer one steers (front only), the inner one spins
  // about the car's own x axis, the same way on both sides.
  for (const node of wheelNodes) {
    const parent = node.parent
    if (!parent) continue
    const steerPivot = new THREE.Group()
    steerPivot.position.copy(node.position)
    const spinPivot = new THREE.Group()
    parent.add(steerPivot)
    steerPivot.add(spinPivot)
    spinPivot.add(node)
    node.position.set(0, 0, 0)
    wheels.push(spinPivot)
    if (/^Wheel_F/.test(node.name)) front.push(steerPivot)
  }
  // The race-size models have their interior stripped out to stay light, so through the glass the cabin
  // was an empty shell you could see the road through. A simple procedural interior (floor tub, dash,
  // two seats, wheel and driver) sized from the glass itself fills it; the garage model keeps its own.
  if (!hasInterior && glassMeshes.length) {
    root.updateMatrixWorld(true)
    const glass = new THREE.Box3()
    for (const m of glassMeshes) glass.union(new THREE.Box3().setFromObject(m))
    root.add(makeInterior(glass, size, look?.paint))
  }
  if (wheels[0]) {
    const w = new THREE.Box3().setFromObject(wheels[0]).getSize(new THREE.Vector3())
    wheelRadius = (Math.max(w.y, w.z) / 2) * SCALE
  }
  const glow = (value: number): void => {
    for (const m of lamps) m.emissiveIntensity = m.name === 'Lens_Red' ? value * 0.55 : value
  }
  glow(1)
  if (look?.livery) addLivery(root, paintMeshes, look.livery, { width: size.x * SCALE, length: size.z * SCALE, height: size.y * SCALE }, look.env, look.envScale)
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
