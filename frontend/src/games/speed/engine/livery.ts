// Stripes and a door number on a car's paint. They are decals: a copy of the paint's own triangles inside a box, so they lie on the
// body (hood, roof, boot, doors) and follow its curves, drawn a hair in front of the paint.
import * as THREE from 'three'
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js'
import type { Livery, VehicleKind } from './cars'

export interface LiveryBox {
  /** Of the car as it stands in the scene (metres). */
  width: number
  length: number
  height: number
  kind?: VehicleKind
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

/** Puts the livery on `paintMeshes`. The decals are added to `root`, whose own transform must be the identity. */
export function addLivery(root: THREE.Object3D, paintMeshes: THREE.Mesh[], livery: Livery, box: LiveryBox, env: THREE.Texture | null | undefined, envScale = 1): void {
  if (!paintMeshes.length || (livery.stripes === 'none' && !livery.number)) return
  root.updateMatrixWorld(true)
  const make = (mat: THREE.MeshPhysicalMaterial): THREE.MeshPhysicalMaterial => {
    mat.polygonOffset = true
    mat.polygonOffsetFactor = -6
    mat.polygonOffsetUnits = -6
    if (env) {
      mat.envMap = env
      mat.envMapIntensity = 1.1 * envScale
    }
    return mat
  }
  const decal = (mesh: THREE.Mesh, at: THREE.Vector3, turn: THREE.Euler, size: THREE.Vector3, material: THREE.Material): void => {
    const geometry = new DecalGeometry(mesh, at, turn, size)
    if (!geometry.getAttribute('position')?.count) {
      geometry.dispose()
      return
    }
    const piece = new THREE.Mesh(geometry, material)
    piece.name = 'livery'
    piece.renderOrder = 2
    root.add(piece)
  }

  if (livery.stripes !== 'none') {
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
          decal(mesh, new THREE.Vector3(x * (box.width / 2.1), box.height * 0.75, 0), down, new THREE.Vector3(width, box.length * 1.04, box.height * 0.95), paint)
        }
      }
    }
  }

  if (livery.number > 0) {
    const roundel = make(new THREE.MeshPhysicalMaterial({ map: numberTexture(livery.number, livery.colour), transparent: true, alphaTest: 0.35, roughness: 0.4, metalness: 0.05, clearcoat: 0.6 }))
    // Looking sideways at each door; the box is a little deeper than the door is thick.
    const right = new THREE.Euler(0, Math.PI / 2, 0)
    const left = new THREE.Euler(0, -Math.PI / 2, 0)
    const roundelSize = box.kind === 'moto' ? 0.34 : box.kind === 'heavy' ? 0.95 : 0.62
    const size = new THREE.Vector3(roundelSize, roundelSize, 0.9)
    const y = box.height * (box.kind === 'heavy' ? 0.58 : 0.42)
    const z = box.kind === 'heavy' ? -box.length * 0.18 : box.length * 0.06
    for (const mesh of paintMeshes) {
      decal(mesh, new THREE.Vector3(box.width / 2, y, z), right, size, roundel)
      decal(mesh, new THREE.Vector3(-box.width / 2, y, z), left, size, roundel)
    }
  }
}
