// The cars are Kenney's Car Kit (CC0, public/speed/cars): real modelled cars with wheels that spin. Each car shares one
// colour map; the paint is a strip of that map, so to repaint a car the strip is found once from the model itself (the
// biggest saturated patch on the body) and the fragment shader swaps it for the colour the player chose, keeping the
// light and dark of the original so the car still looks moulded. The rims are recoloured the same way.
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

/** The garage's cars and the model each one wears. Rivals use other models of the kit as they are. */
export const CAR_MODEL: Record<string, string> = {
  mochi: 'sedan-sports',
  daifuku: 'hatchback-sports',
  ramune: 'race-future',
  taiyaki: 'race',
  dango: 'taxi',
}
/** Models for the rivals. */
export const RIVAL_MODELS = ['race', 'hatchback-sports', 'police', 'race-future', 'suv-luxury', 'sedan']

const FILES = ['sedan-sports', 'hatchback-sports', 'race-future', 'race', 'taxi', 'police', 'suv-luxury', 'sedan']
const LENGTH = 4.5

const cache = new Map<string, THREE.Object3D>()
const paintRects = new Map<string, { rect: [number, number, number, number]; base: THREE.Color }>()
let loading: Promise<void> | null = null

export const modelFor = (body: string): string => CAR_MODEL[body] ?? body
export const hasModel = (body: string): boolean => cache.has(modelFor(body))

