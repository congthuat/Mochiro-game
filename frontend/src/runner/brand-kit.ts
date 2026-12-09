// The official Arc, USDC and Circle marks from Circle's public Brand Kit (public/brand/kit), loaded
// once and shared by everything that prints them: costumes (costume-prints.ts) and the Arc Builders
// team wear on the heroes (builder-wear.ts). The files are drawn as supplied: never recoloured,
// stretched or drawn over (docs/BRAND.md).
import type { BrandMark } from './costumes'

const DIR = `${import.meta.env.BASE_URL ?? '/'}brand/kit/`
const loading = new Map<BrandMark, Promise<HTMLImageElement | null>>()
const ready = new Map<BrandMark, HTMLImageElement>()

/** Loads a mark (once). Resolves null when there is no browser or the file is missing. */
export function loadKit(mark: BrandMark): Promise<HTMLImageElement | null> {
  let promise = loading.get(mark)
  if (!promise) {
    promise =
      typeof Image === 'undefined'
        ? Promise.resolve(null)
        : new Promise((resolve) => {
            const element = new Image()
            element.onload = () => {
              ready.set(mark, element)
              resolve(element)
            }
            element.onerror = () => resolve(null)
            element.src = `${DIR}${mark}.png`
          })
    loading.set(mark, promise)
  }
  return promise
}

/** The mark if it has already loaded (else null, and it starts loading). */
export function kitNow(mark: BrandMark): HTMLImageElement | null {
  const image = ready.get(mark)
  if (image) return image
  void loadKit(mark)
  return null
}

/** Starts loading the marks the heroes wear, so they are there by the time a hero is dressed. */
export function preloadKit(): void {
  for (const mark of ['arc-icon-white', 'arc-icon-navy', 'arc-logo-white', 'arc-logo-navy', 'circle-icon', 'circle-icon-white', 'usdc-token'] as BrandMark[]) void loadKit(mark)
}

/**
 * Draws `image` inside the box (x, y, w, h), centred and in proportion. Nothing else is ever drawn
 * in that box: that is the mark's clear space.
 */
export function drawKit(ctx: CanvasRenderingContext2D, image: HTMLImageElement, x: number, y: number, w: number, h: number): void {
  const scale = Math.min(w / image.naturalWidth, h / image.naturalHeight)
  const dw = image.naturalWidth * scale
  const dh = image.naturalHeight * scale
  ctx.drawImage(image, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh)
}
