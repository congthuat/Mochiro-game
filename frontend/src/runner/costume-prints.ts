// The flat pictures printed on a costume's chest or back. Each is drawn once on a small
// transparent canvas; costume-dress.ts lays it on the torso. Only colour and shape: no brand mark
// is redrawn here (the official Arc, USDC and Circle marks are added from the brand files).
import * as THREE from 'three'
import { canvas, textureOf } from './persona'
import type { BrandMark, PrintDef } from './costumes'

const SIZE = 256

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function star(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string): void {
  ctx.fillStyle = color
  ctx.beginPath()
  for (let i = 0; i < 10; i += 1) {
    const radius = i % 2 === 0 ? r : r * 0.45
    const angle = -Math.PI / 2 + (i * Math.PI) / 5
    ctx.lineTo(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius)
  }
  ctx.closePath()
  ctx.fill()
}

function draw(ctx: CanvasRenderingContext2D, def: PrintDef): void {
  const mid = SIZE / 2
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  switch (def.kind) {
    case 'text': {
      if (!def.text) return
      if (def.bg) {
        ctx.fillStyle = def.bg
        roundRect(ctx, 20, 70, SIZE - 40, 116, 24)
        ctx.fill()
      }
      // The text is sized to fit the width, whatever its length.
      let px = Math.round(SIZE * (def.size ?? 0.4) * 1.6)
      ctx.font = `700 ${px}px "Fredoka Variable", "Fredoka", system-ui, sans-serif`
      while (ctx.measureText(def.text).width > SIZE - 28 && px > 16) {
        px -= 4
        ctx.font = `700 ${px}px "Fredoka Variable", "Fredoka", system-ui, sans-serif`
      }
      ctx.fillStyle = def.color
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(def.text, mid, mid + 4)
      return
    }
    case 'ring': {
      ctx.strokeStyle = def.color
      ctx.lineWidth = 34
      ctx.beginPath()
      ctx.arc(mid, mid, 80, 0, Math.PI * 2)
      ctx.stroke()
      if (def.inner) {
        ctx.fillStyle = def.inner
        ctx.beginPath()
        ctx.arc(mid, mid, 63, 0, Math.PI * 2)
        ctx.fill()
      }
      return
    }
    case 'arrow': {
      ctx.fillStyle = def.bg
      ctx.beginPath()
      ctx.arc(mid, mid, 100, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = def.color
      ctx.lineWidth = 30
      const s = def.dir === 'up' ? -1 : 1
      ctx.beginPath()
      ctx.moveTo(mid, mid - 52 * s)
      ctx.lineTo(mid, mid + 48 * s)
      ctx.moveTo(mid - 44, mid + 4 * s)
      ctx.lineTo(mid, mid + 52 * s)
      ctx.lineTo(mid + 44, mid + 4 * s)
      ctx.stroke()
      return
    }
    case 'face': {
      // A sleepy rice-cake face: two dots and a small smile, cheeks in pink.
      ctx.fillStyle = 'rgba(255,140,170,0.55)'
      ctx.beginPath()
      ctx.ellipse(mid - 70, mid + 18, 22, 14, 0, 0, Math.PI * 2)
      ctx.ellipse(mid + 70, mid + 18, 22, 14, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = def.color
      ctx.beginPath()
      ctx.arc(mid - 46, mid - 6, 13, 0, Math.PI * 2)
      ctx.arc(mid + 46, mid - 6, 13, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = def.color
      ctx.lineWidth = 9
      ctx.beginPath()
      ctx.arc(mid, mid + 6, 24, 0.15 * Math.PI, 0.85 * Math.PI)
      ctx.stroke()
      return
    }
    case 'moons': {
      for (const [x, y, r] of [[70, 80, 34], [176, 130, 26], [100, 186, 20]] as const) {
        ctx.fillStyle = def.color
        ctx.beginPath()
        ctx.arc(x, y, r, 0, Math.PI * 2)
        ctx.fill()
        ctx.globalCompositeOperation = 'destination-out'
        ctx.beginPath()
        ctx.arc(x + r * 0.45, y - r * 0.2, r * 0.85, 0, Math.PI * 2)
        ctx.fill()
        ctx.globalCompositeOperation = 'source-over'
      }
      star(ctx, 190, 64, 16, def.color)
      star(ctx, 54, 148, 11, def.color)
      return
    }
    case 'hex': {
      ctx.strokeStyle = def.color
      ctx.lineWidth = 14
      for (const [cx, cy, r] of [[mid, mid, 62], [mid - 62, mid + 36, 34], [mid + 62, mid - 36, 34]] as const) {
        ctx.beginPath()
        for (let i = 0; i < 6; i += 1) {
          const a = (Math.PI / 3) * i + Math.PI / 6
          ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r)
        }
        ctx.closePath()
        ctx.stroke()
      }
      return
    }
    case 'apron': {
      ctx.fillStyle = def.color
      roundRect(ctx, 52, 36, SIZE - 104, SIZE - 52, 34)
      ctx.fill()
      ctx.fillRect(86, 8, 12, 40)
      ctx.fillRect(SIZE - 98, 8, 12, 40)
      if (def.dot) {
        ctx.fillStyle = def.dot
        ctx.beginPath()
        ctx.arc(mid, 120, 17, 0, Math.PI * 2)
        ctx.fill()
      }
      return
    }
    case 'patches': {
      const spots: [number, number][] = [[64, 70], [178, 100], [96, 178]]
      def.colors.slice(0, 3).forEach((color, i) => {
        const [x, y] = spots[i]
        ctx.fillStyle = color
        roundRect(ctx, x - 34, y - 28, 68, 56, 14)
        ctx.fill()
        ctx.strokeStyle = 'rgba(255,255,255,0.7)'
        ctx.lineWidth = 4
        ctx.setLineDash([8, 6])
        roundRect(ctx, x - 29, y - 23, 58, 46, 11)
        ctx.stroke()
        ctx.setLineDash([])
      })
      return
    }
    case 'coin': {
      ctx.fillStyle = def.color
      ctx.beginPath()
      ctx.arc(mid, mid, 92, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = def.bg ?? 'rgba(0,0,0,0.25)'
      ctx.beginPath()
      ctx.arc(mid, mid, 72, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = def.color
      ctx.font = '700 110px "Fredoka Variable", "Fredoka", system-ui, sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(def.text, mid, mid + 6)
      return
    }
    case 'rings': {
      ctx.strokeStyle = def.color
      ctx.lineWidth = 22
      for (const dx of [-40, 40]) {
        ctx.beginPath()
        ctx.arc(mid + dx, mid, 62, 0, Math.PI * 2)
        ctx.stroke()
      }
      return
    }
    case 'bowl': {
      ctx.fillStyle = def.color
      ctx.beginPath()
      ctx.arc(mid, mid - 10, 84, 0, Math.PI)
      ctx.fill()
      ctx.fillStyle = def.bg
      ctx.beginPath()
      ctx.ellipse(mid, mid - 10, 84, 20, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = def.color
      ctx.lineWidth = 8
      for (const dx of [-30, 0, 30]) {
        ctx.beginPath()
        ctx.moveTo(mid + dx, mid - 36)
        ctx.quadraticCurveTo(mid + dx + 14, mid - 62, mid + dx, mid - 88)
        ctx.stroke()
      }
      return
    }
    case 'code': {
      // Falling columns of code: short bright strokes in a column, fading down.
      ctx.fillStyle = def.color
      for (let col = 0; col < 7; col += 1) {
        const x = 24 + col * 34
        const top = 10 + ((col * 53) % 80)
        for (let row = 0; row < 7; row += 1) {
          ctx.globalAlpha = Math.max(0.15, 1 - row * 0.14)
          ctx.fillRect(x, top + row * 26, 14, 16 + ((col + row) % 3) * 4)
        }
      }
      ctx.globalAlpha = 1
      return
    }
    case 'frames': {
      def.colors.slice(0, 4).forEach((color, i) => {
        const x = 28 + (i % 2) * 108
        const y = 28 + Math.floor(i / 2) * 108
        ctx.fillStyle = '#5a3b1f'
        roundRect(ctx, x, y, 92, 92, 10)
        ctx.fill()
        ctx.fillStyle = color
        ctx.fillRect(x + 10, y + 10, 72, 72)
        ctx.fillStyle = 'rgba(255,255,255,0.55)'
        ctx.fillRect(x + 22, y + 22, 24, 24)
      })
      return
    }
    case 'scales': {
      ctx.strokeStyle = def.color
      ctx.lineWidth = 8
      for (let row = 0; row < 5; row += 1) {
        for (let col = 0; col < 5; col += 1) {
          const x = 30 + col * 48 + (row % 2) * 24
          const y = 40 + row * 38
          ctx.beginPath()
          ctx.arc(x, y, 24, 0, Math.PI)
          ctx.stroke()
        }
      }
      return
    }
    case 'stripes': {
      // Long curved stripes down the front, like the line of a tunic.
      ctx.strokeStyle = def.color
      ctx.lineWidth = 16
      for (const dx of [-56, 56]) {
        ctx.beginPath()
        ctx.moveTo(mid + dx, 8)
        ctx.quadraticCurveTo(mid + dx * 1.7, mid, mid + dx * 0.8, SIZE - 8)
        ctx.stroke()
      }
      return
    }
    case 'parachute': {
      ctx.fillStyle = def.color
      ctx.beginPath()
      ctx.arc(mid, mid - 20, 80, Math.PI, 0)
      ctx.closePath()
      ctx.fill()
      ctx.fillStyle = def.color2
      ctx.beginPath()
      ctx.arc(mid, mid - 20, 80, Math.PI * 1.34, Math.PI * 1.66)
      ctx.lineTo(mid, mid - 20)
      ctx.closePath()
      ctx.fill()
      ctx.strokeStyle = def.color
      ctx.lineWidth = 5
      for (const dx of [-70, 0, 70]) {
        ctx.beginPath()
        ctx.moveTo(mid + dx, mid - 20)
        ctx.lineTo(mid, mid + 70)
        ctx.stroke()
      }
      ctx.fillStyle = def.color
      ctx.fillRect(mid - 16, mid + 66, 32, 26)
      return
    }
    case 'bolt': {
      ctx.fillStyle = def.color
      ctx.beginPath()
      ctx.moveTo(150, 20)
      ctx.lineTo(70, 140)
      ctx.lineTo(118, 140)
      ctx.lineTo(96, 236)
      ctx.lineTo(188, 108)
      ctx.lineTo(138, 108)
      ctx.closePath()
      ctx.fill()
      return
    }
    case 'stars': {
      for (const [x, y, r] of [[70, 70, 26], [170, 56, 16], [200, 150, 24], [96, 170, 18], [150, 214, 12], [40, 140, 11]] as const) star(ctx, x, y, r, def.color)
      return
    }
    case 'flames': {
      ctx.fillStyle = def.color
      for (const [x, h] of [[70, 120], [128, 170], [186, 110]] as const) {
        ctx.beginPath()
        ctx.moveTo(x - 34, 236)
        ctx.quadraticCurveTo(x - 40, 236 - h * 0.5, x, 236 - h)
        ctx.quadraticCurveTo(x + 40, 236 - h * 0.5, x + 34, 236)
        ctx.closePath()
        ctx.fill()
      }
      return
    }
    case 'ticker': {
      ctx.fillStyle = def.color
      ctx.font = '700 70px "Fredoka Variable", "Fredoka", system-ui, sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText('1.00', mid, mid - 30)
      ctx.lineWidth = 12
      ctx.strokeStyle = def.color
      ctx.beginPath()
      ctx.moveTo(40, mid + 56)
      ctx.lineTo(SIZE - 40, mid + 56)
      ctx.stroke()
    }
  }
}

const BRAND_DIR = `${import.meta.env.BASE_URL ?? '/'}brand/kit/`
const brandImages = new Map<BrandMark, Promise<HTMLImageElement | null>>()

function loadBrand(mark: BrandMark): Promise<HTMLImageElement | null> {
  let image = brandImages.get(mark)
  if (!image) {
    image = new Promise((resolve) => {
      const element = new Image()
      element.onload = () => resolve(element)
      element.onerror = () => resolve(null)
      element.src = `${BRAND_DIR}${mark}.png`
    })
    brandImages.set(mark, image)
  }
  return image
}

/**
 * An official mark, exactly as the Brand Kit file: scaled in proportion, centred on the garment's flat
 * colour, never recoloured, stretched or drawn over. About a quarter of the square is left clear all round.
 */
async function drawBrand(texture: THREE.CanvasTexture, ctx: CanvasRenderingContext2D, mark: BrandMark): Promise<void> {
  const image = await loadBrand(mark)
  if (!image) return
  const room = SIZE * 0.74
  const scale = Math.min(room / image.naturalWidth, room / image.naturalHeight)
  const w = image.naturalWidth * scale
  const h = image.naturalHeight * scale
  ctx.drawImage(image, (SIZE - w) / 2, (SIZE - h) / 2, w, h)
  texture.needsUpdate = true
}

/** A transparent square texture of the print, or null where there is no canvas (tests). */
export function paintCostumePrint(def: PrintDef): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const { canvas: element, ctx } = canvas(SIZE, SIZE)
  draw(ctx, def)
  const texture = textureOf(element)
  // A brand mark arrives with its file: the texture refreshes once it has loaded.
  if (def.kind === 'brand') void drawBrand(texture, ctx, def.mark)
  return texture
}
