// The vehicles are generic models by vinish.dev plus fan-made Vietnamese models (rebranded Vinfets in game) from Sketchfab (CC BY 4.0, see public/speed/supercars/CREDITS.md), each in two sizes: a light
// one for the race and the full one for the garage (scripts/supercars/make-supercars.mjs and make-specials.mjs make both). They are dressed here: the paint gets
// a clear coat and a reflection of the room, glass becomes glass, lamps glow, and the paint and the rims take the colours the
// player chose. Their materials have names ("Paint_Silver", "Alloy", "LED"), so this is a matter of finding them by name.
import * as THREE from 'three'
import { addLivery } from './livery'
import type { Livery, PaintFinish, VehicleKind } from './cars'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { CAR_IDS, vehicleKind, vehicleScale } from './cars'
import { MODEL_HASHES } from './model-hashes'
import type { Cabin } from './cabin'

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
const loading = new Map<string, Promise<boolean>>()

/** Model URLs carry the file's own content hash (scripts/speed-model-hashes.mjs
 *  regenerates model-hashes.ts), so Vercel can serve them immutable for a year
 *  and a replaced GLB is a new URL in every cache — no hand-bumped version. */
const modelUrl = (id: string, lod: Lod): string =>
  `${import.meta.env.BASE_URL}speed/supercars/${id}-${lod}.glb?v=${MODEL_HASHES[`${id}-${lod}`] ?? 'dev'}`

/**
 * The in-memory cache is bounded: browsing all 38 garage cars used to keep
 * every parsed GLB (geometry + textures) alive for the session. Entries are
 * LRU-evicted past the cap, except the pinned set — the cars the current
 * grid/showcase asked for most recently — whose clones may be on screen
 * sharing the cached geometry. Eviction disposes geometry, materials and
 * textures; the next ask simply downloads again (HTTP cache still holds it).
 */
const MAX_CACHED_MODELS = 14
const lastUsed: string[] = []
const pinned = new Set<string>()
const touch = (key: string): void => {
  const at = lastUsed.indexOf(key)
  if (at >= 0) lastUsed.splice(at, 1)
  lastUsed.push(key)
}
function evictModels(): void {
  while (cache.size > MAX_CACHED_MODELS) {
    const victim = lastUsed.find((key) => cache.has(key) && !pinned.has(key) && !loading.has(key))
    if (!victim) return
    const scene = cache.get(victim)!
    cache.delete(victim)
    states.delete(victim)
    lastUsed.splice(lastUsed.indexOf(victim), 1)
    scene.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      mesh.geometry?.dispose()
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      for (const m of mats) {
        if (!m) continue
        for (const value of Object.values(m)) {
          if ((value as THREE.Texture)?.isTexture) (value as THREE.Texture).dispose()
        }
        m.dispose()
      }
    })
  }
}
/** Pins these cars against eviction (the grid/showcase about to be drawn). */
const pinModels = (ids: string[], lod: Lod): void => {
  pinned.clear()
  for (const id of ids) {
    pinned.add(`${id}:race`)
    if (lod === 'garage') pinned.add(`${id}:garage`)
  }
}

export type ModelStatus = 'idle' | 'loading' | 'ready' | 'failed'
export interface ModelState {
  status: ModelStatus
  /** 0..1 of the bytes in (the parse at the end is the last sliver). */
  progress: number
}
const states = new Map<string, ModelState>()
const listeners = new Set<() => void>()
const notify = (): void => {
  for (const fn of listeners) fn()
}
/** Told whenever any model's load state moves (progress, ready, failed). */
export function subscribeModels(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
export function modelState(body: string, lod: Lod = 'race'): ModelState {
  const id = modelFor(body)
  if (cache.has(`${id}:${lod}`) || (lod === 'garage' && cache.has(`${id}:race`))) return { status: 'ready', progress: 1 }
  return states.get(`${id}:${lod}`) ?? { status: 'idle', progress: 0 }
}
/** Aggregate 0..1 across a set of cars at one size, and whether any failed. */
export function modelsProgress(ids: string[], lod: Lod = 'race'): { progress: number; ready: number; total: number; failed: boolean } {
  const unique = [...new Set(ids.map(modelFor))]
  let sum = 0
  let ready = 0
  let failed = false
  for (const id of unique) {
    const s = modelState(id, lod)
    sum += s.progress
    if (s.status === 'ready') ready += 1
    if (s.status === 'failed') failed = true
  }
  return { progress: unique.length ? sum / unique.length : 1, ready, total: unique.length, failed }
}
/** The paint of each car that the player's colour replaces: the Paint_* material with the most surface (a second one is a stripe or a roof). */
const mainPaint = new Map<string, string>()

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
  if (area.has('Paint_Main')) return 'Paint_Main'
  return [...area.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null
}

const RETRY_DELAYS = [600, 1600]

function load(id: string, lod: Lod): Promise<boolean> {
  const key = `${id}:${lod}`
  if (cache.has(key)) return Promise.resolve(true)
  let p = loading.get(key)
  if (!p) {
    states.set(key, { status: 'loading', progress: 0 })
    notify()
    p = (async (): Promise<boolean> => {
      for (let attempt = 0; ; attempt += 1) {
        try {
          const loader = new GLTFLoader()
          loader.setMeshoptDecoder(MeshoptDecoder)
          const gltf = await loader.loadAsync(
            modelUrl(id, lod),
            (event) => {
              const progress = event.total > 0 ? Math.min(0.98, event.loaded / event.total) : 0.5
              const prev = states.get(key)
              // Notify on visible steps only, not every XHR tick.
              if (!prev || Math.abs(progress - prev.progress) >= 0.02) {
                states.set(key, { status: 'loading', progress })
                notify()
              }
            },
          )
          cache.set(key, gltf.scene)
          touch(key)
          evictModels()
          const paint = biggestPaint(gltf.scene)
          if (paint && !mainPaint.has(id)) mainPaint.set(id, paint)
          states.set(key, { status: 'ready', progress: 1 })
          notify()
          return true
        } catch {
          if (attempt >= RETRY_DELAYS.length) {
            // Failed for real (after retries): only now may the plain
            // fallback car stand in, and the screen offers a retry. The
            // next explicit ask starts a fresh attempt.
            states.set(key, { status: 'failed', progress: 0 })
            loading.delete(key)
            notify()
            return false
          }
          states.set(key, { status: 'loading', progress: 0 })
          notify()
          await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS[attempt]))
        }
      }
    })()
    loading.set(key, p)
  }
  return p
}

