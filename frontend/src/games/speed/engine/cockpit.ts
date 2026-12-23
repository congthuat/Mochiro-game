// The detailed cockpit interior for the player's own car, seen from the driver's
// seat (and in the garage). The race interior grafted from the garage model is
// simplified to ~22% of its triangles — fine through tinted glass from outside,
// but the cockpit camera sits centimetres from the dash and it read as flat
// untextured planes. This builds a proper cabin instead: two-tier stitched dash,
// live cluster and centre screen, leather wheel, mirrors, door cards, console,
// seats and pedals, all procedural (canvas textures, no downloads), fitted to
// each car's measured cabin (driver-look.ts cockpitLayout) so nothing pokes
// through the glass in any of the twenty-one cars. Only the player's car gets
// it, and only while the cockpit camera (or garage orbit) is showing; rivals
// keep the light grafted interior.
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { cockpitCamera, cockpitFrame, cockpitFrameScale, cockpitLayout, type Cabin } from './driver-look'
import type { Quality } from './world'

export interface CockpitState {
  speedKmh: number
  /** Damped steering -1..1, the same angle the driver's hands use. */
  steer: number
  boost: boolean
  nitro: number
  theme: 'sakura' | 'neon' | 'saigon'
  time: number
  /** Screen aspect, so the windscreen frame stays at the frame edges. */
  aspect: number
  /** True only from the driver's seat; the garage orbit hides the frame and
      brings the driver's seat back. */
  cockpitView: boolean
}

export interface Cockpit {
  group: THREE.Group
  update: (state: CockpitState) => void
  dispose: () => void
}

// ---- shared procedural textures (drawn once, used by every rebuild) ----
const textures = new Map<string, THREE.CanvasTexture>()
function canvasTex(key: string, w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void, repeat = true): THREE.CanvasTexture {
  let tex = textures.get(key)
  if (!tex) {
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    draw(canvas.getContext('2d')!)
    tex = new THREE.CanvasTexture(canvas)
    if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 4
    textures.set(key, tex)
  }
  return tex
}
let seed = 424242
const rnd = (): number => {
  seed = (seed * 16807) % 2147483647
  return seed / 2147483647
}
/** Leather grain: fine cellular speckle, used as bump so light rakes across it. */
const leatherBump = (): THREE.CanvasTexture =>
  canvasTex('leather-bump', 256, 256, (ctx) => {
    ctx.fillStyle = '#808080'
    ctx.fillRect(0, 0, 256, 256)
    for (let i = 0; i < 9000; i += 1) {
      const v = 96 + Math.floor(rnd() * 64)
      ctx.fillStyle = `rgb(${v},${v},${v})`
      ctx.beginPath()
      ctx.ellipse(rnd() * 256, rnd() * 256, 1 + rnd() * 2.6, 0.7 + rnd() * 1.6, rnd() * Math.PI, 0, Math.PI * 2)
      ctx.fill()
    }
  })
/** Woven carbon fibre, 2x2 twill. */
const carbonTex = (): THREE.CanvasTexture =>
  canvasTex('carbon', 128, 128, (ctx) => {
    const cell = 16
    for (let y = 0; y < 8; y += 1)
      for (let x = 0; x < 8; x += 1) {
        const horiz = (x + y) % 2 === 0
        const g = horiz ? ctx.createLinearGradient(x * cell, y * cell, x * cell, (y + 1) * cell) : ctx.createLinearGradient(x * cell, y * cell, (x + 1) * cell, y * cell)
        g.addColorStop(0, '#101216')
        g.addColorStop(0.5, '#3d434e')
        g.addColorStop(1, '#0b0d10')
        ctx.fillStyle = g
        ctx.fillRect(x * cell, y * cell, cell, cell)
      }
  })
/** Brushed aluminium: horizontal hairlines. */
const brushedTex = (): THREE.CanvasTexture =>
  canvasTex('brushed', 256, 64, (ctx) => {
    ctx.fillStyle = '#9aa1ab'
    ctx.fillRect(0, 0, 256, 64)
    for (let i = 0; i < 700; i += 1) {
      const v = 120 + Math.floor(rnd() * 90)
      ctx.strokeStyle = `rgba(${v},${v + 4},${v + 10},0.5)`
      const y = rnd() * 64
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(256, y + (rnd() - 0.5) * 2)
      ctx.stroke()
    }
  })
/** A stitched seam strip: two dashed stitch lines on dark leather. */
const stitchTex = (): THREE.CanvasTexture =>
  canvasTex('stitch', 256, 32, (ctx) => {
    ctx.fillStyle = '#3a3d47'
    ctx.fillRect(0, 0, 256, 32)
    ctx.fillStyle = '#d8b98a'
    for (const y of [7, 22]) for (let x = 2; x < 256; x += 14) ctx.fillRect(x, y, 8, 2.4)
  })
/** Mirror glass: a soft vertical gradient with a hint of horizon, not a flat grey. */
const mirrorTex = (): THREE.CanvasTexture =>
  canvasTex('mirror', 256, 96, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 0, 96)
    g.addColorStop(0, '#5d7d99')
    g.addColorStop(0.45, '#a8c4d8')
    g.addColorStop(0.55, '#7d94a8')
    g.addColorStop(1, '#3c4c5c')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 256, 96)
    ctx.fillStyle = 'rgba(255,255,255,0.18)'
    ctx.beginPath()
    ctx.moveTo(30, 96)
    ctx.lineTo(120, 0)
    ctx.lineTo(170, 0)
    ctx.lineTo(80, 96)
    ctx.fill()
  }, false)

