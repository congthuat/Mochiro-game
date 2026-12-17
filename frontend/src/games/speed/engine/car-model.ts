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
  dango: 'suv-luxury',
}
/** Models for the rivals. */
export const RIVAL_MODELS = ['race', 'hatchback-sports', 'police', 'race-future', 'taxi', 'sedan']

const FILES = ['sedan-sports', 'hatchback-sports', 'race-future', 'race', 'taxi', 'police', 'suv-luxury', 'sedan']
const LENGTH = 4.5

const cache = new Map<string, THREE.Object3D>()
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

interface Strip {
  /** Where the strip sits in the colour map (u0, v0, u1, v1). */
  rect: [number, number, number, number]
  /** The light and dark of the original strip, as linear luminance, and the average. */
  lo: number
  hi: number
  mid: number
}
interface Analysis {
  paint: Strip | null
  rims: Strip | null
}
const analysed = new Map<string, Analysis>()

const lum = (c: THREE.Color): number => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b

/** The heaviest column of saturated colour among some pixels: that is a strip of shades of one colour. */
function strip(hits: { x: number; y: number; area: number; l: number }[], size: number): Strip | null {
  if (!hits.length) return null
  const column = new Map<number, number>()
  for (const h of hits) column.set(Math.floor(h.x / 20), (column.get(Math.floor(h.x / 20)) ?? 0) + h.area)
  const best = [...column.entries()].sort((p, q) => q[1] - p[1])[0][0]
  const mine = hits.filter((h) => Math.floor(h.x / 20) === best)
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  let [lo, hi, sum, weight] = [Infinity, -Infinity, 0, 0]
  for (const h of mine) {
    x0 = Math.min(x0, h.x)
    x1 = Math.max(x1, h.x)
    y0 = Math.min(y0, h.y)
    y1 = Math.max(y1, h.y)
    lo = Math.min(lo, h.l)
    hi = Math.max(hi, h.l)
    sum += h.l * h.area
    weight += h.area
  }
  return { rect: [(x0 - 3) / size, (y0 - 3) / size, (x1 + 4) / size, (y1 + 4) / size], lo, hi: Math.max(hi, lo + 0.02), mid: sum / weight }
}

/**
 * Reads a model once: where its paint is, where its rims are, and which of its faces are lamps (a bright or warm patch on
 * the very front or back, facing out). The lamps are marked on the geometry (`aGlow`) so a lamp glows whatever colour the
 * car is painted.
 */
function analyse(name: string, scene: THREE.Object3D): Analysis {
  const known = analysed.get(name)
  if (known) return known
  const paintHits: { x: number; y: number; area: number; l: number }[] = []
  const rimHits: { x: number; y: number; area: number; l: number }[] = []
  let size = 512
  const pixels = new Map<THREE.Texture, ImageData>()
  const box = new THREE.Box3().setFromObject(scene)
  const length = box.max.z - box.min.z
  const height = box.max.y - box.min.y
  const pending: { mesh: THREE.Mesh; lamps: number[]; x: number; y: number; l: number }[] = []
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    const onWheel = /wheel/.test(mesh.name) || /wheel/.test(mesh.parent?.name ?? '')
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
    const n = new THREE.Vector3()
    mesh.updateWorldMatrix(true, false)
    const lamps = new Float32Array(pos.count)
    const mark: number[] = []
    for (let t = 0; t < tris; t += 1) {
      const i0 = idx ? idx.getX(t * 3) : t * 3
      const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1
      const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2
      a.fromBufferAttribute(pos, i0).applyMatrix4(mesh.matrixWorld)
      b.fromBufferAttribute(pos, i1).applyMatrix4(mesh.matrixWorld)
      c.fromBufferAttribute(pos, i2).applyMatrix4(mesh.matrixWorld)
      n.copy(b).sub(a).cross(c.clone().sub(a))
      const area = n.length() / 2
      n.normalize()
      const u = (uv.getX(i0) + uv.getX(i1) + uv.getX(i2)) / 3
      const v = (uv.getY(i0) + uv.getY(i1) + uv.getY(i2)) / 3
      const x = Math.min(data.width - 1, Math.max(0, Math.floor(u * data.width)))
      const y = Math.min(data.height - 1, Math.max(0, Math.floor(v * data.height)))
      const k = (y * data.width + x) * 4
      const [r, g, bl] = [data.data[k], data.data[k + 1], data.data[k + 2]]
      const hi = Math.max(r, g, bl)
      const lo = Math.min(r, g, bl)
      const colour = new THREE.Color().setRGB(r / 255, g / 255, bl / 255, THREE.SRGBColorSpace)
      const l = lum(colour)
      const saturated = hi > 120 && (hi - lo) / hi > 0.4
      if (saturated) (onWheel ? rimHits : paintHits).push({ x, y, area, l })
      // A lamp: on the very front or back, facing out, at the height of lamps, and a bright or warm colour.
      if (!onWheel) {
        const cz = (a.z + b.z + c.z) / 3
        const cy = (a.y + b.y + c.y) / 3
        const atEnd = Math.abs(cz - (box.max.z + box.min.z) / 2) > length * 0.38
        const lampHeight = cy - box.min.y > height * 0.22 && cy - box.min.y < height * 0.72
        const facing = Math.abs(n.z) > 0.6
        const bright = hi > 215 && (hi - lo) / hi < 0.5
        const warm = hi > 150 && (hi - lo) / hi > 0.55
        if (atEnd && lampHeight && facing && (bright || warm)) {
          lamps[i0] = lamps[i1] = lamps[i2] = 1
          mark.push(x, y, l)
        }
      }
    }
    if (mark.length) pending.push({ mesh, lamps: Array.from(lamps), x: 0, y: 0, l: 0 })
    else if (!onWheel) geo.setAttribute('aGlow', new THREE.BufferAttribute(new Float32Array(pos.count), 1))
  })
  const paint = strip(paintHits, size)
  // A lamp that is the paint itself (a red car's red body at the back) is not a lamp: the paint strip is cut out afterwards.
  for (const p of pending) {
    const geo = p.mesh.geometry
    const uv = geo.getAttribute('uv')
    const flags = new Float32Array(p.lamps)
    if (paint) {
      for (let i = 0; i < flags.length; i += 1) {
        if (!flags[i]) continue
        const u = uv.getX(i)
        const v = uv.getY(i)
        if (u >= paint.rect[0] && u <= paint.rect[2] && v >= paint.rect[1] && v <= paint.rect[3]) flags[i] = 0
      }
    }
    geo.setAttribute('aGlow', new THREE.BufferAttribute(flags, 1))
  }
  const found: Analysis = { paint, rims: strip(rimHits, size) }
  analysed.set(name, found)
  return found
}

