// The 3D pieces of a costume: hats, ears, headphones, capes, bows, halos. Each is a handful of
// primitives (well under 800 vertices) in the rig's bind-pose units, so it can be dropped into
// the head or chest bone's bind space (see bindSpaceOf in persona.ts) and follow the hero exactly.
// Rig units: the torso spans x ±0.4, z ±0.38 and y 0.38 to 1.29; the head's top is read from the
// hero's own head mesh because it differs a little between the rigs.
import * as THREE from 'three'
import type { AccessoryDef, AccessoryKind } from './costumes'
import { at, brim, crownProfile, lathe, mesh, type HeadFit } from './accessory-kit'
import { buildDrop2, DROP2_HEAD_KINDS } from './accessories-drop2'
import { DROP3_HEAD_KINDS } from './accessories-drop3'

export type AccessorySlot = 'head' | 'chest'

export interface BuiltAccessory {
  slot: AccessorySlot
  object: THREE.Object3D
}


const HEAD_SLOT: Set<AccessoryKind> = new Set([...DROP2_HEAD_KINDS, ...DROP3_HEAD_KINDS, 'cap', 'roundcap', 'ears', 'bunny', 'chef', 'sleepcap', 'hardhat', 'helmet', 'crown', 'headphones', 'goggles', 'visor', 'halo', 'archalo', 'hair'])

