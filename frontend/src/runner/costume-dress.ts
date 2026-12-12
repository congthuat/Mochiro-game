// Puts a costume on a hero without touching the hero's own clothes.
//
// Every hero is drawn differently (persona.ts), so a costume cannot repaint them. Instead each
// costume lays a thin "shell" over the torso, sleeves and legs: a copy of the hero's own skinned
// triangles, pushed out a hair along a smooth normal and coloured per triangle, so it bends with
// the same bones. Prints and 3D accessories (accessories.ts) go on top. The hero's face, hair and
// glasses are never covered. Taking the costume off removes everything it added.
import * as THREE from 'three'
import { addPrint, bindSpaceOf, findMesh } from './persona'
import { chestFitMatrix, headFitMatrix, measureHeroFit } from './hero-fit'
import { REF_HEAD } from './accessory-kit'
import { paintCostumePrint } from './costume-prints'
import { buildAccessories, coversCrown, coversHead, needsHair } from './accessories'
import type { AccessoryDef, CostumeSpec } from './costumes'
import { slotOfKind } from './accessory-pieces'
import { createRarityFx, type RarityFx } from './rarity-fx'
import { rarityOf } from './costumes'

/** Pieces of a hero's own outfit that would poke through a costume or sit under it. */
const COVERED_BY_COSTUME = ['persona:print-front', 'persona:print-back', 'persona:shirt-collar', 'persona:kit-collar', 'persona:backpack', 'persona:keys']
const HEADGEAR = ['persona:cap', 'persona:cap-crown', 'persona:cap-brim']
/** Hair that stands up from the head: hidden under a hat that closes over the crown. */
const CROWN_HAIR = ['persona:spikes', 'persona:quiff']

export interface DressedCostume {
  /** Animates what moves (epic and legendary light). */
  update?(dt: number): void
  dispose(): void
}

/** Where a vertex sits on the cloth: u along the body part, v across it. Colours come from a texture lookup. */
type Param = (x: number, y: number, z: number) => [number, number]
type Fill = (ctx: CanvasRenderingContext2D, w: number, h: number) => void

/** How far a shell stands off the cloth it covers, in rig units (about a centimetre). */
const EASE = 0.03

const TEX_W = 256
const TEX_H = 32

/**
 * The cloth map of one body part. Bands are painted in the texture, so their edges run straight
 * across the part whatever the mesh's own triangles do (the old per-triangle colours left a saw
 * tooth along a hem). Clear texels are cut away by the material's alpha test.
 */
function clothTexture(fill: Fill): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = TEX_W
  canvas.height = TEX_H
  const ctx = canvas.getContext('2d')
  if (ctx) fill(ctx, TEX_W, TEX_H)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.flipY = false
  texture.generateMipmaps = false
  texture.minFilter = THREE.LinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.wrapS = THREE.ClampToEdgeWrapping
  texture.wrapT = THREE.ClampToEdgeWrapping
  return texture
}

/** Paints the columns u0..u1 (0 to 1 along the part) in `colour`, over every row, or only rows v0..v1. */
function band(ctx: CanvasRenderingContext2D, colour: string, u0: number, u1: number, v0 = 0, v1 = 1): void {
  ctx.fillStyle = colour
  const x0 = Math.floor(u0 * TEX_W)
  const x1 = Math.min(TEX_W, Math.ceil(u1 * TEX_W))
  const y0 = Math.floor(v0 * TEX_H)
  const y1 = Math.min(TEX_H, Math.ceil(v1 * TEX_H))
  ctx.fillRect(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0))
}

/** A point's key for welding: vertices that sit in the same place share a smooth normal. */
const keyOf = (x: number, y: number, z: number): string => `${Math.round(x * 400)},${Math.round(y * 400)},${Math.round(z * 400)}`

/**
 * A skinned copy of `source`, pushed out a hair along smooth normals and given cloth texture
 * coordinates from `param`. It bends with the same bones as the cloth underneath.
 */