interface Dress {
  strip?: Strip
  colour?: THREE.Color
  /** The lamps' glow, shared by every material of one car so a track can turn it up. */
  glow?: { value: number }
  /** How much of the paint's own colour is lit from inside, so a light car is still light on a night track. */
  lift?: { value: number }
}

/** Repaints a strip of the colour map with a gradient (dark to light of the new colour) and lights the lamps. */
function dress(material: THREE.MeshStandardMaterial, d: Dress): void {
  material.onBeforeCompile = (shader) => {
    let vs = shader.vertexShader
    let fs = shader.fragmentShader
    if (d.strip && d.colour) {
      shader.uniforms.uRect = { value: new THREE.Vector4(...d.strip.rect) }
      shader.uniforms.uTone = { value: new THREE.Vector3(d.strip.lo, d.strip.hi, d.strip.mid) }
      shader.uniforms.uPaint = { value: d.colour }
      fs = fs.replace('void main() {', 'uniform vec4 uRect;\nuniform vec3 uTone;\nuniform vec3 uPaint;\nvoid main() {').replace(
        '#include <map_fragment>',
        `float paintMask = 0.0;
      #include <map_fragment>
      #ifdef USE_MAP
      if (vMapUv.x >= uRect.x && vMapUv.x <= uRect.z && vMapUv.y >= uRect.y && vMapUv.y <= uRect.w) {
        float l = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        float mid = clamp((uTone.z - uTone.x) / max(0.001, uTone.y - uTone.x), 0.15, 0.85);
        float t = clamp((l - uTone.x) / max(0.001, uTone.y - uTone.x), 0.0, 1.0);
        vec3 dark = uPaint * 0.4;
        vec3 body = min(vec3(1.0), uPaint * 1.12);
        vec3 light = mix(body, vec3(1.0), 0.36);
        diffuseColor.rgb = t < mid ? mix(dark, body, t / mid) : mix(body, light, (t - mid) / (1.0 - mid));
        paintMask = 1.0;
      }
      #endif`
      )
    }
    if (d.strip && d.colour && d.lift) {
      shader.uniforms.uLift = d.lift
      fs = fs.replace('void main() {', 'uniform float uLift;\nvoid main() {').replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance += diffuseColor.rgb * paintMask * uLift;`)
    }
    if (d.glow) {
      shader.uniforms.uGlow = d.glow
      vs = vs.replace('void main() {', 'attribute float aGlow;\nvarying float vGlow;\nvoid main() {\n  vGlow = aGlow;')
      fs = fs.replace('void main() {', 'varying float vGlow;\nuniform float uGlow;\nvoid main() {').replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
      totalEmissiveRadiance += diffuseColor.rgb * vGlow * uGlow;`
      )
    }
    shader.vertexShader = vs
    shader.fragmentShader = fs
  }
  material.customProgramCacheKey = () => `speed-car-${d.strip ? 'p' : '-'}${d.glow ? 'g' : '-'}${d.lift ? 'l' : '-'}`
  material.needsUpdate = true
}

export interface ModelCar {
  root: THREE.Group
  wheels: THREE.Object3D[]
  front: THREE.Object3D[]
  /** Half the length of the car, in metres. */
  half: number
  /** Half the width and the height of the car, in metres (what a driver, a spoiler or a collision needs). */
  halfWidth: number
  height: number
  /** How bright the lamps are. */
  setGlow: (value: number) => void
}

/** A fresh copy of a model, scaled to the size of a racing car and, for the player, repainted. */
export function makeModelCar(body: string, look?: { paint: string; rims: string }): ModelCar | null {
  const name = modelFor(body)
  const source = cache.get(name)
  if (!source) return null
  const found = analyse(name, source)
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
  const glow = { value: 0.9 }
  const lift = { value: 0.1 }
  const wheels: THREE.Object3D[] = []
  const front: THREE.Object3D[] = []
  const paintColour = look ? new THREE.Color(look.paint) : undefined
  const rimColour = look ? new THREE.Color(look.rims) : undefined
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
    if (onWheel) {
      if (found.rims && rimColour) dress(mesh.material as THREE.MeshStandardMaterial, { strip: found.rims, colour: rimColour })
    } else dress(mesh.material as THREE.MeshStandardMaterial, { strip: found.paint && paintColour ? found.paint : undefined, colour: paintColour, glow, lift: paintColour ? lift : undefined })
  })
  return {
    root,
    wheels,
    front,
    half: (size.z * scale) / 2,
    halfWidth: (size.x * scale) / 2,
    height: size.y * scale,
    setGlow: (value) => {
      glow.value = value
      lift.value = Math.min(0.5, value * 0.14)
    },
  }
}