function build(def: AccessoryDef, head: HeadFit): THREE.Object3D {
  const g = new THREE.Group()
  g.name = `costume:${def.kind}`
  const { color, color2 = '#ffffff', glow = false } = def
  // Sizes come from the reference head; hero-fit.ts stretches the finished piece onto each hero's own.
  const R = head.rx
  const C = head.cy
  const T = head.top

  switch (def.kind) {
    case 'cap': {
      // A six-panel baseball cap: a rounded crown, a curved bill, a button and a front patch.
      const rim = C + 0.07
      const r = R * 1.09
      const crown = mesh(lathe(crownProfile(r, T + 0.08 - rim, 1.0)), color, false, { side: THREE.DoubleSide })
      g.add(at(crown, 0, rim, 0.02))
      const bill = at(mesh(brim(r * 1.02), color), 0, rim + 0.025, r * 0.52)
      bill.scale.set(1, 1, 0.78)
      bill.rotation.x = 0.14
      g.add(bill)
      const seam = at(mesh(new THREE.TorusGeometry(r * 0.99, 0.04, 6, 30), color2), 0, rim + 0.03, 0.02)
      seam.rotation.x = Math.PI / 2
      g.add(seam)
      g.add(at(mesh(new THREE.CircleGeometry(0.1, 16), color2), 0, rim + 0.24, r * 0.97).rotateX(-0.32))
      g.add(at(mesh(new THREE.SphereGeometry(0.045, 8, 6), color2), 0, T + 0.08, 0.02))
      break
    }
    case 'roundcap': {
      // A knitted beanie: a folded cuff that stops above the eyes, a snug crown and a pompom.
      const rim = C + 0.1
      const r = R * 1.1
      g.add(at(mesh(lathe(crownProfile(r, T + 0.13 - rim, 1.03)), color, false, { side: THREE.DoubleSide }), 0, rim + 0.06, 0.02))
      g.add(at(mesh(new THREE.CylinderGeometry(r * 1.03, r * 1.05, 0.17, 30, 1, true), color2, false, { side: THREE.DoubleSide }), 0, rim + 0.085, 0.02))
      const lip = at(mesh(new THREE.TorusGeometry(r * 1.04, 0.035, 8, 30), color2), 0, rim + 0.17, 0.02)
      lip.rotation.x = Math.PI / 2
      g.add(lip)
      g.add(at(mesh(new THREE.SphereGeometry(0.1, 12, 10), color2), 0, T + 0.18, 0.02))
      break
    }
    case 'ears': {
      // Ears on a snug little cap, so they sit on the head rather than float over it.
      const rim = C + 0.1
      const r = R * 1.04
      g.add(at(mesh(lathe(crownProfile(r, T + 0.04 - rim, 1.0)), color, false, { side: THREE.DoubleSide }), 0, rim, 0.02))
      for (const s of [-1, 1]) {
        const ear = at(mesh(new THREE.CapsuleGeometry(0.1, 0.26, 6, 12), color), s * 0.26, T + 0.12, 0.0)
        ear.rotation.z = -s * 0.28
        const inner = at(mesh(new THREE.CapsuleGeometry(0.055, 0.18, 4, 8), color2), s * 0.26, T + 0.12, 0.07)
        inner.rotation.z = -s * 0.28
        g.add(ear, inner)
      }
      break
    }
    case 'bunny': {
      const band = at(mesh(new THREE.TorusGeometry(R * 0.96, 0.05, 8, 30), color2), 0, C + 0.2, 0.02)
      band.rotation.x = Math.PI / 2
      g.add(band)
      for (const s of [-1, 1]) {
        const ear = at(mesh(new THREE.CapsuleGeometry(0.1, 0.5, 6, 12), color), s * 0.22, C + 0.58, -0.06)
        ear.rotation.z = -s * 0.2
        const inner = at(mesh(new THREE.CapsuleGeometry(0.05, 0.36, 4, 8), color2), s * 0.22, C + 0.58, 0.0)
        inner.rotation.z = -s * 0.2
        g.add(ear, inner)
      }
      break
    }
    case 'chef': {
      // A chef's toque: a pleated band under a cloud of puffs.
      const y = C + 0.12
      g.add(at(mesh(new THREE.CylinderGeometry(R * 1.03, R * 1.06, 0.34, 28), color), 0, y + 0.14, 0.02))
      g.add(at(mesh(new THREE.TorusGeometry(R * 1.05, 0.04, 8, 30), color2), 0, y + 0.0, 0.02).rotateX(Math.PI / 2))
      for (let i = 0; i < 6; i += 1) {
        const a = (i / 6) * Math.PI * 2
        g.add(at(mesh(new THREE.SphereGeometry(0.2, 14, 10), color), Math.sin(a) * R * 0.78, y + 0.42, 0.02 + Math.cos(a) * R * 0.78))
      }
      g.add(at(mesh(new THREE.SphereGeometry(0.27, 16, 12), color), 0, y + 0.52, 0.02))
      break
    }
    case 'sleepcap': {
      // A nightcap: a snug cuffed crown with a long tail that flops down the back and ends in a pompom.
      const rim = C + 0.1
      const r = R * 1.1
      g.add(at(mesh(lathe(crownProfile(r, T + 0.1 - rim, 1.03)), color, false, { side: THREE.DoubleSide }), 0, rim + 0.06, 0.02))
      g.add(at(mesh(new THREE.CylinderGeometry(r * 1.03, r * 1.05, 0.17, 30, 1, true), color2, false, { side: THREE.DoubleSide }), 0, rim + 0.085, 0.02))
      // The tail: a chain of soft lumps that drapes over the crown and hangs behind, ending in the pompom.
      for (const [y, z, size] of [[T + 0.1, -0.14, 0.26], [T + 0.12, -0.4, 0.21], [T + 0.0, -0.62, 0.17], [T - 0.2, -0.72, 0.14]] as [number, number, number][]) {
        g.add(at(mesh(new THREE.SphereGeometry(size, 12, 10), color), 0, y, z))
      }
      g.add(at(mesh(new THREE.SphereGeometry(0.13, 12, 8), color2), 0, T - 0.38, -0.74))
      break
    }
    case 'hardhat': {
      // A construction hard hat: a rounded shell, a full brim and one raised ridge from front to back.
      const rim = C + 0.05
      const r = R * 1.12
      const height = T + 0.1 - rim
      g.add(at(mesh(lathe(crownProfile(r, height, 1.0)), color, false, { side: THREE.DoubleSide }), 0, rim, 0.02))
      g.add(at(mesh(new THREE.RingGeometry(r * 0.9, r * 1.2, 36), color, false, { side: THREE.DoubleSide }), 0, rim + 0.02, 0.07).rotateX(Math.PI / 2))
      const ridge = at(mesh(new THREE.TorusGeometry(r * 0.985, 0.045, 6, 26, Math.PI), color2), 0, rim, 0.02)
      ridge.scale.y = height / (r * 0.985)
      ridge.rotation.y = Math.PI / 2
      g.add(ridge)
      break
    }
    case 'helmet': {
      // A sport helmet: a snug shell to the temples, ear guards, a rim and one stripe over the top.
      const rim = C + 0.08
      const r = R * 1.12
      const height = T + 0.1 - rim
      const shell = at(mesh(lathe(crownProfile(r, height, 1.04)), color, false, { side: THREE.DoubleSide }), 0, rim, 0.02)
      shell.rotation.x = 0.04
      g.add(shell)
      const lip = at(mesh(new THREE.TorusGeometry(r, 0.04, 8, 32, Math.PI * 1.55), color2), 0, rim + 0.02, 0.02)
      lip.rotation.set(Math.PI / 2, 0, Math.PI * 0.725)
      g.add(lip)
      for (const sx of [-1, 1]) {
        const guard = at(mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.07, 18), color2), sx * (r + 0.01), C - 0.08, 0.0)
        guard.rotation.z = Math.PI / 2
        g.add(guard)
      }
      const stripe = at(mesh(new THREE.TorusGeometry(r * 1.01, 0.05, 6, 28, Math.PI), color2), 0, rim + 0.02, 0.02)
      stripe.scale.y = height / (r * 1.01)
      stripe.rotation.y = Math.PI / 2
      g.add(stripe)
      break
    }
    case 'hair': {
      // Short dark hair under a circlet or a headband, for a hero whose own cap has come off.
      const rim = C + 0.02
      g.add(at(mesh(lathe(crownProfile(R * 1.045, T + 0.035 - rim, 1.0)), color, false, { side: THREE.DoubleSide }), 0, rim, 0.02))
      break
    }
    case 'crown': {
      // A circlet resting on the brow: a band with seven broad points, the middle one taller.
      const y = C + 0.27
      const r = R * 0.9
      g.add(at(mesh(new THREE.CylinderGeometry(r, r * 1.03, 0.18, 28, 1, true), color, false, { side: THREE.DoubleSide }), 0, y, 0.02))
      for (let i = 0; i < 7; i += 1) {
        const a = (i / 7) * Math.PI * 2
        const tall = i === 0 ? 1.35 : 1
        const px = Math.sin(a) * r
        const pz = 0.02 + Math.cos(a) * r
        const point = at(mesh(new THREE.ConeGeometry(0.1, 0.17 * tall, 4), color), px, y + 0.17 + (tall - 1) * 0.04, pz)
        point.rotation.y = a + Math.PI / 4
        g.add(point)
        g.add(at(mesh(new THREE.SphereGeometry(0.035, 8, 6), color2, true), px, y + 0.26 + (tall - 1) * 0.08, pz))
      }
      g.add(at(mesh(new THREE.SphereGeometry(0.055, 8, 6), color2, true), 0, y + 0.02, r + 0.03))
      break
    }
    case 'headphones': {
      const arc = at(mesh(new THREE.TorusGeometry(R + 0.12, 0.06, 8, 28, Math.PI), color), 0, C - 0.02, 0.0)
      g.add(arc)
      for (const s of [-1, 1]) {
        const cup = at(mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.16, 18), color), s * (R + 0.12), C - 0.02, 0.0)
        cup.rotation.z = Math.PI / 2
        const ring = at(mesh(new THREE.TorusGeometry(0.14, 0.04, 8, 18), color2, glow), s * (R + 0.21), C - 0.02, 0.0)
        ring.rotation.y = Math.PI / 2
        g.add(cup, ring)
      }
      break
    }
    case 'goggles': {
      const strap = at(mesh(new THREE.TorusGeometry(R * 0.99, 0.055, 8, 30), color), 0, C + 0.18, 0.02)
      strap.rotation.x = Math.PI / 2
      g.add(strap)
      for (const s of [-1, 1]) {
        const lens = at(mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.1, 16), color), s * 0.2, C + 0.18, R * 0.99)
        lens.rotation.x = Math.PI / 2
        const glass = at(mesh(new THREE.CircleGeometry(0.1, 14), '#bfe6ff', true), s * 0.2, C + 0.18, R * 0.99 + 0.056)
        g.add(lens, glass)
      }
      break
    }
    case 'visor': {
      // Wrap sunglasses: two tinted lenses with a thin frame, a bridge and arms back to the ears.
      const y = C - 0.04
      for (const s of [-1, 1]) {
        const lens = at(mesh(new THREE.SphereGeometry(0.2, 18, 12), color, false, { transparent: true, opacity: 0.38 }), s * 0.2, y, R * 0.93)
        lens.scale.set(1, 0.66, 0.22)
        g.add(lens)
        const frame = at(mesh(new THREE.TorusGeometry(0.2, 0.056, 6, 24), '#1c1c26'), s * 0.2, y, R * 0.93 + 0.02)
        frame.scale.set(1, 0.66, 1)
        g.add(frame)
        g.add(at(mesh(new THREE.BoxGeometry(0.035, 0.035, 0.45), '#1c1c26'), s * R * 0.93, y + 0.02, R * 0.5 - 0.1))
      }
      g.add(at(mesh(new THREE.BoxGeometry(0.1, 0.035, 0.035), '#1c1c26'), 0, y + 0.03, R * 0.95))
      break
    }
    case 'halo': {
      // A glowing ring just over the head, with a soft disc of light inside it.
      const ring = at(mesh(new THREE.TorusGeometry(0.4, 0.07, 12, 36), color, true), 0, head.top + 0.05, 0.0)
      ring.rotation.x = Math.PI / 2 - 0.4
      g.add(ring)
      const disc = at(mesh(new THREE.CircleGeometry(0.4, 28), color, true, { transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }), 0, head.top + 0.05, 0.0)
      disc.rotation.x = Math.PI / 2 - 0.4
      g.add(disc)
      break
    }
    case 'archalo': {
      const arch = at(mesh(new THREE.TorusGeometry(0.62, 0.07, 10, 28, Math.PI), color, glow), 0, head.top - 0.24, -0.34)
      g.add(arch)
      break
    }
    case 'cape': {
      // Narrow at the shoulders, flaring to a folded hem, standing a little off the back.
      const shape = new THREE.PlaneGeometry(1.0, 0.98, 12, 7)
      const pos = shape.getAttribute('position')
      for (let i = 0; i < pos.count; i += 1) {
        const u = pos.getX(i) / 0.5
        const fall = (0.49 - pos.getY(i)) / 0.98 // 0 at the shoulders, 1 at the hem
        pos.setX(i, pos.getX(i) * (0.6 + 0.4 * fall))
        pos.setZ(i, -0.03 - 0.07 * u * u * (0.4 + fall) - 0.16 * fall + Math.sin(u * 6) * 0.025 * fall)
      }
      shape.computeVertexNormals()
      g.add(at(mesh(shape, color, false, { side: THREE.DoubleSide }), 0, 0.84, -0.4))
      // The lining shows from the front edge as a band along the hem and the sides.
      const lining = shape.clone()
      lining.scale(0.9, 0.9, 1)
      g.add(at(mesh(lining, color2, false, { side: THREE.DoubleSide }), 0, 0.84, -0.375))
      break
    }
    case 'obi': {
      for (const s of [-1, 1]) {
        const wing = at(mesh(new THREE.ConeGeometry(0.18, 0.42, 4), color), s * 0.22, 0.66, -0.47)
        wing.rotation.z = s * Math.PI * 0.5
        g.add(wing)
      }
      g.add(at(mesh(new THREE.SphereGeometry(0.1, 10, 8), color), 0, 0.66, -0.46))
      const belt = at(mesh(new THREE.CylinderGeometry(0.43, 0.43, 0.16, 22, 1, true), color, false, { side: THREE.DoubleSide }), 0, 0.64, 0)
      belt.scale.set(1, 1, 0.96)
      g.add(belt)
      break
    }
    case 'bow': {
      for (const s of [-1, 1]) {
        const wing = at(mesh(new THREE.ConeGeometry(0.14, 0.3, 4), color), s * 0.17, 1.2, 0.43)
        wing.rotation.z = s * Math.PI * 0.5
        g.add(wing)
      }
      g.add(at(mesh(new THREE.SphereGeometry(0.075, 10, 8), color), 0, 1.2, 0.44))
      break
    }
    case 'lanyard': {
      for (const s of [-1, 1]) {
        const strap = at(mesh(new THREE.BoxGeometry(0.035, 0.52, 0.015), color), s * 0.07, 1.0, 0.425)
        strap.rotation.z = s * -0.17
        g.add(strap)
      }
      g.add(at(mesh(new THREE.BoxGeometry(0.2, 0.26, 0.025), color2), 0, 0.7, 0.43))
      g.add(at(mesh(new THREE.BoxGeometry(0.1, 0.04, 0.03), color), 0, 0.77, 0.44))
      break
    }
    case 'tie': {
      g.add(at(mesh(new THREE.BoxGeometry(0.1, 0.09, 0.04), color), 0, 1.2, 0.42))
      const blade = at(mesh(new THREE.ConeGeometry(0.1, 0.5, 4), color), 0, 0.92, 0.42)
      blade.rotation.set(Math.PI, Math.PI / 4, 0)
      blade.scale.set(1, 1, 0.25)
      g.add(blade)
      break
    }
    case 'pauldrons': {
      for (const s of [-1, 1]) {
        const cap = at(mesh(new THREE.SphereGeometry(0.2, 14, 10), color), s * 0.55, 1.22, 0)
        cap.scale.set(1, 0.7, 1)
        const rim = at(mesh(new THREE.TorusGeometry(0.18, 0.04, 8, 20), color2, true), s * 0.55, 1.15, 0)
        rim.rotation.x = Math.PI / 2
        g.add(cap, rim)
      }
      break
    }
    case 'streaks': {
      for (let i = 0; i < 6; i += 1) {
        const side = i % 2 === 0 ? -1 : 1
        const len = 0.5 + (i % 3) * 0.22
        g.add(at(mesh(new THREE.BoxGeometry(0.035, 0.035, len), color, glow, { transparent: true, opacity: 0.75 }), side * (0.28 + (i % 3) * 0.1), 0.55 + i * 0.1, -0.45 - len / 2))
      }
      break
    }
    default:
      return buildDrop2(def, head)
  }
  return g
}

