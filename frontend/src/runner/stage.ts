// Menu line-up. The six heroes stand on a lit stage and are rendered live, so
// the player picks a character by looking at it — clicking the model itself
// selects it, the way a character-select screen in a console game works.
import type { Expression } from './expression'
import * as THREE from 'three'
import { CHARACTERS, CHARACTER_IDS, HERO_COLORS, type CharacterId } from './config'
import { COSTUME_BY_ID } from './costumes'
import { piecesOf, type SlotId } from './accessory-pieces'
import { ModelAvatar } from './model'

export type StageQuality = 'low' | 'medium' | 'high'

export interface StageOptions {
  canvas: HTMLCanvasElement
  quality?: StageQuality
  /** Fires once every hero has loaded (or failed) so the UI can stop spinning. */
  onReady?: () => void
  /** Fires when the player clicks a hero on the stage. */
  onSelect?: (id: CharacterId) => void
  /**
   * The row of hero cards under the stage (each card carries `data-hero`). When all six
   * sit side by side under the canvas, every hero stands right above their own card.
   */
  cards?: () => HTMLElement | null
  /** The name plate, kept floating just above the chosen hero's head. */
  label?: () => HTMLElement | null
  /**
   * Showcase: the chosen hero stands large in the middle and the rest wait either side,
   * out of frame, sliding in as the pick changes (a carousel). The line-up (all heroes in
   * one row over their cards) is the default.
   */
  showcase?: boolean
}

/** The hero's share of the canvas height in showcase mode. */
const SHOWCASE_FILL = 0.7
const SHOWCASE_FOV = 30

/** Height on the body that is lined up over the card's centre (about the chest). */
const ALIGN_HEIGHT = 0.9
/** How far in from the cards' centres the heroes stand (see alignToCards). The name labels use the same inset. */
const ALIGN_INSET = 0.86
/**
 * How much closer the camera stands when the heroes are pinned over their cards. The line-up is
 * staggered (see STAGGER), so neighbours no longer share a row and can be bigger than the card
 * pitch without standing in each other's way.
 */
const ALIGNED_ZOOM = 0.7
/** Every other hero stands this far back, so the line-up zig-zags and each one can be larger. */
const STAGGER = 0.95
/** Gap in px between the top of the chosen hero's head and the name plate. */
const LABEL_GAP = 6

/**
 * Gap between heroes. With their fantasy kit (shields, books, axes) at 1.42 m they
 * overlapped; the kit is hidden now, so seven fit at 1.6 m with room to spare.
 */
const SPACING = 1.6
/** How far each step out from the centre stands back, so the line-up reads as an arc. */
const ARC_DEPTH = 0.5

/**
 * Half the width of the line-up (the outermost hero's centre plus her reach), and the
 * half-height the tallest hero needs. The stage camera is fitted to these on every resize so the characters fill whatever
 * shape the panel gives them, instead of standing at a fixed distance and leaving a
 * wide strip of empty background above and below.
 */
export const LINEUP_HALF_WIDTH = ((CHARACTER_IDS.length - 1) / 2) * SPACING + 0.95
export const LINEUP_HALF_HEIGHT = 1.05

/** The hero's height, for the fit check. */
export const HERO_HEIGHT = 1.74

/** How wide the view opens on a narrow stage. */
export function stageFov(aspect: number): number {
  return aspect < 1.7 ? 44 : 36
}

/**
 * Where the line-up camera stands for a given stage shape.
 *
 * Fit by width, but never closer than the tallest hero needs: a very wide and short
 * stage would otherwise push the camera in far enough to distort the faces. Exported so
 * `scripts/feature-check.ts` can verify the six of them fill the frame at every shape
 * without a browser — the old fixed distance left them standing in a wide strip of
 * empty background, which is exactly the kind of thing nobody notices until a
 * screenshot.
 */
