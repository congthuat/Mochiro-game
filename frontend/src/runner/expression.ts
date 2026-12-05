// A hero's face comes to life: blinking, and a few expressions that follow what happens in the run
// (hurt when hit, joy on a close call, wow on a pickup, grit on overdrive).
//
// Every persona paints its face into the same block of the head texture (faceMap.ts). This layer
// takes a copy of that block once the face is painted, and for each expression restores the copy
// and paints the eyes, brows and mouth over it. The skin colour is read off the face itself, so one
// painter serves every hero. It touches only the pixels of the face, and only when the expression
// changes (a blink is two small repaints every few seconds).
import type * as THREE from 'three'
import { FACE, faceU, faceV } from './faceMap'

export type Expression = 'neutral' | 'blink' | 'joy' | 'hurt' | 'wow' | 'grit'

/** The expressions a caller may ask for; `blink` happens by itself. */
export const REACTIONS: readonly Expression[] = ['joy', 'hurt', 'wow', 'grit']

const EYE_X = 0.204
const EYE_Y = 1.603
const MOUTH_Y = 1.375
const BROW_Y = 1.728

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value))

export class FaceRig {
  private readonly rect: { x: number; y: number; w: number; h: number }
  private readonly base: ImageData
  private readonly skin: [number, number, number]
  private readonly brow: string
  private current: Expression = 'neutral'
  private hold = 0
  private blinkIn = 1.5 + Math.random() * 2.5
  private blinkFor = 0

  constructor(
    private readonly ctx: CanvasRenderingContext2D,
    private readonly texture: THREE.Texture
  ) {
    const left = Math.floor(faceU(-0.37))
    const right = Math.ceil(faceU(0.37))
    const top = Math.floor(faceV(1.8))
    const bottom = Math.ceil(faceV(1.22))
    this.rect = { x: left, y: top, w: right - left, h: bottom - top }
    this.base = ctx.getImageData(this.rect.x, this.rect.y, this.rect.w, this.rect.h)
    this.skin = this.sample([[-0.31, 1.64], [0.31, 1.64], [-0.3, 1.5], [0.3, 1.5]])
    const brow = this.sample([[-0.2, BROW_Y], [0.2, BROW_Y]])
    // A painted brow is dark; a light result means the brow sits somewhere else on this face.
    this.brow = brow[0] + brow[1] + brow[2] < 330 ? `rgb(${brow[0]},${brow[1]},${brow[2]})` : '#33241d'
  }

  /** Mean colour of a few points of the painted face, as [r, g, b]. */
  private sample(points: Array<[number, number]>): [number, number, number] {
    let r = 0
    let g = 0
    let b = 0
    for (const [x, y] of points) {
      const data = this.ctx.getImageData(Math.round(faceU(x)), Math.round(faceV(y)), 1, 1).data
      r += data[0]
      g += data[1]
      b += data[2]
    }
    const n = points.length
    return [Math.round(r / n), Math.round(g / n), Math.round(b / n)]
  }

  /** Ask for an expression. `seconds` is how long it stays before the face relaxes (0 keeps it). */
  set(expression: Expression, seconds = 0): void {
    this.hold = seconds
    this.paint(expression)
  }

  /** Per-frame clock: relaxes a held expression and blinks now and then. */
  update(dt: number): void {
    if (this.hold > 0) {
      this.hold -= dt
      if (this.hold <= 0) this.paint('neutral')
      return
    }
    if (this.current !== 'neutral' && this.current !== 'blink') return
    if (this.blinkFor > 0) {
      this.blinkFor -= dt
      if (this.blinkFor <= 0) {
        this.paint('neutral')
        this.blinkIn = 2.2 + Math.random() * 3.6
      }
      return
    }
    this.blinkIn -= dt
    if (this.blinkIn <= 0) {
      this.blinkFor = 0.12
      this.paint('blink')
    }
  }