/** Loads the race size of these cars, the first one first (the player's car
 *  gets a head start on the rivals). Resolves true when every car is here. */
export function loadCars(ids: string[]): Promise<boolean> {
  const unique = [...new Set(ids.map(modelFor))]
  pinModels(unique, 'race')
  return Promise.all(unique.map((id) => load(id, 'race'))).then((ok) => ok.every(Boolean))
}

/** Loads the full size of one car, for the garage. The race size goes first:
 *  it is half the bytes, so the showcase has the real car quickly and the
 *  full-size model quietly upgrades it when it lands. */
export function loadGarageCar(body: string): Promise<boolean> {
  const id = modelFor(body)
  pinModels([id], 'garage')
  if (cache.has(`${id}:garage`)) {
    touch(`${id}:garage`)
    return Promise.resolve(true)
  }
  return load(id, 'race').then(() => load(id, 'garage'))
}

/** The wheel's own face: Alloy, Gold, Chrome. (Alloy_Dark is the barrel behind it.) */
// Rim surfaces on a wheel: the alloy/chrome the garage rim colour paints.
// Alloy_Dark and Alu count too — excluding them left Musashi's rims black
// whatever colour was chosen, and near-full metalness reflected the dark
// studio straight back as black on Ogosoka/Ryusei.
// The dark barrel behind the spokes is not a rim face: painting it the rim
// colour filled the gaps between spokes and the wheel read as a white disc.
const isRim = (name: string): boolean => /^(Alloy|Gold|Alu|Chrome)/.test(name) && !/^Alloy_(Dark|Black)/.test(name)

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
  setGlow: (value: number, brake?: number) => void
  /** The measured cabin (wheel, cushion, glass top), or null for a model without an interior. */
  cabin: Cabin | null
  /** Turns the steering wheel mesh with the driver's hands. Steer is -1..1. */
  setSteer: (steer: number) => void
  kind: VehicleKind
  body: string
  /** Articulates a semi trailer about its kingpin (radians); no-op otherwise. */
  setTrailer: (angle: number) => void
  /** The dressed copies this view owns, for repainting without a rebuild. */
  paintMats: THREE.MeshStandardMaterial[]
  rimMats: THREE.MeshStandardMaterial[]
  glassMats: THREE.MeshStandardMaterial[]
  /** Paint meshes + the identity root decals sit on, for re-liverying. */
  paintMeshes: THREE.Mesh[]
  decalRoot: THREE.Group
  /** Where a paint mesh's decals belong (the trailer pivot for the semi). */
  liveryParentFor: (mesh: THREE.Mesh) => THREE.Object3D | null
  dims: { width: number; length: number; height: number }
  /** Frees everything this copy owns: cloned materials and livery decals.
   *  Geometry and textures are the cache's and stay. */
  dispose: () => void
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
  /** Glass tint chosen in the garage. */
  glass?: { colour: string; opacity: number }
}

/** The eight Vietnamese models ship exterior-only, so their cabins are built
 *  here from the measured cabin (wheel, cushion, glass top) and body dims:
 *  light seats that read through the tint, dash, console, wheel, floor and
 *  headliner, sized to stay inside the glasshouse. Named 'Interior' so the
 *  detailed cockpit view hides it like a grafted interior. An M emblem
 *  covers the maker's V emblem front and rear (rebrand, 2026-12-25). */