function makeShell(source: THREE.SkinnedMesh, param: Param, texture: THREE.Texture, fx: RarityFx, ease = EASE): THREE.SkinnedMesh | null {
  const geometry = source.geometry.index ? source.geometry.toNonIndexed() : source.geometry
  const position = geometry.getAttribute('position')
  const normal = geometry.getAttribute('normal')
  const skinIndex = geometry.getAttribute('skinIndex')
  const skinWeight = geometry.getAttribute('skinWeight')
  if (!position || !normal || !skinIndex || !skinWeight) return null

  // The smooth direction at every place: the average of the normals that meet there.
  const smooth = new Map<string, THREE.Vector3>()
  for (let i = 0; i < position.count; i += 1) {
    const key = keyOf(position.getX(i), position.getY(i), position.getZ(i))
    const sum = smooth.get(key) ?? new THREE.Vector3()
    sum.add(new THREE.Vector3(normal.getX(i), normal.getY(i), normal.getZ(i)))
    smooth.set(key, sum)
  }
  for (const v of smooth.values()) v.normalize()

  const count = position.count
  const outPosition = new Float32Array(count * 3)
  const outNormal = new Float32Array(count * 3)
  const outUv = new Float32Array(count * 2)
  const outIndex = new Uint16Array(count * 4)
  const outWeight = new Float32Array(count * 4)
  for (let i = 0; i < count; i += 1) {
    const x = position.getX(i)
    const y = position.getY(i)
    const z = position.getZ(i)
    const dir = smooth.get(keyOf(x, y, z)) ?? new THREE.Vector3(normal.getX(i), normal.getY(i), normal.getZ(i))
    outPosition.set([x + dir.x * ease, y + dir.y * ease, z + dir.z * ease], i * 3)
    outNormal.set([dir.x, dir.y, dir.z], i * 3)
    const [u, v] = param(x, y, z)
    outUv.set([Math.min(0.999, Math.max(0.001, u)), Math.min(0.999, Math.max(0.001, v))], i * 2)
    for (let w = 0; w < 4; w += 1) {
      outIndex[i * 4 + w] = skinIndex.getComponent(i, w)
      outWeight[i * 4 + w] = skinWeight.getComponent(i, w)
    }
  }
  const shellGeometry = new THREE.BufferGeometry()
  shellGeometry.setAttribute('position', new THREE.BufferAttribute(outPosition, 3))
  shellGeometry.setAttribute('normal', new THREE.BufferAttribute(outNormal, 3))
  shellGeometry.setAttribute('uv', new THREE.BufferAttribute(outUv, 2))
  shellGeometry.setAttribute('skinIndex', new THREE.BufferAttribute(outIndex, 4))
  shellGeometry.setAttribute('skinWeight', new THREE.BufferAttribute(outWeight, 4))

  const material = new THREE.MeshStandardMaterial({ map: texture, alphaTest: 0.5, roughness: 0.85, metalness: 0.02 })
  // A real GPU has less depth precision than the cloth's gap: pull the shell toward the camera so it always wins.
  material.polygonOffset = true
  material.polygonOffsetFactor = -2
  material.polygonOffsetUnits = -2
  // The same self-lit lift the rig's own materials have, so the cloth reads in daylight.
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = fx.time
    // Epic and legendary cloth carries a band of light that slides up it.
    const shimmer = fx.shimmer > 0 ? `\n float band = smoothstep(0.86, 1.0, sin(vMapUv.y * 26.0 + uTime * 1.7 + vMapUv.x * 4.0) * 0.5 + 0.5);\n totalEmissiveRadiance += (diffuseColor.rgb + vec3(0.25)) * band * ${fx.shimmer.toFixed(2)};` : ''
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform float uTime;\nvoid main() {')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * ${fx.glow.toFixed(2)};${shimmer}`)
  }
  const shell = new THREE.SkinnedMesh(shellGeometry, material)
  shell.name = `costume:shell:${source.name}`
  shell.frustumCulled = false
  shell.castShadow = true
  shell.position.copy(source.position)
  shell.quaternion.copy(source.quaternion)
  shell.scale.copy(source.scale)
  source.parent?.add(shell)
  shell.bind(source.skeleton, source.bindMatrix)
  return shell
}