  private paint(expression: Expression): void {
    if (expression === this.current) return
    this.current = expression
    const { ctx } = this
    ctx.putImageData(this.base, this.rect.x, this.rect.y)
    ctx.save()
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    if (expression === 'blink') this.eyes('shut')
    else if (expression === 'joy') {
      this.eyes('happy')
      this.cheeks()
      this.mouth('grin')
    } else if (expression === 'hurt') {
      this.eyes('squeeze')
      this.brows(0.034, -0.012)
      this.mouth('grimace')
    } else if (expression === 'wow') {
      this.brows(0.03, 0.04)
      this.mouth('open')
    } else if (expression === 'grit') {
      this.brows(-0.03, 0.008)
      this.mouth('tight')
    }
    ctx.restore()
    this.texture.needsUpdate = true
  }

  /** The painted skin at height `y`, read off the cheeks of the saved face (so it carries the face's own shading). */
  private skinAt(y: number): string {
    let r = 0
    let g = 0
    let b = 0
    for (const x of [-0.31, 0.31]) {
      const col = Math.round(faceU(x)) - this.rect.x
      const row = clamp(Math.round(faceV(y)) - this.rect.y, 0, this.rect.h - 1)
      const at = (row * this.rect.w + clamp(col, 0, this.rect.w - 1)) * 4
      r += this.base.data[at]
      g += this.base.data[at + 1]
      b += this.base.data[at + 2]
    }
    return `rgb(${Math.round(r / 2)},${Math.round(g / 2)},${Math.round(b / 2)})`
  }

  /** A fill that matches the face's own top-to-bottom shading between two heights. */
  private skinBetween(top: number, bottom: number): CanvasGradient {
    const gradient = this.ctx.createLinearGradient(0, faceV(top), 0, faceV(bottom))
    gradient.addColorStop(0, this.skinAt(top))
    gradient.addColorStop(1, this.skinAt(bottom))
    return gradient
  }

  private lash(): string {
    return '#2a1812'
  }

