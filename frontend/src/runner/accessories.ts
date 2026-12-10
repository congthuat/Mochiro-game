// The 3D pieces of a costume: hats, ears, headphones, capes, bows, halos. Each is a handful of
// primitives (well under 800 vertices) in the rig's bind-pose units, so it can be dropped into
// the head or chest bone's bind space (see bindSpaceOf in persona.ts) and follow the hero exactly.
// Rig units: the torso spans x ±0.4, z ±0.38 and y 0.38 to 1.29; the head's top is read from the
// hero's own head mesh because it differs a little between the rigs.
import * as THREE from 'three'
import type { AccessoryDef, AccessoryKind } from './costumes'
import { at, brim, dome, mesh, type HeadFit } from './accessory-kit'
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
  // The hat band sits above the brows, clear of the eyes and glasses.
  const base = head.top - 0.46

  switch (def.kind) {
    case 'cap': {
      // A skull that clears the hair on top and wraps down to the brow.
      const rim = head.top - 0.5
      g.add(at(mesh(dome(0.63, 1.0), color), 0, rim, 0.02))
      g.add(at(mesh(brim(0.62), color), 0, rim + 0.02, 0.3))
      g.add(at(mesh(new THREE.CircleGeometry(0.11, 16), color2), 0, rim + 0.26, 0.61).rotateX(-0.3))
      g.add(at(mesh(new THREE.SphereGeometry(0.05, 8, 6), color2), 0, rim + 0.64, 0.02))
      break
    }
    case 'roundcap': {
      const rim = head.top - 0.5
      g.add(at(mesh(dome(0.62, 0.95), color), 0, rim, 0.02))
      const band = at(mesh(new THREE.TorusGeometry(0.615, 0.04, 8, 28), color2), 0, rim + 0.02, 0.02)
      band.rotation.x = Math.PI / 2
      g.add(band)
      g.add(at(mesh(new THREE.SphereGeometry(0.08, 10, 8), color2), 0, rim + 0.6, 0.02))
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
      const band = at(mesh(new THREE.TorusGeometry(0.5, 0.045, 8, 30), color2), 0, base + 0.2, 0.0)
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
      g.add(at(mesh(new THREE.CylinderGeometry(0.5, 0.52, 0.34, 20), color), 0, base + 0.18, 0.02))
      const puff = at(mesh(new THREE.SphereGeometry(0.58, 18, 12), color), 0, base + 0.46, 0.02)
      puff.scale.set(1, 0.62, 1)
      g.add(puff)
      g.add(at(mesh(new THREE.SphereGeometry(0.075, 10, 8), color2), 0, base + 0.2, 0.53))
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
      const rim = head.top - 0.5
      g.add(at(mesh(dome(0.66, 1.0), color), 0, rim, 0.02))
      g.add(at(mesh(new THREE.CylinderGeometry(0.71, 0.71, 0.05, 24), color), 0, rim + 0.02, 0.06))
      g.add(at(mesh(new THREE.BoxGeometry(0.15, 0.05, 0.95), color2), 0, rim + 0.65, 0.02))
      break
    }
    case 'helmet': {
      // Wraps the skull down to the brow line rather than perching on top of it.
      g.add(at(mesh(dome(0.65, 1.14), color), 0, base - 0.14, 0.02))
      g.add(at(mesh(new THREE.BoxGeometry(0.16, 0.05, 0.9), color2), 0, base + 0.51, 0.02))
      const cheek = at(mesh(new THREE.TorusGeometry(0.64, 0.045, 8, 28, Math.PI * 1.5), color2), 0, base - 0.12, 0.02)
      cheek.rotation.set(Math.PI / 2, 0, Math.PI * 0.75)
      g.add(cheek)
      break
    }
    case 'crown': {
      const ring = at(mesh(new THREE.CylinderGeometry(0.4, 0.43, 0.2, 20, 1, true), color, false, { side: THREE.DoubleSide }), 0, head.top + 0.04, 0.0)
      g.add(ring)
      for (let i = 0; i < 6; i += 1) {
        const a = (i / 6) * Math.PI * 2
        g.add(at(mesh(new THREE.ConeGeometry(0.075, 0.24, 8), color2), Math.sin(a) * 0.4, head.top + 0.24, Math.cos(a) * 0.4))
      }
      break
    }
    case 'headphones': {
      const arc = at(mesh(new THREE.TorusGeometry(0.64, 0.05, 8, 28, Math.PI), color), 0, base - 0.1, 0.0)
      g.add(arc)
      for (const s of [-1, 1]) {
        const cup = at(mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.15, 18), color), s * 0.65, base - 0.1, 0.0)
        cup.rotation.z = Math.PI / 2
        const ring = at(mesh(new THREE.TorusGeometry(0.14, 0.03, 8, 18), color2, glow), s * 0.73, base - 0.1, 0.0)
        ring.rotation.y = Math.PI / 2
        g.add(cup, ring)
      }
      break
    }
    case 'goggles': {
      const strap = at(mesh(new THREE.TorusGeometry(0.52, 0.045, 8, 30), color), 0, base + 0.3, 0.0)
      strap.rotation.x = Math.PI / 2
      g.add(strap)
      for (const s of [-1, 1]) {
        const lens = at(mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.1, 16), color), s * 0.2, base + 0.3, 0.52)
        lens.rotation.x = Math.PI / 2
        const glass = at(mesh(new THREE.CircleGeometry(0.1, 14), '#bfe6ff', true), s * 0.2, base + 0.3, 0.575)
        g.add(lens, glass)
      }
      break
    }
    case 'visor': {
      // Wrap-around shades over the eyes: a tinted lens that still shows the face behind it.
      const y = head.top - 0.68
      const lens = at(mesh(new THREE.CylinderGeometry(0.585, 0.585, 0.17, 32, 1, true, -Math.PI * 0.43, Math.PI * 0.86), color, false, { transparent: true, opacity: 0.4, side: THREE.DoubleSide }), 0, y, 0.0)
      g.add(lens)
      for (const dy of [-0.085, 0.085]) {
        g.add(at(mesh(new THREE.TorusGeometry(0.585, 0.02, 6, 32, Math.PI * 0.86), '#1c1c26'), 0, y + dy, 0.0).rotateX(Math.PI / 2).rotateZ(Math.PI / 2 - Math.PI * 0.43))
      }
      for (const s of [-1, 1]) g.add(at(mesh(new THREE.BoxGeometry(0.04, 0.05, 0.4), '#1c1c26'), s * 0.585, y, -0.2))
      break
    }
    case 'halo': {
      const ring = at(mesh(new THREE.TorusGeometry(0.46, 0.05, 10, 32), color, glow), 0, head.top + 0.36, 0.0)
      ring.rotation.x = Math.PI / 2 - 0.12
      g.add(ring)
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
        const rim = at(mesh(new THREE.TorusGeometry(0.18, 0.03, 8, 20), color2, true), s * 0.55, 1.15, 0)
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

/** True when a costume carries a hat of its own, so the hero's own cap must come off. */
export function coversHead(defs: AccessoryDef[] | undefined): boolean {
  return (defs ?? []).some((def) => ['cap', 'roundcap', 'ears', 'chef', 'sleepcap', 'hardhat', 'helmet', 'crown', 'bunny', 'nonla', 'wizard', 'whalehood', 'kabuto', 'tricorn', 'hood'].includes(def.kind))
}
