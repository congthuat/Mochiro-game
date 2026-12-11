// Pets from the shop. Two are objects that float beside the runner (Mini Coin, Mochi Node); ten are
// little animals that run beside them, built from a few spheres and cones each (under 300 vertices).
// They are decoration only: no hitbox, no effect on the run.
import * as THREE from 'three'

export type ObjectPetId = 'pet_coin' | 'pet_node'
export type AnimalPetId = 'pet_cat' | 'pet_dog' | 'pet_bunny' | 'pet_fox' | 'pet_panda' | 'pet_duck' | 'pet_penguin' | 'pet_dragon' | 'pet_whale' | 'pet_mochi'
export type PetId = ObjectPetId | AnimalPetId

export const ANIMAL_IDS: AnimalPetId[] = ['pet_cat', 'pet_dog', 'pet_bunny', 'pet_fox', 'pet_panda', 'pet_duck', 'pet_penguin', 'pet_dragon', 'pet_whale', 'pet_mochi']
export const isAnimal = (id: string): id is AnimalPetId => (ANIMAL_IDS as string[]).includes(id)

const paint = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.7, emissive: color, emissiveIntensity: 0.22, ...extra })

function ball(radius: number, color: number, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 14, 10), paint(color))
  mesh.position.set(x, y, z)
  mesh.scale.set(sx, sy, sz)
  return mesh
}

function cone(radius: number, height: number, color: number, x: number, y: number, z: number, rx = 0, rz = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.ConeGeometry(radius, height, 10), paint(color))
  mesh.position.set(x, y, z)
  mesh.rotation.set(rx, 0, rz)
  return mesh
}

/** The face every animal shares: two eyes (named so they can blink) and a nose. Looks down +z. */
function face(group: THREE.Group, y: number, z: number, spread: number, nose = 0x2a2230): void {
  const eyes = new THREE.Group()
  eyes.name = 'eyes'
  for (const s of [-1, 1]) {
    eyes.add(ball(0.035, 0x1b1a24, s * spread, y, z))
    eyes.add(ball(0.012, 0xffffff, s * spread + 0.012, y + 0.014, z + 0.028))
  }
  group.add(eyes)
  group.add(ball(0.028, nose, 0, y - 0.05, z + 0.012))
}

/** A round animal: body, head, four feet and a tail (named so it can wag). */
function animal(body: number, belly: number | null, headY = 0.43): THREE.Group {
  const g = new THREE.Group()
  g.add(ball(0.22, body, 0, 0.25, 0, 1, 0.92, 1.1))
  if (belly !== null) g.add(ball(0.16, belly, 0, 0.22, 0.1, 1, 0.9, 0.8))
  g.add(ball(0.19, body, 0, headY, 0.12))
  for (const x of [-0.11, 0.11]) {
    g.add(ball(0.07, body, x, 0.05, 0.12, 1, 0.8, 1.2))
    g.add(ball(0.07, body, x, 0.05, -0.12, 1, 0.8, 1.2))
  }
  return g
}

