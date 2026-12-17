// What makes a garage car this car and not just its model: a small part fixed to it. The models are shared and anyone could
// use them, so the thing that is Mochiro's is what is added: a rice cake's ears, a fish's fin, a skewer of dumplings.
// Sizes are in metres, on the car, with the origin on the ground in the middle of it.
import * as THREE from 'three'
import type { ModelCar } from './car-model'

const matte = (color: number | string): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.05 })
const glossy = (color: number | string): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness: 0.25, metalness: 0.1, emissive: new THREE.Color(color), emissiveIntensity: 0.18 })

function mesh(geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(geometry, material)
  m.position.set(x, y, z)
  return m
}

/** The part for a garage car, or null when it has none. `paint` is the colour the player chose. */
export function signature(car: string, model: ModelCar, paint: string): THREE.Group | null {
  const g = new THREE.Group()
  const top = model.height
  const tint = new THREE.Color(paint)
  const pale = tint.clone().lerp(new THREE.Color(0xffffff), 0.55)
  switch (car) {
    case 'mochi': {
      // The rice cake's two ears, standing on the roof like a bunny's.
      for (const side of [-1, 1]) {
        const ear = mesh(new THREE.CapsuleGeometry(0.13, 0.5, 6, 12), matte(0xfff6f1), side * 0.32, top + 0.32, 0.25)
        ear.rotation.z = -side * 0.2
        const inner = mesh(new THREE.CapsuleGeometry(0.06, 0.36, 4, 8), matte(pale.getHex()), side * 0.32, top + 0.32, 0.37)
        inner.rotation.z = -side * 0.2
        g.add(ear, inner)
      }
      return g
    }
    case 'daifuku': {
      // The filled rice cake: a soft dome on the roof, with a bean on top.
      const dome = mesh(new THREE.SphereGeometry(0.62, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2), matte(0xfff6f1), 0, top - 0.04, -0.1)
      dome.scale.set(1.1, 0.8, 1.5)
      g.add(dome, mesh(new THREE.SphereGeometry(0.15, 10, 8), glossy(tint.getHex()), 0, top + 0.5, -0.1))
      return g
    }
    case 'ramune': {
      // The marble in the neck of the bottle: a glass ball glowing on the spine of the car.
      const marble = mesh(new THREE.SphereGeometry(0.24, 18, 14), new THREE.MeshStandardMaterial({ color: 0x8ff3ff, roughness: 0.1, metalness: 0.2, emissive: 0x19e3ff, emissiveIntensity: 0.8, transparent: true, opacity: 0.85 }), 0, top + 0.12, -model.half * 0.42)
      g.add(marble)
      return g
    }
    case 'taiyaki': {
      // The fish: a fin on the back and a tail fin behind it.
      const fin = mesh(new THREE.ConeGeometry(0.34, 0.9, 4), matte(tint.getHex()), 0, top + 0.28, -0.55)
      fin.scale.set(0.16, 1, 1)
      fin.rotation.x = -0.5
      const tail = mesh(new THREE.ConeGeometry(0.42, 1.0, 4), matte(tint.getHex()), 0, top * 0.62, -model.half - 0.35)
      tail.scale.set(0.16, 1, 1)
      tail.rotation.x = -Math.PI / 2 - 0.2
      g.add(fin, tail)
      return g
    }
    case 'dango': {
      // A skewer of three dumplings, pink, white and green, standing behind the cab.
      const z = -model.half * 0.55
      g.add(mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.5, 6), matte(0xa97c50), 0, top + 0.6, z))
      ;[0xffa8c5, 0xfff6f1, 0x8fd694].forEach((c, i) => g.add(mesh(new THREE.SphereGeometry(0.24, 14, 10), matte(c), 0, top + 0.16 + i * 0.44, z)))
      return g
    }
    default:
      return null
  }
}
