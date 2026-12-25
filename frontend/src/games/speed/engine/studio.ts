// The garage: a dark studio, not a corner of the track. The car stands on a glossy floor under long soft-box lights (they are
// what the paint reflects: the long white lines that run along a bonnet), nothing around it moves, and the camera moves only when
// you drag. Drag to walk round the car, wheel or pinch to come closer, double-tap to go back to the first view.
import * as THREE from 'three'
import { Reflector } from 'three/examples/jsm/objects/Reflector.js'

/** The room the paint reflects: long white soft boxes overhead and at the sides, a cool rim light behind, nothing else. */
function studioEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x04050a)
  const box = (w: number, h: number, colour: number, power: number, place: (m: THREE.Mesh) => void): void => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(colour).multiplyScalar(power), side: THREE.DoubleSide }))
    place(m)
    scene.add(m)
  }
  // Overhead strips, long ways along the car.
  for (const x of [-2.6, 2.6]) {
    box(1.8, 16, 0xffffff, 5.2, (m) => {
      m.position.set(x, 7, 0)
      m.rotation.x = Math.PI / 2
    })
  }
  // Tall strips at the sides, so the flanks get a clean vertical highlight.
  for (const x of [-9, 9]) {
    box(1.6, 8, 0xfff2e0, 4, (m) => {
      m.position.set(x, 3.4, 1)
      m.rotation.y = Math.PI / 2
    })
  }
  // A soft fill in front, a cool rim light behind.
  box(12, 2.6, 0xe8efff, 1.6, (m) => m.position.set(0, 2, 10))
  box(14, 2.4, 0x9bbcff, 3, (m) => {
    m.position.set(0, 3, -10)
    m.rotation.y = Math.PI
  })
  const pmrem = new THREE.PMREMGenerator(renderer)
  const texture = pmrem.fromScene(scene, 0.02).texture
  pmrem.dispose()
  return texture
}

function radial(inner: string, outer: string, size = 256): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  g.addColorStop(0, inner)
  g.addColorStop(1, outer)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, size, size)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

export class Studio {
  readonly group = new THREE.Group()
  readonly env: THREE.Texture
  private readonly disposables: { dispose(): void }[] = []

