// Pictures of costumes on a hero, for the cards of the fitting room. One small offscreen renderer
// draws the hero in each costume, one picture per animation frame, only for the cards that are on
// screen, and remembers them. Each costume also ships a baked picture on Sam (public/costumes) that a
// card shows until its own picture is ready, so a card is never empty.
import * as THREE from 'three'
import { CHARACTERS, type CharacterId } from './config'
import { COSTUME_BY_ID } from './costumes'
import { PIECES } from './accessory-pieces'
import { buildPetObject, disposePet, isAnimal, type PetId } from './pets'
import type { ModelAvatar } from './model'
import { addFittingLights, createFittingAvatar, frameHero } from './fitting-scene'

const WIDTH = 192
const HEIGHT = 240
const BASE = import.meta.env.BASE_URL ?? '/'

/** The baked picture (Sam in this costume). */
export const bakedThumb = (costume: string): string => `${BASE}costumes/${costume}.webp`

interface Job {
  hero: CharacterId
  costume: string | null
  alive: () => boolean
  resolve: (url: string | null) => void
}

class ThumbnailRenderer {
  private renderer: THREE.WebGLRenderer | null = null
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(30, WIDTH / HEIGHT, 0.1, 60)
  private avatar: ModelAvatar | null = null
  private avatarHero: CharacterId | null = null
  private readonly cache = new Map<string, string>()
  private readonly queue: Job[] = []
  private running = false

  private key(hero: CharacterId, costume: string | null): string {
    return `${hero}:${costume ?? '-'}`
  }

  /** The picture already made for this hero in this costume, if any. */
  peek(hero: CharacterId, costume: string | null): string | null {
    return this.cache.get(this.key(hero, costume)) ?? null
  }

  /** A picture of `hero` in `costume` (a blob URL). Resolves null if the card was dropped or there is no WebGL. */
  request(hero: CharacterId, costume: string | null, alive: () => boolean = () => true): Promise<string | null> {
    const hit = this.peek(hero, costume)
    if (hit) return Promise.resolve(hit)
    return new Promise((resolve) => {
      this.queue.push({ hero, costume, alive, resolve })
      void this.run()
    })
  }

