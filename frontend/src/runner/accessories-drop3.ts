// The 3D pieces of Drop 3 and the City Night set: headbands, helmets of old, wings, a skateboard,
// a quiver, planets. Same rules as accessories.ts: a handful of primitives each, bind-pose units,
// hats clear of the eyes.
import * as THREE from 'three'
import type { AccessoryDef, AccessoryKind } from './costumes'
import { at, brim, dome, mesh, type HeadFit } from './accessory-kit'

/** The pieces here that sit on the head (the rest follow the chest). */
export const DROP3_HEAD_KINDS: Set<AccessoryKind> = new Set(['headband', 'kabuto', 'tricorn', 'hood'])

export function buildDrop3(def: AccessoryDef, head: HeadFit): THREE.Object3D {
  const g = new THREE.Group()
  g.name = `costume:${def.kind}`
  const { color, color2 = '#ffffff', glow = false } = def
  const base = head.top - 0.46

  switch (def.kind) {
    case 'headband': {
      g.add(at(mesh(new THREE.TorusGeometry(0.57, 0.05, 8, 30), color, glow), 0, base + 0.2, 0.02).rotateX(Math.PI / 2))
      // The knot and two short tails at the back.
      g.add(at(mesh(new THREE.SphereGeometry(0.07, 8, 6), color), 0.0, base + 0.2, -0.58))
      for (const s of [-1, 1]) {
        const tail = at(mesh(new THREE.BoxGeometry(0.07, 0.3, 0.02), color), s * 0.07, base + 0.04, -0.62)
        tail.rotation.z = s * 0.25
        g.add(tail)
      }
      break
    }
    case 'kabuto': {
      g.add(at(mesh(dome(0.65, 1.14), color), 0, base - 0.14, 0.02))
      g.add(at(mesh(brim(0.7), color), 0, base - 0.1, 0.1))
      // The crest: a gold crescent standing on the brow.
      const crest = at(mesh(new THREE.TorusGeometry(0.28, 0.035, 6, 20, Math.PI), color2), 0, base + 0.42, 0.45)
      crest.rotation.x = -0.3
      g.add(crest)
      break
    }
    case 'tricorn': {
      g.add(at(mesh(dome(0.56, 0.62), color), 0, base + 0.08, 0.02))
      for (let i = 0; i < 3; i += 1) {
        const a = (i / 3) * Math.PI * 2 + Math.PI
        const wing = at(mesh(new THREE.BoxGeometry(0.62, 0.05, 0.42), color), Math.sin(a) * 0.38, base + 0.2, Math.cos(a) * 0.38)
        wing.rotation.y = a
        wing.rotation.x = -0.18
        g.add(wing)
      }
      g.add(at(mesh(new THREE.BoxGeometry(0.07, 0.07, 0.04), color2), 0, base + 0.26, 0.64))
      break
    }
    case 'hood': {
      g.add(at(mesh(dome(0.68, 1.05), color), 0, base - 0.16, -0.06))
      g.add(at(mesh(new THREE.TorusGeometry(0.58, 0.06, 8, 30, Math.PI), color2, glow), 0, base - 0.08, 0.12).rotateX(Math.PI / 2 - 0.2))
      break
    }
    case 'medal': {
      g.add(at(mesh(new THREE.TorusGeometry(0.16, 0.025, 6, 14, Math.PI * 1.5), color2), 0, 1.2, 0.41).rotateZ(Math.PI * 0.75))
      g.add(at(mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.03, 16), color, true), 0, 0.88, 0.43).rotateX(Math.PI / 2))
      break
    }
    case 'skateboard': {
      const deck = at(mesh(new THREE.BoxGeometry(0.26, 0.9, 0.04), color), 0.0, 0.85, -0.52)
      deck.rotation.z = 0.12
      g.add(deck)
      g.add(at(mesh(new THREE.BoxGeometry(0.22, 0.5, 0.02), color2), 0.0, 0.85, -0.545).rotateZ(0.12))
      break
    }
    case 'wings': {
      for (const s of [-1, 1]) {
        for (let i = 0; i < 3; i += 1) {
          const feather = at(mesh(new THREE.BoxGeometry(0.62 - i * 0.12, 0.09, 0.02), i % 2 ? color2 : color, glow), s * (0.5 + (0.62 - i * 0.12) / 2), 1.1 - i * 0.12, -0.46)
          feather.rotation.z = s * (0.35 - i * 0.12)
          g.add(feather)
        }
      }
      break
    }
    case 'antenna': {
      g.add(at(mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.4, 6), color2), 0.0, head.top + 0.18, 0.0))
      g.add(at(mesh(new THREE.SphereGeometry(0.075, 10, 8), color, true), 0.0, head.top + 0.42, 0.0))
      break
    }
    case 'planets': {
      for (const [i, size] of [0.13, 0.09, 0.07].entries()) {
        const a = i * 2.1
        g.add(at(mesh(new THREE.SphereGeometry(size, 12, 10), i === 1 ? color2 : color, true), Math.sin(a) * 0.82, 0.7 + i * 0.35, Math.cos(a) * 0.7))
      }
      break
    }
    case 'quiver': {
      const tube = at(mesh(new THREE.CylinderGeometry(0.1, 0.08, 0.7, 10), color), 0.18, 0.95, -0.5)
      tube.rotation.z = 0.35
      g.add(tube)
      for (const dx of [-0.04, 0.0, 0.04]) {
        const arrow = at(mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.3, 5), color2), 0.3 + dx, 1.38, -0.5)
        arrow.rotation.z = 0.35
        g.add(arrow)
      }
      break
    }
    case 'beads': {
      // A loop of wooden prayer beads round the neck.
      for (let i = 0; i < 18; i += 1) {
        const a = (i / 18) * Math.PI * 2
        g.add(at(mesh(new THREE.SphereGeometry(0.04, 8, 6), color), Math.sin(a) * 0.36, 1.16 - Math.max(0, Math.cos(a)) * 0.34, Math.cos(a) * 0.3 + 0.04))
      }
      break
    }
    default:
      break
  }
  return g
}
