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


const HEAD_SLOT: Set<AccessoryKind> = new Set([...DROP2_HEAD_KINDS, ...DROP3_HEAD_KINDS, 'cap', 'roundcap', 'ears', 'bunny', 'chef', 'sleepcap', 'hardhat', 'helmet', 'crown', 'headphones', 'goggles', 'visor', 'halo', 'archalo'])

function build(def: AccessoryDef, head: HeadFit): THREE.Object3D {
  const g = new THREE.Group()
  g.name = `costume:${def.kind}`
  const { color, color2 = '#ffffff', glow = false } = def
  // Sizes come from the reference head; hero-fit.ts stretches the finished piece onto each hero's own.
  const R = head.rx
  const C = head.cy
  const T = head.top
  // The hat band sits above the brows, clear of the eyes and glasses.
  const base = T - 0.46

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
      // A knitted beanie: a folded cuff, a snug tall crown and a pompom.
      const rim = C + 0.02
      const r = R * 1.1
      const crown = mesh(lathe(crownProfile(r, T + 0.14 - rim, 1.03)), color, false, { side: THREE.DoubleSide })
      g.add(at(crown, 0, rim + 0.1, 0.02))
      const cuff = at(mesh(new THREE.CylinderGeometry(r * 1.03, r * 1.05, 0.2, 30, 1, true), color2, false, { side: THREE.DoubleSide }), 0, rim + 0.1, 0.02)
      g.add(cuff)
      const lip = at(mesh(new THREE.TorusGeometry(r * 1.04, 0.04, 8, 30), color2), 0, rim + 0.2, 0.02)
      lip.rotation.x = Math.PI / 2
      g.add(lip)
      g.add(at(mesh(new THREE.SphereGeometry(0.1, 12, 10), color2), 0, T + 0.2, 0.02))
      break
    }
    case 'ears': {
      for (const s of [-1, 1]) {
        const ear = at(mesh(new THREE.CapsuleGeometry(0.1, 0.26, 6, 12), color), s * 0.26, head.top + 0.1, 0.0)
        ear.rotation.z = -s * 0.28
        const inner = at(mesh(new THREE.CapsuleGeometry(0.055, 0.18, 4, 8), color2), s * 0.26, head.top + 0.1, 0.07)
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
        const ear = at(mesh(new THREE.CapsuleGeometry(0.1, 0.5, 6, 12), color), s * 0.22, head.top + 0.34, -0.06)
        ear.rotation.z = -s * 0.2
        const inner = at(mesh(new THREE.CapsuleGeometry(0.05, 0.36, 4, 8), color2), s * 0.22, head.top + 0.34, 0.0)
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
      g.add(at(mesh(new THREE.TorusGeometry(0.57, 0.07, 10, 28), color2), 0, base + 0.12, 0.02).rotateX(Math.PI / 2))
      // The tip flops back over the head, nothing like a pointed wizard hat.
      const cone = at(mesh(new THREE.ConeGeometry(0.56, 0.8, 20), color), 0, base + 0.42, -0.2)
      cone.rotation.x = -0.95
      g.add(cone)
      g.add(at(mesh(new THREE.SphereGeometry(0.12, 12, 8), color2), 0, base + 0.28, -0.66))
      break
    }
    case 'hardhat': {
      // A construction hard hat: a rounded shell, a full brim and three raised ridges.
      const rim = C + 0.05
      const r = R * 1.12
      g.add(at(mesh(lathe(crownProfile(r, T + 0.1 - rim, 1.0)), color, false, { side: THREE.DoubleSide }), 0, rim, 0.02))
      g.add(at(mesh(new THREE.CylinderGeometry(r * 1.18, r * 1.18, 0.05, 32), color), 0, rim + 0.02, 0.08))
      for (const dx of [-0.13, 0, 0.13]) {
        const ridge = at(mesh(new THREE.BoxGeometry(0.07, 0.05, r * 1.7), color2), dx, T + 0.07 - Math.abs(dx) * 0.3, 0.02)
        g.add(ridge)
      }
      break
    }
    case 'helmet': {
      // A sport helmet: a snug shell wrapping to the temples, ear guards, a rim, a stripe and a top fin.
      const rim = C + 0.08
      const r = R * 1.12
      const shell = at(mesh(lathe(crownProfile(r, T + 0.1 - rim, 1.04)), color, false, { side: THREE.DoubleSide }), 0, rim, 0.02)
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
      const fin = at(mesh(new THREE.BoxGeometry(0.07, 0.09, r * 1.55), color2), 0, T + 0.1, 0.0)
      g.add(fin)
      g.add(at(mesh(new THREE.BoxGeometry(0.2, 0.04, 0.5), color2), 0, T + 0.02, 0.28).rotateX(-0.5))
      break
    }
    case 'crown': {
      // A circlet resting on the brow with six points, one taller in the middle of the front.
      const y = C + 0.27
      const r = R * 0.9
      g.add(at(mesh(new THREE.CylinderGeometry(r, r * 1.03, 0.2, 28, 1, true), color, false, { side: THREE.DoubleSide }), 0, y, 0.02))
      for (let i = 0; i < 7; i += 1) {
        const a = (i / 7) * Math.PI * 2
        const tall = i === 0 ? 1.3 : 1
        g.add(at(mesh(new THREE.ConeGeometry(0.07, 0.26 * tall, 8), color2), Math.sin(a) * r, y + 0.2 + (tall - 1) * 0.04, 0.02 + Math.cos(a) * r))
      }
      g.add(at(mesh(new THREE.SphereGeometry(0.05, 8, 6), color2, true), 0, y + 0.02, r + 0.03))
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
      // Wrap-around shades over the eyes: a tinted lens that still shows the face behind it.
      const y = head.cy + 0.02
      const lens = at(mesh(new THREE.CylinderGeometry(R * 1.1, R * 1.1, 0.14, 32, 1, true, -Math.PI * 0.43, Math.PI * 0.86), color, false, { transparent: true, opacity: 0.3, side: THREE.DoubleSide }), 0, y, 0.0)
      g.add(lens)
      for (const dy of [-0.07, 0.07]) {
        g.add(at(mesh(new THREE.TorusGeometry(R * 1.1, 0.04, 6, 32, Math.PI * 0.86), '#1c1c26'), 0, y + dy, 0.0).rotateX(Math.PI / 2).rotateZ(Math.PI / 2 - Math.PI * 0.43))
      }
      for (const s of [-1, 1]) g.add(at(mesh(new THREE.BoxGeometry(0.05, 0.06, 0.4), '#1c1c26'), s * R * 1.1, y, -0.2))
      break
    }
    case 'halo': {
      // A glowing ring floating over the head, with a soft disc of light inside it.
      const ring = at(mesh(new THREE.TorusGeometry(0.42, 0.065, 12, 36), color, glow), 0, head.top + 0.18, 0.0)
      ring.rotation.x = Math.PI / 2 - 0.1
      g.add(ring)
      const disc = at(mesh(new THREE.CircleGeometry(0.42, 28), color, true, { transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false }), 0, head.top + 0.18, 0.0)
      disc.rotation.x = Math.PI / 2 - 0.1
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

/** Hats that close over the whole crown: the hero's spiky or swept hair has no business showing through. */
const FULL_HATS = ['cap', 'roundcap', 'chef', 'sleepcap', 'hardhat', 'helmet', 'nonla', 'wizard', 'whalehood', 'kabuto', 'tricorn', 'hood']
export const coversCrown = (defs: AccessoryDef[] | undefined): boolean => (defs ?? []).some((def) => FULL_HATS.includes(def.kind))

/** True when a costume carries a hat of its own, so the hero's own cap must come off. */
export function coversHead(defs: AccessoryDef[] | undefined): boolean {
  return (defs ?? []).some((def) => ['cap', 'roundcap', 'ears', 'chef', 'sleepcap', 'hardhat', 'helmet', 'crown', 'bunny', 'nonla', 'wizard', 'whalehood', 'kabuto', 'tricorn', 'hood'].includes(def.kind))
}