// ---- shared materials ----
const mats = new Map<string, THREE.Material>()
function mat(key: string, make: () => THREE.Material): THREE.Material {
  let m = mats.get(key)
  if (!m) {
    m = make()
    mats.set(key, m)
  }
  return m
}
/** Frees a cockpit build: its geometry and the materials it alone owns
 *  (cluster/screen faces, paint-matched trim). Shared materials and their
 *  procedural textures stay for the next build. */
function disposeCockpitGroup(group: THREE.Group): void {
  const shared = new Set(mats.values())
  const own = new Set<THREE.Material>()
  group.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.geometry.dispose()
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const m of list) if (!shared.has(m)) own.add(m)
  })
  for (const m of own) m.dispose()
  group.clear()
}
const leather = (colour: number): THREE.Material =>
  mat(`leather${colour}`, () => new THREE.MeshStandardMaterial({ color: colour, roughness: 0.82, metalness: 0, bumpMap: leatherBump(), bumpScale: 1.5, emissive: 0x0d0f14, emissiveIntensity: 0.55 }))
const softPlastic = (): THREE.Material =>
  mat('plastic', () => new THREE.MeshStandardMaterial({ color: 0x3d404b, roughness: 0.58, metalness: 0.05, bumpMap: leatherBump(), bumpScale: 0.8 }))
const carbon = (): THREE.Material =>
  mat('carbon', () => new THREE.MeshPhysicalMaterial({ map: carbonTex(), roughness: 0.38, metalness: 0.35, clearcoat: 0.85, clearcoatRoughness: 0.16 }))
const alu = (): THREE.Material =>
  mat('alu', () => new THREE.MeshStandardMaterial({ map: brushedTex(), roughness: 0.34, metalness: 0.92 }))
const darkMetal = (): THREE.Material =>
  mat('darkmetal', () => new THREE.MeshStandardMaterial({ color: 0x3a3e46, roughness: 0.42, metalness: 0.85 }))
const stitchMat = (): THREE.Material =>
  mat('stitch', () => new THREE.MeshStandardMaterial({ map: stitchTex(), roughness: 0.85, metalness: 0 }))
const carpetMat = (): THREE.Material =>
  mat('carpet', () => new THREE.MeshStandardMaterial({ color: 0x1b1c21, roughness: 1, metalness: 0, bumpMap: leatherBump(), bumpScale: 1.2 }))
const mirrorMat = (): THREE.Material =>
  mat('mirror', () => new THREE.MeshStandardMaterial({ map: mirrorTex(), roughness: 0.06, metalness: 0.9 }))
const beltMat = (): THREE.Material =>
  mat('belt', () => new THREE.MeshStandardMaterial({ color: 0x8c2f39, roughness: 0.9, metalness: 0 }))
const glowMat = (colour: number): THREE.Material =>
  mat(`glow${colour}`, () => new THREE.MeshBasicMaterial({ color: colour }))

function rbox(w: number, h: number, d: number, r: number, material: THREE.Material): THREE.Mesh {
  return new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, Math.min(w, h, d) / 2.05)), material)
}
function box(w: number, h: number, d: number, material: THREE.Material): THREE.Mesh {
  return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material)
}
function cyl(r0: number, r1: number, len: number, material: THREE.Material, seg = 14): THREE.Mesh {
  return new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, len, seg), material)
}
/** A strut between two points (A-pillars, mirror stalks, gear lever). */
function strut(a: THREE.Vector3, b: THREE.Vector3, r: number, material: THREE.Material): THREE.Mesh {
  const dir = b.clone().sub(a)
  const len = dir.length()
  const mesh = cyl(r, r, len, material, 10)
  mesh.position.copy(a).addScaledVector(dir, 0.5)
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize())
  return mesh
}
const at = <T extends THREE.Object3D>(o: T, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): T => {
  o.position.set(x, y, z)
  o.rotation.set(rx, ry, rz)
  return o
}


/**
 * Open cockpits: a motorcycle and a formula car have no dash, doors or roof to
 * build. What the rider/driver actually sees is the model's own bars/wheel,
 * a small live cluster, mirrors and the road — anything more is a car interior
 * pasted onto the wrong vehicle.
 */