export function stageCameraZ(fovDeg: number, aspect: number): number {
  const tan = Math.tan((fovDeg * Math.PI) / 360)
  const byWidth = (LINEUP_HALF_WIDTH * 1.04) / (tan * aspect)
  const byHeight = LINEUP_HALF_HEIGHT / tan
  return Math.max(byWidth, byHeight, 3.4)
}
const SELECT_LIFT = 0.42

/** Soft radial vignette used for the stage floor. */
function floorTexture(): THREE.Texture {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
    gradient.addColorStop(0, 'rgba(150,178,220,0.26)')
    gradient.addColorStop(0.62, 'rgba(150,178,220,0.14)')
    gradient.addColorStop(1, 'rgba(150,178,220,0)')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, size, size)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

function shadowTexture(): THREE.Texture {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
    gradient.addColorStop(0, 'rgba(38,50,72,0.42)')
    gradient.addColorStop(0.6, 'rgba(38,50,72,0.16)')
    gradient.addColorStop(1, 'rgba(38,50,72,0)')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, size, size)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

/** A soft vertical fade: bright at the floor, gone by the head — the selection beam. */
function beamTexture(): THREE.Texture {
  const width = 64
  const height = 128
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const up = ctx.createLinearGradient(0, 0, 0, height)
    up.addColorStop(0, 'rgba(255,255,255,0)')
    up.addColorStop(0.5, 'rgba(255,255,255,0.32)')
    up.addColorStop(1, 'rgba(255,255,255,0.9)')
    ctx.fillStyle = up
    ctx.fillRect(0, 0, width, height)
    // Soft sides: light, not a panel. The vertical fade is masked by a horizontal one.
    ctx.globalCompositeOperation = 'destination-in'
    const across = ctx.createLinearGradient(0, 0, width, 0)
    across.addColorStop(0, 'rgba(255,255,255,0)')
    across.addColorStop(0.3, 'rgba(255,255,255,0.75)')
    across.addColorStop(0.5, 'rgba(255,255,255,1)')
    across.addColorStop(0.7, 'rgba(255,255,255,0.75)')
    across.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = across
    ctx.fillRect(0, 0, width, height)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

const BEAM_HEIGHT = 2.6
const BURST_TIME = 0.6
const HOP_TIME = 0.42

interface Slot {
  id: CharacterId
  avatar: ModelAvatar
  root: THREE.Group
  ring: THREE.Mesh
  ringMaterial: THREE.MeshBasicMaterial
  shadow: THREE.Mesh
  beam: THREE.Mesh
  beamMaterial: THREE.MeshBasicMaterial
  burst: THREE.Mesh
  burstMaterial: THREE.MeshBasicMaterial
  home: THREE.Vector3
  /** Where the hero stands across the stage right now: over their card, or `home.x`. */
  targetX: number
  /** Top of the head (hair included) above the stand, at scale 1. */
  top: number
  /** Whether `top` has been measured off the posed, visible meshes yet. */
  measured: boolean
  /** False until the hero has been put over their card once (then they glide). */
  placed: boolean
  spin: number
  /** Seconds left on the "picked!" hop and floor ripple. */
  hop: number
  burstT: number
  ready: boolean
}

export class CharacterStage {
  readonly ready: Promise<void>

  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera: THREE.PerspectiveCamera
  private clock = new THREE.Clock()
  private slots: Slot[] = []
  private raycaster = new THREE.Raycaster()
  private pointer = new THREE.Vector2()
  private frame = 0
  private disposed = false
  private selected: CharacterId
  private hovered: CharacterId | null = null
  private canvas: HTMLCanvasElement
  private shadowMap: THREE.Texture
  private beamMap: THREE.Texture | null = null
  private onReady?: () => void
  private cards?: () => HTMLElement | null
  private label?: () => HTMLElement | null
  private time = 0
  private scratch = new THREE.Vector3()
  /** True while the heroes stand over a single row of cards (the camera is closer then). */
  private aligned = false
  private showcase = false
  private readyFired = false
  /** Showcase: each hero's place in the ring (0 = the pick, ±1 = next to it...) on the previous frame. */
  private ringSlot = new Map<CharacterId, number>()

  constructor(options: StageOptions, selected: CharacterId) {
    this.canvas = options.canvas
    this.selected = selected
    this.onReady = options.onReady
    this.onSelect = options.onSelect
    this.cards = options.cards
    this.label = options.label
    this.showcase = options.showcase === true
    // The browser checks drive the faces through this; it only exists in development.
    if (import.meta.env.DEV) (window as unknown as { __stage?: CharacterStage }).__stage = this
    const quality: StageQuality = options.quality ?? 'medium'

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      alpha: true,
      antialias: quality !== 'low',
      powerPreference: 'high-performance',
    })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality === 'high' ? 2 : 1.5))
    this.renderer.setClearColor(0x000000, 0)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.05

    this.camera = new THREE.PerspectiveCamera(36, 2, 0.1, 60)
    this.camera.position.set(0, 1.66, 6.05)
    this.camera.lookAt(0, 0.94, 0)

    this.shadowMap = shadowTexture()
    this.buildLights()
    if (!this.showcase) this.buildFloor()
    this.ready = this.buildRoster()
    this.attachPointer()
    this.loop()
  }

  private buildLights(): void {
    this.scene.add(new THREE.HemisphereLight(0xdff0ff, 0x5c6b80, 1.05))
    const key = new THREE.DirectionalLight(0xfff3da, 1.85)
    key.position.set(3.2, 6.4, 4.6)
    this.scene.add(key)
    const rim = new THREE.DirectionalLight(0x9fd8ff, 0.85)
    rim.position.set(-3.4, 3.2, -5.2)
    this.scene.add(rim)
    const fill = new THREE.DirectionalLight(0xffffff, 0.4)
    fill.position.set(-2.4, 1.6, 4)
    this.scene.add(fill)
  }

  private buildFloor(): void {
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(7.4, 48),
      new THREE.MeshBasicMaterial({ map: floorTexture(), transparent: true, depthWrite: false })
    )
    disc.rotation.x = -Math.PI / 2
    disc.position.y = -0.01
    this.scene.add(disc)
  }

  private async buildRoster(): Promise<void> {
    const count = CHARACTER_IDS.length
    for (let i = 0; i < count; i++) {
      const id = CHARACTER_IDS[i]
      const spec = CHARACTERS[id]
      const root = new THREE.Group()
      const offset = i - (count - 1) / 2
      const home = new THREE.Vector3(offset * SPACING, 0, -Math.abs(offset) * ARC_DEPTH * 0.3 - (i % 2) * STAGGER)
      root.position.copy(home)
      // The outer heroes turn slightly inwards, like a squad posing for a poster.
      root.rotation.y = -offset * 0.16
      this.scene.add(root)

      // The rigs look down -z by default (correct in-game); on the stage they
      // must face the player, so add half a turn.
      const avatar = new ModelAvatar({
        url: spec.model,
        height: spec.modelHeight,
        facing: spec.modelFacing + Math.PI,
        recolor: spec.recolor,
        gear: spec.gear,
        hideNodes: spec.hideNodes,
        persona: spec.persona,
        sleeve: spec.persona ? spec.outfit : undefined,
      })
      root.add(avatar.root)

      if (this.showcase) {
        // A candy-coloured podium under every hero, with a white rim.
        const colour = new THREE.Color(HERO_COLORS[id])
        const base = new THREE.Mesh(
          new THREE.CylinderGeometry(0.98, 1.06, 0.2, 48),
          new THREE.MeshStandardMaterial({ color: colour.clone().offsetHSL(0, 0, -0.08), roughness: 0.55 })
        )
        base.position.y = -0.1
        const top = new THREE.Mesh(
          new THREE.CylinderGeometry(0.9, 0.9, 0.05, 48),
          new THREE.MeshStandardMaterial({ color: colour.clone().offsetHSL(0, 0, 0.12), roughness: 0.5 })
        )
        top.position.y = -0.012
        const rim = new THREE.Mesh(
          new THREE.TorusGeometry(0.93, 0.035, 12, 64),
          new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 })
        )
        rim.rotation.x = Math.PI / 2
        rim.position.y = 0.012
        root.add(base, top, rim)
      }

      const shadow = new THREE.Mesh(
        new THREE.PlaneGeometry(1.5, 1.5),
        new THREE.MeshBasicMaterial({ map: this.shadowMap, transparent: true, depthWrite: false })
      )
      shadow.rotation.x = -Math.PI / 2
      shadow.position.y = 0.012
      root.add(shadow)

      const ringMaterial = new THREE.MeshBasicMaterial({
        color: new THREE.Color(HERO_COLORS[id]),
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.52, 0.66, 48, 1), ringMaterial)
      ring.rotation.x = -Math.PI / 2
      ring.position.y = 0.02
      root.add(ring)

      // The chosen hero stands in a column of their own colour, and a ripple runs out
      // across the floor the moment they are picked.
      this.beamMap ??= beamTexture()
      // A soft-edged sheet of light standing behind the hero and always turned to the
      // camera — a column would show hard silhouette edges, and drawn in front it would
      // tint the hero. Normal blending: additive light on a pale stage simply vanishes.
      const beamMaterial = new THREE.MeshBasicMaterial({
        color: new THREE.Color(HERO_COLORS[id]).offsetHSL(0, 0.05, 0.12),
        map: this.beamMap,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
      const beam = new THREE.Mesh(new THREE.PlaneGeometry(1.9, BEAM_HEIGHT), beamMaterial)
      beam.renderOrder = 1
      this.scene.add(beam)

      const burstMaterial = new THREE.MeshBasicMaterial({
        color: new THREE.Color(HERO_COLORS[id]),
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
      const burst = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.7, 48, 1), burstMaterial)
      burst.rotation.x = -Math.PI / 2
      burst.position.y = 0.025
      root.add(burst)

      const slot: Slot = {
        id,
        avatar,
        root,
        ring,
        ringMaterial,
        shadow,
        beam,
        beamMaterial,
        burst,
        burstMaterial,
        home,
        targetX: home.x,
        top: spec.modelHeight,
        measured: false,
        placed: false,
        spin: 0,
        hop: 0,
        burstT: 0,
        ready: false,
      }
      this.slots.push(slot)
      void avatar.ready.then((ok) => {
        slot.ready = ok
        // The stage is ready the moment the picked hero is, not after all eight: the others load
        // behind it and show up as soon as they are done.
        if (!this.readyFired && (this.slots.every((item) => item.ready) || (ok && slot.id === this.selected))) {
          this.readyFired = true
          this.onReady?.()
        }
      })
    }
  }

  private attachPointer(): void {
    this.canvas.addEventListener('pointermove', this.handleMove)
    this.canvas.addEventListener('pointerdown', this.handleDown)
    this.canvas.addEventListener('pointerleave', this.handleLeave)
  }

  private pick(event: { clientX: number; clientY: number }): CharacterId | null {
    const rect = this.canvas.getBoundingClientRect()
    if (rect.width < 1 || rect.height < 1) return null
    this.pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1)
    this.raycaster.setFromCamera(this.pointer, this.camera)
    let best: CharacterId | null = null
    let bestDistance = Infinity
    for (const slot of this.slots) {
      if (!slot.ready) continue
      const hits = this.raycaster.intersectObject(slot.avatar.root, true)
      if (hits.length && hits[0].distance < bestDistance) {
        bestDistance = hits[0].distance
        best = slot.id
      }
    }
    return best
  }

  private handleMove = (event: PointerEvent): void => {
    const id = this.pick(event)
    this.hovered = id
    this.canvas.style.cursor = id ? 'pointer' : 'default'
  }

  private handleLeave = (): void => {
    this.hovered = null
    this.canvas.style.cursor = 'default'
  }

  private handleDown = (event: PointerEvent): void => {
    const id = this.pick(event)
    // Showcase: the neighbours are changed by swipe, arrows and dots; tapping the pick makes them hop.
    if (id && (!this.showcase || id === this.selected)) this.select(id)
  }

  /**
   * Dresses each hero in the costume of that id (a hero missing from `worn`, or null, goes bare).
   * `slots` are the accessories each hero wears in the head, back and face slots.
   */
  setCostumes(worn: Partial<Record<CharacterId, string | null>>, slots: Partial<Record<CharacterId, Partial<Record<SlotId, string>>>> = {}): void {
    for (const slot of this.slots) {
      const id = worn[slot.id]
      slot.avatar.setCostume(id ? COSTUME_BY_ID[id] ?? null : null)
      slot.avatar.setPieces(piecesOf(slots[slot.id]))
      // A hat changes the top of the head, which the name plate follows.
      slot.measured = false
    }
  }

  /** Highlight a hero; also called when the HTML buttons pick one. */
  select(id: CharacterId, notify = true): void {
    this.selected = id
    for (const slot of this.slots) {
      if (slot.id !== id) continue
      slot.spin = Math.PI * 2
      slot.hop = HOP_TIME
      slot.burstT = BURST_TIME
      // The chosen hero grins for a moment.
      ;(slot.avatar as { setExpression?: (expression: Expression, seconds?: number) => void }).setExpression?.('joy', 1.6)
    }
    if (notify) this.onSelect?.(id)
  }

  private onSelect?: (id: CharacterId) => void

  /** Make one hero's face show an expression (used by the page for reactions and by the dev checks). */
  react(id: CharacterId, expression: Expression, seconds = 1.5): void {
    const slot = this.slots.find((entry) => entry.id === id)
    ;(slot?.avatar as { setExpression?: (expression: Expression, seconds?: number) => void } | undefined)?.setExpression?.(expression, seconds)
  }

  /** The hero under a screen point, if any (the page uses it to turn a tap on a neighbour into a pick). */
  pickAt(clientX: number, clientY: number): CharacterId | null {
    return this.pick({ clientX, clientY })
  }

  private resize(): void {
    const rect = this.canvas.getBoundingClientRect()
    const width = Math.max(1, Math.floor(rect.width))
    const height = Math.max(1, Math.floor(rect.height))
    const current = this.renderer.getSize(new THREE.Vector2())
    if (current.x === width && current.y === height) return
    this.renderer.setSize(width, height, false)
    const aspect = width / height
    this.camera.aspect = aspect
    this.camera.fov = this.showcase ? SHOWCASE_FOV : stageFov(aspect)
    this.applyFit()
  }

  /** Puts the camera at the distance the current shape and layout call for. */
  private applyFit(): void {
    if (this.showcase) {
      // One hero, filling most of the height, but never so close that a narrow phone
      // stage crops their shoulders.
      const tan = Math.tan((this.camera.fov * Math.PI) / 360)
      const byHeight = 2.05 / (SHOWCASE_FILL * 2 * tan)
      const byWidth = 1.7 / (2 * tan * this.camera.aspect)
      this.camera.position.set(0, 1.1, Math.max(byHeight, byWidth))
      this.camera.lookAt(0, 0.8, 0)
      this.camera.updateProjectionMatrix()
      this.camera.updateMatrixWorld()
      return
    }
    this.camera.position.z = stageCameraZ(this.camera.fov, this.camera.aspect) * (this.aligned ? ALIGNED_ZOOM : 1)
    this.camera.updateProjectionMatrix()
    this.camera.updateMatrixWorld()
  }

  /**
   * Stands every hero over their own card. The cards are measured each frame (they move
   * with the layout, not only with the canvas), and each hero's x is solved at the depth
   * they stand at, so the arc and the step forward keep them over the card too. Only
   * when all six cards are one row under the canvas — on phones they wrap into two rows,
   * and the line-up keeps its even spacing there.
   */
  private alignToCards(): void {
    if (this.showcase) return
    const row = this.cards?.()
    const canvasRect = this.canvas.getBoundingClientRect()
    const tiles = row ? Array.from(row.querySelectorAll<HTMLElement>('[data-hero]')) : []
    const rects = tiles.map((tile) => tile.getBoundingClientRect())
    const oneRow =
      tiles.length === this.slots.length &&
      canvasRect.width > 0 &&
      rects.every((rect) => Math.abs(rect.top - rects[0].top) < 4) &&
      rects.every((rect) => rect.left + rect.width / 2 > canvasRect.left && rect.right - rect.width / 2 < canvasRect.right)
    if (oneRow !== this.aligned) {
      this.aligned = oneRow
      this.applyFit()
    }
    // The name labels sit just under the front row's feet, wherever that lands on screen.
    const feet = this.scratch.set(0, 0, 0).project(this.camera)
    this.canvas.parentElement?.style.setProperty('--ar-stage-feet', `${((1 - feet.y) / 2) * canvasRect.height}px`)
    const tan = Math.tan((this.camera.fov * Math.PI) / 360)
    for (const slot of this.slots) {
      const index = tiles.findIndex((tile) => tile.dataset.hero === slot.id)
      if (!oneRow || index < 0) {
        slot.targetX = slot.home.x
        continue
      }
      const rect = rects[index]
      // Pulled in a little from the card's own centre: the outermost heroes stand over the
      // first and last card, and a hero is wider than a point, so at the card's centre half of
      // them is cut off by the stage's edge.
      const ndcX = (((rect.left + rect.width / 2 - canvasRect.left) / canvasRect.width) * 2 - 1) * ALIGN_INSET
      // The camera only tilts down, so view-space x is world x and only the depth is
      // needed: how far in front of the camera the hero's chest is.
      const depth = -this.scratch.set(0, ALIGN_HEIGHT, slot.root.position.z).applyMatrix4(this.camera.matrixWorldInverse).z
      slot.targetX = this.camera.position.x + ndcX * tan * this.camera.aspect * depth
    }
  }

  /**
   * How tall the hero really stands: the visible meshes only, in their posed shape (a
   * rig's hidden props, and the model height it was scaled by, can reach well past the
   * hair). Taken once, on the first posed frame, with the hop and the lift taken out.
   */
  private measureTop(slot: Slot): void {
    slot.measured = true
    slot.root.updateMatrixWorld(true)
    const box = new THREE.Box3()
    const part = new THREE.Box3()
    slot.avatar.root.traverseVisible((object) => {
      const mesh = object as THREE.Mesh
      if (!mesh.isMesh) return
      if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) (mesh as THREE.SkinnedMesh).computeBoundingBox()
      else if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
      const local = (mesh as THREE.SkinnedMesh).isSkinnedMesh ? (mesh as THREE.SkinnedMesh).boundingBox : mesh.geometry.boundingBox
      if (local) box.union(part.copy(local).applyMatrix4(mesh.matrixWorld))
    })
    if (box.isEmpty()) return
    const top = (box.max.y - slot.root.position.y - slot.avatar.root.position.y * slot.root.scale.y) / Math.max(0.01, slot.root.scale.y)
    if (Number.isFinite(top)) slot.top = THREE.MathUtils.clamp(top, 1.2, 2.6)
  }

  /** Floats the name plate just above the chosen hero's head (not the hop). */
  private placeLabel(): void {
    const plate = this.label?.()
    const slot = this.slots.find((item) => item.id === this.selected)
    const parent = plate?.offsetParent as HTMLElement | null
    if (!plate || !parent || !slot?.ready) return
    const head = this.scratch.set(
      slot.root.position.x,
      slot.root.position.y + slot.top * slot.root.scale.y,
      slot.root.position.z
    )
    head.project(this.camera)
    const canvasRect = this.canvas.getBoundingClientRect()
    const parentRect = parent.getBoundingClientRect()
    const x = canvasRect.left - parentRect.left + ((head.x + 1) / 2) * canvasRect.width
    const y = canvasRect.top - parentRect.top + ((1 - head.y) / 2) * canvasRect.height - LABEL_GAP
    // Kept inside the stage: the plate's bottom edge sits at `y`.
    const half = plate.offsetWidth / 2 + 6
    const left = THREE.MathUtils.clamp(x, half, Math.max(half, parent.clientWidth - half))
    const bottom = Math.max(y, plate.offsetHeight + 6)
    plate.style.left = `${left.toFixed(1)}px`
    plate.style.top = `${bottom.toFixed(1)}px`
    if (!plate.classList.contains('is-anchored')) plate.classList.add('is-anchored')
  }

  private loop = (): void => {
    if (this.disposed) return
    this.frame = requestAnimationFrame(this.loop)
    const dt = Math.min(0.05, this.clock.getDelta())
    this.time += dt
    this.resize()
    this.alignToCards()
    const selectedIndex = this.slots.findIndex((item) => item.id === this.selected)
    // Showcase: the heroes sit on a ring, the pick in the middle and its neighbours to either side
    // (the list wraps round). How many fit depends on how wide the stage is, so none is ever cut by
    // the edge; a narrow phone shows the pick alone.
    const count = this.slots.length
    const halfWidth = Math.tan((this.camera.fov * Math.PI) / 360) * this.camera.position.z * this.camera.aspect
    const near = Math.max(1.55, halfWidth * 0.36)
    const far = Math.max(near + 1.25, halfWidth * 0.66)
    const reach = far + 0.34 <= halfWidth ? 2 : near + 0.44 <= halfWidth ? 1 : 0
    const offscreen = halfWidth + 1.3
    for (const slot of this.slots) {
      if (!slot.ready) continue
      const raw = this.slots.indexOf(slot) - selectedIndex
      const ring = ((((raw + count / 2) % count) + count) % count) - count / 2
      const delta = Math.round(ring)
      if (this.showcase) {
        const place = Math.abs(delta)
        const shown = place <= reach
        slot.targetX = Math.sign(delta) * (shown ? [0, near, far][place] : offscreen)
        const before = this.ringSlot.get(slot.id)
        this.ringSlot.set(slot.id, delta)
        // Out of sight on both frames, or thrown clean across the ring: no sliding through the middle.
        const wasShown = before !== undefined && Math.abs(before) <= reach
        const crossed = before !== undefined && before * delta < 0 && Math.abs(delta - before) > 2
        if (before === undefined || (!shown && !wasShown) || crossed) slot.root.position.x = slot.targetX
        slot.root.visible = shown || Math.abs(slot.root.position.x - slot.targetX) > 0.05
      }
      slot.root.position.x = slot.placed ? THREE.MathUtils.damp(slot.root.position.x, slot.targetX, this.showcase ? 7 : 8, dt) : slot.targetX
      slot.placed = true
      const active = slot.id === this.selected
      const hovered = slot.id === this.hovered
      // Step forward when chosen, and give a small bob while hovering.
      const targetZ = this.showcase
        ? [0, -1.3, -2.3][Math.min(2, Math.abs(delta))]
        : slot.home.z + (active ? SELECT_LIFT : 0) + (hovered && !active ? 0.16 : 0)
      slot.root.position.z = THREE.MathUtils.damp(slot.root.position.z, targetZ, 8, dt)
      slot.root.position.y = THREE.MathUtils.damp(slot.root.position.y, active ? 0.02 : 0, 8, dt)
      // The hop moves the hero, not the stand: beam, ring and shadow stay on the floor.
      slot.hop = Math.max(0, slot.hop - dt)
      const hopY = slot.hop > 0 ? Math.sin(Math.PI * (1 - slot.hop / HOP_TIME)) * 0.3 : 0
      slot.avatar.root.position.y = hopY
      const targetScale = this.showcase ? [1.08, 0.74, 0.56][Math.min(2, Math.abs(delta))] : active ? 1.06 : hovered ? 1.02 : 0.98
      const scale = THREE.MathUtils.damp(slot.root.scale.x, targetScale, 8, dt)
      slot.root.scale.setScalar(scale)

      if (slot.spin > 0.001) {
        // A quick flourish when a hero is picked.
        const step = Math.min(slot.spin, dt * 6)
        slot.root.rotation.y -= step
        slot.spin -= step
      } else {
        // Showcase: the pick sways gently towards the player; neighbours turn in to face them.
        const target = this.showcase ? (active ? Math.sin(this.time * 0.9) * 0.14 : -Math.sign(delta) * 0.45) : -slot.home.x * 0.16
        slot.root.rotation.y = THREE.MathUtils.damp(slot.root.rotation.y, target, 6, dt)
      }

      slot.ringMaterial.opacity = active ? 0.55 + Math.sin(this.time * 3.2) * 0.16 : hovered ? 0.24 : 0
      slot.ring.scale.setScalar(active ? 1 + Math.sin(this.time * 3.2) * 0.03 : 1)
      ;(slot.shadow.material as THREE.MeshBasicMaterial).opacity = active ? 1 - hopY * 1.2 : 0.72
      slot.shadow.scale.setScalar(1 - hopY * 0.6)

      const beamTarget = active ? 0.9 + Math.sin(this.time * 2.4) * 0.08 : 0
      slot.beamMaterial.opacity = THREE.MathUtils.damp(slot.beamMaterial.opacity, beamTarget, 6, dt)
      slot.beam.visible = slot.beamMaterial.opacity > 0.01
      // Follows the hero's stand (not the hop), a step behind them, facing the camera.
      slot.beam.position.set(slot.root.position.x, BEAM_HEIGHT / 2, slot.root.position.z - 0.45)
      slot.beam.quaternion.copy(this.camera.quaternion)

      slot.burstT = Math.max(0, slot.burstT - dt)
      const burstP = 1 - slot.burstT / BURST_TIME
      slot.burst.visible = slot.burstT > 0
      slot.burst.scale.setScalar(1 + burstP * 1.6)
      slot.burstMaterial.opacity = slot.burstT > 0 ? (1 - burstP) * 0.85 : 0

      slot.avatar.update(dt, {
        speed01: 0,
        onGround: true,
        sliding: false,
        boosting: false,
        laneVelocity: 0,
        time: this.time,
        mode: 'menu',
      })
      if (!slot.measured) this.measureTop(slot)
    }
    this.placeLabel()
    this.renderer.render(this.scene, this.camera)
  }

  dispose(): void {
    this.disposed = true
    cancelAnimationFrame(this.frame)
    this.canvas.removeEventListener('pointermove', this.handleMove)
    this.canvas.removeEventListener('pointerdown', this.handleDown)
    this.canvas.removeEventListener('pointerleave', this.handleLeave)
    this.shadowMap.dispose()
    this.beamMap?.dispose()
    for (const slot of this.slots) {
      slot.avatar.dispose?.()
      slot.ringMaterial.dispose()
      slot.ring.geometry.dispose()
      slot.beamMaterial.dispose()
      slot.beam.geometry.dispose()
      slot.burstMaterial.dispose()
      slot.burst.geometry.dispose()
      ;(slot.shadow.material as THREE.MeshBasicMaterial).dispose()
      slot.shadow.geometry.dispose()
    }
    this.renderer.dispose()
  }
}