/** The 3D pieces of a costume, each with the bone it follows. */
export function buildAccessories(defs: AccessoryDef[] | undefined, head: HeadFit): BuiltAccessory[] {
  return (defs ?? []).map((def) => ({ slot: HEAD_SLOT.has(def.kind) ? 'head' : 'chest', object: build(def, head) }))
}

/** The hero's own cap is off and nothing closes over the crown: the bare head needs hair on it. */
export const needsHair = (capHidden: boolean, defs: AccessoryDef[] | undefined): boolean => capHidden && !coversCrown(defs)

/** Hats that close over the whole crown: the hero's spiky or swept hair has no business showing through. */
const FULL_HATS = ['cap', 'roundcap', 'ears', 'chef', 'sleepcap', 'hardhat', 'helmet', 'nonla', 'wizard', 'whalehood', 'kabuto', 'tricorn', 'hood']
export const coversCrown = (defs: AccessoryDef[] | undefined): boolean => (defs ?? []).some((def) => FULL_HATS.includes(def.kind))

/** True when a costume carries a hat of its own, so the hero's own cap must come off. */
export function coversHead(defs: AccessoryDef[] | undefined): boolean {
  return (defs ?? []).some((def) => ['cap', 'roundcap', 'ears', 'chef', 'sleepcap', 'hardhat', 'helmet', 'crown', 'bunny', 'nonla', 'wizard', 'whalehood', 'kabuto', 'tricorn', 'hood'].includes(def.kind))
}
