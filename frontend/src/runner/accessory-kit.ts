// Small helpers shared by the accessory builders (accessories.ts, accessories-drop2.ts).
import * as THREE from 'three'

/** A head fit: where the head is, for fitting hats. */
export interface HeadFit {
  top: number
  /** The head's centre height and half-width: what hats are sized from. */
  cy: number
  rx: number
}

/** The reference head every piece is modelled for (Sam's); hero-fit.ts maps it onto the others. */
export const REF_HEAD: HeadFit = { top: 2.224, cy: 1.72, rx: 0.507 }

/** A solid of revolution from [radius, height] pairs, bottom to top, round the y axis. */
export function lathe(profile: [number, number][], segments = 32): THREE.BufferGeometry {
  return new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    segments
  )
}

/** A smooth crown: `radius` at the rim, rising `height` to a rounded top. `belly` fattens the middle. */
export function crownProfile(radius: number, height: number, belly = 1): [number, number][] {
  const stops: [number, number][] = [
    [1.0, 0],
    [1.02 * belly, 0.16],
    [0.98 * belly, 0.42],
    [0.84, 0.68],
    [0.58, 0.86],
    [0.3, 0.96],
    [0, 1],
  ]
  return stops.map(([r, y]) => [r * radius, y * height])
}

export function material(color: string, glow = false, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.04, ...extra })
  m.emissive = new THREE.Color(color)
  m.emissiveIntensity = glow ? 0.9 : 0.24
  return m
}

export function mesh(geometry: THREE.BufferGeometry, color: string, glow = false, extra?: THREE.MeshStandardMaterialParameters): THREE.Mesh {
  const m = new THREE.Mesh(geometry, material(color, glow, extra))
  m.castShadow = true
  return m
}

/** Puts `object` at x, y, z and returns it. */
export function at<T extends THREE.Object3D>(object: T, x: number, y: number, z: number): T {
  object.position.set(x, y, z)
  return object
}

export const dome = (radius: number, squash = 0.8): THREE.BufferGeometry => {
  const g = new THREE.SphereGeometry(radius, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2)
  g.scale(1, squash, 1)
  return g
}

/** A half-disc brim standing out of the front of a cap. */
export const brim = (radius: number): THREE.BufferGeometry => new THREE.CylinderGeometry(radius, radius, 0.035, 20, 1, false, -Math.PI / 2, Math.PI)