function buildAnimal(id: AnimalPetId): THREE.Group {
  switch (id) {
    case 'pet_cat': {
      const g = animal(0xf0a04b, 0xffe2b8)
      g.add(cone(0.07, 0.15, 0xf0a04b, -0.11, 0.62, 0.1), cone(0.07, 0.15, 0xf0a04b, 0.11, 0.62, 0.1))
      face(g, 0.45, 0.3, 0.075, 0xe86f8a)
      const tail = ball(0.05, 0xf0a04b, 0, 0.3, -0.32, 1, 1, 2.6)
      tail.name = 'tail'
      g.add(tail)
      return g
    }
    case 'pet_dog': {
      const g = animal(0xb8803f, 0xf3dcae)
      for (const s of [-1, 1]) g.add(ball(0.07, 0x7a4c22, s * 0.19, 0.4, 0.1, 0.8, 1.6, 0.9))
      g.add(ball(0.08, 0xf3dcae, 0, 0.4, 0.27, 1, 0.8, 0.9))
      face(g, 0.47, 0.3, 0.08)
      const tail = ball(0.045, 0xb8803f, 0, 0.36, -0.28, 1, 2.2, 1)
      tail.name = 'tail'
      g.add(tail)
      return g
    }
    case 'pet_bunny': {
      const g = animal(0xfdf6f0, null)
      for (const s of [-1, 1]) g.add(ball(0.055, 0xfdf6f0, s * 0.075, 0.74, 0.08, 1, 3.1, 0.8), ball(0.03, 0xffb6c8, s * 0.075, 0.74, 0.1, 1, 3, 0.5))
      face(g, 0.45, 0.3, 0.075, 0xff8fa8)
      const tail = ball(0.07, 0xffffff, 0, 0.27, -0.27)
      tail.name = 'tail'
      g.add(tail)
      return g
    }
    case 'pet_fox': {
      const g = animal(0xe8742a, 0xfff1de)
      g.add(cone(0.07, 0.17, 0xe8742a, -0.11, 0.63, 0.1), cone(0.07, 0.17, 0xe8742a, 0.11, 0.63, 0.1))
      face(g, 0.45, 0.3, 0.075)
      const tail = new THREE.Group()
      tail.name = 'tail'
      tail.add(ball(0.09, 0xe8742a, 0, 0, 0, 1, 1, 2.2), ball(0.06, 0xffffff, 0, 0, -0.17, 1, 1, 1.4))
      tail.position.set(0, 0.3, -0.34)
      g.add(tail)
      return g
    }
    case 'pet_panda': {
      const g = animal(0xfafafa, null)
      for (const s of [-1, 1]) {
        g.add(ball(0.065, 0x22222a, s * 0.14, 0.6, 0.08))
        g.add(ball(0.05, 0x22222a, s * 0.075, 0.455, 0.29, 1, 1.4, 0.4))
        g.add(ball(0.07, 0x22222a, s * 0.2, 0.25, 0.06, 0.8, 1.6, 0.9))
      }
      face(g, 0.45, 0.3, 0.075)
      const tail = ball(0.05, 0x22222a, 0, 0.27, -0.25)
      tail.name = 'tail'
      g.add(tail)
      return g
    }
    case 'pet_duck': {
      const g = animal(0xffd23a, null, 0.45)
      g.add(ball(0.04, 0xffd23a, 0, 0.5, -0.07, 1, 1.4, 1.4))
      const beak = cone(0.05, 0.1, 0xff8a2a, 0, 0.42, 0.32, Math.PI / 2)
      g.add(beak)
      face(g, 0.49, 0.29, 0.08, 0xff8a2a)
      for (const s of [-1, 1]) g.add(ball(0.09, 0xf4c21e, s * 0.2, 0.27, 0, 0.5, 1.2, 1.3))
      const tail = cone(0.07, 0.12, 0xffd23a, 0, 0.32, -0.27, -Math.PI / 2.4)
      tail.name = 'tail'
      g.add(tail)
      return g
    }
    case 'pet_penguin': {
      const g = animal(0x2b3350, 0xffffff, 0.46)
      g.add(cone(0.05, 0.09, 0xff9a2a, 0, 0.44, 0.31, Math.PI / 2))
      face(g, 0.5, 0.29, 0.075, 0xff9a2a)
      for (const s of [-1, 1]) g.add(ball(0.07, 0x2b3350, s * 0.23, 0.25, 0, 0.5, 1.6, 1))
      for (const x of [-0.08, 0.08]) g.add(ball(0.06, 0xff9a2a, x, 0.03, 0.14, 1.2, 0.5, 1.5))
      return g
    }
    case 'pet_dragon': {
      const g = animal(0x52c878, 0xcdf3a8)
      g.add(cone(0.035, 0.12, 0xffe08a, -0.07, 0.62, 0.1), cone(0.035, 0.12, 0xffe08a, 0.07, 0.62, 0.1))
      for (const s of [-1, 1]) g.add(cone(0.11, 0.2, 0x3aa65f, s * 0.2, 0.36, -0.1, 0, s * -1.2))
      face(g, 0.45, 0.3, 0.075, 0x1d6b3b)
      const tail = cone(0.07, 0.3, 0x52c878, 0, 0.27, -0.3, -Math.PI / 2.2)
      tail.name = 'tail'
      g.add(tail)
      return g
    }
    case 'pet_whale': {
      // A balloon whale: it floats, so it has no feet.
      const g = new THREE.Group()
      g.add(ball(0.26, 0x4da3ff, 0, 0.4, 0, 1, 0.9, 1.35))
      g.add(ball(0.2, 0xdff1ff, 0, 0.34, 0.05, 1, 0.8, 1.3))
      const tail = cone(0.1, 0.2, 0x4da3ff, 0, 0.46, -0.42, -Math.PI / 2.3)
      tail.name = 'tail'
      g.add(tail)
      face(g, 0.44, 0.285, 0.12, 0x2a2230)
      for (const x of [-1, 1]) g.add(ball(0.09, 0x3b8fe6, x * 0.27, 0.32, 0.06, 0.4, 0.22, 0.75))
      const spout = ball(0.035, 0xbfe9ff, 0, 0.74, 0.1)
      spout.name = 'spout'
      g.add(spout)
      return g
    }
    default: {
      // Mochi: a soft pink rice cake with a sleepy face.
      const g = new THREE.Group()
      g.add(ball(0.27, 0xffc2d9, 0, 0.27, 0, 1.1, 0.85, 1.1))
      g.add(ball(0.2, 0xffe2ee, 0, 0.12, 0.02, 1.2, 0.35, 1.1))
      face(g, 0.32, 0.25, 0.1, 0xe86f8a)
      for (const s of [-1, 1]) g.add(ball(0.045, 0xff9ec4, s * 0.17, 0.27, 0.24, 1, 0.6, 0.3))
      const leaf = cone(0.04, 0.12, 0x6ccf7a, 0, 0.55, 0, 0, 0.3)
      leaf.name = 'tail'
      g.add(leaf)
      return g
    }
  }
}