function boundsOf(mesh: THREE.SkinnedMesh): THREE.Box3 {
  mesh.geometry.computeBoundingBox()
  return mesh.geometry.boundingBox ?? new THREE.Box3()
}

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n))

/** Torso: trousers below the waist, a trim belt, the jacket above, a trim neck ring. */
function torsoCloth(spec: CostumeSpec, box: THREE.Box3): { param: Param; texture: THREE.Texture } {
  const height = Math.max(0.001, box.max.y - box.min.y)
  return {
    param: (_x, y) => [clamp01((y - box.min.y) / height), 0.5],
    texture: clothTexture((ctx) => {
      band(ctx, spec.bottom, 0, 0.3)
      band(ctx, spec.trim, 0.3, 0.36)
      band(ctx, spec.top, 0.36, 0.91)
      band(ctx, spec.trim, 0.91, 1)
    }),
  }
}

/** An arm in the T pose runs along x: the sleeve covers the part nearest the shoulder. */
function armCloth(spec: CostumeSpec, box: THREE.Box3): { param: Param; texture: THREE.Texture } {
  const near = Math.min(Math.abs(box.min.x), Math.abs(box.max.x))
  const far = Math.max(Math.abs(box.min.x), Math.abs(box.max.x))
  const cut = spec.sleeves === 'short' ? 0.3 : 0.6
  return {
    param: (x) => [clamp01((Math.abs(x) - near) / Math.max(0.001, far - near)), 0.5],
    texture: clothTexture((ctx) => {
      band(ctx, spec.top, 0, cut)
      band(ctx, spec.trim, cut, cut + 0.07)
    }),
  }
}

/** A leg: trousers (or shorts) above the shoes, a stripe down the outside if the costume has one. */
function legCloth(spec: CostumeSpec, box: THREE.Box3): { param: Param; texture: THREE.Texture } {
  const height = Math.max(0.001, box.max.y - box.min.y)
  const near = Math.min(Math.abs(box.min.x), Math.abs(box.max.x))
  const far = Math.max(Math.abs(box.min.x), Math.abs(box.max.x))
  const hem = spec.legs === 'shorts' ? 0.62 : 0.32
  return {
    param: (x, y) => [clamp01((y - box.min.y) / height), clamp01((Math.abs(x) - near) / Math.max(0.001, far - near))],
    texture: clothTexture((ctx) => {
      band(ctx, spec.shoes, 0, 0.32)
      band(ctx, spec.bottom, hem, 1)
      if (spec.legStripe) band(ctx, spec.legStripe, hem, 1, 0.7, 1)
    }),
  }
}

