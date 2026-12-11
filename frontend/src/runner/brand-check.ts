// Dev check for the Brand Kit rule "the official colours reach the screen unchanged": draws a mark on an
// unlit plane under the same output settings as the fitting room (filmic tone mapping, sRGB) and compares
// the pixel on screen with the pixel in the file. A lit material is measured too, to show what it would do.
import * as THREE from 'three'
import { loadKit } from './brand-kit'
import type { BrandMark } from './costumes'

export interface BrandReading {
  mark: BrandMark
  /** Largest per-channel difference (0 to 255) between the file and the screen, for an unlit print. */
  unlit: number
  /** The same for a lit print, for comparison. */
  lit: number
}

async function render(image: HTMLImageElement, lit: boolean): Promise<Uint8ClampedArray> {
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 64
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, preserveDrawingBuffer: true })
  renderer.setSize(64, 64, false)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05
  const texture = new THREE.CanvasTexture(image as unknown as HTMLCanvasElement)
  texture.colorSpace = THREE.SRGBColorSpace
  const material = lit
    ? new THREE.MeshStandardMaterial({ map: texture, transparent: true, emissive: new THREE.Color('#ffffff'), emissiveMap: texture, emissiveIntensity: 0.26 })
    : new THREE.MeshBasicMaterial({ map: texture, transparent: true, toneMapped: false })
  const scene = new THREE.Scene()
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material))
  if (lit) scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 1.1), new THREE.DirectionalLight(0xffffff, 1.6))
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10)
  camera.position.z = 3
  renderer.render(scene, camera)
  const gl = renderer.getContext()
  const pixels = new Uint8Array(64 * 64 * 4)
  gl.readPixels(0, 0, 64, 64, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
  renderer.dispose()
  texture.dispose()
  material.dispose()
  return new Uint8ClampedArray(pixels)
}

/** The mean colour of the opaque pixels of the file, and of what was drawn, compared channel by channel. */
export async function readBrand(mark: BrandMark): Promise<BrandReading | null> {
  const image = await loadKit(mark)
  if (!image) return null
  const source = document.createElement('canvas')
  source.width = 64
  source.height = 64
  const ctx = source.getContext('2d')
  if (!ctx) return null
  ctx.drawImage(image, 0, 0, 64, 64)
  const file = ctx.getImageData(0, 0, 64, 64).data
  const meanOf = (data: Uint8ClampedArray): [number, number, number] => {
    let r = 0
    let g = 0
    let b = 0
    let n = 0
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 250) continue
      r += data[i]
      g += data[i + 1]
      b += data[i + 2]
      n += 1
    }
    return n ? [r / n, g / n, b / n] : [0, 0, 0]
  }
  const target = meanOf(file)
  const gap = (data: Uint8ClampedArray): number => {
    const got = meanOf(data)
    return Math.round(Math.max(Math.abs(got[0] - target[0]), Math.abs(got[1] - target[1]), Math.abs(got[2] - target[2])))
  }
  return { mark, unlit: gap(await render(image, false)), lit: gap(await render(image, true)) }
}

if (import.meta.env.DEV && typeof window !== 'undefined') {
  ;(window as unknown as { __brandcheck: unknown }).__brandcheck = { readBrand }
}