  /** Cover the painted eyes with skin, then draw the lids. */
  private eyes(kind: 'shut' | 'happy' | 'squeeze'): void {
    const { ctx } = this
    const s = FACE.scale
    for (const side of [-1, 1]) {
      const cx = faceU(side * EYE_X)
      const cy = faceV(EYE_Y)
      ctx.fillStyle = this.skinBetween(EYE_Y + 0.05, EYE_Y - 0.05)
      ctx.beginPath()
      ctx.ellipse(cx, cy, 0.088 * s, 0.047 * s, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = this.lash()
      ctx.lineWidth = 0.0085 * s
      ctx.beginPath()
      if (kind === 'shut') {
        ctx.moveTo(cx - 0.07 * s, cy - 0.004 * s)
        ctx.quadraticCurveTo(cx, cy + 0.03 * s, cx + 0.07 * s, cy - 0.004 * s)
      } else if (kind === 'happy') {
        ctx.moveTo(cx - 0.07 * s, cy + 0.016 * s)
        ctx.quadraticCurveTo(cx, cy - 0.04 * s, cx + 0.07 * s, cy + 0.016 * s)
      } else {
        // A pinched ">" and "<": the point of each faces the nose.
        const inward = -side
        ctx.moveTo(cx - inward * 0.07 * s, cy - 0.032 * s)
        ctx.lineTo(cx + inward * 0.05 * s, cy)
        ctx.lineTo(cx - inward * 0.07 * s, cy + 0.032 * s)
      }
      ctx.stroke()
    }
  }

  /** A blush that rises with a smile. */
  private cheeks(): void {
    const { ctx } = this
    const s = FACE.scale
    for (const side of [-1, 1]) {
      const g = ctx.createRadialGradient(faceU(side * 0.27), faceV(1.48), 0, faceU(side * 0.27), faceV(1.48), 0.12 * s)
      g.addColorStop(0, 'rgba(235,110,110,0.34)')
      g.addColorStop(1, 'rgba(235,110,110,0)')
      ctx.fillStyle = g
      ctx.fillRect(faceU(side * 0.27) - 0.12 * s, faceV(1.48) - 0.12 * s, 0.24 * s, 0.24 * s)
    }
  }

  /** Cover the old brows with skin and draw new ones. The offsets lift the inner and the outer end. */
  private brows(inner: number, outer: number): void {
    const { ctx } = this
    const s = FACE.scale
    // Laid on in a few thinner layers, so the patch fades into the forehead instead of leaving an edge.
    ctx.fillStyle = this.skinBetween(1.79, 1.69)
    ctx.globalAlpha = 0.4
    for (let layer = 0; layer < 6; layer += 1) {
      const inset = layer * 0.0075 * s
      ctx.fillRect(faceU(-0.34) + inset, faceV(1.79) + inset, 0.68 * s - inset * 2, 0.1 * s - inset * 2)
    }
    ctx.globalAlpha = 1
    ctx.strokeStyle = this.brow
    ctx.lineWidth = 0.02 * s
    for (const side of [-1, 1]) {
      ctx.beginPath()
      ctx.moveTo(faceU(side * 0.08), faceV(BROW_Y + inner))
      ctx.quadraticCurveTo(faceU(side * 0.19), faceV(BROW_Y + Math.max(inner, outer) + 0.014), faceU(side * 0.3), faceV(BROW_Y + outer))
      ctx.stroke()
    }
  }

  /** Cover the painted mouth with skin and draw another. */
  private mouth(kind: 'grin' | 'grimace' | 'open' | 'tight'): void {
    const { ctx } = this
    const s = FACE.scale
    const cx = faceU(0)
    const cy = faceV(MOUTH_Y)
    ctx.fillStyle = this.skinBetween(MOUTH_Y + 0.05, MOUTH_Y - 0.05)
    ctx.beginPath()
    ctx.ellipse(cx, cy, 0.135 * s, 0.052 * s, 0, 0, Math.PI * 2)
    ctx.fill()
    const lip = '#b3665e'
    if (kind === 'tight') {
      ctx.strokeStyle = '#8c4a46'
      ctx.lineWidth = 0.011 * s
      ctx.beginPath()
      ctx.moveTo(cx - 0.1 * s, cy + 0.004 * s)
      ctx.quadraticCurveTo(cx, cy - 0.004 * s, cx + 0.1 * s, cy + 0.004 * s)
      ctx.stroke()
      return
    }
    if (kind === 'open') {
      ctx.fillStyle = '#4a1818'
      ctx.beginPath()
      ctx.ellipse(cx, cy + 0.006 * s, 0.05 * s, 0.062 * s, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = lip
      ctx.lineWidth = 0.011 * s
      ctx.stroke()
      return
    }
    const wide = kind === 'grin' ? 0.13 : 0.1
    const drop = kind === 'grin' ? 0.115 : 0.06
    ctx.beginPath()
    ctx.moveTo(cx - wide * s, cy - 0.01 * s)
    ctx.quadraticCurveTo(cx, cy - (kind === 'grin' ? 0.02 : 0.004) * s, cx + wide * s, cy - 0.01 * s)
    ctx.quadraticCurveTo(cx, cy + drop * s, cx - wide * s, cy - 0.01 * s)
    ctx.closePath()
    ctx.fillStyle = '#4a1818'
    ctx.fill()
    ctx.save()
    ctx.clip()
    ctx.fillStyle = '#fbf6f0'
    ctx.fillRect(cx - wide * s, cy - 0.03 * s, wide * 2 * s, (kind === 'grin' ? 0.05 : 0.036) * s)
    ctx.restore()
    ctx.strokeStyle = lip
    ctx.lineWidth = 0.01 * s
    ctx.stroke()
  }
}

/** Gives a dressed head a face rig, when its texture is one the persona code painted. */
export function attachFaceRig(head: THREE.SkinnedMesh): void {
  const material = Array.isArray(head.material) ? head.material[0] : head.material
  const map = (material as THREE.MeshStandardMaterial | undefined)?.map
  const image = map?.image as HTMLCanvasElement | undefined
  if (!map || !image || typeof image.getContext !== 'function' || image.width < 1024) return
  const ctx = image.getContext('2d')
  if (!ctx) return
  try {
    head.userData.faceRig = new FaceRig(ctx, map)
  } catch {
    // A canvas that cannot be read back (a tainted one) just keeps its painted face.
  }
}

export const readFaceRig = (head: THREE.Object3D | null | undefined): FaceRig | null => (head?.userData.faceRig as FaceRig | undefined) ?? null