/** Dresses `root` (a hero, already built by applyPersona) in `spec`. */
export function dressCostume(root: THREE.Object3D, spec: CostumeSpec | null, pieces: AccessoryDef[] = []): DressedCostume {
  if (typeof document === 'undefined') return { dispose: () => undefined }
  const added: THREE.Object3D[] = []
  const hidden = new Map<THREE.Object3D, boolean>()
  const recoloured: { material: THREE.MeshStandardMaterial; color: THREE.Color; emissive: THREE.Color }[] = []
  const textures: THREE.Texture[] = []
  const fx = createRarityFx(root, spec ? rarityOf(spec.id) : 'common', spec?.glow ?? spec?.trim ?? '#ffffff')
  if (spec?.glow) fx.glow = Math.max(fx.glow, 0.55)
  // A piece in a slot (head, back, face) replaces the costume's own piece of that kind.
  const taken = new Set(pieces.map((def) => slotOfKind(def.kind)).filter((slot) => slot !== null))
  const accessories = [...(spec?.accessories ?? []).filter((def) => {
      const slot = slotOfKind(def.kind)
      return !(slot && taken.has(slot))
    }), ...pieces]

  const torso = findMesh(root, '_body')
  const head = findMesh(root, '_head')

  // The hero's own cap, collar, pack and prints give way to the costume's.
  const hide = [...(spec ? COVERED_BY_COSTUME : taken.has('back') ? ['persona:backpack'] : []), ...(coversHead(accessories) ? HEADGEAR : []), ...(coversCrown(accessories) ? CROWN_HAIR : [])]
  root.traverse((object) => {
    if (hide.includes(object.name)) {
      hidden.set(object, object.visible)
      object.visible = false
    }
    if (spec && object.name === 'persona:shoulder-cap') {
      const material = (object as THREE.Mesh).material as THREE.MeshStandardMaterial
      recoloured.push({ material, color: material.color.clone(), emissive: material.emissive.clone() })
      material.color.set(spec.top)
      material.emissive.set(spec.top)
    }
  })

  let torsoShell: THREE.SkinnedMesh | null = null
  if (spec && torso) {
    const cloth = torsoCloth(spec, boundsOf(torso))
    textures.push(cloth.texture)
    torsoShell = makeShell(torso, cloth.param, cloth.texture, fx)
    if (torsoShell) added.push(torsoShell)
  }
  for (const suffix of spec ? ['_armleft', '_armright'] : []) {
    const arm = findMesh(root, suffix)
    const cloth = arm && spec ? armCloth(spec, boundsOf(arm)) : null
    if (cloth) textures.push(cloth.texture)
    const shell = arm && cloth ? makeShell(arm, cloth.param, cloth.texture, fx) : null
    if (shell) added.push(shell)
  }
  for (const suffix of spec ? ['_legleft', '_legright'] : []) {
    const leg = findMesh(root, suffix)
    const cloth = leg && spec ? legCloth(spec, boundsOf(leg)) : null
    if (cloth) textures.push(cloth.texture)
    const shell = leg && cloth ? makeShell(leg, cloth.param, cloth.texture, fx, 0.04) : null
    if (shell) added.push(shell)
  }

  // Prints lie on the shell, so they sit above the cloth they are printed on.
  if (torsoShell && spec) {
    const layout = [
      { def: spec.front, name: 'costume:print-front', side: 1 as const, y: 0.86, size: 0.46 },
      { def: spec.back, name: 'costume:print-back', side: -1 as const, y: 0.9, size: 0.54 },
    ]
    for (const { def, name, side, y, size } of layout) {
      if (!def) continue
      const texture = paintCostumePrint(def)
      if (!texture) continue
      textures.push(texture)
      addPrint(torsoShell, { name, texture, x: 0, y, width: size, height: size, side, unlit: def.kind === 'brand' })
      const print = torsoShell.parent?.getObjectByName(name)
      if (print) added.push(print)
    }
  }

  // Hats and pieces on the head follow the head bone; the rest follow the chest.
  // Pieces are modelled for the reference hero; each is stretched onto this hero's own head or chest.
  const fit = measureHeroFit(root)
  const headMatrix = headFitMatrix(fit)
  const chestMatrix = chestFitMatrix(fit)
  // Sam's own cap off, and a circlet or band that does not close over the crown: his bare head needs its hair.
  const bareCrown = !!root.getObjectByName('persona:cap') && needsHair(coversHead(accessories), accessories)
  const drawn: AccessoryDef[] = bareCrown ? [...accessories, { kind: 'hair', color: '#17110f' }] : accessories
  for (const piece of buildAccessories(drawn, REF_HEAD)) {
    const holder = piece.slot === 'head' ? (head ? bindSpaceOf(head, 'head') : null) : torso ? bindSpaceOf(torso, 'chest') : null
    if (!holder) continue
    const fitted = new THREE.Group()
    fitted.name = 'costume:fit'
    fitted.matrixAutoUpdate = false
    fitted.matrix.copy(piece.slot === 'head' ? headMatrix : chestMatrix)
    fitted.add(piece.object)
    holder.add(fitted)
    added.push(holder)
  }

  return {
    update: (dt) => fx.update(dt),
    dispose() {
      fx.dispose()
      for (const object of added) {
        object.removeFromParent()
        object.traverse((child) => {
          const mesh = child as THREE.Mesh
          if (!mesh.isMesh) return
          mesh.geometry.dispose()
          for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) material.dispose()
        })
      }
      for (const texture of textures) texture.dispose()
      for (const [object, visible] of hidden) object.visible = visible
      for (const { material, color, emissive } of recoloured) {
        material.color.copy(color)
        material.emissive.copy(emissive)
      }
    },
  }
}
