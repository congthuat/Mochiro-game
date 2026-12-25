// Looks from the shop: a trail behind the runner and a pet beside them. They are decoration only
// (no hitbox, no effect on the run) and they are drawn with a handful of cheap meshes, so they cost
// next to nothing on a phone.
import * as THREE from 'three'
import { animatePet, buildPetObject, disposePet, isAnimal, type PetId } from './pets'

export type TrailId = 'trail_blocks' | 'trail_stable' | 'trail_gold' | 'trail_neon' | 'trail_petals' | 'trail_commits' | 'trail_peg' | 'trail_lotus' | 'trail_rings' | 'trail_chains' | 'trail_bolts' | 'trail_stardust' | 'trail_embers' | 'trail_neonsign' | 'trail_lantern'
export type { PetId } from './pets'
export interface LooksEquip {
  trail: TrailId | null
  pet: PetId | null
}

const TRAILS: Record<TrailId, { color: number; additive: boolean; shape: 'box' | 'sphere' }> = {
  trail_blocks: { color: 0x4da3ff, additive: false, shape: 'box' }, // chain blocks
  trail_stable: { color: 0x2fe08a, additive: true, shape: 'sphere' }, // a USDC-green glow
  trail_gold: { color: 0xffc233, additive: false, shape: 'sphere' }, // a ribbon of gold
  trail_neon: { color: 0x19e3ff, additive: true, shape: 'box' }, // a neon circuit (season reward)
  trail_petals: { color: 0xff9ec4, additive: false, shape: 'sphere' }, // Mochiro costume set: rice-cake petals
  trail_commits: { color: 0x2fcb70, additive: true, shape: 'box' }, // Arc Builder costume set: a stream of commits
  trail_peg: { color: 0x2775ca, additive: false, shape: 'box' }, // USDC Stable costume set: a 1:1 ribbon
  trail_lotus: { color: 0xff7fa8, additive: false, shape: 'sphere' }, // Viet Arc costume set: lotus petals
  trail_rings: { color: 0x9fe3c4, additive: true, shape: 'sphere' }, // Circle costume set: drifting rings
  trail_chains: { color: 0xf5b400, additive: false, shape: 'box' }, // Chain Culture costume set: chain links
  trail_bolts: { color: 0xffd23a, additive: true, shape: 'box' }, // Speed Lab costume set: lightning bolts
  trail_stardust: { color: 0xb79be8, additive: true, shape: 'sphere' }, // Cosmos costume set: stardust
  trail_embers: { color: 0xff7a3d, additive: true, shape: 'sphere' }, // Myth and Legend costume set: embers
  trail_neonsign: { color: 0xff4fa5, additive: true, shape: 'box' }, // City Night costume set: neon tubes
  trail_lantern: { color: 0xffb03a, additive: true, shape: 'sphere' }, // Tet 2027 event: glowing paper lanterns
}

const TRAIL_COUNT = 36
const TRAIL_LIFE = 0.7

export class LooksLayer {
  readonly group = new THREE.Group()
  private trail: THREE.InstancedMesh | null = null
  private trailId: TrailId | null = null
  private ages = new Float32Array(TRAIL_COUNT).fill(Infinity)
  private px = new Float32Array(TRAIL_COUNT)
  private py = new Float32Array(TRAIL_COUNT)
  private pz = new Float32Array(TRAIL_COUNT)
  private spin = new Float32Array(TRAIL_COUNT)
  private next = 0
  private spawnClock = 0
  private petId: PetId | null = null
  private pet: THREE.Object3D | null = null
  private petPos = new THREE.Vector3()
  private time = 0
  private readonly matrix = new THREE.Matrix4()
  private readonly quat = new THREE.Quaternion()
  private readonly euler = new THREE.Euler()
  private readonly scale = new THREE.Vector3()
  private readonly position = new THREE.Vector3()

  constructor() {
    this.group.visible = false
  }

  /** Swaps in whatever the player has equipped (null = nothing in that slot). */
  set(equip: LooksEquip): void {
    if (equip.trail !== this.trailId) this.buildTrail(equip.trail)
    if (equip.pet !== this.petId) this.buildPet(equip.pet)
  }

