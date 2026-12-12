// The 3D pieces of Drop 2 (Viet Arc, Circle, Chain Culture). Same rules as accessories.ts: a handful
// of primitives each, in the rig's bind-pose units, hats clear of the eyes.
import * as THREE from 'three'
import type { AccessoryDef, AccessoryKind } from './costumes'
import { at, crownProfile, lathe, mesh, type HeadFit } from './accessory-kit'
import { buildDrop3 } from './accessories-drop3'

/** The Drop 2 pieces that sit on the head (the rest follow the chest). */
export const DROP2_HEAD_KINDS: Set<AccessoryKind> = new Set(['nonla', 'wizard', 'whalehood', 'lanterns'])

export function buildDrop2(def: AccessoryDef, head: HeadFit): THREE.Object3D {
  const g = new THREE.Group()
  g.name = `costume:${def.kind}`
  const { color, color2 = '#ffffff', glow = false } = def

  switch (def.kind) {
    case 'nonla': {
      // The conical hat: wide and shallow like the real thing, but tall enough that the head sits inside it.
      const y0 = head.cy - 0.02
      g.add(at(mesh(new THREE.ConeGeometry(0.95, 0.84, 32, 1, true), color, false, { side: THREE.DoubleSide }), 0, y0 + 0.42, 0.0))
      g.add(at(mesh(new THREE.TorusGeometry(0.5, 0.04, 8, 24), color2), 0, y0 + 0.13, 0.0).rotateX(Math.PI / 2))
      g.add(at(mesh(new THREE.SphereGeometry(0.06, 8, 6), color2), 0, y0 + 0.86, 0.0))
      break
    }
    case 'wizard': {
      const y0 = head.cy + 0.06
      // The brim is a ring with a hole for the head, so the head never pokes through a flat disc.
      g.add(at(mesh(new THREE.RingGeometry(head.rx * 1.0, 0.82, 40), color, false, { side: THREE.DoubleSide }), 0, y0 + 0.02, 0.02).rotateX(Math.PI / 2))
      const cone = at(mesh(new THREE.ConeGeometry(0.62, 1.05, 24, 1, true), color, false, { side: THREE.DoubleSide }), 0, y0 + 0.53, 0.0)
      g.add(cone)
      g.add(at(mesh(new THREE.CylinderGeometry(0.56, 0.585, 0.1, 28, 1, true), color2, false, { side: THREE.DoubleSide }), 0, y0 + 0.1, 0.0))
      g.add(at(mesh(new THREE.OctahedronGeometry(0.08), color2, true), 0, y0 + 0.12, 0.6))
      break
    }
    case 'whalehood': {
      // A whale hood: a rounded blue shell, two big eyes and a small tail fin on top.
      const rim = head.cy + 0.06
      const r = head.rx * 1.14
      g.add(at(mesh(lathe(crownProfile(r, head.top + 0.1 - rim, 1.04)), color, false, { side: THREE.DoubleSide }), 0, rim, -0.02))
      for (const sx of [-1, 1]) {
        g.add(at(mesh(new THREE.SphereGeometry(0.085, 10, 8), '#ffffff'), sx * 0.27, head.cy + 0.28, r * 0.88))
        g.add(at(mesh(new THREE.SphereGeometry(0.04, 8, 6), '#1c1c22'), sx * 0.27, head.cy + 0.28, r * 0.88 + 0.07))
      }
      const tail = at(mesh(new THREE.ConeGeometry(0.2, 0.34, 4), color2), 0, head.top + 0.22, -0.08)
      tail.rotation.x = -0.2
      g.add(tail)
      break
    }
    case 'lanterns': {
      // Small lamps floating round the head, like a night market over the shoulders.
      for (let i = 0; i < 5; i += 1) {
        const a = (i / 5) * Math.PI * 2
        const lamp = at(mesh(new THREE.SphereGeometry(0.075, 10, 8), color, true), Math.sin(a) * 0.78, head.top - 0.35 + (i % 2) * 0.22, Math.cos(a) * 0.78)
        g.add(lamp)
      }
      break
    }
    case 'lantern': {
      // A paper lantern hung on the back, with a star-lit glow.
      g.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.037, 0.037, 0.3, 6), new THREE.MeshBasicMaterial({ color: '#3a2a1a' })), 0, 1.38, -0.46))
      const body = at(mesh(new THREE.SphereGeometry(0.26, 14, 10), color, glow), 0, 1.0, -0.62)
      body.scale.set(1, 1.15, 1)
      g.add(body)
      g.add(at(mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.05, 12), color2), 0, 1.3, -0.62))
      g.add(at(mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.05, 12), color2), 0, 0.7, -0.62))
      break
    }
    case 'banhmi': {
      // A long loaf of bread in a bag on the back, a bunch of herbs out of the top.
      const loaf = at(mesh(new THREE.CapsuleGeometry(0.17, 0.62, 6, 12), color), 0.12, 0.85, -0.55)
      loaf.rotation.z = 0.5
      g.add(loaf)
      g.add(at(mesh(new THREE.SphereGeometry(0.1, 8, 6), color2), -0.1, 1.28, -0.55))
      break
    }
    case 'pouch': {
      // A red lucky-money pouch at the hip.
      g.add(at(mesh(new THREE.BoxGeometry(0.2, 0.26, 0.05), color), 0.3, 0.55, 0.42))
      g.add(at(mesh(new THREE.CircleGeometry(0.06, 12), color2), 0.3, 0.55, 0.446))
      g.add(at(mesh(new THREE.TorusGeometry(0.06, 0.04, 6, 14), color2), 0.3, 0.7, 0.42))
      break
    }
    case 'dragon': {
      // A long ribbon in the dragon's colour that wraps once round the body and trails behind.
      const points: THREE.Vector3[] = []
      for (let i = 0; i <= 24; i += 1) {
        const t = i / 24
        const a = t * Math.PI * 2.4
        points.push(new THREE.Vector3(Math.sin(a) * (0.5 + t * 0.2), 1.15 - t * 0.7 + Math.sin(a * 2) * 0.05, -0.2 - t * 0.7 + Math.cos(a) * 0.3))
      }
      const curve = new THREE.CatmullRomCurve3(points)
      g.add(mesh(new THREE.TubeGeometry(curve, 48, 0.055, 8, false), color, glow))
      g.add(at(mesh(new THREE.ConeGeometry(0.1, 0.22, 6), color2), points[24].x, points[24].y, points[24].z))
      break
    }
    case 'scarf': {
      g.add(at(mesh(new THREE.TorusGeometry(0.34, 0.09, 10, 24), color), 0, 1.3, 0.0).rotateX(Math.PI / 2))
      const tail = at(mesh(new THREE.BoxGeometry(0.16, 0.5, 0.04), color2), 0.2, 1.0, 0.4)
      tail.rotation.z = 0.12
      g.add(tail)
      break
    }
    case 'backring': {
      // A large ring standing behind the back, in the gold of a finished cycle.
      g.add(at(mesh(new THREE.TorusGeometry(0.62, 0.05, 10, 36), color, glow), 0, 0.88, -0.62))
      break
    }
    case 'orbit': {
      // Three broad rings round the waist and hips, each tilted a little, all well below the chin.
      for (let i = 0; i < 3; i += 1) {
        const ring = at(mesh(new THREE.TorusGeometry(0.86 + i * 0.06, 0.05, 6, 30), color, true, { transparent: true, opacity: 0.9 }), 0, 0.42 + i * 0.24, 0)
        ring.rotation.set(Math.PI / 2 + (i - 1) * 0.16, 0, (i - 1) * 0.14)
        g.add(ring)
      }
      break
    }
    case 'pickaxe': {
      // A wooden haft across the back with a steel pick: a double-ended head with curved points.
      const axe = new THREE.Group()
      axe.position.set(-0.12, 0.95, -0.54)
      axe.rotation.z = -0.55
      axe.add(mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.1, 10), '#8a5a2a'))
      axe.add(at(mesh(new THREE.BoxGeometry(0.16, 0.12, 0.1), color), 0, 0.5, 0))
      for (const s of [-1, 1]) {
        const point = at(mesh(new THREE.ConeGeometry(0.065, 0.36, 8), color), s * 0.24, 0.47, 0)
        point.rotation.z = -s * (Math.PI / 2 + 0.25)
        axe.add(point)
      }
      g.add(axe)
      break
    }
    case 'diamonds': {
      for (let i = 0; i < 6; i += 1) {
        const a = (i / 6) * Math.PI * 2
        const gem = at(mesh(new THREE.OctahedronGeometry(0.1), color, true), Math.sin(a) * 0.74, 0.7 + (i % 3) * 0.28, Math.cos(a) * 0.62)
        gem.rotation.y = a
        g.add(gem)
      }
      break
    }
    case 'key': {
      g.add(at(mesh(new THREE.TorusGeometry(0.07, 0.04, 6, 14), color, true), 0.12, 0.8, 0.43))
      g.add(at(mesh(new THREE.BoxGeometry(0.025, 0.2, 0.02), color, true), 0.12, 0.64, 0.43))
      g.add(at(mesh(new THREE.BoxGeometry(0.07, 0.03, 0.02), color, true), 0.15, 0.56, 0.43))
      g.add(at(mesh(new THREE.BoxGeometry(0.05, 0.03, 0.02), color, true), 0.145, 0.62, 0.43))
      break
    }
    default:
      return buildDrop3(def, head)
  }
  return g
}
