// What you see: the road, the scenery, the cars, the camera and the sparks. It only reads the race;
// nothing here changes how a car drives.
import * as THREE from 'three'
import { forward, forwardSpeed, speedOf, type CarState } from './car'
import type { Race, Racer } from './race'
import { makeRng } from './rng'
import type { Track } from './track'

export type Quality = 'low' | 'medium' | 'high'

const TIER_COLOURS = [0x9fd8ff, 0x58b8ff, 0xffa63a, 0xc76bff]

interface CarView {
  group: THREE.Group
  body: THREE.Group
  wheels: THREE.Mesh[]
  flame: THREE.Mesh
  glow: THREE.Mesh
  blob: THREE.Mesh
  spin: number
}

function standard(color: number | string, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.15, ...extra })
}

/** A low-poly sports car in the racer's colour. Faces +z. */
function buildCar(color: string): { group: THREE.Group; body: THREE.Group; wheels: THREE.Mesh[]; flame: THREE.Mesh; glow: THREE.Mesh } {
  const group = new THREE.Group()
  const body = new THREE.Group()
  group.add(body)
  const paint = standard(color, { roughness: 0.35, metalness: 0.3 })
  const dark = standard(0x20232e, { roughness: 0.7 })
  const lower = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.55, 4.3), paint)
  lower.position.y = 0.62
  body.add(lower)
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.3, 1.5), paint)
  hood.position.set(0, 0.9, 1.35)
  hood.rotation.x = -0.1
  body.add(hood)
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.55, 1.9), standard(0x2a3550, { roughness: 0.15, metalness: 0.5 }))
  cabin.position.set(0, 1.12, -0.25)
  body.add(cabin)
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.12, 1.2), paint)
  roof.position.set(0, 1.44, -0.3)
  body.add(roof)
  // A driver's head in the window: the Mochiro hero takes this seat later.
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.34, 12, 10), standard(0xffd9b8, { roughness: 0.8, metalness: 0 }))
  head.position.set(0, 1.18, -0.2)
  body.add(head)
  const wing = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.08, 0.5), dark)
  wing.position.set(0, 1.35, -2.05)
  body.add(wing)
  for (const x of [-0.8, 0.8]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.5, 0.12), dark)
    post.position.set(x, 1.05, -2.0)
    body.add(post)
  }
  const lights = new THREE.MeshBasicMaterial({ color: 0xfff3c4 })
  const tails = new THREE.MeshBasicMaterial({ color: 0xff3b3b })
  for (const x of [-0.7, 0.7]) {
    const head1 = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.14, 0.08), lights)
    head1.position.set(x, 0.72, 2.17)
    body.add(head1)
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.14, 0.08), tails)
    tail.position.set(x, 0.78, -2.17)
    body.add(tail)
  }
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.02, 4.32), standard(0xffffff, { roughness: 0.4 }))
  stripe.position.set(0, 0.905, 0)
  body.add(stripe)
  const wheels: THREE.Mesh[] = []
  const tyre = standard(0x14161c, { roughness: 0.9, metalness: 0 })
  for (const [x, z] of [[-1.05, 1.4], [1.05, 1.4], [-1.05, -1.4], [1.05, -1.4]]) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, 0.4, 14), tyre)
    wheel.rotation.z = Math.PI / 2
    wheel.position.set(x, 0.44, z)
    group.add(wheel)
    wheels.push(wheel)
  }
  // Nitro: a flame out of the back, and an underglow.
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.34, 2.4, 10), new THREE.MeshBasicMaterial({ color: 0x5fd0ff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }))
  flame.rotation.x = -Math.PI / 2
  flame.position.set(0, 0.7, -3.4)
  flame.visible = false
  body.add(flame)
  const glow = new THREE.Mesh(new THREE.CircleGeometry(2.6, 20), new THREE.MeshBasicMaterial({ color: 0x58b8ff, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false }))
  glow.rotation.x = -Math.PI / 2
  glow.scale.set(1, 1.9, 1)
  glow.position.y = 0.06
  group.add(glow)
  return { group, body, wheels, flame, glow }
}

