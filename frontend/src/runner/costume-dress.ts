// Puts a costume on a hero without touching the hero's own clothes.
//
// Every hero is drawn differently (persona.ts), so a costume cannot repaint them. Instead each
// costume lays a thin "shell" over the torso, sleeves and legs: a copy of the hero's own skinned
// triangles, pushed out a hair along a smooth normal and coloured per triangle, so it bends with
// the same bones. Prints and 3D accessories (accessories.ts) go on top. The hero's face, hair and
// glasses are never covered. Taking the costume off removes everything it added.
import * as THREE from 'three'
import { addPrint, bindSpaceOf, findMesh } from './persona'
import { paintCostumePrint } from './costume-prints'
import { buildAccessories, coversHead } from './accessories'
import type { AccessoryDef, CostumeSpec } from './costumes'
import { slotOfKind } from './accessory-pieces'

/** Pieces of a hero's own outfit that would poke through a costume or sit under it. */
const COVERED_BY_COSTUME = ['persona:print-front', 'persona:print-back', 'persona:shirt-collar', 'persona:kit-collar', 'persona:backpack', 'persona:keys']
const HEADGEAR = ['persona:cap', 'persona:cap-crown', 'persona:cap-brim']

export interface DressedCostume {
  dispose(): void
}

type Paint = (x: number, y: number, z: number) => string | null

/** How far a shell stands off the cloth it covers, in rig units (about a centimetre). */
const EASE = 0.02

/** A point's key for welding: vertices that sit in the same place share a smooth normal. */
const keyOf = (x: number, y: number, z: number): string => `${Math.round(x * 400)},${Math.round(y * 400)},${Math.round(z * 400)}`

/**
 * A skinned copy of the triangles of `source` that `paint` gives a colour to (null leaves a
 * triangle bare). The colour is chosen per triangle from its centre, so a band has a clean edge.
 */