const VIET_IDS = new Set(['fadil', 'luxa', 'luxsa', 'vf3', 'vf3plus', 'vf9', 'vf9cabrio'])
function addVietInterior(root: THREE.Group, id: string, dims: { width: number; length: number; height: number }, cabin: Cabin): void {
  const g = new THREE.Group()
  g.name = 'Interior'
  const seatMat = new THREE.MeshStandardMaterial({ color: 0xa98f70, roughness: 0.94 })
  const seatDark = new THREE.MeshStandardMaterial({ color: 0x6f5a42, roughness: 0.94 })
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x3a3f47, roughness: 0.7 })
  const lightMat = new THREE.MeshStandardMaterial({ color: 0x9a9488, roughness: 0.95 })
  const screenMat = new THREE.MeshStandardMaterial({ color: 0x10151d, roughness: 0.25, emissive: 0x1d3a52, emissiveIntensity: 0.7 })
  const box = (mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, rx = 0): THREE.Mesh => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
    m.position.set(x, y, z)
    m.rotation.x = rx
    g.add(m)
    return m
  }
  const W = dims.width * 0.76
  const bus = id === 'vinbus'
  const cabrio = id === 'vf9cabrio'
  const wheel = cabin.wheel
  const cushionY = bus ? 1.05 : cabin.cushionY
  const seat = (x: number, z: number, w = 0.52): void => {
    box(seatMat, w, 0.13, 0.5, x, cushionY, z)
    box(seatMat, w, 0.62, 0.13, x, cushionY + 0.36, z - 0.3, -0.16)
    box(seatDark, w * 0.55, 0.16, 0.1, x, cushionY + 0.74, z - 0.36, -0.16)
    box(trimMat, w * 0.8, cushionY - 0.28, 0.4, x, (cushionY + 0.28) / 2, z)
  }
  const frontZ = wheel.z - 0.62
  if (cabrio) {
    // The open-top model carries its own seats and dash; adding the built
    // cabin doubled them. It only gets the badge below.
  } else if (bus) {
    seat(wheel.x, frontZ, 0.56)
    for (let r = 0; r < 5; r += 1) {
      const z = frontZ - 1.15 - r * 0.92
      if (z < -dims.length / 2 + 0.55) break
      seat(-W / 4, z, 0.54)
      seat(W / 4, z, 0.54)
    }
    box(trimMat, W, 0.08, dims.length * 0.86, 0, 0.32, -0.2)
    box(lightMat, W * 0.9, 0.05, dims.length * 0.72, 0, dims.height - 0.3, -0.2)
  } else {
    seat(W / 4, frontZ)
    seat(-W / 4, frontZ)
    const rearZ = frontZ - (id === 'vf3' || id === 'vf3plus' || id === 'fadil' ? 0.82 : 0.95)
    box(seatMat, W * 0.92, 0.14, 0.52, 0, cushionY + 0.02, rearZ)
    box(seatMat, W * 0.92, 0.6, 0.13, 0, cushionY + 0.38, rearZ - 0.31, -0.18)
    if (id === 'vf9' || id === 'luxsa') {
      const z3 = rearZ - 0.88
      box(seatMat, W * 0.85, 0.14, 0.48, 0, cushionY + 0.04, z3)
      box(seatMat, W * 0.85, 0.55, 0.12, 0, cushionY + 0.38, z3 - 0.29, -0.18)
    }
    box(trimMat, W, 0.07, dims.length * 0.62, 0, 0.3, frontZ - 0.55)
    if (!cabrio) box(lightMat, W * 0.66, 0.04, dims.length * 0.34, 0, cabin.glassTop - 0.16, frontZ - 0.55)
    box(trimMat, 0.24, 0.34, 0.85, 0, cushionY + 0.08, frontZ + 0.18)
  }
  // Dash, screen and wheel under the windscreen (not on the cabrio, whose
  // own dash and wheel are in the model).
  const dashY = wheel.y + 0.1
  if (!cabrio) {
  box(trimMat, W, 0.22, 0.42, 0, dashY, wheel.z + 0.34)
  box(trimMat, W, 0.05, 0.4, 0, dashY + 0.13, wheel.z + 0.34)
  box(screenMat, 0.34, 0.22, 0.03, 0, dashY + 0.16, wheel.z + 0.2, -0.2)
  const rim = new THREE.Mesh(new THREE.TorusGeometry(cabin.wheelRadius, 0.022, 8, 28), trimMat)
  rim.position.set(wheel.x, wheel.y, wheel.z)
  rim.rotation.x = -0.35
  g.add(rim)
  box(trimMat, cabin.wheelRadius * 1.7, 0.035, 0.03, wheel.x, wheel.y, wheel.z)
  box(trimMat, 0.09, 0.09, 0.3, wheel.x, wheel.y - 0.03, wheel.z + 0.16, 0.3)
  }
  root.add(g)
  // M emblem over the maker's V, front and rear: a chrome M in a dark
  // shield ring, no lettering on the body (user order, 2026-12-25).
  const badge = (z: number, flip: boolean): void => {
    const canvas = document.createElement('canvas')
    canvas.width = 256
    canvas.height = 256
    const ctx = canvas.getContext('2d')!
    // Shield disc.
    const disc = ctx.createRadialGradient(108, 96, 20, 128, 128, 124)
    disc.addColorStop(0, '#2b3644')
    disc.addColorStop(1, '#10161f')
    ctx.fillStyle = disc
    ctx.beginPath()
    ctx.arc(128, 128, 120, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = '#d8b25a'
    ctx.lineWidth = 7
    ctx.stroke()
    ctx.strokeStyle = 'rgba(216,178,90,0.35)'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(128, 128, 106, 0, Math.PI * 2)
    ctx.stroke()
    // Stylised M: two stems and a deep centre valley, chrome gradient.
    const chrome = ctx.createLinearGradient(0, 62, 0, 196)
    chrome.addColorStop(0, '#ffffff')
    chrome.addColorStop(0.45, '#c9d4e2')
    chrome.addColorStop(0.55, '#7e8ea3')
    chrome.addColorStop(1, '#e8eef6')
    ctx.strokeStyle = chrome
    ctx.lineWidth = 30
    ctx.lineCap = 'square'
    ctx.lineJoin = 'miter'
    ctx.beginPath()
    ctx.moveTo(62, 192)
    ctx.lineTo(62, 66)
    ctx.lineTo(128, 150)
    ctx.lineTo(194, 66)
    ctx.lineTo(194, 192)
    ctx.stroke()
    const tex = new THREE.CanvasTexture(canvas)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 4
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(bus ? 0.46 : 0.3, bus ? 0.46 : 0.3),
      new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.35, metalness: 0.35, polygonOffset: true, polygonOffsetFactor: -4 }),
    )
    m.name = 'm-emblem'
    m.position.set(0, dims.height * (flip ? 0.6 : 0.47), z)
    if (flip) m.rotation.y = Math.PI
    else m.rotation.x = -0.22
    root.add(m)
  }
  badge(dims.length / 2 - 0.05, false)
  badge(-dims.length / 2 - 0.012, true)
}