  constructor(renderer: THREE.WebGLRenderer, quality: 'low' | 'medium' | 'high') {
    this.env = studioEnvironment(renderer)
    // The floor: a dark mirror that shows the car (not on a slow device), and a dark gloss under it where there is no mirror.
    const radius = 60
    const floorGeo = new THREE.CircleGeometry(radius, 128)
    this.disposables.push(floorGeo)
    if (quality === 'low') {
      const gloss = new THREE.MeshStandardMaterial({ color: 0x0a0d18, roughness: 0.3, metalness: 0.5, envMap: this.env, envMapIntensity: 0.6 })
      const floor = new THREE.Mesh(floorGeo, gloss)
      floor.rotation.x = -Math.PI / 2
      this.group.add(floor)
      this.disposables.push(gloss)
    } else {
      const mirror = new Reflector(floorGeo, { textureWidth: quality === 'high' ? 1024 : 512, textureHeight: quality === 'high' ? 1024 : 512, color: 0x6b7388, clipBias: 0.003 })
      mirror.rotation.x = -Math.PI / 2
      mirror.position.y = -0.004
      this.group.add(mirror)
    }
    // A veil over the mirror: dark far from the car, so the floor melts into the dark and the reflection is only near the car.
    const veilTexture = radial('rgba(2,3,8,0.38)', 'rgba(2,3,8,1)')
    const veilMaterial = new THREE.MeshBasicMaterial({ map: veilTexture, transparent: true, depthWrite: false })
    const veil = new THREE.Mesh(new THREE.CircleGeometry(radius * 0.7, 128), veilMaterial)
    veil.rotation.x = -Math.PI / 2
    veil.position.y = 0.004
    this.group.add(veil)
    // The pool of light the car stands in.
    const poolTexture = radial('rgba(255,244,226,0.34)', 'rgba(255,244,226,0)')
    const poolMaterial = new THREE.MeshBasicMaterial({ map: poolTexture, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
    const pool = new THREE.Mesh(new THREE.CircleGeometry(7.5, 96), poolMaterial)
    pool.rotation.x = -Math.PI / 2
    pool.position.y = 0.008
    this.group.add(pool)
    this.disposables.push(veilTexture, veilMaterial, veil.geometry, poolTexture, poolMaterial, pool.geometry)
    // A soft key light over the car: the soft boxes shape the paint, this one
    // lifts the cabin out of shadow so the showcase interior reads.
    const key = new THREE.DirectionalLight(0xfff1dd, 1.3)
    key.position.set(4, 7, 3)
    this.group.add(key, key.target)
    const rim = new THREE.DirectionalLight(0x9bbcff, 0.7)
    rim.position.set(-5, 3.5, -4)
    this.group.add(rim, rim.target)
    // A dome light over the cabin (the group sits on the car): without it the
    // roof shadows the cabin and the showcase interior reads as a black hole.
    // 9 blew cream seats to white through the glass; 5 still lifts the cabin.
    const dome = new THREE.PointLight(0xffe9c9, 5, 4.5, 1.6)
    dome.position.set(0, 1.75, 0)
    this.group.add(dome)
    this.group.visible = false
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose()
    this.env.dispose()
  }
}

/** The camera of the garage: where you have dragged it to, and how far in you are. */
export class GarageCamera {
  /** Round the car (0 is the front), up from the floor, and how close (1 is the first view). */
  azimuth = 0.62
  elevation = 0.13
  zoom = 1
  /** The home showcase turntable: radians a second while nobody is touching it (0 = still, the garage). */
  spin = 0
  private idleFor = 0
  private vAz = 0
  private vEl = 0
  private readonly pointers = new Map<number, { x: number; y: number }>()
  private pinch = 0
  private last = 0
  private target: HTMLCanvasElement | null = null

  reset(): void {
    this.azimuth = 0.62
    this.elevation = 0.13
    this.zoom = 1
    this.vAz = this.vEl = 0
  }

  attach(canvas: HTMLCanvasElement): void {
    this.target = canvas
    canvas.style.touchAction = 'none'
    canvas.style.cursor = 'grab'
    canvas.addEventListener('pointerdown', this.down)
    canvas.addEventListener('pointermove', this.move)
    canvas.addEventListener('pointerup', this.up)
    canvas.addEventListener('pointercancel', this.up)
    canvas.addEventListener('wheel', this.wheel, { passive: false })
    canvas.addEventListener('dblclick', this.again)
  }

  detach(): void {
    const canvas = this.target
    if (!canvas) return
    canvas.style.touchAction = ''
    canvas.style.cursor = ''
    canvas.removeEventListener('pointerdown', this.down)
    canvas.removeEventListener('pointermove', this.move)
    canvas.removeEventListener('pointerup', this.up)
    canvas.removeEventListener('pointercancel', this.up)
    canvas.removeEventListener('wheel', this.wheel)
    canvas.removeEventListener('dblclick', this.again)
    this.target = null
    this.pointers.clear()
  }

  /** The drag goes on a moment after you let go, and settles. On the home
      showcase the turntable then takes over again, slowly, until the next touch. */
  step(dt: number): void {
    if (this.pointers.size === 0) {
      this.idleFor += dt
      if (this.spin !== 0 && this.idleFor > 2.5 && Math.abs(this.vAz) < 0.02) this.azimuth += this.spin * dt
      this.azimuth += this.vAz * dt
      this.elevation = Math.min(0.75, Math.max(0.02, this.elevation + this.vEl * dt))
      const fade = Math.exp(-dt * 4.5)
      this.vAz *= fade
      this.vEl *= fade
      if (Math.abs(this.vAz) < 0.001) this.vAz = 0
      if (Math.abs(this.vEl) < 0.001) this.vEl = 0
    }
  }

  private readonly again = (): void => this.reset()

  private readonly down = (e: PointerEvent): void => {
    this.target?.setPointerCapture(e.pointerId)
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    this.vAz = this.vEl = 0
    this.idleFor = 0
    this.last = performance.now()
    if (this.pointers.size === 2) this.pinch = this.spread()
    if (this.target) this.target.style.cursor = 'grabbing'
  }

  private readonly move = (e: PointerEvent): void => {
    const p = this.pointers.get(e.pointerId)
    if (!p) return
    const dx = e.clientX - p.x
    const dy = e.clientY - p.y
    p.x = e.clientX
    p.y = e.clientY
    if (this.pointers.size === 2) {
      const now = this.spread()
      if (this.pinch > 0 && now > 0) this.zoom = Math.min(1.5, Math.max(0.55, this.zoom * (this.pinch / now)))
      this.pinch = now
      return
    }
    const now = performance.now()
    const dt = Math.max(0.008, (now - this.last) / 1000)
    this.last = now
    const dAz = -dx * 0.0062
    const dEl = dy * 0.004
    this.azimuth += dAz
    this.elevation = Math.min(0.75, Math.max(0.02, this.elevation + dEl))
    this.vAz = dAz / dt
    this.vEl = dEl / dt
  }

  private readonly up = (e: PointerEvent): void => {
    this.pointers.delete(e.pointerId)
    if (this.target) {
      this.target.style.cursor = 'grab'
      if (this.target.hasPointerCapture(e.pointerId)) this.target.releasePointerCapture(e.pointerId)
    }
    // A pause before the lift means no throw.
    if (performance.now() - this.last > 90) this.vAz = this.vEl = 0
  }

  private readonly wheel = (e: WheelEvent): void => {
    e.preventDefault()
    this.zoom = Math.min(1.5, Math.max(0.55, this.zoom * Math.exp(e.deltaY * 0.0012)))
  }

  private spread(): number {
    const [a, b] = [...this.pointers.values()]
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
  }
}