function makeShell(source: THREE.SkinnedMesh, paint: Paint, glow: number): THREE.SkinnedMesh | null {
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

  const kept: number[] = []
  const colours: THREE.Color[] = []
  for (let i = 0; i + 2 < position.count; i += 3) {
    const cx = (position.getX(i) + position.getX(i + 1) + position.getX(i + 2)) / 3
    const cy = (position.getY(i) + position.getY(i + 1) + position.getY(i + 2)) / 3
    const cz = (position.getZ(i) + position.getZ(i + 1) + position.getZ(i + 2)) / 3
    const colour = paint(cx, cy, cz)
    if (!colour) continue
    kept.push(i)
    colours.push(new THREE.Color(colour))
  }
  if (!kept.length) return null

  const count = kept.length * 3
  const outPosition = new Float32Array(count * 3)
  const outNormal = new Float32Array(count * 3)
  const outColour = new Float32Array(count * 3)
  const outIndex = new Uint16Array(count * 4)
  const outWeight = new Float32Array(count * 4)
  kept.forEach((first, t) => {
    for (let k = 0; k < 3; k += 1) {
      const i = first + k
      const o = t * 3 + k
      const x = position.getX(i)
      const y = position.getY(i)
      const z = position.getZ(i)
      const dir = smooth.get(keyOf(x, y, z)) ?? new THREE.Vector3(normal.getX(i), normal.getY(i), normal.getZ(i))
      outPosition.set([x + dir.x * EASE, y + dir.y * EASE, z + dir.z * EASE], o * 3)
      outNormal.set([dir.x, dir.y, dir.z], o * 3)
      outColour.set([colours[t].r, colours[t].g, colours[t].b], o * 3)
      for (let w = 0; w < 4; w += 1) {
        outIndex[o * 4 + w] = skinIndex.getComponent(i, w)
        outWeight[o * 4 + w] = skinWeight.getComponent(i, w)
      }
    }
  })
  const shellGeometry = new THREE.BufferGeometry()
  shellGeometry.setAttribute('position', new THREE.BufferAttribute(outPosition, 3))
  shellGeometry.setAttribute('normal', new THREE.BufferAttribute(outNormal, 3))
  shellGeometry.setAttribute('color', new THREE.BufferAttribute(outColour, 3))
  shellGeometry.setAttribute('skinIndex', new THREE.BufferAttribute(outIndex, 4))
  shellGeometry.setAttribute('skinWeight', new THREE.BufferAttribute(outWeight, 4))

  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.02 })
  // The same self-lit lift the rig's own materials have, so the cloth reads in daylight.
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * ${glow.toFixed(2)};`
    )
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

/** Torso: trousers below the waist, a trim belt, the jacket above, a trim neck ring. */
function torsoPaint(spec: CostumeSpec, box: THREE.Box3): Paint {
  const height = Math.max(0.001, box.max.y - box.min.y)
  return (_x, y) => {
    const h = (y - box.min.y) / height
    if (h < 0.3) return spec.bottom
    if (h < 0.36) return spec.trim
    if (h > 0.91) return spec.trim
    return spec.top
  }
}

/** An arm in the T pose runs along x: the sleeve covers the part nearest the shoulder. */
function armPaint(spec: CostumeSpec, box: THREE.Box3): Paint {
  const near = Math.min(Math.abs(box.min.x), Math.abs(box.max.x))
  const far = Math.max(Math.abs(box.min.x), Math.abs(box.max.x))
  const cut = spec.sleeves === 'short' ? 0.3 : 0.6
  return (x) => {
    const t = (Math.abs(x) - near) / Math.max(0.001, far - near)
    if (t < cut) return spec.top
    if (t < cut + 0.07) return spec.trim
    return null
  }
}

/** A leg: trousers (or shorts) above the shoes, a stripe down the outside if the costume has one. */
function legPaint(spec: CostumeSpec, box: THREE.Box3): Paint {
  const height = Math.max(0.001, box.max.y - box.min.y)
  const near = Math.min(Math.abs(box.min.x), Math.abs(box.max.x))
  const far = Math.max(Math.abs(box.min.x), Math.abs(box.max.x))
  const shoe = box.min.y + height * 0.32
  const hem = box.min.y + height * (spec.legs === 'shorts' ? 0.62 : 0)
  return (x, y) => {
    if (y < shoe) return spec.shoes
    if (y < hem) return null
    if (spec.legStripe && Math.abs(x) > far - (far - near) * 0.3) return spec.legStripe
    return spec.bottom
  }
}

/** Dresses `root` (a hero, already built by applyPersona) in `spec`. */
export function dressCostume(root: THREE.Object3D, spec: CostumeSpec | null, pieces: AccessoryDef[] = []): DressedCostume {
  if (typeof document === 'undefined') return { dispose: () => undefined }
  const added: THREE.Object3D[] = []
  const hidden = new Map<THREE.Object3D, boolean>()
  const recoloured: { material: THREE.MeshStandardMaterial; color: THREE.Color; emissive: THREE.Color }[] = []
  const textures: THREE.Texture[] = []
  const glow = spec?.glow ? 0.55 : 0.26
  // A piece in a slot (head, back, face) replaces the costume's own piece of that kind.
  const taken = new Set(pieces.map((def) => slotOfKind(def.kind)).filter((slot) => slot !== null))
  const accessories = [...(spec?.accessories ?? []).filter((def) => {
      const slot = slotOfKind(def.kind)
      return !(slot && taken.has(slot))
    }), ...pieces]

  const torso = findMesh(root, '_body')
  const head = findMesh(root, '_head')

  // The hero's own cap, collar, pack and prints give way to the costume's.
  const hide = [...(spec ? COVERED_BY_COSTUME : taken.has('back') ? ['persona:backpack'] : []), ...(coversHead(accessories) ? HEADGEAR : [])]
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
    torsoShell = makeShell(torso, torsoPaint(spec, boundsOf(torso)), glow)
    if (torsoShell) added.push(torsoShell)
  }
  for (const suffix of spec ? ['_armleft', '_armright'] : []) {
    const arm = findMesh(root, suffix)
    const shell = arm && spec ? makeShell(arm, armPaint(spec, boundsOf(arm)), glow) : null
    if (shell) added.push(shell)
  }
  for (const suffix of spec ? ['_legleft', '_legright'] : []) {
    const leg = findMesh(root, suffix)
    const shell = leg && spec ? makeShell(leg, legPaint(spec, boundsOf(leg)), glow) : null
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
      addPrint(torsoShell, { name, texture, x: 0, y, width: size, height: size, side })
      const print = torsoShell.parent?.getObjectByName(name)
      if (print) added.push(print)
    }
  }

  // Hats and pieces on the head follow the head bone; the rest follow the chest.
  const top = head ? boundsOf(head).max.y : 2.3
  for (const piece of buildAccessories(accessories, { top })) {
    const holder = piece.slot === 'head' ? (head ? bindSpaceOf(head, 'head') : null) : torso ? bindSpaceOf(torso, 'chest') : null
    if (!holder) continue
    holder.add(piece.object)
    added.push(holder)
  }

  return {
    dispose() {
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