/** The two clay models (the bus and the open-top) get the detail their source
 *  mesh never had, built from the body dims: window pillars and lamps on the
 *  bus so the glass band reads as windows, a windscreen frame and a tonneau
 *  cover on the cabrio so the glass and rear deck read as parts, not slabs.
 *  Named 'clay-detail' so dispose() frees it with the interior. */
function addClayDetails(root: THREE.Group, id: string, dims: { width: number; length: number; height: number }): void {
  const g = new THREE.Group()
  g.name = 'clay-detail'
  const trim = new THREE.MeshStandardMaterial({ color: 0x17191e, roughness: 0.55, metalness: 0.1 })
  const chrome = new THREE.MeshStandardMaterial({ color: 0xb9c0c9, roughness: 0.28, metalness: 0.9 })
  const head = new THREE.MeshStandardMaterial({ color: 0xf4f7fa, roughness: 0.18, emissive: 0xdfeaf5, emissiveIntensity: 0.85 })
  const tail = new THREE.MeshStandardMaterial({ color: 0x7a0d12, roughness: 0.25, emissive: 0xc0161d, emissiveIntensity: 0.8 })
  const amber = new THREE.MeshStandardMaterial({ color: 0x2a1c08, roughness: 0.4, emissive: 0xff9a1f, emissiveIntensity: 0.9 })
  const leather = new THREE.MeshStandardMaterial({ color: 0x3d2c22, roughness: 0.9 })
  const box = (mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, rz = 0): void => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
    m.position.set(x, y, z)
    m.rotation.x = rx
    m.rotation.z = rz
    g.add(m)
  }
  const W = dims.width
  const L = dims.length
  const H = dims.height
  if (id === 'vinbus') {
    // Window pillars over the glass band, both sides, plus the rails that
    // bound it: the band becomes a row of windows instead of one grey slab.
    const glassY = H * 0.8
    const glassH = H * 0.26
    for (const side of [-1, 1]) {
      const x = side * (W / 2 + 0.012)
      for (let i = 0; i < 8; i += 1) box(trim, 0.035, glassH, 0.1, x, glassY, L * 0.3 - i * (L * 0.095))
      box(trim, 0.03, 0.07, L * 0.72, x, glassY + glassH / 2, -L * 0.03)
      box(chrome, 0.03, 0.06, L * 0.72, x, glassY - glassH / 2 - 0.04, -L * 0.03)
      box(trim, 0.03, 0.16, L * 0.82, x, H * 0.16, -L * 0.02)
    }
    // Front: lamps, grille and a destination sign; rear: tail lamps.
    for (const side of [-1, 1]) {
      box(head, W * 0.24, 0.2, 0.05, side * W * 0.33, H * 0.34, L / 2 + 0.01, -0.1)
      box(tail, W * 0.12, 0.34, 0.06, side * W * 0.3, H * 0.42, -L / 2 + 0.02)
    }
    box(trim, W * 0.44, H * 0.16, 0.05, 0, H * 0.2, L / 2 + 0.01, -0.1)
    box(trim, W * 0.5, 0.3, 0.05, 0, H * 0.9, L / 2 - 0.22, -0.3)
    box(amber, W * 0.42, 0.14, 0.055, 0, H * 0.9, L / 2 - 0.215, -0.3)
  } else if (id === 'vf9cabrio') {
    // Windscreen frame: two raked A-pillars and a header bar, following the
    // glass plane from the dash up to its top edge.
    const topY = H * 0.93
    const baseY = H * 0.62
    const topZ = L * 0.1
    const baseZ = L * 0.26
    const len = Math.hypot(topY - baseY, baseZ - topZ)
    const rake = Math.atan2(baseZ - topZ, topY - baseY)
    for (const side of [-1, 1]) box(trim, 0.06, len, 0.06, side * W * 0.36, (topY + baseY) / 2, (topZ + baseZ) / 2, -rake)
    box(trim, W * 0.76, 0.06, 0.08, 0, topY, topZ)
    box(trim, W * 0.76, 0.05, 0.1, 0, baseY, baseZ)
    // Tonneau cover over the flat rear deck, with two headrest humps.
    box(leather, W * 0.72, 0.06, L * 0.32, 0, H * 0.65, -L * 0.29, 0.04)
    for (const side of [-1, 1]) box(leather, W * 0.24, 0.1, L * 0.1, side * W * 0.2, H * 0.7, -L * 0.2, 0.04)
  }
  root.add(g)
}