/** A pet as an object to put in a scene. Animals face +z (the way the runner looks is turned by the caller). */
export function buildPetObject(id: PetId): THREE.Group {
  const pet = new THREE.Group()
  if (id === 'pet_coin') {
    // Mini Coin: a small gold coin, edge-on to the camera, spinning.
    const coin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.24, 0.07, 28),
      new THREE.MeshStandardMaterial({ color: 0xffc233, emissive: 0xb36b00, emissiveIntensity: 0.55, metalness: 0.7, roughness: 0.3 })
    )
    coin.rotation.x = Math.PI / 2
    const face = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.02, 8, 24), new THREE.MeshBasicMaterial({ color: 0xfff1b0 }))
    face.position.z = 0.04
    const holder = new THREE.Group()
    holder.add(coin, face)
    holder.name = 'spinner'
    pet.add(holder)
  } else if (id === 'pet_node') {
    // Mochi Node: a glowing validator cube with a smaller one turning inside it.
    const shell = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(0.4, 0.4, 0.4)), new THREE.LineBasicMaterial({ color: 0x6fe6ff }))
    const core = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), new THREE.MeshBasicMaterial({ color: 0x2f8fff }))
    core.name = 'core'
    shell.name = 'spinner'
    pet.add(shell, core)
  } else {
    const animal = buildAnimal(id)
    pet.add(animal)
    // Every animal is brought to the same size, about 0.27 of a hero's height, whatever it was modelled at.
    const box = new THREE.Box3().setFromObject(animal)
    const height = Math.max(0.01, box.max.y - box.min.y)
    pet.scale.setScalar((id === 'pet_whale' ? 0.52 : 0.46) / height)
  }
  return pet
}

/** Frees what a pet object made. */
export function disposePet(pet: THREE.Object3D): void {
  pet.traverse((object) => {
    const mesh = object as THREE.Mesh
    if (mesh.isMesh || (object as THREE.LineSegments).isLineSegments) {
      mesh.geometry?.dispose()
      const material = mesh.material as THREE.Material | THREE.Material[]
      if (Array.isArray(material)) material.forEach((m) => m.dispose())
      else material?.dispose()
    }
  })
}

/** Moves the parts of a pet that move on their own: the coin and the cube turn, an animal wags and blinks. */
export function animatePet(pet: THREE.Object3D, id: PetId, time: number, dt: number): void {
  if (!isAnimal(id)) {
    const spinner = pet.getObjectByName('spinner')
    if (spinner) spinner.rotation.y += dt * (id === 'pet_coin' ? 3.2 : 1.6)
    const core = pet.getObjectByName('core')
    if (core) {
      core.rotation.x += dt * 2.4
      core.rotation.y += dt * 1.9
    }
    return
  }
  const tail = pet.getObjectByName('tail')
  if (tail) tail.rotation.y = Math.sin(time * 9) * 0.5
  const eyes = pet.getObjectByName('eyes')
  // A blink every three seconds or so.
  if (eyes) eyes.scale.y = time % 3.1 < 0.12 ? 0.1 : 1
  const spout = pet.getObjectByName('spout')
  if (spout) spout.position.y = 0.74 + Math.abs(Math.sin(time * 3)) * 0.1
}