function buildOpenCockpit(cabin: Cabin, _opts: { halfWidth: number; quality: Quality; paint: string }): Cockpit {
  const kind = cabin.kind ?? 'car'
  const group = new THREE.Group()
  group.name = 'cockpit-detail'
  const wx = cabin.wheel.x
  const wy = cabin.wheel.y
  const wz = cabin.wheel.z
  const wr = cabin.wheelRadius
  const canvas = document.createElement('canvas')
  canvas.width = 384
  canvas.height = 192
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  const clusterW = kind === 'moto' ? 0.3 : 0.27
  const cluster = new THREE.Mesh(new THREE.PlaneGeometry(clusterW, clusterW / 2), new THREE.MeshBasicMaterial({ map: tex }))
  at(cluster, wx, wy + (kind === 'moto' ? 0.07 : 0.03), wz + 0.1, -0.28, Math.PI)
  const bezel = at(rbox(clusterW + 0.025, clusterW / 2 + 0.025, 0.025, 0.01, darkMetal()), wx, wy + (kind === 'moto' ? 0.07 : 0.03), wz + 0.115, -0.28)
  group.add(bezel, cluster)
  if (kind === 'moto') {
    // The bars themselves: a crossbar between the grips with rubber ends, so
    // the rider's eye reads handlebar + cluster + mirrors as one cockpit.
    const gripX = Math.min(0.34, Math.max(0.26, wr * 0.9))
    group.add(strut(new THREE.Vector3(-gripX, wy, wz), new THREE.Vector3(gripX, wy, wz), 0.016, darkMetal()))
    for (const side of [-1, 1]) {
      group.add(strut(new THREE.Vector3(side * (gripX - 0.09), wy, wz), new THREE.Vector3(side * gripX, wy, wz), 0.021, leather(0x1c1f26)))
      group.add(strut(new THREE.Vector3(side * (gripX - 0.04), wy, wz), new THREE.Vector3(side * (gripX + 0.02), wy + 0.13, wz + 0.1), 0.007, darkMetal()))
      const housing = at(rbox(0.095, 0.055, 0.018, 0.012, darkMetal()), side * (gripX + 0.03), wy + 0.145, wz + 0.1, 0, side * 0.16)
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.082, 0.042), mirrorMat())
      group.add(housing, at(glass, side * (gripX + 0.03), wy + 0.145, wz + 0.078, 0, Math.PI + side * 0.16))
    }
  } else {
    // Cockpit side padding and a headrest surround, low enough to stay out of
    // the sightline. The halo itself is the model's.
    for (const side of [-1, 1]) {
      group.add(at(rbox(0.09, 0.16, 0.72, 0.035, leather(0x2b2f38)), side * 0.3, cabin.cushionY + 0.24, wz - 0.28, 0.05))
    }
    group.add(at(rbox(0.42, 0.3, 0.1, 0.045, leather(0x2b2f38)), 0, cabin.cushionY + 0.42, wz - 0.66, -0.18))
  }
  const light = new THREE.PointLight(0xffe2c0, 0.7, 2.4, 1.4)
  light.position.set(wx, wy + 0.45, wz - 0.2)
  group.add(light)
  group.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (mesh.isMesh) mesh.castShadow = false
  })
  let lastDraw = -1
  const draw = (speedKmh: number, nitro: number, boost: boolean): void => {
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#0b0e14'
    ctx.fillRect(0, 0, 384, 192)
    ctx.fillStyle = '#ffffff'
    ctx.font = '800 84px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(String(Math.round(speedKmh)), 192, 92)
    ctx.fillStyle = boost ? '#ffb35c' : '#8fa3b8'
    ctx.font = '700 30px system-ui, sans-serif'
    ctx.fillText(boost ? 'BOOST' : 'km/h', 192, 132)
    ctx.fillStyle = '#233248'
    ctx.fillRect(52, 152, 280, 16)
    ctx.fillStyle = boost ? '#ffb35c' : '#58b8ff'
    ctx.fillRect(52, 152, 280 * Math.max(0, Math.min(1, nitro)), 16)
    tex.needsUpdate = true
  }
  draw(0, 0.35, false)
  return {
    group,
    update: (state) => {
      light.color.setHex(state.theme === 'neon' ? 0xc9b8ff : state.theme === 'saigon' ? 0xffc98a : 0xfff3e0)
      if (state.time - lastDraw >= 0.03) {
        lastDraw = state.time
        draw(state.speedKmh, state.nitro, state.boost)
      }
    },
    dispose: () => {
      disposeCockpitGroup(group)
      tex.dispose()
    },
  }
}

