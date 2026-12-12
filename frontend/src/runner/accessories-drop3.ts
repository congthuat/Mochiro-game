// The 3D pieces of Drop 3 and the City Night set: headbands, helmets of old, wings, a skateboard,
// a quiver, planets. Same rules as accessories.ts: a handful of primitives each, bind-pose units,
// hats clear of the eyes.
import * as THREE from 'three'
import type { AccessoryDef, AccessoryKind } from './costumes'
import { at, brim, crownProfile, lathe, mesh, type HeadFit } from './accessory-kit'

/** The pieces here that sit on the head (the rest follow the chest). */
export const DROP3_HEAD_KINDS: Set<AccessoryKind> = new Set(['headband', 'kabuto', 'tricorn', 'hood'])

export function buildDrop3(def: AccessoryDef, head: HeadFit): THREE.Object3D {
  const g = new THREE.Group()
  g.name = `costume:${def.kind}`
  const { color, color2 = '#ffffff', glow = false } = def
  const base = head.top - 0.46

  switch (def.kind) {
    case 'headband': {
      g.add(at(mesh(new THREE.TorusGeometry(head.rx * 0.97, 0.05, 8, 30), color, glow), 0, head.cy + 0.2, 0.02).rotateX(Math.PI / 2))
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
      // A samurai helmet: a ridged bowl, a flared neck guard and two gold horns on the brow.
      const rim = head.cy + 0.09
      const r = head.rx * 1.12
      g.add(at(mesh(lathe(crownProfile(r, head.top + 0.1 - rim, 1.03)), color, false, { side: THREE.DoubleSide }), 0, rim, 0.02))
      g.add(at(mesh(brim(r * 1.1), color), 0, rim + 0.01, 0.22))
      const guard = at(mesh(new THREE.CylinderGeometry(r * 1.02, r * 1.3, 0.3, 24, 1, true, Math.PI * 0.55, Math.PI * 0.9), color, false, { side: THREE.DoubleSide }), 0, rim - 0.14, -0.04)
      g.add(guard)
      for (const s of [-1, 1]) {
        const horn = at(mesh(new THREE.ConeGeometry(0.06, 0.36, 8), color2), s * 0.22, head.top - 0.08, r * 0.82)
        horn.rotation.set(-0.35, 0, -s * 0.55)
        g.add(horn)
      }
      g.add(at(mesh(new THREE.SphereGeometry(0.07, 8, 6), color2), 0, rim + 0.28, r * 0.97))
      break
    }
    case 'tricorn': {
      // A pirate's tricorn: a low crown inside three turned-up brims.
      const rim = head.cy + 0.08
      g.add(at(mesh(lathe(crownProfile(head.rx * 1.1, head.top + 0.04 - rim, 0.98)), color, false, { side: THREE.DoubleSide }), 0, rim, 0.02))
      for (let i = 0; i < 3; i += 1) {
        const a = (i / 3) * Math.PI * 2 + Math.PI
        const wing = at(mesh(new THREE.BoxGeometry(0.78, 0.06, 0.5), color), Math.sin(a) * 0.46, rim + 0.15, Math.cos(a) * 0.46)
        wing.rotation.y = a
        wing.rotation.x = -0.3
        g.add(wing)
      }
      g.add(at(mesh(new THREE.CircleGeometry(0.075, 12), color2), 0, rim + 0.26, head.rx * 1.1 + 0.05).rotateX(-0.2))
      break
    }
    case 'hood': {
      // A pulled-up hood: a soft shell that stops above the eyes, a drape down the back, a light edge round the face.
      const rim = head.cy + 0.07
      const r = head.rx * 1.18
      g.add(at(mesh(lathe(crownProfile(r, head.top + 0.14 - rim, 1.06)), color, false, { side: THREE.DoubleSide }), 0, rim, -0.04))
      g.add(at(mesh(new THREE.CylinderGeometry(r * 1.0, r * 0.74, 0.42, 26, 1, true, Math.PI * 0.5, Math.PI), color, false, { side: THREE.DoubleSide }), 0, rim - 0.19, -0.04))
      // The point of the hood, folding back from the top.
      const point = at(mesh(new THREE.ConeGeometry(0.2, 0.4, 12), color), 0, head.top - 0.16, -r * 0.95)
      point.rotation.x = -1.5
      g.add(point)
      // The light trim along the front edge, round the face.
      g.add(at(mesh(new THREE.CylinderGeometry(r * 1.0, r * 1.0, 0.07, 28, 1, true, -Math.PI * 0.5, Math.PI), color2, glow, { side: THREE.DoubleSide }), 0, rim + 0.02, -0.04))
      break
    }
    case 'medal': {
      g.add(at(mesh(new THREE.TorusGeometry(0.16, 0.04, 6, 14, Math.PI * 1.5), color2), 0, 1.2, 0.41).rotateZ(Math.PI * 0.75))
      g.add(at(mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.03, 16), color, true), 0, 0.88, 0.43).rotateX(Math.PI / 2))
      break
    }
    case 'skateboard': {
      // A board slung diagonally across the back: rounded deck, grip tape, trucks and four wheels.
      const board = new THREE.Group()
      board.position.set(0.04, 0.85, -0.56)
      board.rotation.z = 0.55
      const deck = mesh(new THREE.CapsuleGeometry(0.15, 0.62, 6, 14), color)
      deck.scale.set(1, 1, 0.2)
      board.add(deck)
      const grip = mesh(new THREE.CapsuleGeometry(0.115, 0.6, 4, 12), color2)
      grip.scale.set(1, 1, 0.1)
      grip.position.z = -0.036
      board.add(grip)
      for (const y of [-0.34, 0.34]) {
        board.add(at(mesh(new THREE.BoxGeometry(0.28, 0.035, 0.035), '#c4c9d4'), 0, y, 0.07))
        for (const x of [-0.15, 0.15]) {
          const wheel = at(mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 12), '#f4f4f8'), x, y, 0.09)
          wheel.rotation.z = Math.PI / 2
          board.add(wheel)
        }
      }
      g.add(board)
      break
    }
    case 'wings': {
      // Two real wings: a bone and two rows of rounded feathers fanning out and up.
      const feather = (length: number, width: number): THREE.BufferGeometry => {
        const shape = new THREE.Shape()
        shape.moveTo(0, -width * 0.4)
        shape.quadraticCurveTo(length * 0.7, -width * 0.7, length, 0)
        shape.quadraticCurveTo(length * 0.7, width * 0.7, 0, width * 0.4)
        shape.closePath()
        return new THREE.ShapeGeometry(shape, 8)
      }
      for (const s of [-1, 1]) {
        const wing = new THREE.Group()
        wing.position.set(s * 0.22, 1.0, -0.46)
        wing.scale.set(s * 1.3, 1.3, 1.3)
        // The long flight feathers.
        for (let i = 0; i < 6; i += 1) {
          const f = mesh(feather(0.95 - i * 0.07, 0.2), color, true, { side: THREE.DoubleSide })
          f.rotation.z = -0.25 + i * 0.2
          f.position.z = -0.002 * i
          wing.add(f)
        }
        // A shorter row in front, in the second colour.
        for (let i = 0; i < 5; i += 1) {
          const f = mesh(feather(0.5 - i * 0.04, 0.17), color2, glow, { side: THREE.DoubleSide })
          f.rotation.z = 0.0 + i * 0.22
          f.position.set(0.04, 0.02, 0.01)
          wing.add(f)
        }
        g.add(wing)
      }
      break
    }
    case 'antenna': {
      g.add(at(mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.05, 14), color2), 0.0, head.top - 0.01, 0.0))
      g.add(at(mesh(new THREE.CylinderGeometry(0.037, 0.037, 0.34, 8), color2), 0.0, head.top + 0.1, 0.0))
      g.add(at(mesh(new THREE.SphereGeometry(0.1, 12, 10), color, true), 0.0, head.top + 0.3, 0.0))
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
      // A leather quiver on a strap across the chest, three fletched arrows out of the top.
      const tube = new THREE.Group()
      tube.position.set(0.2, 0.92, -0.52)
      tube.rotation.z = 0.4
      tube.add(mesh(new THREE.CylinderGeometry(0.13, 0.1, 0.72, 14), color))
      tube.add(at(mesh(new THREE.TorusGeometry(0.125, 0.04, 6, 16), color2), 0, 0.34, 0).rotateX(Math.PI / 2))
      tube.add(at(mesh(new THREE.TorusGeometry(0.105, 0.04, 6, 16), color2), 0, -0.3, 0).rotateX(Math.PI / 2))
      for (const [i, dx] of [-0.05, 0.0, 0.05].entries()) {
        const arrow = new THREE.Group()
        arrow.position.set(dx, 0.5, 0)
        arrow.rotation.z = (i - 1) * 0.12
        arrow.add(mesh(new THREE.CylinderGeometry(0.037, 0.037, 0.4, 6), '#e9d9b0'))
        for (const sx of [-1, 1]) arrow.add(at(mesh(new THREE.BoxGeometry(0.05, 0.1, 0.01), '#d9342b'), sx * 0.025, 0.17, 0))
        tube.add(arrow)
      }
      g.add(tube)
      const strap = at(mesh(new THREE.BoxGeometry(0.06, 1.1, 0.03), color2), 0.0, 0.92, -0.455)
      strap.rotation.z = -0.62
      g.add(strap)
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
