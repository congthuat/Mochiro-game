// Arc Builders team wear: the back of every hero's top says MOCHIRO and "Built on" with the official Arc
// logo, and the front carries a small official Arc icon over the heart (Circle's icon on Jeremy's lapel).
// The marks are Circle's Brand Kit files, drawn as supplied (brand-kit.ts, docs/BRAND.md): white on dark
// cloth, navy on light cloth, with clear space round them. Lecter keeps his own kit (the owner's call).
// Plan: docs/plans/arc-outfits.md.
import * as THREE from 'three'
import { addPrint, canvas, findMesh, textureOf, type PersonaId } from './persona'
import { drawKit, kitNow, loadKit } from './brand-kit'
import type { BrandMark } from './costumes'

const NAVY = '#0d2a4c'

/** How each hero's top is printed: whether it is light cloth, where the print sits and how big. */
interface Wear {
  /** Light cloth takes the navy marks, dark cloth the white ones. Judged on the garment, not on what the camera sees (Ezgi's back is her hair). */
  light: boolean
  back: { y: number; size: number } | null
  chest: { x: number; y: number; size: number } | null
  /** A Circle icon on the lapel instead of an Arc icon on the chest. */
  lapel?: boolean
}

const WEAR: Partial<Record<PersonaId, Wear>> = {
  sam: { light: false, back: { y: 0.88, size: 0.62 }, chest: null }, // his front already carries the big print
  teddyz: { light: true, back: { y: 0.88, size: 0.62 }, chest: { x: 0.17, y: 1.02, size: 0.17 } },
  mike: { light: true, back: { y: 0.88, size: 0.62 }, chest: { x: 0.17, y: 1.0, size: 0.17 } },
  tim: { light: true, back: { y: 0.88, size: 0.62 }, chest: null }, // the pocket mark is drawn with his shirt
  ezgi: { light: true, back: { y: 0.7, size: 0.5 }, chest: { x: 0.21, y: 0.95, size: 0.18 } }, // her curls cover the upper back
  jeremy: { light: true, back: { y: 0.88, size: 0.62 }, chest: { x: 0.2, y: 1.05, size: 0.15 }, lapel: true },
  bobbilee: { light: true, back: null, chest: { x: 0.19, y: 0.98, size: 0.18 } }, // the backpack covers her back
}

function printBack(light: boolean): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const size = 512
  const { canvas: element, ctx } = canvas(size, size)
  const ink = light ? NAVY : '#ffffff'
  // MOCHIRO, as wide as the print allows.
  let px = 150
  ctx.font = `700 ${px}px "Fredoka Variable", "Fredoka", system-ui, sans-serif`
  while (ctx.measureText('MOCHIRO').width > size * 0.92 && px > 40) {
    px -= 6
    ctx.font = `700 ${px}px "Fredoka Variable", "Fredoka", system-ui, sans-serif`
  }
  ctx.fillStyle = ink
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('MOCHIRO', size / 2, 150)
  ctx.font = '700 46px "Fredoka Variable", "Fredoka", system-ui, sans-serif'
  ctx.fillText('BUILT ON', size / 2, 292)
  const texture = textureOf(element)
  // The logo comes with its file; the texture refreshes once it has loaded. Its box is empty of anything else.
  const mark: BrandMark = light ? 'arc-logo-navy' : 'arc-logo-white'
  const paint = (image: HTMLImageElement) => {
    drawKit(ctx, image, size * 0.2, 330, size * 0.6, 130)
    texture.needsUpdate = true
  }
  const ready = kitNow(mark)
  if (ready) paint(ready)
  else void loadKit(mark).then((image) => image && paint(image))
  return texture
}

function printIcon(mark: BrandMark): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const size = 128
  const { canvas: element, ctx } = canvas(size, size)
  const texture = textureOf(element)
  const paint = (image: HTMLImageElement) => {
    drawKit(ctx, image, 8, 8, size - 16, size - 16)
    texture.needsUpdate = true
  }
  const ready = kitNow(mark)
  if (ready) paint(ready)
  else void loadKit(mark).then((image) => image && paint(image))
  return texture
}

/** Puts the team wear on a freshly dressed hero. */
export function applyBuilderWear(root: THREE.Object3D, id: PersonaId): void {
  const wear = WEAR[id]
  const torso = findMesh(root, '_body')
  if (!wear || !torso) return
  const { light } = wear
  if (wear.back) {
    const texture = printBack(light)
    if (texture) addPrint(torso, { name: 'persona:print-back', texture, x: 0, y: wear.back.y, width: wear.back.size, height: wear.back.size, side: -1, unlit: true })
  }
  if (wear.chest) {
    const mark: BrandMark = wear.lapel ? 'circle-icon' : light ? 'arc-icon-navy' : 'arc-icon-white'
    const texture = printIcon(mark)
    if (texture) addPrint(torso, { name: 'persona:print-front', texture, x: wear.chest.x, y: wear.chest.y, width: wear.chest.size, height: wear.chest.size, side: 1, unlit: true })
  }
}
