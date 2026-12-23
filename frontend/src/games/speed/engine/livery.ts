// Stripes and a door number on a car's paint. They are decals: a copy of the paint's own triangles inside a box, so they lie on the
// body (hood, roof, boot, doors) and follow its curves, drawn a hair in front of the paint.
import * as THREE from 'three'
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js'
import type { Livery, VehicleKind } from './cars'
import { ARC_LOGO, USDC_LOGO, type LogoArt } from './logos'

export interface LiveryBox {
  /** Of the car as it stands in the scene (metres). */
  width: number
  length: number
  height: number
  kind?: VehicleKind
  body?: string
}

function numberTexture(n: number, colour: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const ctx = canvas.getContext('2d')!
  ctx.beginPath()
  ctx.arc(128, 128, 118, 0, Math.PI * 2)
  ctx.fillStyle = colour
  ctx.fill()
  // The number is dark on a light roundel, light on a dark one.
  const c = new THREE.Color(colour)
  const lum = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b
  ctx.fillStyle = lum > 0.3 ? '#14161c' : '#ffffff'
  ctx.font = `800 ${n >= 10 ? 130 : 160}px 'Fredoka Variable', 'Fredoka', system-ui, sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(String(n), 128, 140)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

const logoTextures = new Map<string, THREE.CanvasTexture>()

/** The Arc / USDC mark on a white sponsor plate, so the official colours
 *  stay readable on any paint. Drawn once and shared by every car. */
function logoTexture(kind: 'arc' | 'usdc'): THREE.CanvasTexture {
  const cached = logoTextures.get(kind)
  if (cached) return cached
  const art: LogoArt = kind === 'arc' ? ARC_LOGO : USDC_LOGO
  const canvas = document.createElement('canvas')
  canvas.width = kind === 'arc' ? 1024 : 512
  canvas.height = kind === 'arc' ? 335 : 512
  const ctx = canvas.getContext('2d')!
  const r = canvas.height * 0.16
  ctx.beginPath()
  ctx.roundRect(2, 2, canvas.width - 4, canvas.height - 4, r)
  ctx.fillStyle = '#ffffff'
  ctx.fill()
  // Logo inside the plate with clear space around it, proportions unchanged.
  const artWidth = art.crop ?? art.width
  const pad = canvas.height * 0.09
  const scale = Math.min((canvas.width - pad * 2) / artWidth, (canvas.height - pad * 2) / art.height)
  ctx.translate((canvas.width - artWidth * scale) / 2, (canvas.height - art.height * scale) / 2)
  ctx.scale(scale, scale)
  ctx.beginPath()
  ctx.rect(0, 0, artWidth, art.height)
  ctx.clip()
  for (const path of art.paths) {
    if (path.fill === 'gradient') {
      // The Arc mark's own gradient, in its authored coordinates.
      const grad = ctx.createLinearGradient(0, -1.7054, 0, 50.431)
      grad.addColorStop(0, '#1C2998')
      grad.addColorStop(0.528846, '#3E2B63')
      grad.addColorStop(1, '#942753')
      ctx.fillStyle = grad
    } else {
      ctx.fillStyle = path.fill
    }
    ctx.fill(new Path2D(path.d))
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  logoTextures.set(kind, texture)
  return texture
}

/** Puts the livery on `paintMeshes`. The decals are added to `root`, whose own
 *  transform must be the identity — unless `parentFor` sends a mesh's decals
 *  under another node (the container's trailer pivot, so its stripe folds
 *  with the trailer instead of tearing away from it in a turn). */
export function addLivery(root: THREE.Object3D, paintMeshes: THREE.Mesh[], livery: Livery, box: LiveryBox, env: THREE.Texture | null | undefined, envScale = 1, parentFor?: (mesh: THREE.Mesh) => THREE.Object3D | null): void {
  if (!paintMeshes.length || (livery.stripes === 'none' && !livery.number)) return
  // DecalGeometry works in world space, but the decal boxes below are in
  // car space. Detach the car to the origin while cutting, then put it back:
  // re-liverying in the garage (car parked at its grid pose) used to cut
  // decals around the world origin instead of around the car.
  const parent = root.parent
  const saved = { position: root.position.clone(), quaternion: root.quaternion.clone(), scale: root.scale.clone() }
  parent?.remove(root)
  root.position.set(0, 0, 0)
  root.quaternion.identity()
  root.scale.set(1, 1, 1)
  try {
    addLiveryAtOrigin(root, paintMeshes, livery, box, env, envScale, parentFor)
  } finally {
    root.position.copy(saved.position)
    root.quaternion.copy(saved.quaternion)
    root.scale.copy(saved.scale)
    parent?.add(root)
    root.updateMatrixWorld(true)
  }
}

function addLiveryAtOrigin(root: THREE.Object3D, paintMeshes: THREE.Mesh[], livery: Livery, box: LiveryBox, env: THREE.Texture | null | undefined, envScale = 1, parentFor?: (mesh: THREE.Mesh) => THREE.Object3D | null): void {
  root.updateMatrixWorld(true)
  const make = (mat: THREE.MeshPhysicalMaterial): THREE.MeshPhysicalMaterial => {
    // Double-sided: where the shell folds at a seam, the decal clipper can
    // emit sliver triangles whose winding flips; single-sided they were
    // culled and left a black triangular notch in the stripe edge.
    mat.side = THREE.DoubleSide
    mat.polygonOffset = true
    mat.polygonOffsetFactor = -6
    mat.polygonOffsetUnits = -6
    if (env) {
      mat.envMap = env
      mat.envMapIntensity = 1.1 * envScale
    }
    return mat
  }
  const decal = (mesh: THREE.Mesh, at: THREE.Vector3, turn: THREE.Euler, size: THREE.Vector3, material: THREE.Material, minNormalY?: number): void => {
    let geometry: THREE.BufferGeometry = new DecalGeometry(mesh, at, turn, size)
    if (!geometry.getAttribute('position')?.count) {
      geometry.dispose()
      return
    }
    if (minNormalY !== undefined) {
      // Keep only upward-facing triangles. A top stripe projected straight
      // down a heavy vehicle's vertical front lands as stray patches across
      // the bus route sign and forehead; on the roof it is a stripe, on the
      // front face it is noise. Cars keep the wrap over the nose.
      const pos = geometry.getAttribute('position')
      const nor = geometry.getAttribute('normal')
      const uv = geometry.getAttribute('uv')
      const kept: number[] = []
      const keptNor: number[] = []
      const keptUv: number[] = []
      for (let i = 0; i + 2 < pos.count; i += 3) {
        const ny = (nor.getY(i) + nor.getY(i + 1) + nor.getY(i + 2)) / 3
        if (ny < minNormalY) continue
        for (let k = 0; k < 3; k += 1) {
          kept.push(pos.getX(i + k), pos.getY(i + k), pos.getZ(i + k))
          keptNor.push(nor.getX(i + k), nor.getY(i + k), nor.getZ(i + k))
          if (uv) keptUv.push(uv.getX(i + k), uv.getY(i + k))
        }
      }
      geometry.dispose()
      if (!kept.length) return
      geometry = new THREE.BufferGeometry()
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(kept, 3))
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute(keptNor, 3))
      if (uv) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(keptUv, 2))
    }
    // Lift the decal a few millimetres along its own normals. DecalGeometry
    // vertices lie exactly on the paint, so at a panel seam or a sharp fold
    // in the shell the neighbouring paint/gap triangle pokes through the
    // decal plane and reads as a black spike or a triangular dent in the
    // stripe (reported on many cars' hoods, same spot near the front seam).
    // Polygon offset alone cannot fix a fold; a physical lift can, and 3 mm
    // is invisible at any viewing distance.
    const pos = geometry.getAttribute('position')
    const nor = geometry.getAttribute('normal')
    if (nor) {
      for (let i = 0; i < pos.count; i += 1) {
        pos.setXYZ(i, pos.getX(i) + nor.getX(i) * 0.003, pos.getY(i) + nor.getY(i) * 0.003, pos.getZ(i) + nor.getZ(i) * 0.003)
      }
      pos.needsUpdate = true
    }
    const piece = new THREE.Mesh(geometry, material)
    piece.name = 'livery'
    piece.renderOrder = 2
    const parent = parentFor?.(mesh)
    if (parent) {
      // Decal vertices are in root space; bake them into the parent's space
      // so the piece rides that node's motion from here on.
      parent.updateMatrixWorld(true)
      geometry.applyMatrix4(new THREE.Matrix4().copy(parent.matrixWorld).invert())
      parent.add(piece)
    } else {
      root.add(piece)
    }
  }

  if (livery.stripes === 'arc' || livery.stripes === 'usdc') {
    // A sponsor plate on each flank, clear of the door number roundel.
    const plate = make(new THREE.MeshPhysicalMaterial({ map: logoTexture(livery.stripes), transparent: true, alphaTest: 0.35, roughness: 0.4, metalness: 0.05, clearcoat: 0.6 }))
    const right = new THREE.Euler(0, Math.PI / 2, 0)
    const left = new THREE.Euler(0, -Math.PI / 2, 0)
    const w = livery.stripes === 'arc'
      ? (box.kind === 'heavy' ? 2.1 : box.kind === 'moto' ? 0.66 : 1.45)
      : (box.kind === 'heavy' ? 0.85 : box.kind === 'moto' ? 0.36 : 0.62)
    const h = livery.stripes === 'arc' ? w / 3.05 : w
    const size = new THREE.Vector3(w, h, 0.9)
    // The plate takes the door (the number roundel moves to the front
    // fender below); on heavy vehicles it sits on the lower body band,
    // clear of the window line.
    // Heavy bodies differ: the bus plate rides the lower band under the
    // windows, the container's sits high on the trailer box.
    const y = box.height * (box.body === 'daichi' ? 0.62 : box.body === 'akari' ? 0.19 : box.kind === 'heavy' ? 0.35 : 0.42)
    const z = box.kind === 'moto' ? 0 : box.body === 'daichi' ? -box.length * 0.05 : box.kind === 'heavy' ? box.length * 0.02 : box.length * 0.06
    for (const mesh of paintMeshes) {
      decal(mesh, new THREE.Vector3(box.width / 2, y, z), right, size, plate)
      decal(mesh, new THREE.Vector3(-box.width / 2, y, z), left, size, plate)
    }
  } else if (livery.stripes !== 'none') {
    const paint = make(new THREE.MeshPhysicalMaterial({ color: livery.colour, roughness: 0.34, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.08 }))
    // Looking straight down: the box's width runs across the car, its length along it, its depth up and down.
    const down = new THREE.Euler(-Math.PI / 2, 0, 0)
    if (livery.stripes === 'side') {
      // A band along each door, low on the flank.
      const right = new THREE.Euler(0, Math.PI / 2, 0)
      const left = new THREE.Euler(0, -Math.PI / 2, 0)
      const size = new THREE.Vector3(box.length * 0.8, box.kind === 'heavy' ? 0.34 : 0.17, 0.9)
      for (const mesh of paintMeshes) {
        decal(mesh, new THREE.Vector3(box.width / 2, box.height * (box.kind === 'heavy' ? 0.52 : 0.34), 0), right, size, paint)
        decal(mesh, new THREE.Vector3(-box.width / 2, box.height * (box.kind === 'heavy' ? 0.52 : 0.34), 0), left, size, paint)
      }
    } else {
      const lanes = livery.stripes === 'twin' ? [-0.2, 0.2] : livery.stripes === 'offset' ? [0.34] : [0]
      const width = livery.stripes === 'twin' ? 0.2 : livery.stripes === 'offset' ? 0.3 : 0.42
      for (const mesh of paintMeshes) {
        for (const x of lanes) {
          decal(mesh, new THREE.Vector3(x * (box.width / 2.1), box.height * 0.75, 0), down, new THREE.Vector3(width, box.length * 1.04, box.height * 0.95), paint, box.kind === 'heavy' ? 0.45 : undefined)
        }
      }
    }
  }

  if (livery.number > 0) {
    const roundel = make(new THREE.MeshPhysicalMaterial({ map: numberTexture(livery.number, livery.colour), transparent: true, alphaTest: 0.35, roughness: 0.4, metalness: 0.05, clearcoat: 0.6 }))
    // Looking sideways at each door; the box is a little deeper than the door is thick.
    const right = new THREE.Euler(0, Math.PI / 2, 0)
    const left = new THREE.Euler(0, -Math.PI / 2, 0)
    const logo = livery.stripes === 'arc' || livery.stripes === 'usdc'
    const roundelSize = box.kind === 'moto' ? 0.34 : box.kind === 'heavy' ? 0.95 : logo ? 0.44 : 0.62
    const size = new THREE.Vector3(roundelSize, roundelSize, 0.9)
    const y = box.height * (box.kind === 'heavy' ? 0.58 : logo && box.kind !== 'moto' ? 0.46 : 0.42)
    // With a logo plate on the door, the number moves to the rear fender
    // (rear bodywork on a moto, where the plate sits amidships).
    const z = box.kind === 'heavy'
      ? -box.length * 0.18
      : logo
        ? (box.kind === 'moto' ? -box.length * 0.22 : -box.length * 0.33)
        : box.length * 0.06
    if (logo && box.kind !== 'heavy' && box.kind !== 'moto') {
      // The logo plate owns both doors and the fenders are all wheel arch
      // and intake, so the number goes on the bonnet instead.
      const down = new THREE.Euler(-Math.PI / 2, 0, 0)
      for (const mesh of paintMeshes) {
        decal(mesh, new THREE.Vector3(0, box.height * 0.8, box.length * 0.34), down, new THREE.Vector3(roundelSize * 1.25, roundelSize * 1.25, box.height * 0.7), roundel)
      }
    } else {
      for (const mesh of paintMeshes) {
        decal(mesh, new THREE.Vector3(box.width / 2, y, z), right, size, roundel)
        decal(mesh, new THREE.Vector3(-box.width / 2, y, z), left, size, roundel)
      }
    }
  }
}