  private buildTrail(id: TrailId | null): void {
    if (this.trail) {
      this.group.remove(this.trail)
      this.trail.geometry.dispose()
      ;(this.trail.material as THREE.Material).dispose()
      this.trail = null
    }
    this.trailId = id
    this.ages.fill(Infinity)
    if (!id) return
    const spec = TRAILS[id]
    const geometry = spec.shape === 'box' ? new THREE.BoxGeometry(0.2, 0.2, 0.2) : new THREE.SphereGeometry(0.13, 10, 8)
    const material = new THREE.MeshBasicMaterial({
      color: spec.color,
      transparent: spec.additive,
      opacity: spec.additive ? 0.85 : 1,
      blending: spec.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      depthWrite: false,
    })
    this.trail = new THREE.InstancedMesh(geometry, material, TRAIL_COUNT)
    this.trail.frustumCulled = false
    this.trail.count = TRAIL_COUNT
    // Park every instance out of sight until it is spawned.
    this.scale.set(0, 0, 0)
    for (let i = 0; i < TRAIL_COUNT; i++) {
      this.matrix.compose(this.position.set(0, -50, 0), this.quat.identity(), this.scale)
      this.trail.setMatrixAt(i, this.matrix)
    }
    this.group.add(this.trail)
  }

  private buildPet(id: PetId | null): void {
    if (this.pet) {
      this.group.remove(this.pet)
      disposePet(this.pet)
      this.pet = null
    }
    this.petId = id
    if (!id) return
    const pet = buildPetObject(id)
    this.pet = pet
    this.group.add(pet)
    this.petPos.set(0, -50, 0)
  }

  /** Called every frame of a run: `dz` is how far the world scrolled towards the camera. */
  update(dt: number, dz: number, avatar: THREE.Vector3): void {
    this.time += dt
    if (this.trail) this.updateTrail(dt, dz, avatar)
    if (this.pet) this.updatePet(dt, avatar)
  }

  private updateTrail(dt: number, dz: number, avatar: THREE.Vector3): void {
    const trail = this.trail
    if (!trail) return
    this.spawnClock += dt
    while (this.spawnClock > 0.022) {
      this.spawnClock -= 0.022
      const i = this.next
      this.next = (this.next + 1) % TRAIL_COUNT
      this.ages[i] = 0
      this.px[i] = avatar.x + (Math.random() - 0.5) * 0.45
      this.py[i] = avatar.y + 0.25 + Math.random() * 0.7
      this.pz[i] = avatar.z + 0.35
      this.spin[i] = Math.random() * Math.PI
    }
    for (let i = 0; i < TRAIL_COUNT; i++) {
      this.ages[i] += dt
      const t = this.ages[i] / TRAIL_LIFE
      if (t >= 1) {
        this.scale.set(0, 0, 0)
        this.matrix.compose(this.position.set(0, -50, 0), this.quat.identity(), this.scale)
      } else {
        this.pz[i] += dz
        const size = (1 - t) * (0.6 + 0.4 * Math.sin(t * Math.PI))
        this.scale.set(size, size, size)
        this.euler.set(this.spin[i] + this.time * 2, this.spin[i] * 1.7 + this.time * 3, 0)
        this.quat.setFromEuler(this.euler)
        this.position.set(this.px[i], this.py[i], this.pz[i])
        this.matrix.compose(this.position, this.quat, this.scale)
      }
      trail.setMatrixAt(i, this.matrix)
    }
    trail.instanceMatrix.needsUpdate = true
  }

  private updatePet(dt: number, avatar: THREE.Vector3): void {
    const pet = this.pet
    if (!pet) return
    const animal = this.petId !== null && isAnimal(this.petId)
    // Coin and cube float at the runner's shoulder, bobbing. An animal runs on the ground beside them,
    // hopping with every stride (the balloon whale floats a little higher), and faces the way they run.
    const bob = Math.sin(this.time * 4.2) * 0.1
    const hop = Math.abs(Math.sin(this.time * 7)) * 0.14
    const lift = !animal ? 1.55 + bob : this.petId === 'pet_whale' ? 0.95 + bob : hop
    const target = this.position.set(avatar.x + (animal ? 1.0 : 0.95), avatar.y + lift, avatar.z - (animal ? 0.15 : 0.1))
    if (this.petPos.y < -40) this.petPos.copy(target)
    const k = 1 - Math.exp(-9 * dt)
    this.petPos.lerp(target, k)
    pet.position.copy(this.petPos)
    if (animal) {
      // Hops are quick: follow them exactly instead of smoothing them away.
      pet.position.y = target.y
      pet.rotation.y = Math.PI
    }
    animatePet(pet, this.petId as PetId, this.time, dt)
  }

  dispose(): void {
    this.buildTrail(null)
    this.buildPet(null)
  }
}