/** Loads the models once. Never rejects: a car that fails to load is drawn the plain way instead. */
export function preloadCars(): Promise<void> {
  if (!loading) {
    const loader = new GLTFLoader()
    loading = Promise.all(
      FILES.map(async (name) => {
        try {
          const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}speed/cars/${name}.glb`)
          cache.set(name, gltf.scene)
        } catch {
          /* drawn the plain way */
        }
      })
    ).then(() => undefined)
  }
  return loading
}

/** Finds the paint strip of a model: the biggest patch of saturated colour that is not on a wheel. */
function findPaint(name: string, scene: THREE.Object3D): { rect: [number, number, number, number]; base: THREE.Color } | null {
  const known = paintRects.get(name)
  if (known) return known
  type Hit = { x: number; y: number; area: number; r: number; g: number; b: number }
  const hits: Hit[] = []
  let size = 512
  const pixels = new Map<THREE.Texture, ImageData>()
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh || /wheel/.test(mesh.name) || /wheel/.test(mesh.parent?.name ?? '')) return
    const map = (mesh.material as THREE.MeshStandardMaterial).map
    const img = map?.image as HTMLImageElement | undefined
    if (!map || !img) return
    let data = pixels.get(map)
    if (!data) {
      const canvas = document.createElement('canvas')
      canvas.width = img.width
      canvas.height = img.height
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.drawImage(img, 0, 0)
      data = ctx.getImageData(0, 0, img.width, img.height)
      pixels.set(map, data)
    }
    size = data.width
    const geo = mesh.geometry
    const uv = geo.getAttribute('uv')
    const pos = geo.getAttribute('position')
    const idx = geo.index
    const tris = idx ? idx.count / 3 : pos.count / 3
    const a = new THREE.Vector3()
    const b = new THREE.Vector3()
    const c = new THREE.Vector3()
    for (let t = 0; t < tris; t += 1) {
      const i0 = idx ? idx.getX(t * 3) : t * 3
      const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1
      const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2
      a.fromBufferAttribute(pos, i0)
      b.fromBufferAttribute(pos, i1)
      c.fromBufferAttribute(pos, i2)
      const area = b.sub(a).cross(c.sub(a)).length() / 2
      const u = (uv.getX(i0) + uv.getX(i1) + uv.getX(i2)) / 3
      const v = (uv.getY(i0) + uv.getY(i1) + uv.getY(i2)) / 3
      const x = Math.min(data.width - 1, Math.max(0, Math.floor(u * data.width)))
      const y = Math.min(data.height - 1, Math.max(0, Math.floor(v * data.height)))
      const k = (y * data.width + x) * 4
      const [r, g, bl] = [data.data[k], data.data[k + 1], data.data[k + 2]]
      const hi = Math.max(r, g, bl)
      const lo = Math.min(r, g, bl)
      if (hi > 120 && (hi - lo) / hi > 0.4) hits.push({ x, y, area, r, g, b: bl })
    }
  })
  if (!hits.length) return null
  // The paint is the heaviest column of the colour map (a strip of shades of one colour).
  const column = new Map<number, number>()
  for (const h of hits) column.set(Math.floor(h.x / 20), (column.get(Math.floor(h.x / 20)) ?? 0) + h.area)
  const best = [...column.entries()].sort((p, q) => q[1] - p[1])[0][0]
  const mine = hits.filter((h) => Math.floor(h.x / 20) === best)
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  let [r, g, b, w] = [0, 0, 0, 0]
  for (const h of mine) {
    x0 = Math.min(x0, h.x)
    x1 = Math.max(x1, h.x)
    y0 = Math.min(y0, h.y)
    y1 = Math.max(y1, h.y)
    r += h.r * h.area
    g += h.g * h.area
    b += h.b * h.area
    w += h.area
  }
  const found = { rect: [(x0 - 3) / size, (y0 - 3) / size, (x1 + 4) / size, (y1 + 4) / size] as [number, number, number, number], base: new THREE.Color().setRGB(r / w / 255, g / w / 255, b / w / 255, THREE.SRGBColorSpace) }
  paintRects.set(name, found)
  return found
}

/** Swaps one rectangle of the colour map for a colour, keeping the shading of the original. */
function repaint(material: THREE.MeshStandardMaterial, rect: [number, number, number, number], base: THREE.Color, colour: THREE.Color): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRect = { value: new THREE.Vector4(...rect) }
    shader.uniforms.uBase = { value: base }
    shader.uniforms.uPaint = { value: colour }
    shader.fragmentShader = shader.fragmentShader.replace('void main() {', 'uniform vec4 uRect;\nuniform vec3 uBase;\nuniform vec3 uPaint;\nvoid main() {').replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      #ifdef USE_MAP
      if (vMapUv.x >= uRect.x && vMapUv.x <= uRect.z && vMapUv.y >= uRect.y && vMapUv.y <= uRect.w) {
        float shade = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)) / max(0.001, dot(uBase, vec3(0.2126, 0.7152, 0.0722)));
        diffuseColor.rgb = uPaint * clamp(shade, 0.3, 1.7);
      }
      #endif`
    )
  }
  material.customProgramCacheKey = () => 'speed-car-paint'
  material.needsUpdate = true
}

export interface ModelCar {
  root: THREE.Group
  wheels: THREE.Object3D[]
  front: THREE.Object3D[]
  /** Half the length of the car, in metres. */
  half: number
}

/** A fresh copy of a model, scaled to the size of a racing car and, for the player, repainted. */
export function makeModelCar(body: string, look?: { paint: string; rims: string }): ModelCar | null {
  const name = modelFor(body)
  const source = cache.get(name)
  if (!source) return null
  const clone = source.clone(true)
  const box = new THREE.Box3().setFromObject(clone)
  const size = box.getSize(new THREE.Vector3())
  const scale = LENGTH / size.z
  const centre = box.getCenter(new THREE.Vector3())
  const root = new THREE.Group()
  clone.position.set(-centre.x, -box.min.y, -centre.z)
  const holder = new THREE.Group()
  holder.add(clone)
  holder.scale.setScalar(scale)
  root.add(holder)
  const paint = look ? findPaint(name, source) : null
  const wheels: THREE.Object3D[] = []
  const front: THREE.Object3D[] = []
  clone.traverse((o) => {
    if (/^wheel-/.test(o.name)) {
      o.rotation.order = 'YXZ'
      wheels.push(o)
      if (/front/.test(o.name)) front.push(o)
    }
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.material = (mesh.material as THREE.Material).clone()
    const onWheel = /wheel/.test(mesh.name) || /wheel/.test(mesh.parent?.name ?? '')
    if (look && onWheel) repaint(mesh.material as THREE.MeshStandardMaterial, [0.55, 0.45, 0.65, 0.55], new THREE.Color().setRGB(1, 0.596, 0.196, THREE.SRGBColorSpace), new THREE.Color(look.rims))
    else if (look && paint) repaint(mesh.material as THREE.MeshStandardMaterial, paint.rect, paint.base, new THREE.Color(look.paint))
  })
  return { root, wheels, front, half: (size.z * scale) / 2 }
}