/** A fresh copy of a car, dressed. Without `look` the car keeps its own colours (a rival). */
export function makeModelCar(body: string, lod: Lod, look?: Dressing): ModelCar | null {
  const id = modelFor(body)
  const source = cache.get(`${id}:${lod}`) ?? cache.get(`${id}:race`)
  if (!source) return null
  touch(cache.has(`${id}:${lod}`) ? `${id}:${lod}` : `${id}:race`)
  const main = mainPaint.get(id)
  const scale = vehicleScale(id)
  const kind = vehicleKind(id)
  const clone = source.clone(true)
  const box = new THREE.Box3().setFromObject(clone)
  const size = box.getSize(new THREE.Vector3())
  const centre = box.getCenter(new THREE.Vector3())
  clone.position.set(-centre.x, -box.min.y, -centre.z)
  const holder = new THREE.Group()
  holder.add(clone)
  holder.scale.setScalar(scale)
  const root = new THREE.Group()
  root.add(holder)

  // Every material of the model is shared by its meshes; the car gets its own copy of each, so two cars can differ.
  const copies = new Map<string, THREE.Material>()
  const lamps: THREE.MeshStandardMaterial[] = []
  const paintMats: THREE.MeshStandardMaterial[] = []
  const rimMats: THREE.MeshStandardMaterial[] = []
  const glassMats: THREE.MeshStandardMaterial[] = []
  const dress = (original: THREE.Material, onWheel: boolean): THREE.Material => {
    const key = `${onWheel ? 'w' : 'b'}:${original.uuid}`
    const known = copies.get(key)
    if (known) return known
    const base = original as THREE.MeshStandardMaterial
    const name = base.name
    let m: THREE.MeshStandardMaterial
    const isPaint = name.startsWith('Paint_')
    if (isPaint && !look?.simple) {
      // Deep automotive paint: a slightly metallic flake base under a clear coat.
      // One finish for every source model (the audit's white hood/roof streaks
      // came from a harder coat over a stronger env): the coat is a touch softer
      // and the env calmer, so the colour stays rich instead of blowing white.
      // A textured paint (the double-decker's livery) keeps its map and normal
      // map under the coat; the chosen colour tints it.
      const coated = new THREE.MeshPhysicalMaterial({ color: base.color.clone(), map: base.map ?? null, normalMap: base.normalMap ?? null, metalness: Math.min(Math.max(base.metalness, 0.18), 0.32), roughness: 0.36, clearcoat: 1, clearcoatRoughness: 0.18 })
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
    // The non-paint surfaces get their real-world finish too: polished chrome, brushed alloy,
    // matte rubber, woven carbon under clear coat, soft interior trim.
    if (name === 'Tyre' || /^Sidewall|^Tread/.test(name) || name === 'Rubber') {
      if (name === 'Tyre') m.color = new THREE.Color(0x1d1f24)
      m.roughness = 0.94
      m.metalness = 0
    } else if (onWheel && isRim(name)) {
      // Painted alloy, not a mirror and not a white disc: enough metal and a
      // tight enough highlight that spokes separate from the dark barrel.
      m.metalness = 0.52
      m.roughness = 0.3
    } else if (/^Alloy_(Dark|Black)/.test(name)) {
      m.color = new THREE.Color(0x23262c)
      m.metalness = 0.6
      m.roughness = 0.5
    } else if (name === 'Chrome' || name === 'Mirror') {
      m.metalness = 1
      m.roughness = name === 'Mirror' ? 0.08 : 0.14
    } else if (/^(Alloy|Alu|Gold)/.test(name)) {
      m.metalness = 0.9
      m.roughness = Math.min(Math.max(m.roughness, 0.26), 0.36)
    } else if (name === 'Carbon' && !look?.simple) {
      // Keep the weave: dropping the map left the formula car's wings and
      // floor (and the prototype's splitter) plain white.
      const carbon = new THREE.MeshPhysicalMaterial({ color: base.map ? new THREE.Color(0xc9ced6) : base.color.clone(), map: base.map ?? null, normalMap: base.normalMap ?? null, metalness: 0.35, roughness: 0.46, clearcoat: 0.8, clearcoatRoughness: 0.22 })
      carbon.name = name
      carbon.polygonOffset = true
      carbon.polygonOffsetFactor = -2
      carbon.polygonOffsetUnits = -2
      carbon.side = THREE.DoubleSide
      m = carbon
    } else if (name === 'Plastic') {
      m.roughness = 0.7
      m.metalness = 0.02
    } else if (name === 'Piano') {
      m.roughness = 0.18
      m.metalness = 0.15
    } else if (/^(Interior|Seat|Trim|Headliner|Carpet)/.test(name)) {
      m.roughness = 0.94
      m.metalness = 0
      // Cream/tan trim blew to white under the studio dome; pull it back to
      // the warm grey it is, on every model that wears it.
      if (/Cream|Tan/.test(name)) m.color.multiplyScalar(0.62)
      // The cabrio's own seats/deck are flat tan clay; dress them as leather.
      if (id === 'vf9cabrio' && name === 'Seat') m.color = new THREE.Color(0x6b4a36)
      if (id === 'vf9cabrio' && name === 'Interior') m.color = new THREE.Color(0x2a2c33)
      if (id === 'vinbus' && name === 'Interior') m.color = new THREE.Color(0x2e3138)
    } else if (/^Caliper/.test(name)) {
      m.roughness = 0.35
      m.metalness = 0.3
    } else if (/^(Steel|Disc|Exhaust|Titanium|Cast|Nut|Pedal|Axle|Damper|Spring|Strap|Bolt|Mesh)/.test(name)) {
      m.metalness = 0.85
      m.roughness = Math.min(Math.max(m.roughness, 0.3), 0.48)
    } else if (/^(Dark|Intake|Gap|Arch|Under|Chassis|Seal|Speaker|Wiper|Mirror_Case|Grille|Lamp_Black|Frit|Pad|Belt)/.test(name)) {
      m.roughness = 0.78
      m.metalness = 0.05
    } else if (/^Screens?$|^Screen_Edge/.test(name)) {
      m.roughness = 0.22
      m.metalness = 0.1
    } else if (name === 'Wood') {
      m.roughness = 0.38
      m.metalness = 0
    } else if (name === 'Lens' || name === 'Lamp_Glass') {
      m.roughness = 0.08
      m.metalness = 0.1
    }
    if (look?.env) {
      m.envMap = look.env
      m.envMapIntensity = (isPaint ? 0.6 : /Chrome|Alloy|Alu|Gold|Mirror/.test(name) ? 1.0 : /^Glass/.test(name) ? 0.9 : name === 'Carbon' ? 0.55 : name === 'Piano' ? 0.7 : 0.32) * (look.envScale ?? 1)
    }
    if (name === 'Glass' || name === 'Glass_Dark') {
      // The models' glass colour is near black, and drawn double-sided at high opacity it became a
      // solid black band along the cabin and across the tail. A blue-grey tint at moderate opacity
      // reads as glass: the seats show through, softly. It is a physical material with a
      // clear coat and a strong environment reflection, because plain transparent standard material
      // went invisible from high orbit angles (windscreen, roof and rear glass all read as holes
      // with the seats exposed). The reflection is what tells the eye "glass is here" from above,
      // where the tint alone is too weak against a bright interior.
      const glass = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(look?.glass?.colour ?? (name === 'Glass' ? 0x9dbfd4 : 0x5d7d94)).multiplyScalar(0.78),
        transparent: true,
        opacity: look?.glass ? Math.min(0.85, look.glass.opacity * 0.88 + (name === 'Glass_Dark' ? 0.08 : 0)) : name === 'Glass' ? 0.4 : 0.54,
        roughness: 0.07,
        metalness: 0,
        clearcoat: 1,
        clearcoatRoughness: 0.1,
        specularIntensity: 0.9,
        // Calmer than the old 1.6: at that strength the big flat glass of the
        // Vietnamese models reflected the soft boxes as a milky white slab.
        envMap: look?.env ?? null,
        envMapIntensity: 0.65 * (look?.envScale ?? 1),
        depthWrite: false,
        side: THREE.DoubleSide,
      })
      glass.name = name
      m = glass
    }
    // The shell is a single surface: from some angles you would see straight through the car where the
    // inside faces are culled. Drawing both sides keeps the body solid (the interior below fills the cabin).
    if (isPaint || name === 'Plastic' || name === 'Carbon') m.side = THREE.DoubleSide
    if (LAMPS.has(name)) {
      if (name === 'Lens_Red') m.emissive = new THREE.Color(0xff1a1a)
      lamps.push(m)
    }
    if (name === main) paintMats.push(m)
    if (onWheel && isRim(name)) rimMats.push(m)
    if (name === 'Glass' || name === 'Glass_Dark') glassMats.push(m)
    copies.set(key, m)
    return m
  }

  const wheels: THREE.Object3D[] = []
  const front: THREE.Object3D[] = []
  const paintMeshes: THREE.Mesh[] = []
  let wheelRadius = 0.35
  const wheelNodes: THREE.Object3D[] = []
  clone.traverse((o) => {
    if (/^Wheel_/.test(o.name)) wheelNodes.push(o)
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    let onWheel = false
    for (let p: THREE.Object3D | null = mesh; p; p = p.parent) if (/^Wheel_/.test(p.name)) onWheel = true
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map((m) => dress(m, onWheel)) : dress(mesh.material, onWheel)
    // Glass blends last among the car's transparents (decals, underglow), so
    // nothing transparent inside the cabin can paint over the tint.
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    if (mats.some((m) => m.name === 'Glass' || m.name === 'Glass_Dark')) mesh.renderOrder = 10
    // The underbody tray is nearly as wide as the body, so its flat side face
    // showed as a solid black band along the sill and across the lower
    // wheels (Taifu in the garage). Tuck the tray/arch/chassis shells inboard
    // of the tyres; they are black-on-black, so the arch gap does not read.
    if (!onWheel && mats.some((m) => m.name === 'Under' || m.name === 'Chassis' || m.name === 'Arch')) mesh.scale.x *= 0.88
    if (!Array.isArray(mesh.material) && mesh.material.name === main) paintMeshes.push(mesh)
  })
  // A semi trailer pivots on its kingpin, ahead of the tractor's rear axles.
  // The trailer mesh and its wheels are gathered under one pivot there, so a
  // turn can articulate it instead of dragging an eleven-metre rigid box.
  let trailerPivot: THREE.Group | null = null
  const trailerNode = clone.getObjectByName('Trailer')
  if (trailerNode?.parent) {
    trailerPivot = new THREE.Group()
    trailerPivot.position.set(0, 0, -2.45)
    trailerNode.parent.add(trailerPivot)
    trailerPivot.attach(trailerNode)
    for (const node of wheelNodes.filter((n) => /^Wheel_T/.test(n.name))) trailerPivot.attach(node)
  }
  // A motorcycle steers with its whole fork. Wrap it at the steering head;
  // the front wheel inside only spins, it does not steer a second time.
  const forkNode = clone.getObjectByName('Fork')
  if (forkNode?.parent) {
    const forkPivot = new THREE.Group()
    forkPivot.position.copy(forkNode.position)
    forkNode.parent.add(forkPivot)
    forkPivot.add(forkNode)
    forkNode.position.set(0, 0, 0)
    front.push(forkPivot)
  }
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
    if (/^Wheel_F[LR]$/.test(node.name)) front.push(steerPivot)
  }
  // The race car is the garage car: its model carries the original interior (seats, dash, steering
  // wheel) simplified into a few draw calls by scripts/supercars/add-race-interior.mjs, so the cabin
  // fits the glasshouse exactly. (A procedural cabin sized from the glass bounding box poked through
  // the tapered roof line; there is no driver model, like in the garage.)
  if (wheels[0]) {
    const w = new THREE.Box3().setFromObject(wheels[0]).getSize(new THREE.Vector3())
    wheelRadius = (Math.max(w.y, w.z) / 2) * scale
  }
  const glow = (value: number, brake = 0): void => {
    // Tail lamps (Lens_Red / LED_Red) flare up under braking; headlamps stay steady.
    for (const m of lamps) {
      const tail = m.name === 'Lens_Red' || m.name === 'LED_Red'
      m.emissiveIntensity = tail ? value * (0.55 + brake * 2.1) : value
    }
  }
  glow(1)
  // The trailer's stripe/number ride the trailer pivot: parented to the
  // tractor they tore away from the box the moment it articulated.
  const liveryParentFor = (mesh: THREE.Mesh): THREE.Object3D | null => {
    if (!trailerPivot) return null
    for (let p: THREE.Object3D | null = mesh; p; p = p.parent) if (p.name === 'Trailer') return trailerPivot
    return null
  }
  if (look?.livery) {
    addLivery(root, paintMeshes, look.livery, { width: size.x * scale, length: size.z * scale, height: size.y * scale, kind, body: id }, look.env, look.envScale, liveryParentFor)
  }
  // The cabin, measured from the model's own vertices — where the steering wheel
  // is, how high the seat cushion sits, how much glass is over the seat. The
  // cockpit interior and in-car cameras are placed from these numbers.
  let cabin: Cabin | null = null
  let steerPivot: THREE.Group | null = null
  let measuredWheelNode: THREE.Object3D | null = null
  {
    clone.updateMatrixWorld(true)
    const wheelPts: THREE.Vector3[] = []
    const seatPts: THREE.Vector3[] = []
    const glassPts: THREE.Vector3[] = []
    let wheelNode: THREE.Object3D | null = null
    clone.traverse((o) => {
      if (o.name === 'Steering_Wheel') { wheelNode = o; measuredWheelNode = o }
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      // The heavy models' Steering_Wheel is a group of submeshes
      // (Steering_Wheel_1, ...), so matching the mesh's own name measured
      // no wheel at all: cabin came back null and the cockpit eye fell back
      // to a synthetic spot inside the
      // trailer. Any mesh under the Steering_Wheel node counts.
      let onWheelNode = false
      for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p.name === 'Steering_Wheel') onWheelNode = true
      const kind = onWheelNode ? wheelPts : mats.some((m) => /^Seat/.test(m.name)) ? seatPts : mats.some((m) => /^Glass/.test(m.name)) ? glassPts : null
      if (!kind) return
      const pos = mesh.geometry.getAttribute('position')
      const step = Math.max(1, Math.floor(pos.count / 4000))
      const v = new THREE.Vector3()
      for (let i = 0; i < pos.count; i += step) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld)
        // Back out of the clone's centring, into raw model space.
        kind.push(new THREE.Vector3(v.x + centre.x, v.y + box.min.y, v.z + centre.z))
      }
    })
    if (wheelNode && wheelPts.length && seatPts.length && glassPts.length) {
      const wBox = new THREE.Box3()
      for (const p of wheelPts) wBox.expandByPoint(p)
      const wCentre = wBox.getCenter(new THREE.Vector3())
      const wSize = wBox.getSize(new THREE.Vector3())
      // Cushion top: the median seat height on the driver's side, behind the wheel —
      // the backrest is the tall half of that distribution, the cushion the low half.
      const cushionYs = seatPts
        .filter((p) => Math.abs(p.x - wCentre.x) < (kind === 'heavy' ? 0.45 : 0.28) && p.z > wCentre.z - (kind === 'heavy' ? 1.25 : 0.85) && p.z < wCentre.z - 0.1)
        .map((p) => p.y)
        .sort((a, b) => a - b)
      const cushionY = cushionYs.length ? cushionYs[Math.floor(cushionYs.length / 2)] : wCentre.y - 0.2
      const glassNear = glassPts.filter((p) => Math.abs(p.x - wCentre.x) < (kind === 'heavy' ? 0.95 : 0.4) && p.z > wCentre.z - (kind === 'heavy' ? 1.3 : 0.85) && p.z < wCentre.z + (kind === 'heavy' ? 1.6 : 0.1))
      const glassTop = glassNear.length ? Math.max(...glassNear.map((p) => p.y)) : box.max.y
      const toLocal = (p: THREE.Vector3): { x: number; y: number; z: number } => ({
        x: (p.x - centre.x) * scale,
        y: (p.y - box.min.y) * scale,
        z: (p.z - centre.z) * scale,
      })
      cabin = {
        wheel: toLocal(wCentre),
        wheelRadius: (Math.max(wSize.x, wSize.y) / 2) * scale,
        glassTop: (glassTop - box.min.y) * scale,
        cushionY: (cushionY - box.min.y) * scale,
        kind,
      }
      // The wheel turns with the steering: wrap it in a pivot at its centre.
      const node = wheelNode as THREE.Object3D
      const parent = node.parent
      if (parent) {
        parent.updateMatrixWorld(true)
        const localCentre = parent.worldToLocal(wCentre.clone().sub(new THREE.Vector3(centre.x, box.min.y, centre.z)))
        steerPivot = new THREE.Group()
        steerPivot.position.copy(localCentre)
        parent.add(steerPivot)
        steerPivot.attach(node)
      }
    }
  }
  // Vehicles without a car cabin to measure get one from their own geometry:
  // handlebar grips and saddle on the bikes, the open seat and small wheel in
  // the formula car, the closed canopy seat in the endurance prototype.
  const explicit: Record<string, { wheel: [number, number, number]; wheelRadius: number; cushionY: number; glassTop: number }> = {
    kazemoto: { wheel: [0, 0.94, 0.48], wheelRadius: 0.31, cushionY: 0.84, glassTop: 1.78 },
    tabibito: { wheel: [0, 1.09, 0.12], wheelRadius: 0.44, cushionY: 0.72, glassTop: 1.82 },
    senpu: { wheel: [0, 0.6, 0.36], wheelRadius: 0.16, cushionY: 0.42, glassTop: 1.3 },
    ryusei: { wheel: [0, 0.62, 0.42], wheelRadius: 0.17, cushionY: 0.34, glassTop: 0.9 },
    // The Vietnamese Sketchfab models are exterior-only (no steering wheel/seat to
    // measure, Lux A's measured wheel spans the column), so their cabins are
    // placed from the body dimensions: driver left, wheel under the windscreen.
    fadil: { wheel: [0.34, 0.72, 0.35], wheelRadius: 0.18, cushionY: 0.5, glassTop: 1.45 },
    luxa: { wheel: [0.38, 0.83, 0.35], wheelRadius: 0.22, cushionY: 0.55, glassTop: 1.32 },
    luxsa: { wheel: [0.4, 0.85, 0.4], wheelRadius: 0.19, cushionY: 0.6, glassTop: 1.6 },
    vf3: { wheel: [0.32, 0.78, 0.25], wheelRadius: 0.17, cushionY: 0.55, glassTop: 1.55 },
    vf3plus: { wheel: [0.32, 0.78, 0.25], wheelRadius: 0.17, cushionY: 0.55, glassTop: 1.52 },
    vf9: { wheel: [0.42, 0.9, 0.45], wheelRadius: 0.22, cushionY: 0.6, glassTop: 1.65 },
    vf9cabrio: { wheel: [0.42, 0.9, 0.45], wheelRadius: 0.22, cushionY: 0.6, glassTop: 1.5 },
  }
  if (explicit[id]) {
    const e = explicit[id]
    cabin = {
      wheel: { x: (e.wheel[0] - centre.x) * scale, y: (e.wheel[1] - box.min.y) * scale, z: (e.wheel[2] - centre.z) * scale },
      wheelRadius: e.wheelRadius * scale,
      cushionY: (e.cushionY - box.min.y) * scale,
      glassTop: (e.glassTop - box.min.y) * scale,
      kind,
    }
    // The formula car's own wheel still turns with the steering.
    const wheelNodeForSteer = measuredWheelNode as THREE.Object3D | null
    if (!steerPivot && wheelNodeForSteer?.parent) {
      const parent = wheelNodeForSteer.parent
      parent.updateMatrixWorld(true)
      const rawCentre = new THREE.Vector3(e.wheel[0], e.wheel[1], e.wheel[2])
      const localCentre = parent.worldToLocal(rawCentre.clone().sub(new THREE.Vector3(centre.x, box.min.y, centre.z)))
      steerPivot = new THREE.Group()
      steerPivot.position.copy(localCentre)
      parent.add(steerPivot)
      steerPivot.attach(wheelNodeForSteer)
    }
  } else if (cabin) {
    cabin.kind = kind
  }
  if (VIET_IDS.has(id) && cabin) {
    addVietInterior(root, id, { width: size.x * scale, length: size.z * scale, height: size.y * scale }, cabin)
  }
  if (id === 'vf9cabrio') {
    addClayDetails(root, id, { width: size.x * scale, length: size.z * scale, height: size.y * scale })
  }
  return {
    root,
    wheels,
    front,
    half: (size.z * scale) / 2,
    halfWidth: (size.x * scale) / 2,
    height: size.y * scale,
    wheelRadius,
    setGlow: glow,
    cabin,
    setSteer: (steer: number) => {
      if (steerPivot) steerPivot.rotation.z = steer * (kind === 'heavy' ? 0.9 : 1.15)
    },
    kind,
    setTrailer: (angle: number) => {
      if (trailerPivot) trailerPivot.rotation.y = angle
    },
    body: id,
    paintMats,
    rimMats,
    glassMats,
    paintMeshes,
    decalRoot: root,
    liveryParentFor,
    dims: { width: size.x * scale, length: size.z * scale, height: size.y * scale },
    dispose: () => {
      // Decals first: their geometry and number texture are this copy's
      // alone. They may sit under the trailer pivot, not just the root.
      const pieces: THREE.Object3D[] = []
      root.traverse((o) => {
        if (o.name === 'livery') pieces.push(o)
      })
      for (const piece of pieces) {
        const mesh = piece as THREE.Mesh
        mesh.geometry.dispose()
        const mat = mesh.material as THREE.MeshStandardMaterial
        mat.map?.dispose()
        mat.dispose()
        piece.parent?.remove(piece)
      }
      root.traverse((o) => {
        if (o.name === 'Interior' || o.name === 'm-emblem' || o.name === 'clay-detail') {
          o.traverse((c) => {
            const mesh = c as THREE.Mesh
            if (!mesh.isMesh) return
            mesh.geometry.dispose()
            const mat = mesh.material as THREE.MeshStandardMaterial
            mat.map?.dispose()
            mat.dispose()
          })
        }
      })
      for (const mat of copies.values()) mat.dispose()
      copies.clear()
    },
  }
}
