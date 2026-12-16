// The picture a Mochi Speed result turns into when it is shared: the game's cover under a veil, the result large,
// the track and the car beneath it. 1080×1350, the 4:5 shape every feed shows whole. Drawn with the page's own font so
// there is nothing to wait for.
export interface SpeedCardData {
  mode: string
  track: string
  place: number
  total: number
  /** The finishing time, in seconds, and the best lap. */
  time: number | null
  bestLap: number | null
  car: string
  player: string
  win: boolean
  labels: { title: string; mode: string; track: string; result: string; time: string; lap: string; car: string; cta: string }
}

const W = 1080
const H = 1350
const FONT = `'Fredoka Variable', 'Fredoka', system-ui, sans-serif`

const clock = (s: number): string => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })
}

function round(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

export async function drawSpeedCard(data: SpeedCardData): Promise<Blob | null> {
  if (typeof document === 'undefined') return null
  try {
    await Promise.race([document.fonts.load(`700 80px ${FONT}`), new Promise((resolve) => window.setTimeout(resolve, 1200))])
  } catch {
    /* system font */
  }
  const cover = await loadImage(`${import.meta.env.BASE_URL}hub/speed.webp`)
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  const sky = ctx.createLinearGradient(0, 0, 0, H)
  sky.addColorStop(0, '#1b2a5e')
  sky.addColorStop(1, '#4b2a8a')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, W, H)
  if (cover) {
    const side = Math.max(W, H)
    ctx.drawImage(cover, (W - side) / 2, (H - side) / 2 - 40, side, side)
  }
  const veil = ctx.createLinearGradient(0, 0, 0, H)
  veil.addColorStop(0, 'rgba(10, 14, 44, 0.85)')
  veil.addColorStop(0.35, 'rgba(10, 14, 44, 0.25)')
  veil.addColorStop(0.6, 'rgba(10, 14, 44, 0.3)')
  veil.addColorStop(1, 'rgba(10, 14, 44, 0.94)')
  ctx.fillStyle = veil
  ctx.fillRect(0, 0, W, H)

  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = '#ffffff'
  ctx.font = `700 76px ${FONT}`
  ctx.fillText('MOCHIRO', 64, 128)
  ctx.font = `600 36px ${FONT}`
  ctx.fillStyle = '#ffd23a'
  ctx.fillText(data.labels.title, 66, 178)

  // The two tags: mode and track.
  ctx.font = `600 32px ${FONT}`
  let x = 64
  for (const tag of [data.labels.mode, data.labels.track]) {
    const width = ctx.measureText(tag).width + 44
    round(ctx, x, 216, width, 58, 29)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.16)'
    ctx.fill()
    ctx.fillStyle = '#ffffff'
    ctx.fillText(tag, x + 22, 256)
    x += width + 14
  }

  // The result, large.
  const big = data.total > 1 ? `#${data.place}` : data.time !== null ? clock(data.time) : '—'
  ctx.fillStyle = data.win ? '#ffd23a' : '#ffffff'
  ctx.font = `700 ${data.total > 1 ? 330 : 190}px ${FONT}`
  ctx.fillText(big, 60, 820)
  ctx.font = `600 44px ${FONT}`
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)'
  ctx.fillText(data.total > 1 ? data.labels.result : data.labels.time, 66, 880)

  // Time, best lap, car.
  const rows: [string, string][] = []
  if (data.time !== null && data.total > 1) rows.push([data.labels.time, clock(data.time)])
  if (data.bestLap !== null) rows.push([data.labels.lap, clock(data.bestLap)])
  rows.push([data.labels.car, data.car])
  ctx.font = `600 46px ${FONT}`
  rows.forEach(([name, value], i) => {
    const y = 980 + i * 76
    ctx.fillStyle = 'rgba(255, 255, 255, 0.7)'
    ctx.fillText(name, 66, y)
    ctx.fillStyle = '#ffffff'
    ctx.font = `700 52px ${FONT}`
    ctx.textAlign = 'right'
    ctx.fillText(value, W - 64, y)
    ctx.textAlign = 'left'
    ctx.font = `600 46px ${FONT}`
  })

  // The call, as a yellow pill with the player's name on the line above.
  ctx.fillStyle = 'rgba(255, 255, 255, 0.8)'
  ctx.font = `600 38px ${FONT}`
  ctx.fillText(data.player, 66, 1222)
  round(ctx, 64, 1246, W - 128, 74, 37)
  ctx.fillStyle = '#ffd23a'
  ctx.fill()
  ctx.fillStyle = '#1b2a5e'
  ctx.font = `700 40px ${FONT}`
  ctx.textAlign = 'center'
  ctx.fillText(data.labels.cta, W / 2, 1297)
  ctx.textAlign = 'left'

  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.9)
    } catch {
      resolve(null)
    }
  })
}
