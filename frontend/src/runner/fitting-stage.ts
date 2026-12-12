// The fitting room's stage: one hero on a podium, dressed in whatever is being tried on. Drag to turn
// them, or snap to the front, the back or a close-up of the head. Built on the same rig and the same
// costume code as the home podium and the run, so what you see here is what you wear.
import * as THREE from 'three'
import { CHARACTERS, type CharacterId } from './config'
import { COSTUME_BY_ID, type AccessoryDef } from './costumes'
import { animatePet, buildPetObject, disposePet, isAnimal, type PetId } from './pets'
import type { ModelAvatar } from './model'
import { addFittingLights, buildPodium, createFittingAvatar, frameHero, type FitView } from './fitting-scene'

const VIEW_YAW: Record<FitView, number> = { front: 0, back: Math.PI, head: 0 }

export class FittingStage {
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 0.1, 60)
  private readonly pivot = new THREE.Group()
  private podium: THREE.Group | null = null
  private avatar: ModelAvatar | null = null
  private hero: CharacterId
  private costume: string | null = null
  private pieces: AccessoryDef[] = []
  private pet: { id: PetId; object: THREE.Group } | null = null
  private view: FitView = 'front'
  private yaw = 0
  private targetYaw = 0
  private dragging = false
  private lastX = 0
  private lastDrag = -10
  private zoom = 0 // 0 = whole hero, 1 = head
  private time = 0
  private last = 0
  private frame = 0
  private disposed = false
  private readonly observer: ResizeObserver
  /** Called when the hero's model has loaded (the room shows a spinner until then). */
  onReady?: () => void

  constructor(private readonly canvas: HTMLCanvasElement, hero: CharacterId, quality: 'low' | 'medium' | 'high' = 'medium') {
    this.hero = hero
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: quality !== 'low', powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality === 'high' ? 2 : 1.5))
    this.renderer.setClearColor(0x000000, 0)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.05
    addFittingLights(this.scene)
    this.scene.add(this.pivot)
    canvas.style.touchAction = 'none'
    canvas.addEventListener('pointerdown', this.down)
    canvas.addEventListener('pointermove', this.move)
    canvas.addEventListener('pointerup', this.up)
    canvas.addEventListener('pointercancel', this.up)
    this.observer = new ResizeObserver(() => this.resize())
    this.observer.observe(canvas)
    this.resize()
    void this.build()
    this.frame = requestAnimationFrame(this.loop)
    if (import.meta.env.DEV) (window as unknown as { __fit?: FittingStage }).__fit = this
  }

  /** Switches to another hero, keeping the costume that is being tried on. */
  setHero(id: CharacterId): void {
    if (id === this.hero) return
    this.hero = id
    void this.build()
  }

  /** Shows `id` (a costume id) on the hero; null shows them bare. */
  setCostume(id: string | null): void {
    this.costume = id
    this.avatar?.setCostume(id ? COSTUME_BY_ID[id] ?? null : null)
  }

  /** Shows these accessories (head, back, face) over the costume. */
  setPieces(defs: AccessoryDef[]): void {
    this.pieces = defs
    this.avatar?.setPieces(defs)
  }

  /** Shows a pet beside the hero on the podium; null shows none. */
  setPet(id: PetId | null): void {
    if (this.pet) {
      this.pivot.remove(this.pet.object)
      disposePet(this.pet.object)
      this.pet = null
    }
    if (!id) return
    const object = buildPetObject(id)
    object.scale.multiplyScalar(0.85)
    object.position.set(isAnimal(id) ? 0.78 : 0.85, isAnimal(id) ? 0 : 1.0, 0.62)
    object.rotation.y = isAnimal(id) ? -0.5 : 0
    this.pivot.add(object)
    this.pet = { id, object }
  }

  setView(view: FitView): void {
    this.view = view
    this.targetYaw = VIEW_YAW[view]
    // Turn the short way round.
    this.yaw = this.targetYaw + Math.atan2(Math.sin(this.yaw - this.targetYaw), Math.cos(this.yaw - this.targetYaw))
    this.lastDrag = -10
    this.resize()
  }

  /** The front, back or head view the player last asked for. */
  get currentView(): FitView {
    return this.view
  }

  private async build(): Promise<void> {
    const old = this.avatar
    const token = ++this.buildToken
    this.avatar = null
    if (old) {
      this.pivot.remove(old.root)
      old.dispose()
    }
    if (this.podium) {
      this.pivot.remove(this.podium)
      this.podium.traverse((object) => {
        const mesh = object as THREE.Mesh
        if (mesh.isMesh) {
          mesh.geometry.dispose()
          ;(mesh.material as THREE.Material).dispose()
        }
      })
    }
    this.podium = buildPodium(this.hero)
    this.pivot.add(this.podium)
    const avatar = createFittingAvatar(this.hero, this.costume, this.pieces)
    const ok = await avatar.ready
    if (this.disposed || token !== this.buildToken || !ok) {
      avatar.dispose()
      return
    }
    this.avatar = avatar
    this.pivot.add(avatar.root)
    this.resize()
    this.onReady?.()
  }
  private buildToken = 0

  private resize(): void {
    const width = this.canvas.clientWidth || 1
    const pixels = this.canvas.clientHeight || 1
    this.renderer.setSize(width, pixels, false)
    this.camera.aspect = width / pixels
    this.camera.updateProjectionMatrix()
    // The two framings the camera eases between (the whole hero, and the head).
    const height = CHARACTERS[this.hero].modelHeight
    const probe = new THREE.PerspectiveCamera(this.camera.fov, this.camera.aspect)
    frameHero(probe, height, 'front', this.camera.aspect, 1.55)
    this.fromPosition.copy(probe.position)
    frameHero(probe, height, 'head', this.camera.aspect)
    this.toPosition.copy(probe.position)
  }
  private readonly fromPosition = new THREE.Vector3()
  private readonly toPosition = new THREE.Vector3()

  private down = (event: PointerEvent): void => {
    this.dragging = true
    this.lastX = event.clientX
    this.canvas.setPointerCapture(event.pointerId)
  }

  private move = (event: PointerEvent): void => {
    if (!this.dragging) return
    this.yaw += (event.clientX - this.lastX) * 0.012
    this.lastX = event.clientX
    this.lastDrag = this.time
  }

  private up = (event: PointerEvent): void => {
    this.dragging = false
    if (this.canvas.hasPointerCapture(event.pointerId)) this.canvas.releasePointerCapture(event.pointerId)
  }

  private loop = (now: number): void => {
    if (this.disposed) return
    this.frame = requestAnimationFrame(this.loop)
    const dt = Math.min(0.05, (now - (this.last || now)) / 1000)
    this.last = now
    this.time += dt
    if (!this.dragging) {
      // Back to the chosen view a few seconds after the last drag, with a gentle sway in front.
      if (this.time - this.lastDrag > 4) this.yaw = THREE.MathUtils.damp(this.yaw, this.targetYaw + (this.view === 'back' ? 0 : Math.sin(this.time * 0.8) * 0.12), 4, dt)
    }
    this.pivot.rotation.y = this.yaw
    this.zoom = THREE.MathUtils.damp(this.zoom, this.view === 'head' ? 1 : 0, 6, dt)
    // Ease the camera between the whole hero and the head.
    const height = CHARACTERS[this.hero].modelHeight
    this.camera.position.lerpVectors(this.fromPosition, this.toPosition, this.zoom)
    this.camera.lookAt(0, THREE.MathUtils.lerp(height * 0.5, height * 0.84, this.zoom), 0)
    if (this.pet) {
      animatePet(this.pet.object, this.pet.id, this.time, dt)
      if (isAnimal(this.pet.id)) this.pet.object.position.y = Math.abs(Math.sin(this.time * 3)) * 0.12
    }
    this.avatar?.update(dt, { speed01: 0, onGround: true, sliding: false, boosting: false, laneVelocity: 0, time: this.time, mode: 'menu' })
    this.renderer.render(this.scene, this.camera)
  }

  dispose(): void {
    this.disposed = true
    cancelAnimationFrame(this.frame)
    this.observer.disconnect()
    this.canvas.removeEventListener('pointerdown', this.down)
    this.canvas.removeEventListener('pointermove', this.move)
    this.canvas.removeEventListener('pointerup', this.up)
    this.canvas.removeEventListener('pointercancel', this.up)
    this.avatar?.dispose()
    this.avatar = null
    this.setPet(null)
    this.renderer.dispose()
  }
}