export function buildCockpit(cabin: Cabin, opts: { halfWidth: number; quality: Quality; paint: string }): Cockpit {
  if (cabin.kind === 'moto' || cabin.kind === 'formula') return buildOpenCockpit(cabin, opts)
  const L = cockpitLayout(cabin, opts.halfWidth)
  const low = opts.quality === 'low'
  const wx = cabin.wheel.x
  const wy = cabin.wheel.y
  const wz = cabin.wheel.z
  const wr = cabin.wheelRadius
  const W = L.width
  const dashY = L.dashTopY
  const dashRearZ = L.dashRearZ
  const group = new THREE.Group()
  group.name = 'cockpit-detail'
  const add = (...objs: THREE.Object3D[]): void => {
    for (const o of objs) group.add(o)
  }

  // ---- floor, carpet, mats ----
  const floorY = Math.max(0.16, cabin.cushionY - 0.78)
  add(at(box(W, 0.04, 1.9, carpetMat()), 0, floorY, wz - 0.25))
  for (const sx of [wx, -wx]) {
    const mat1 = at(rbox(0.52, 0.02, 0.72, 0.01, carpetMat()), sx, floorY + 0.03, wz + 0.18)
    add(mat1)
    if (!low) add(at(box(0.46, 0.006, 0.03, stitchMat()), sx, floorY + 0.042, wz + 0.5))
  }

  // ---- dash: a sloped stitched pad whose rear edge projects into the bottom
  // quarter of the frame, over a softer face with vents and trim. The pad is
  // far enough ahead of the eye that its top surface reads as a surface, not
  // as the black slab that filled half the first cockpit screenshot. ----
  const dashPad = at(rbox(W, 0.09, 0.46, 0.045, leather(0x2e323c)), 0, dashY - 0.045, dashRearZ + 0.22, -0.16)
  const dashFace = at(rbox(W, 0.3, 0.18, 0.05, softPlastic()), 0, dashY - 0.22, dashRearZ + 0.05, 0.1)
  const dashLower = at(rbox(W * 0.94, 0.4, 0.2, 0.05, leather(0x2f333f)), 0, dashY - 0.55, dashRearZ + 0.01)
  add(dashPad, dashFace, dashLower)
  // Stitched seams across the pad top, visible because the eye looks down it.
  if (!low) {
    add(at(box(W * 0.92, 0.006, 0.028, stitchMat()), 0, dashY + 0.002, dashRearZ + 0.1, -0.1))
    add(at(box(W * 0.92, 0.006, 0.028, stitchMat()), 0, dashY + 0.026, dashRearZ + 0.34, -0.1))
  }
  const trim = at(box(W * 0.92, 0.055, 0.02, carbon()), 0, dashY - 0.17, dashRearZ - 0.045, 0.08)
  add(trim)
  if (!low) {
    // Inlay strip across the pad top and a sloped centre stack, so the dash
    // top is not one flat grey slab from the driver's eye.
    add(at(box(W * 0.6, 0.008, 0.05, carbon()), -W * 0.16, dashY + 0.035, dashRearZ + 0.3, -0.16))
    add(at(rbox(0.4, 0.05, 0.3, 0.02, leather(0x353945)), L.screenX, dashY - 0.06, dashRearZ + 0.16, -0.35))
  }
  // Passenger glovebox seam + handle.
  add(at(box(0.52, 0.012, 0.01, darkMetal()), -wx, dashY - 0.4, dashRearZ - 0.055))
  add(at(rbox(0.16, 0.025, 0.03, 0.01, alu()), -wx, dashY - 0.34, dashRearZ - 0.06))
  // Ambient light strip under the trim (warm at night, faint by day).
  const ambientStrip = new THREE.Mesh(
    new THREE.BoxGeometry(W * 0.9, 0.012, 0.008),
    new THREE.MeshBasicMaterial({ color: 0xffc98a, transparent: true, opacity: 0.25 }),
  )
  add(at(ambientStrip, 0, dashY - 0.215, dashRearZ - 0.05, 0.08))

  // ---- air vents with slats, on the dash face where the eye can see them ----
  const vent = (x: number, y: number, w: number): THREE.Group => {
    const g = new THREE.Group()
    g.add(at(rbox(w + 0.03, 0.085, 0.03, 0.012, darkMetal()), 0, 0, 0))
    const slats = low ? 2 : 4
    for (let i = 0; i < slats; i += 1) {
      g.add(at(box(w, 0.008, 0.012, alu()), 0, -0.026 + i * (0.052 / Math.max(1, slats - 1)), -0.014, 0.5))
    }
    g.add(at(box(0.012, 0.07, 0.012, alu()), 0, 0, -0.016))
    g.position.set(x, y, dashRearZ - 0.04)
    g.rotation.x = 0.08
    return g
  }
  add(vent(wx - 0.36, dashY - 0.12, 0.15), vent(-wx + 0.36, dashY - 0.12, 0.15), vent(W / 2 - 0.14, dashY - 0.12, 0.13), vent(-W / 2 + 0.14, dashY - 0.12, 0.13))

  // ---- instrument cluster: live canvas above/behind the wheel rim ----
  const clusterCanvas = document.createElement('canvas')
  clusterCanvas.width = 512
  clusterCanvas.height = 256
  const clusterTex = new THREE.CanvasTexture(clusterCanvas)
  clusterTex.colorSpace = THREE.SRGBColorSpace
  const clusterHood = at(rbox(0.44, 0.025, 0.15, 0.012, leather(0x2e323c)), wx, L.clusterY + 0.095, L.clusterZ + 0.02, 0.26)
  const cluster = new THREE.Mesh(
    new THREE.PlaneGeometry(0.35, 0.165),
    new THREE.MeshBasicMaterial({ map: clusterTex }),
  )
  at(cluster, wx, L.clusterY, L.clusterZ, -0.1, Math.PI)
  const clusterBezel = at(rbox(0.39, 0.2, 0.03, 0.016, darkMetal()), wx, L.clusterY, L.clusterZ + 0.016, -0.1)
  add(clusterHood, clusterBezel, cluster)

  // ---- centre screen: live speed / route / nitro, right of the wheel ----
  const screenCanvas = document.createElement('canvas')
  screenCanvas.width = 512
  screenCanvas.height = 320
  const screenTex = new THREE.CanvasTexture(screenCanvas)
  screenTex.colorSpace = THREE.SRGBColorSpace
  const screenGroup = new THREE.Group()
  const screenBody = rbox(0.3, 0.2, 0.025, 0.012, darkMetal())
  const screenFace = new THREE.Mesh(new THREE.PlaneGeometry(0.275, 0.175), new THREE.MeshBasicMaterial({ map: screenTex }))
  screenFace.position.z = -0.017
  screenFace.rotation.y = Math.PI
  screenGroup.add(screenBody, screenFace)
  screenGroup.position.set(L.screenX, L.screenY, L.screenZ)
  screenGroup.rotation.set(-0.06, -0.1, 0)
  add(screenGroup)
  // Climate knobs + buttons under the screen.
  for (let i = 0; i < 3; i += 1) {
    const knob = cyl(0.028, 0.028, 0.03, alu(), 18)
    add(at(knob, L.screenX - 0.11 + i * 0.11, dashY - 0.14, dashRearZ - 0.045, Math.PI / 2 - 0.08))
    add(at(box(0.006, 0.02, 0.006, glowMat(0xffb35c)), L.screenX - 0.11 + i * 0.11, dashY - 0.12, dashRearZ - 0.065))
  }
  if (!low) for (let i = 0; i < 5; i += 1) add(at(rbox(0.045, 0.02, 0.012, 0.005, softPlastic()), L.screenX - 0.14 + i * 0.07, dashY - 0.21, dashRearZ - 0.05, 0.08))

  // ---- steering column + wheel (same centre/radius as the measured one,
  // so the driver's hands land on this rim exactly where they did before) ----
  const column = strut(new THREE.Vector3(wx, wy - 0.03, wz + 0.3), new THREE.Vector3(wx, wy, wz + 0.02), 0.035, softPlastic())
  add(column)
  if (!low) {
    // Indicator / wiper stalks.
    add(strut(new THREE.Vector3(wx - 0.05, wy + 0.02, wz + 0.1), new THREE.Vector3(wx - 0.2, wy + 0.05, wz + 0.06), 0.011, darkMetal()))
    add(strut(new THREE.Vector3(wx + 0.05, wy + 0.02, wz + 0.1), new THREE.Vector3(wx + 0.19, wy + 0.04, wz + 0.06), 0.011, darkMetal()))
  }
  const wheelTilt = new THREE.Group()
  wheelTilt.position.set(wx, wy, wz)
  wheelTilt.rotation.x = 0.3
  const wheelSpin = new THREE.Group()
  wheelTilt.add(wheelSpin)
  const rim = new THREE.Mesh(new THREE.TorusGeometry(wr, 0.027, 16, 56), leather(0x2c2f38))
  wheelSpin.add(rim)
  if (!low) {
    // Stitching round the rim: a slightly larger torus with the stitch texture.
    const stitchRing = new THREE.Mesh(new THREE.TorusGeometry(wr, 0.0275, 8, 56), stitchMat())
    stitchRing.scale.set(1, 1, 0.55)
    wheelSpin.add(stitchRing)
    // Thumb rests at 9 and 3.
    for (const s of [-1, 1]) {
      const rest = rbox(0.055, 0.11, 0.05, 0.022, leather(0x353945))
      rest.position.set(s * wr, 0.01, 0.005)
      rest.rotation.z = s * 0.25
      wheelSpin.add(rest)
    }
  }
  // Spokes, hub, buttons, emblem.
  for (const [angle, len] of [[Math.PI, wr], [0, wr], [-Math.PI / 2, wr * 0.92]] as const) {
    const spoke = rbox(len, 0.058, 0.034, 0.014, carbon())
    spoke.position.set(Math.cos(angle) * len * 0.52, Math.sin(angle) * len * 0.52, 0.004)
    spoke.rotation.z = angle
    wheelSpin.add(spoke)
  }
  const hub = rbox(0.175, 0.115, 0.055, 0.028, leather(0x3c404c))
  hub.position.z = -0.014
  wheelSpin.add(hub)
  const emblem = cyl(0.026, 0.026, 0.008, new THREE.MeshStandardMaterial({ color: new THREE.Color(opts.paint), roughness: 0.3, metalness: 0.4 }), 24)
  emblem.rotation.x = Math.PI / 2
  emblem.position.z = -0.046
  wheelSpin.add(emblem)
  if (!low) {
    for (const s of [-1, 1]) {
      for (let i = 0; i < 3; i += 1) {
        const btn = cyl(0.009, 0.009, 0.01, i === 1 ? glowMat(0xff5a4d) : darkMetal(), 12)
        btn.rotation.x = Math.PI / 2
        btn.position.set(s * (0.085 + i * 0.028), 0.012 - i * 0.004, -0.018)
        wheelSpin.add(btn)
      }
      // Paddle shifters behind the rim.
      const paddle = rbox(0.035, 0.11, 0.012, 0.005, alu())
      paddle.position.set(s * (wr - 0.015), 0.05, 0.045)
      paddle.rotation.z = s * -0.2
      wheelSpin.add(paddle)
    }
    add(at(box(0.05, 0.012, 0.01, glowMat(0xffd23a)), wx, wy + wr + 0.012, wz - 0.045, 0.3))
  }
  add(wheelTilt)

  // ---- centre console: gear lever, handbrake, cupholders, armrest ----
  const consoleY = cabin.cushionY + 0.06
  add(at(rbox(0.24, 0.28, 1.05, 0.045, leather(0x262932)), 0, consoleY - 0.1, wz - 0.08, 0.03))
  add(at(box(0.19, 0.012, 0.42, leather(0x31353f)), 0, consoleY + 0.045, wz + 0.14, 0.03))
  if (!low) add(at(box(0.26, 0.03, 0.012, stitchMat()), 0, consoleY + 0.02, wz - 0.42))
  const leverBase = new THREE.Vector3(0, consoleY + 0.05, wz + 0.2)
  const leverTop = new THREE.Vector3(0, consoleY + 0.17, wz + 0.16)
  const boot = cyl(0.028, 0.055, 0.09, leather(0x1e2027), 18)
  add(at(boot, 0, consoleY + 0.085, wz + 0.185, 0.18))
  add(strut(leverBase, leverTop, 0.011, alu()))
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.032, 18, 14), leather(0x2c2f38))
  knob.scale.set(0.95, 1.1, 1.3)
  add(at(knob, leverTop.x, leverTop.y + 0.02, leverTop.z))
  add(at(cyl(0.017, 0.017, 0.008, alu(), 16), leverTop.x, leverTop.y + 0.052, leverTop.z))
  const brake = at(rbox(0.045, 0.05, 0.3, 0.02, leather(0x33363f)), 0.09, consoleY + 0.09, wz - 0.18, -0.28)
  add(brake)
  for (const dz of [-0.02, -0.2]) {
    const cup = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.009, 10, 24), darkMetal())
    add(at(cup, -0.07, consoleY + 0.065, wz + dz, Math.PI / 2))
  }
  add(at(rbox(0.23, 0.06, 0.4, 0.028, leather(0x3c404c)), 0, consoleY + 0.05, wz - 0.5))

  // ---- seats: cushion top exactly at the measured cushion height, so the
  // driver and pet sit on them the way they sat on the grafted seats ----
  const seat = (sx: number, belt: boolean): THREE.Group => {
    const backParts: THREE.Object3D[] = []
    const g = new THREE.Group()
    const cushionY = cabin.cushionY
    g.add(at(rbox(0.54, 0.15, 0.56, 0.06, leather(0x2b2320)), sx, cushionY - 0.075, L.seatZ + 0.05, 0.06))
    for (const s of [-1, 1]) {
      const bolster = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.34, 6, 12), leather(0x33291f))
      g.add(at(bolster, sx + s * 0.25, cushionY + 0.01, L.seatZ + 0.05, Math.PI / 2 - 0.1))
    }
    const back = at(rbox(0.54, 0.78, 0.15, 0.06, leather(0x2b2320)), sx, cushionY + 0.34, L.seatZ - 0.22, -0.24)
    back.name = 'seat-back'
    backParts.push(back)
    g.add(back)
    for (const s of [-1, 1]) {
      const bolster = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.5, 6, 12), leather(0x33291f))
      bolster.name = 'seat-back'
      backParts.push(bolster)
      g.add(at(bolster, sx + s * 0.25, cushionY + 0.36, L.seatZ - 0.18, -0.24))
    }
    if (!low) {
      // Stitched centre panels, cushion and back.
      g.add(at(box(0.3, 0.012, 0.4, stitchMat()), sx, cushionY + 0.004, L.seatZ + 0.05, 0.06))
      const backPanel = at(box(0.3, 0.55, 0.012, stitchMat()), sx, cushionY + 0.36, L.seatZ - 0.135, -0.24)
      backPanel.name = 'seat-back'
      backParts.push(backPanel)
      g.add(backPanel)
    }
    const headrest = at(rbox(0.3, 0.17, 0.11, 0.045, leather(0x33291f)), sx, Math.min(cushionY + 0.82, L.roofY - 0.14), L.seatZ - 0.34, -0.24)
    headrest.name = 'seat-back'
    backParts.push(headrest)
    g.add(headrest)
    for (const s of [-1, 1]) g.add(strut(new THREE.Vector3(sx + s * 0.08, cushionY + 0.68, L.seatZ - 0.32), new THREE.Vector3(sx + s * 0.08, Math.min(cushionY + 0.76, L.roofY - 0.2), L.seatZ - 0.34), 0.011, alu()))
    if (belt) {
      const strap = at(box(0.055, 0.72, 0.008, beltMat()), sx + 0.1, cushionY + 0.38, L.seatZ - 0.12, -0.24, 0, 0.5)
      strap.name = 'seat-back'
      backParts.push(strap)
      g.add(strap)
      g.add(at(rbox(0.05, 0.07, 0.025, 0.008, darkMetal()), sx - 0.24, cushionY + 0.05, L.seatZ - 0.02))
      g.add(at(box(0.02, 0.03, 0.01, glowMat(0xff5a4d)), sx - 0.24, cushionY + 0.06, L.seatZ - 0.035))
    }
    return g
  }
  const driverSeat = seat(wx, false)
  const passengerSeat = seat(-wx, true)
  add(driverSeat, passengerSeat)

  // ---- door cards ----
  for (const s of [-1, 1]) {
    const x = s * (W / 2 + 0.05)
    add(at(rbox(0.06, 0.46, 1.4, 0.03, leather(0x333743)), x, cabin.cushionY + 0.06, wz - 0.2))
    add(at(rbox(0.08, 0.06, 0.66, 0.028, leather(0x404654)), x - s * 0.03, cabin.cushionY + 0.27, wz - 0.24))
    add(at(box(0.02, 0.04, 1.2, carbon()), x - s * 0.035, cabin.cushionY + 0.36, wz - 0.2))
    if (!low) add(at(box(0.012, 0.03, 1.2, stitchMat()), x - s * 0.045, cabin.cushionY + 0.28, wz - 0.18))
    // Pull handle, window switches, speaker.
    add(at(rbox(0.035, 0.035, 0.3, 0.015, alu()), x - s * 0.05, cabin.cushionY + 0.4, wz + 0.08))
    for (let i = 0; i < (low ? 1 : 3); i += 1) add(at(rbox(0.02, 0.015, 0.05, 0.005, darkMetal()), x - s * 0.075, cabin.cushionY + 0.38, wz - 0.05 - i * 0.09))
    const speaker = cyl(0.11, 0.11, 0.02, darkMetal(), 24)
    add(at(speaker, x - s * 0.04, cabin.cushionY - 0.02, wz + 0.32, 0, 0, Math.PI / 2))
    const cone = cyl(0.055, 0.08, 0.025, softPlastic(), 24)
    add(at(cone, x - s * 0.055, cabin.cushionY - 0.02, wz + 0.32, 0, 0, Math.PI / 2))
  }

  // ---- windscreen frame, cockpit view only ----
  // Built around the eye, not the cabin: in a low supercar the real roof and
  // mirror are centimetres above the eye and project into the middle of the
  // frame (the black slab and giant mirror in the user's screenshot). This
  // slim frame — pillars at the edges, a thin header band, a small mirror
  // under it, side mirrors at the edges — is positioned by the same projected
  // offsets scripts/speed-driver-check.ts verifies. The garage orbit hides it
  // and shows the real headliner instead.
  const frameGroup = new THREE.Group()
  frameGroup.name = 'cockpit-frame'
  const frameMat = leather(0x3d414d)
  for (const side of [-1, 1]) {
    frameGroup.add(strut(new THREE.Vector3(side * 0.74, -0.35, 0.6), new THREE.Vector3(side * 0.64, 0.34, 0.48), 0.013, frameMat))
    // Side mirror at the frame edge.
    const housing = at(rbox(0.135, 0.075, 0.03, 0.015, new THREE.MeshStandardMaterial({ color: new THREE.Color(opts.paint), roughness: 0.35, metalness: 0.3 })), side * 0.75, 0.0, 0.62, 0, side * 0.18)
    frameGroup.add(housing)
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.115, 0.058), mirrorMat())
    frameGroup.add(at(glass, side * 0.75, 0.0, 0.603, 0, Math.PI + side * 0.18))
    frameGroup.add(strut(new THREE.Vector3(side * 0.68, -0.08, 0.57), new THREE.Vector3(side * 0.72, -0.03, 0.61), 0.009, darkMetal()))
  }
  // No header bar: a slab across the top read as a bus windscreen frame. The
  // roofline is implied by the pillar tops and the mirror stalk.
  const mirrorGroup = new THREE.Group()
  mirrorGroup.add(strut(new THREE.Vector3(0, 0.11, 0.025), new THREE.Vector3(0, 0.04, 0), 0.009, darkMetal()))
  mirrorGroup.add(at(rbox(0.3, 0.075, 0.022, 0.016, darkMetal()), 0, 0, 0, -0.06))
  const mirrorGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.06), mirrorMat())
  mirrorGroup.add(at(mirrorGlass, 0, 0, -0.015, -0.06, Math.PI))
  frameGroup.add(mirrorGroup)
  frameGroup.visible = false
  add(frameGroup)
  // Garage-only headliner and dome light (the cockpit frame replaces them).
  const garageRoof = new THREE.Group()
  garageRoof.add(at(rbox(W - 0.3, 0.035, 1.15, 0.015, leather(0x454955)), 0, L.roofY, wz - 0.55))
  garageRoof.add(at(rbox(0.22, 0.025, 0.12, 0.01, darkMetal()), 0, L.roofY - 0.03, wz - 0.42))
  const dome = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.01, 0.07), new THREE.MeshBasicMaterial({ color: 0xffe6c0, transparent: true, opacity: 0.35 }))
  garageRoof.add(at(dome, 0, L.roofY - 0.045, wz - 0.42))
  add(garageRoof)

  // ---- pedals + footrest ----
  const pedal = (x: number, w: number, h: number): THREE.Group => {
    const g = new THREE.Group()
    g.add(strut(new THREE.Vector3(x, floorY + 0.26, dashRearZ + 0.2), new THREE.Vector3(x, floorY + 0.1, dashRearZ + 0.02), 0.012, darkMetal()))
    g.add(at(rbox(w, h, 0.018, 0.006, alu()), x, floorY + 0.08, dashRearZ, -0.5))
    if (!low) for (let i = 0; i < 3; i += 1) g.add(at(box(w * 0.8, 0.012, 0.006, carpetMat()), x, floorY + 0.04 + i * 0.045, dashRearZ - 0.015 - i * 0.012, -0.5))
    return g
  }
  add(pedal(wx + 0.1, 0.07, 0.17), pedal(wx - 0.05, 0.11, 0.13))
  add(at(rbox(0.11, 0.2, 0.02, 0.008, alu()), wx + 0.26, floorY + 0.08, dashRearZ - 0.02, -0.5))

  // Cabin ambient light: one small point light so the interior never reads as
  // a black hole at night nor blows out by day. Colour follows the track.
  const cabinLight = new THREE.PointLight(0xffe2c0, 1.5, 3.2, 1.35)
  cabinLight.position.set(L.eyeX, L.eyeY + 0.22, L.eyeZ + 0.55)
  add(cabinLight)

  group.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (mesh.isMesh) {
      mesh.castShadow = false
      mesh.receiveShadow = false
    }
  })

  // ---- live instruments ----
  let lastDraw = -1
  let routePhase = 0
  const drawCluster = (speedKmh: number, rpm01: number, boost: boolean): void => {
    const ctx = clusterCanvas.getContext('2d')!
    const w = 512
    const h = 256
    ctx.fillStyle = '#0b0e14'
    ctx.fillRect(0, 0, w, h)
    const dial = (cx: number, cy: number, r: number, frac: number, label: string, redFrom: number): void => {
      ctx.strokeStyle = '#2a3140'
      ctx.lineWidth = 10
      ctx.beginPath()
      ctx.arc(cx, cy, r, Math.PI * 0.75, Math.PI * 2.25)
      ctx.stroke()
      ctx.strokeStyle = frac > redFrom ? '#ff5a4d' : '#58b8ff'
      ctx.beginPath()
      ctx.arc(cx, cy, r, Math.PI * 0.75, Math.PI * (0.75 + 1.5 * Math.min(1, frac)))
      ctx.stroke()
      for (let i = 0; i <= 10; i += 1) {
        const a = Math.PI * (0.75 + (i / 10) * 1.5)
        ctx.strokeStyle = i / 10 >= redFrom ? '#ff5a4d' : '#8fa3b8'
        ctx.lineWidth = i % 5 === 0 ? 4 : 2
        ctx.beginPath()
        ctx.moveTo(cx + Math.cos(a) * (r - 16), cy + Math.sin(a) * (r - 16))
        ctx.lineTo(cx + Math.cos(a) * (r - 26), cy + Math.sin(a) * (r - 26))
        ctx.stroke()
      }
      const na = Math.PI * (0.75 + 1.5 * Math.min(1, frac))
      ctx.strokeStyle = '#ffd23a'
      ctx.lineWidth = 5
      ctx.beginPath()
      ctx.moveTo(cx - Math.cos(na) * 12, cy - Math.sin(na) * 12)
      ctx.lineTo(cx + Math.cos(na) * (r - 20), cy + Math.sin(na) * (r - 20))
      ctx.stroke()
      ctx.fillStyle = '#e8eef6'
      ctx.beginPath()
      ctx.arc(cx, cy, 8, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#8fa3b8'
      ctx.font = '600 19px system-ui, sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText(label, cx, cy + r * 0.62)
    }
    dial(118, 148, 84, rpm01, 'x1000 rpm', 0.78)
    dial(394, 148, 84, speedKmh / 260, 'km/h', 0.92)
    ctx.fillStyle = '#ffffff'
    ctx.font = '800 62px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(String(Math.round(speedKmh)), 256, 76)
    ctx.fillStyle = boost ? '#ffb35c' : '#5d6b7d'
    ctx.font = '700 23px system-ui, sans-serif'
    ctx.fillText(boost ? 'BOOST' : 'km/h', 256, 106)
    const gear = speedKmh < 2 ? 'N' : String(Math.min(7, 1 + Math.floor(speedKmh / 38)))
    ctx.fillStyle = '#58b8ff'
    ctx.font = '800 40px system-ui, sans-serif'
    ctx.fillText(gear, 256, 196)
    clusterTex.needsUpdate = true
  }
  const drawScreen = (speedKmh: number, nitro: number, boost: boolean, dt: number): void => {
    const ctx = screenCanvas.getContext('2d')!
    ctx.fillStyle = '#0d1420'
    ctx.fillRect(0, 0, 512, 320)
    // Fake live route map: a winding road scrolling under the car marker.
    routePhase += dt * (4 + speedKmh * 0.22)
    ctx.strokeStyle = '#233248'
    ctx.lineWidth = 46
    ctx.beginPath()
    for (let y = -40; y <= 360; y += 16) {
      const x = 150 + Math.sin((y + routePhase) * 0.012) * 62 + Math.sin((y + routePhase) * 0.004) * 30
      if (y === -40) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.stroke()
    ctx.strokeStyle = '#58b8ff'
    ctx.lineWidth = 5
    ctx.setLineDash([18, 16])
    ctx.lineDashOffset = routePhase % 34
    ctx.beginPath()
    for (let y = -40; y <= 360; y += 16) {
      const x = 150 + Math.sin((y + routePhase) * 0.012) * 62 + Math.sin((y + routePhase) * 0.004) * 30
      if (y === -40) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.stroke()
    ctx.setLineDash([])
    const carX = 150 + Math.sin((240 + routePhase) * 0.012) * 62 + Math.sin((240 + routePhase) * 0.004) * 30
    ctx.fillStyle = '#ffd23a'
    ctx.beginPath()
    ctx.moveTo(carX, 222)
    ctx.lineTo(carX - 13, 252)
    ctx.lineTo(carX + 13, 252)
    ctx.closePath()
    ctx.fill()
    // Speed + nitro panel.
    ctx.fillStyle = '#ffffff'
    ctx.font = '800 84px system-ui, sans-serif'
    ctx.textAlign = 'left'
    ctx.fillText(String(Math.round(speedKmh)), 300, 128)
    ctx.fillStyle = '#8fa3b8'
    ctx.font = '600 26px system-ui, sans-serif'
    ctx.fillText('km/h', 304, 164)
    ctx.fillStyle = '#233248'
    ctx.fillRect(300, 196, 180, 20)
    ctx.fillStyle = boost ? '#ffb35c' : '#58b8ff'
    ctx.fillRect(300, 196, 180 * Math.max(0, Math.min(1, nitro)), 20)
    ctx.fillStyle = '#8fa3b8'
    ctx.font = '700 22px system-ui, sans-serif'
    ctx.fillText('NITRO', 300, 248)
    ctx.fillStyle = '#5d6b7d'
    ctx.font = '600 21px system-ui, sans-serif'
    ctx.fillText('MOCHI SPEED', 300, 292)
    screenTex.needsUpdate = true
  }
  drawCluster(0, 0.08, false)
  drawScreen(0, 0.35, false, 0)

  let prevTime = 0
  return {
    group,
    update: (state) => {
      wheelSpin.rotation.z = state.steer * 1.15
      const night = state.theme !== 'sakura'
      // The windscreen frame rides the eye for this aspect; the driver's own
      // seat and the garage headliner step aside while sitting in it.
      const eye = cockpitCamera(cabin, state.aspect)
      const off = cockpitFrame(state.aspect)
      frameGroup.visible = state.cockpitView
      frameGroup.position.set(eye.x, eye.y, eye.z)
      frameGroup.scale.set(cockpitFrameScale(state.aspect), 1, 1)
      mirrorGroup.position.set(0, off.mirrorDy, off.mirrorDz)
      driverSeat.visible = !state.cockpitView
      // The passenger seat back filled a quarter of the frame from the real
      // eye position; from the driver's seat you see its cushion edge at most.
      passengerSeat.traverse((o) => {
        if (o.name === 'seat-back') o.visible = !state.cockpitView
      })
      garageRoof.visible = !state.cockpitView
      cabinLight.position.set(eye.x, eye.y + 0.22, eye.z + 0.55)
      cabinLight.color.setHex(state.theme === 'neon' ? 0xc9b8ff : state.theme === 'saigon' ? 0xffc98a : 0xfff3e0)
      cabinLight.intensity = night ? 1.35 : 1.7
      ;(ambientStrip.material as THREE.MeshBasicMaterial).opacity = night ? 0.75 : 0.22
      ;(dome.material as THREE.MeshBasicMaterial).opacity = night ? 0.65 : 0.25
      const interval = low ? 0.05 : 0.016
      if (state.time - lastDraw >= interval) {
        const dt = Math.max(0, state.time - prevTime)
        prevTime = state.time
        lastDraw = state.time
        const rpm01 = Math.min(0.98, 0.1 + (state.speedKmh / 240) * 0.72 + (state.boost ? 0.14 : 0) + Math.sin(state.time * 31) * 0.012)
        drawCluster(state.speedKmh, rpm01, state.boost)
        drawScreen(state.speedKmh, state.nitro, state.boost, dt)
      }
    },
    dispose: () => {
      disposeCockpitGroup(group)
      clusterTex.dispose()
      screenTex.dispose()
    },
  }
}