  private setup(): THREE.WebGLRenderer | null {
    if (this.renderer) return this.renderer
    try {
      const canvas = document.createElement('canvas')
      canvas.width = WIDTH
      canvas.height = HEIGHT
      const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true })
      renderer.setPixelRatio(1)
      renderer.setSize(WIDTH, HEIGHT, false)
      renderer.setClearColor(0x000000, 0)
      renderer.outputColorSpace = THREE.SRGBColorSpace
      renderer.toneMapping = THREE.ACESFilmicToneMapping
      renderer.toneMappingExposure = 1.05
      addFittingLights(this.scene)
      this.renderer = renderer
      return renderer
    } catch {
      return null
    }
  }

  private async run(): Promise<void> {
    if (this.running) return
    this.running = true
    try {
      while (this.queue.length) {
        const job = this.queue.shift()
        if (!job) break
        if (!job.alive()) {
          job.resolve(null)
          continue
        }
        const hit = this.peek(job.hero, job.costume)
        if (hit) {
          job.resolve(hit)
          continue
        }
        job.resolve(await this.draw(job.hero, job.costume))
        // One picture a frame: the page stays smooth while a screen of cards fills in.
        await new Promise<void>((done) => requestAnimationFrame(() => done()))
      }
    } finally {
      this.running = false
    }
  }

  private async hero(id: CharacterId): Promise<ModelAvatar | null> {
    if (this.avatar && this.avatarHero === id) return this.avatar
    if (this.avatar) {
      this.scene.remove(this.avatar.root)
      this.avatar.dispose()
      this.avatar = null
    }
    const avatar = createFittingAvatar(id, null)
    if (!(await avatar.ready)) {
      avatar.dispose()
      return null
    }
    this.avatar = avatar
    this.avatarHero = id
    this.scene.add(avatar.root)
    frameHero(this.camera, CHARACTERS[id].modelHeight, 'front', WIDTH / HEIGHT)
    return avatar
  }

  /**
   * Renders `item` into the canvas: a costume on the hero, an accessory on the bare hero, or a pet on its own.
   * Returns false when there is nothing to draw (no WebGL, or the model did not load).
   */
  private async paint(hero: CharacterId, item: string | null): Promise<boolean> {
    const renderer = this.setup()
    if (!renderer) return false
    const pet = item && item.startsWith('pet_') ? (item as PetId) : null
    const avatar = await this.hero(hero)
    if (!avatar) return false
    const settle = () => {
      for (let i = 0; i < 3; i += 1) avatar.update(0.1, { speed01: 0, onGround: true, sliding: false, boosting: false, laneVelocity: 0, time: i * 0.1, mode: 'menu' })
    }
    if (pet) {
      // A pet on its own, close up, turned a little towards the camera.
      const object = buildPetObject(pet)
      object.scale.multiplyScalar(isAnimal(pet) ? 2.6 : 1.7)
      object.position.set(0, isAnimal(pet) ? 0 : 0.55, 0)
      object.rotation.y = isAnimal(pet) ? -0.45 : 0.3
      avatar.root.visible = false
      this.scene.add(object)
      const camera = new THREE.PerspectiveCamera(30, WIDTH / HEIGHT, 0.1, 30)
      camera.position.set(0, 0.55, 3.9)
      camera.lookAt(0, 0.45, 0)
      renderer.render(this.scene, camera)
      this.scene.remove(object)
      disposePet(object)
      avatar.root.visible = true
      return true
    }
    avatar.setCostume(item && COSTUME_BY_ID[item] ? COSTUME_BY_ID[item] : null)
    avatar.setPieces(item && PIECES[item] ? PIECES[item].defs : [])
    // A back piece is photographed from behind, or the hero would hide it.
    const base = CHARACTERS[hero].modelFacing + Math.PI
    const behind = !!item && PIECES[item]?.slot === 'back'
    avatar.debugFacing(behind ? base + Math.PI : base)
    // Wings and capes reach well past the shoulders: step back so none is cut off by the picture's edge.
    frameHero(this.camera, CHARACTERS[hero].modelHeight, 'front', WIDTH / HEIGHT, behind ? 1.62 : 1.34)
    settle()
    renderer.render(this.scene, this.camera)
    return true
  }

  private async draw(hero: CharacterId, item: string | null): Promise<string | null> {
    if (!(await this.paint(hero, item))) return null
    const canvas = this.renderer?.domElement
    if (!canvas) return null
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/webp', 0.88))
    if (!blob) return null
    const url = URL.createObjectURL(blob)
    this.cache.set(this.key(hero, item), url)
    return url
  }

  /** Dev: a close-up of the hero's head wearing `item`, turned `yaw` radians, for checking how hats sit. */
  async headshot(hero: CharacterId, item: string | null, yaw = 0): Promise<string | null> {
    const renderer = this.setup()
    if (!renderer) return null
    const avatar = await this.hero(hero)
    if (!avatar) return null
    avatar.setCostume(item && COSTUME_BY_ID[item] ? COSTUME_BY_ID[item] : null)
    avatar.setPieces(item && PIECES[item] ? PIECES[item].defs : [])
    avatar.debugFacing(CHARACTERS[hero].modelFacing + Math.PI + yaw)
    frameHero(this.camera, CHARACTERS[hero].modelHeight, 'head', WIDTH / HEIGHT)
    for (let i = 0; i < 3; i += 1) avatar.update(0.1, { speed01: 0, onGround: true, sliding: false, boosting: false, laneVelocity: 0, time: i * 0.1, mode: 'menu' })
    renderer.render(this.scene, this.camera)
    return renderer.domElement.toDataURL('image/png')
  }

  /** Dev: a data URL of the picture, for baking the shipped ones. */
  async bake(hero: CharacterId, item: string | null): Promise<string | null> {
    if (!(await this.paint(hero, item))) return null
    return this.renderer?.domElement.toDataURL('image/webp', 0.85) ?? null
  }
}

export const thumbnails = new ThumbnailRenderer()
if (import.meta.env.DEV) (window as unknown as { __thumbs?: ThumbnailRenderer }).__thumbs = thumbnails
