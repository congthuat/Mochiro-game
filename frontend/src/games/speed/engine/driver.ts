// The driver in the seat: the player's own hero (or a bot's / a remote player's),
// wearing their wardrobe, hands on the wheel, pet in the passenger seat.
//
// The hero is the runner's ModelAvatar — same rig, persona, costume and accessory
// dressing — posed seated by ModelAvatar.updateDriver. It is scaled to the car's
// measured cabin (driver-look.ts fitDriver) so the head and whatever is on it stay
// under the glass in every car. Six drivers share the cached rig geometry and
// textures; each clone owns only its materials, like the runner's heroes.
import * as THREE from 'three'
import { ModelAvatar, type DriverPose } from '../../../runner/model'
import { CHARACTERS, type CharacterId } from '../../../runner/config'
import { COSTUME_BY_ID } from '../../../runner/costumes'
import { piecesOf } from '../../../runner/accessory-pieces'
import { animatePet, buildPetObject, disposePet, isAnimal, type PetId } from '../../../runner/pets'
import { cleanDriverLook, fitDriver, heroRigFit, RIG_HIPS_Y, type Cabin, type DriverLook } from './driver-look'

export type { DriverPose }

export interface Driver {
  group: THREE.Group
  look: DriverLook
  update: (dt: number, pose: DriverPose) => void
  /** Cockpit camera: the head, torso and pet step aside so nothing of the
      crew blocks the road; only the arms and hands on the wheel stay. */
  setCockpit: (on: boolean) => void
  dispose: () => void
}

/**
 * Builds one seated driver for a car whose cabin was measured. Without a cabin
 * (a model that failed to load, the plain fallback car) there is no seat to sit
 * in, so this returns null and the car drives itself, as before.
 */
export function buildDriver(rawLook: DriverLook, cabin: Cabin | null, opts: { shadows?: boolean } = {}): Driver | null {
  if (!cabin) return null
  const look = cleanDriverLook(rawLook)
  const hero = CHARACTERS[look.hero as CharacterId] ?? CHARACTERS.kai
  const fit = fitDriver(cabin, look, heroRigFit(look.hero))
  const avatar = new ModelAvatar({
    url: hero.model,
    height: hero.modelHeight,
    // The runner faces -z; a car faces +z, and the rig's own forward is +z.
    facing: 0,
    recolor: hero.recolor,
    gear: hero.gear,
    hideNodes: hero.hideNodes,
    persona: hero.persona,
    sleeve: hero.persona ? hero.outfit : undefined,
    costume: look.costume ? COSTUME_BY_ID[look.costume] ?? null : null,
    pieces: piecesOf({ head: look.head ?? undefined, back: look.back ?? undefined, face: look.face ?? undefined }),
  })
  avatar.setShield(false)
  avatar.root.scale.setScalar(fit.scale)
  // The group origin is the hips; the avatar's origin is its feet.
  avatar.root.position.y = -RIG_HIPS_Y * heroRigFit(look.hero) * fit.scale
  const group = new THREE.Group()
  group.position.set(fit.hips.x, fit.hips.y, fit.hips.z)
  group.add(avatar.root)
  // Sam's hand-held USDC coin stays in the runner: both hands belong on the wheel.
  void avatar.ready.then(() =>
    avatar.root.traverse((o) => {
      if (o.name === 'persona:usdc-shield') o.visible = false
    }),
  )
  if (!opts.shadows) {
    // The cabin is small and the car already casts the shadow that matters;
    // six skinned shadow casters are the first thing a phone should not pay for.
    void avatar.ready.then(() => avatar.root.traverse((o) => { o.castShadow = false }))
  }

  // The pet rides shotgun, mirrored across the cabin from the driver. A bike
  // has no passenger seat: the pet rides pillion behind the rider, small and
  // low so it never covers the road or the rider's back. A formula car has no
  // second seat either, so the pet perches behind the headrest.
  let pet: THREE.Group | null = null
  let petId: PetId | null = null
  if (look.pet) {
    petId = look.pet as PetId
    pet = buildPetObject(petId)
    const kind = cabin.kind ?? 'car'
    const petScale = Math.min(kind === 'formula' ? 0.3 : kind === 'moto' ? 0.42 : 0.62, fit.scale + 0.08)
    pet.scale.setScalar(petScale)
    if (kind === 'moto') pet.position.set(0, cabin.cushionY - fit.hips.y + 0.1, -0.62)
    else if (kind === 'formula') pet.position.set(0, cabin.cushionY - fit.hips.y + 0.16, -0.48)
    else pet.position.set(-2 * cabin.wheel.x, cabin.cushionY - fit.hips.y + (isAnimal(petId) ? 0.02 : 0.3), 0.08)
    group.add(pet)
  }

  // Everything that would sit between the cockpit camera and the road. The eye
  // sits at the driver's head (driver-look.ts cockpitCamera), so the torso,
  // legs, cape and the pet in the next seat would fill the frame. The rig's
  // meshes are separate per body part, so they step aside and only the arms —
  // hands on the wheel — stay. The pet still rides in chase cam and garage.
  let cockpit = false
  const applyCockpit = (): void => {
    avatar.root.traverse((o) => {
      // Never touch the runner FX (shield bubble/wireframe, flame, trails,
      // contact shadow) or Sam's coin: they have their own visibility, and
      // blanket-unhiding every mesh on open vehicles put a wireframe shield
      // sphere around the driver in the garage and chase cam.
      for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p.name === 'avatar-fx') return
      if (o.name === 'persona:usdc-shield') return
      const mesh = o as THREE.Mesh
      const bodyPart = !!mesh.isMesh && /_(head|body|legleft|legright|cape)$/i.test(o.name)
      const shell = /^costume:shell:.*_(head|body|legleft|legright|cape)$/i.test(o.name)
      const torsoGear =
        o.name === 'persona:head' || o.name === 'persona:hips' || o.name === 'persona:spine' || o.name === 'persona:chest' ||
        o.name.startsWith('gear:') || o.name.startsWith('costume:') || o.name.startsWith('persona:')
      // Heavy cabs too: the hips sit ~0.19 m behind the wheel and the eye
      // only ~0.35 m behind the hips, so the arms filled the frame and
      // blocked the road (Akari/Daichi cockpit screenshots, 2026-12-23).
      // The dash, wheel and cluster carry the view; the crew steps aside.
      const openVehicle = cabin.kind === 'moto' || cabin.kind === 'formula' || cabin.kind === 'heavy'
      if (openVehicle ? mesh.isMesh : bodyPart || shell || torsoGear) o.visible = !cockpit
    })
  }
  // The model loads after this returns; re-apply once it is here.
  void avatar.ready.then(applyCockpit)

  return {
    group,
    look,
    setCockpit: (on) => {
      if (on === cockpit) return
      cockpit = on
      if (pet) pet.visible = !on
      applyCockpit()
    },
    update: (dt, pose) => {
      avatar.updateDriver(dt, { ...pose, kind: cabin.kind ?? 'car', cruiser: cabin.kind === 'moto' && cabin.wheelRadius > 0.5 })
      if (pet && petId) animatePet(pet, petId, pose.time, dt)
    },
    dispose: () => {
      avatar.dispose()
      if (pet) disposePet(pet)
      group.clear()
    },
  }
}