/** Ribbons between two edges of the road, with a colour per segment. */
function ribbon(points: { l: THREE.Vector3; r: THREE.Vector3 }[], colour: (i: number) => THREE.Color, lift = 0, closed = true): THREE.BufferGeometry {
  const n = points.length
  const segments = closed ? n : n - 1
  const pos = new Float32Array(segments * 6 * 3)
  const col = new Float32Array(segments * 6 * 3)
  let o = 0
  for (let i = 0; i < segments; i += 1) {
    const a = points[i]
    const b = points[(i + 1) % n]
    const c = colour(i)
    const quad = [a.l, a.r, b.l, a.r, b.r, b.l]
    for (const v of quad) {
      pos[o] = v.x
      pos[o + 1] = v.y + lift
      pos[o + 2] = v.z
      col[o] = c.r
      col[o + 1] = c.g
      col[o + 2] = c.b
      o += 3
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.computeVertexNormals()
  return g
}

export class SpeedWorld {
  readonly renderer: THREE.WebGLRenderer
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.5, 900)
  private readonly track: Track
  private readonly views = new Map<number, CarView>()
  private camHeading = 0
  private camReady = false
  private shake = 0
  private readonly particles: { pos: Float32Array; vel: Float32Array; life: Float32Array; col: Float32Array; points: THREE.Points; next: number }
  private readonly owned: { dispose(): void }[] = []
  private time = 0

  constructor(canvas: HTMLCanvasElement, track: Track, quality: Quality) {
    this.track = track
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'low', powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality === 'high' ? 2 : quality === 'medium' ? 1.5 : 1))
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.05
    this.scene.background = new THREE.Color(0x9bd4ff)
    this.scene.fog = new THREE.Fog(0xcfe6ff, 140, 620)
    this.buildSky()
    this.buildLights()
    this.buildRoad()
    this.buildScenery(quality)
    this.particles = this.buildParticles()
    this.resize()
  }

  private own<T extends { dispose(): void }>(thing: T): T {
    this.owned.push(thing)
    return thing
  }

  private buildSky(): void {
    // A dome that fades from blue overhead to a warm pink at the horizon.
    const geometry = this.own(new THREE.SphereGeometry(700, 24, 16))
    const colours: number[] = []
    const top = new THREE.Color(0x5aa9ff)
    const mid = new THREE.Color(0xbfe0ff)
    const low = new THREE.Color(0xffd2e1)
    const pos = geometry.getAttribute('position')
    for (let i = 0; i < pos.count; i += 1) {
      const h = Math.max(0, pos.getY(i) / 700)
      const c = h > 0.25 ? mid.clone().lerp(top, (h - 0.25) / 0.75) : low.clone().lerp(mid, h / 0.25)
      colours.push(c.r, c.g, c.b)
    }
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
    const dome = new THREE.Mesh(geometry, this.own(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })))
    dome.name = 'sky'
    this.scene.add(dome)
  }

  private buildLights(): void {
    this.scene.add(new THREE.HemisphereLight(0xdff0ff, 0x7aa56a, 1.15))
    const sun = new THREE.DirectionalLight(0xfff0d8, 2.0)
    sun.position.set(120, 220, 80)
    this.scene.add(sun)
  }

  private buildRoad(): void {
    const t = this.track
    const half = t.width / 2
    const edge = (i: number, off: number) => {
      const s = t.at(i)
      return { l: s.p.clone().addScaledVector(s.n, -off), r: s.p.clone().addScaledVector(s.n, off) }
    }
    const asphalt = new THREE.Color(0x3a3f4d)
    const asphalt2 = new THREE.Color(0x434a5a)
    const road = ribbon(Array.from({ length: t.count }, (_, i) => edge(i, half)), (i) => (Math.floor(i / 3) % 2 ? asphalt : asphalt2), 0.02)
    const roadMesh = new THREE.Mesh(this.own(road), this.own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, side: THREE.DoubleSide })))
    this.scene.add(roadMesh)
    // The dashed centre line.
    const centre = ribbon(Array.from({ length: t.count }, (_, i) => edge(i, 0.22)), (i) => (Math.floor(i / 3) % 2 ? new THREE.Color(0xfff6d8) : new THREE.Color(0x434a5a)), 0.05)
    this.scene.add(new THREE.Mesh(this.own(centre), this.own(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }))))
    // Kerbs: red and white along both edges.
    for (const side of [-1, 1]) {
      const pts = Array.from({ length: t.count }, (_, i) => {
        const a = edge(i, half)
        const b = edge(i, half + 1.6)
        return side < 0 ? { l: b.l, r: a.l } : { l: a.r, r: b.r }
      })
      const kerb = ribbon(pts, (i) => (Math.floor(i / 2) % 2 ? new THREE.Color(0xff3d4d) : new THREE.Color(0xffffff)), 0.04)
      this.scene.add(new THREE.Mesh(this.own(kerb), this.own(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }))))
      // The wall: a low band standing a little outside the kerb.
      const wallOff = half + 5
      const wallPts = Array.from({ length: t.count }, (_, i) => {
        const s = t.at(i)
        const base = s.p.clone().addScaledVector(s.n, side * wallOff)
        return { l: base, r: base.clone().add(new THREE.Vector3(0, 1.3, 0)) }
      })
      const wall = ribbon(wallPts, (i) => (Math.floor(i / 8) % 2 ? new THREE.Color(0xfff4f8) : new THREE.Color(0xffc9dc)), 0)
      const wallMesh = new THREE.Mesh(this.own(wall), this.own(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8 })))
      this.scene.add(wallMesh)
    }
    // The ground: a big green plane well below the road's own height.
    const ground = new THREE.Mesh(this.own(new THREE.PlaneGeometry(2400, 2400)), this.own(new THREE.MeshStandardMaterial({ color: 0x86c76a, roughness: 1 })))
    ground.rotation.x = -Math.PI / 2
    ground.position.y = -0.4
    this.scene.add(ground)
    // The start arch.
    const s0 = t.at(0)
    const arch = new THREE.Group()
    const postMat = this.own(new THREE.MeshStandardMaterial({ color: 0xffffff }))
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(this.own(new THREE.BoxGeometry(1.2, 9, 1.2)), postMat)
      post.position.set(side * (half + 2.5), 4.5, 0)
      arch.add(post)
    }
    const canvas = document.createElement('canvas')
    canvas.width = 256
    canvas.height = 64
    const ctx = canvas.getContext('2d')
    if (ctx) {
      for (let x = 0; x < 16; x += 1) for (let y = 0; y < 4; y += 1) {
        ctx.fillStyle = (x + y) % 2 ? '#111' : '#fff'
        ctx.fillRect(x * 16, y * 16, 16, 16)
      }
    }
    const flagTexture = this.own(new THREE.CanvasTexture(canvas))
    flagTexture.colorSpace = THREE.SRGBColorSpace
    const banner = new THREE.Mesh(this.own(new THREE.BoxGeometry(t.width + 5, 2.2, 0.8)), this.own(new THREE.MeshBasicMaterial({ map: flagTexture })))
    banner.position.set(0, 8.2, 0)
    arch.add(banner)
    arch.position.copy(s0.p)
    arch.rotation.y = Math.atan2(s0.t.x, s0.t.z)
    this.scene.add(arch)
  }

  /** Trees, lamp posts and far hills: close things going past are what makes speed feel fast. */
  private buildScenery(quality: Quality): void {
    const t = this.track
    const rng = makeRng(77)
    const trunkGeo = this.own(new THREE.CylinderGeometry(0.35, 0.5, 3, 6))
    const leafGeo = this.own(new THREE.IcosahedronGeometry(2.6, 0))
    const trees = quality === 'low' ? 130 : quality === 'medium' ? 220 : 320
    const trunks = new THREE.InstancedMesh(trunkGeo, this.own(new THREE.MeshStandardMaterial({ color: 0x7a5238 })), trees)
    const leaves = new THREE.InstancedMesh(leafGeo, this.own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 })), trees)
    const m = new THREE.Matrix4()
    const colour = new THREE.Color()
    const palette = [0xff9ec4, 0xffb6d5, 0xff86b6, 0x8fd16a, 0x6cc25a]
    for (let i = 0; i < trees; i += 1) {
      const idx = Math.floor(rng() * t.count)
      const s = t.at(idx)
      const side = rng() < 0.5 ? -1 : 1
      const d = t.width / 2 + 9 + rng() * 55
      const x = s.p.x + s.n.x * side * d
      const z = s.p.z + s.n.z * side * d
      const k = 0.8 + rng() * 1.1
      m.compose(new THREE.Vector3(x, 0.8 * k, z), new THREE.Quaternion(), new THREE.Vector3(k, k, k))
      trunks.setMatrixAt(i, m)
      m.compose(new THREE.Vector3(x, 4.2 * k, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rng() * 6, 0)), new THREE.Vector3(k, k * 0.9, k))
      leaves.setMatrixAt(i, m)
      leaves.setColorAt(i, colour.setHex(palette[Math.floor(rng() * palette.length)]))
    }
    this.scene.add(trunks, leaves)
    // Lamp posts along the road, alternating sides.
    const poles = Math.floor(t.count / 10)
    const poleGeo = this.own(new THREE.CylinderGeometry(0.16, 0.2, 7, 6))
    const headGeo = this.own(new THREE.BoxGeometry(1.6, 0.25, 0.6))
    const poleMesh = new THREE.InstancedMesh(poleGeo, this.own(new THREE.MeshStandardMaterial({ color: 0xe6eaf2 })), poles)
    const headMesh = new THREE.InstancedMesh(headGeo, this.own(new THREE.MeshBasicMaterial({ color: 0xffe9a8 })), poles)
    for (let i = 0; i < poles; i += 1) {
      const s = t.at(i * 10 + 3)
      const side = i % 2 ? -1 : 1
      const off = t.width / 2 + 7.5
      const x = s.p.x + s.n.x * side * off
      const z = s.p.z + s.n.z * side * off
      m.compose(new THREE.Vector3(x, 3.5, z), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1))
      poleMesh.setMatrixAt(i, m)
      m.compose(new THREE.Vector3(x - s.n.x * side * 0.6, 7.1, z - s.n.z * side * 0.6), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.atan2(s.t.x, s.t.z), 0)), new THREE.Vector3(1, 1, 1))
      headMesh.setMatrixAt(i, m)
    }
    this.scene.add(poleMesh, headMesh)
    // Far hills ring the horizon.
    const hillMat = this.own(new THREE.MeshStandardMaterial({ color: 0x9ad0a4, flatShading: true }))
    for (let i = 0; i < 16; i += 1) {
      const a = (i / 16) * Math.PI * 2
      const hill = new THREE.Mesh(this.own(new THREE.ConeGeometry(110 + rng() * 80, 120 + rng() * 90, 6)), hillMat)
      hill.position.set(Math.cos(a) * 780, 40, Math.sin(a) * 780)
      this.scene.add(hill)
    }
  }

  private buildParticles(): SpeedWorld['particles'] {
    const count = 220
    const pos = new Float32Array(count * 3)
    const vel = new Float32Array(count * 3)
    const life = new Float32Array(count)
    const col = new Float32Array(count * 3)
    const geometry = this.own(new THREE.BufferGeometry())
    geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geometry.setAttribute('color', new THREE.BufferAttribute(col, 3))
    // A soft round dot, so a spark is a glowing speck and not a square.
    const dot = document.createElement('canvas')
    dot.width = 32
    dot.height = 32
    const dctx = dot.getContext('2d')
    if (dctx) {
      const grad = dctx.createRadialGradient(16, 16, 0, 16, 16, 16)
      grad.addColorStop(0, 'rgba(255,255,255,1)')
      grad.addColorStop(0.4, 'rgba(255,255,255,0.6)')
      grad.addColorStop(1, 'rgba(255,255,255,0)')
      dctx.fillStyle = grad
      dctx.fillRect(0, 0, 32, 32)
    }
    const dotTexture = this.own(new THREE.CanvasTexture(dot))
    const material = this.own(new THREE.PointsMaterial({ size: 0.55, map: dotTexture, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }))
    const points = new THREE.Points(geometry, material)
    points.frustumCulled = false
    this.scene.add(points)
    for (let i = 0; i < count; i += 1) pos[i * 3 + 1] = -100
    return { pos, vel, life, col, points, next: 0 }
  }

  private spark(x: number, y: number, z: number, vx: number, vy: number, vz: number, colour: number, life: number): void {
    const p = this.particles
    const i = p.next
    p.next = (p.next + 1) % p.life.length
    p.pos.set([x, y, z], i * 3)
    p.vel.set([vx, vy, vz], i * 3)
    p.life[i] = life
    const c = new THREE.Color(colour)
    p.col.set([c.r, c.g, c.b], i * 3)
  }

  resize(): void {
    const canvas = this.renderer.domElement
    const w = canvas.clientWidth || canvas.parentElement?.clientWidth || 640
    const h = canvas.clientHeight || canvas.parentElement?.clientHeight || 360
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }

  private view(racer: Racer): CarView {
    let v = this.views.get(racer.id)
    if (!v) {
      const built = buildCar(racer.color)
      const blob = new THREE.Mesh(this.own(new THREE.CircleGeometry(2.1, 14)), this.own(new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false })))
      blob.rotation.x = -Math.PI / 2
      blob.scale.set(1, 1.8, 1)
      built.group.add(blob)
      if (racer.isPlayer) {
        // A little arrow over your own car, so you can find it in the pack.
        const arrow = new THREE.Mesh(this.own(new THREE.ConeGeometry(0.55, 1.1, 4)), this.own(new THREE.MeshBasicMaterial({ color: 0xffd23a })))
        arrow.rotation.x = Math.PI
        arrow.position.y = 3.6
        arrow.name = 'arrow'
        built.group.add(arrow)
      }
      v = { ...built, blob, spin: 0 }
      this.scene.add(built.group)
      this.views.set(racer.id, v)
    }
    return v
  }

  /** Puts every car where the race says, follows the player with the camera and draws a frame. */
  render(race: Race, dt: number): void {
    this.time += dt
    for (const r of race.racers) this.syncCar(r, dt)
    this.followCamera(race.player.car, dt, this.track.at(race.player.index).p.y)
    this.stepParticles(dt)
    this.renderer.render(this.scene, this.camera)
  }

  private syncCar(r: Racer, dt: number): void {
    const v = this.view(r)
    const c = r.car
    const s = this.track.at(r.index)
    v.group.position.set(c.x, s.p.y + 0.02, c.z)
    // A rival that has come right up to the camera would hide your own car: let it fade out of view until it is past.
    v.group.visible = r.isPlayer || Math.hypot(c.x - this.camera.position.x, c.z - this.camera.position.z) > 6.5
    // The body leans out of a turn and nods under power.
    const speed = speedOf(c)
    const vf = forwardSpeed(c)
    v.group.rotation.y = c.heading
    const lean = (c.drifting ? c.driftDir * 0.07 : c.steer * 0.05) * Math.min(1, speed / 30)
    v.body.rotation.z += (lean - v.body.rotation.z) * Math.min(1, dt * 8)
    v.body.rotation.x += ((c.boostTime > 0 || c.nitroOn ? -0.03 : 0.0) - v.body.rotation.x) * Math.min(1, dt * 6)
    v.spin += (vf / 0.44) * dt
    for (const w of v.wheels) w.rotation.x = v.spin
    // Flame and underglow on boost.
    const boosting = c.boostTime > 0 || c.nitroOn
    v.flame.visible = boosting
    if (boosting) {
      v.flame.scale.set(1, 0.7 + Math.sin(this.time * 55) * 0.25 + (c.double ? 0.6 : 0), 1)
      ;(v.flame.material as THREE.MeshBasicMaterial).color.setHex(c.double ? 0xff9a3a : 0x5fd0ff)
    }
    const glowMat = v.glow.material as THREE.MeshBasicMaterial
    glowMat.opacity += ((c.drifting ? 0.16 + c.tier * 0.04 : 0) - glowMat.opacity) * Math.min(1, dt * 8)
    glowMat.color.setHex(TIER_COLOURS[c.tier])
    // Sparks from the back wheels in a drift, in the colour of the tier reached; flame sparks when boosting.
    if (c.drifting && speed > 8) {
      const [fx, fz] = forward(c)
      for (const side of [-1, 1]) {
        const rx = -Math.cos(c.heading)
        const rz = Math.sin(c.heading)
        const bx = c.x - fx * 1.6 + rx * side * 1.05
        const bz = c.z - fz * 1.6 + rz * side * 1.05
        this.spark(bx, 0.35, bz, -fx * 4 + rx * side * 3 + (Math.sin(this.time * 91 + side) * 2), 2.4 + Math.abs(Math.sin(this.time * 63)) * 2, -fz * 4 + rz * side * 3, TIER_COLOURS[c.tier], 0.45)
      }
    }
    if (boosting && Math.floor(this.time * 40) % 2 === 0) {
      const [fx, fz] = forward(c)
      this.spark(c.x - fx * 2.6, 0.8, c.z - fz * 2.6, -fx * 12, 0.5, -fz * 12, c.double ? 0xff9a3a : 0x8fe0ff, 0.3)
    }
  }

  private followCamera(c: CarState, dt: number, groundY: number): void {
    const speed = speedOf(c)
    const speed01 = Math.min(1, speed / 62)
    if (!this.camReady) {
      this.camHeading = c.heading
      this.camReady = true
    }
    // The camera lags the car's heading, so a drift swings it round (more in a drift).
    let diff = c.heading - this.camHeading
    while (diff > Math.PI) diff -= Math.PI * 2
    while (diff < -Math.PI) diff += Math.PI * 2
    const follow = c.drifting ? 2.4 : 5
    this.camHeading += diff * (1 - Math.exp(-dt * follow))
    const boosting = c.boostTime > 0 || c.nitroOn
    const back = 11.2 + speed01 * 2.4 + (boosting ? 1.8 : 0)
    const up = 5.4 - speed01 * 1.0
    const cx = c.x - Math.sin(this.camHeading) * back
    const cz = c.z - Math.cos(this.camHeading) * back
    this.shake = Math.max(this.shake * Math.exp(-dt * 6), c.bump * 0.9, boosting ? 0.18 : 0)
    const jitter = this.shake * 0.28
    this.camera.position.set(cx + (Math.sin(this.time * 83) * jitter), groundY + up + 0.6 + (Math.cos(this.time * 71) * jitter), cz + Math.cos(this.time * 77) * jitter)
    const lookX = c.x + Math.sin(this.camHeading) * 9
    const lookZ = c.z + Math.cos(this.camHeading) * 9
    this.camera.lookAt(lookX, groundY + 1.6, lookZ)
    const targetFov = 60 + speed01 * 18 + (boosting ? 12 : 0)
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 4)
    this.camera.updateProjectionMatrix()
  }

  private stepParticles(dt: number): void {
    const p = this.particles
    for (let i = 0; i < p.life.length; i += 1) {
      if (p.life[i] <= 0) {
        p.pos[i * 3 + 1] = -100
        continue
      }
      p.life[i] -= dt
      p.vel[i * 3 + 1] -= 9 * dt
      p.pos[i * 3] += p.vel[i * 3] * dt
      p.pos[i * 3 + 1] = Math.max(0.1, p.pos[i * 3 + 1] + p.vel[i * 3 + 1] * dt)
      p.pos[i * 3 + 2] += p.vel[i * 3 + 2] * dt
    }
    p.points.geometry.attributes.position.needsUpdate = true
    p.points.geometry.attributes.color.needsUpdate = true
  }

  dispose(): void {
    for (const item of this.owned) item.dispose()
    this.renderer.dispose()
  }
}
