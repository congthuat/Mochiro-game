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
  /** Cockpit camera: the head and everything worn on it step aside so the
      driver's own head never blocks the road; arms, hands and the pet stay. */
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

  // The pet rides shotgun, mirrored across the cabin from the driver.
  let pet: THREE.Group | null = null
  let petId: PetId | null = null
  if (look.pet) {
    petId = look.pet as PetId
    pet = buildPetObject(petId)
    const petScale = Math.min(0.62, fit.scale + 0.08)
    pet.scale.setScalar(petScale)
    pet.position.set(-2 * cabin.wheel.x, cabin.cushionY - fit.hips.y + (isAnimal(petId) ? 0.02 : 0.3), 0.08)
    group.add(pet)
  }

  // Everything that would sit between the cockpit camera and the road. The eye
  // now sits ~1.1 m behind the wheel (driver-look.ts cockpitCamera), well
  // behind the driver's back, so hiding only the head would leave the torso,
  // legs, cape and seat-back filling the frame. The rig's meshes are separate
  // per body part, so the torso/legs/head and everything hung on them step
  // aside and only the arms — hands on the wheel — stay, plus the pet.
  let cockpit = false
  const applyCockpit = (): void => {
    avatar.root.traverse((o) => {
      const mesh = o as THREE.Mesh
      const bodyPart = !!mesh.isMesh && /_(head|body|legleft|legright|cape)$/i.test(o.name)
      const shell = /^costume:shell:.*_(head|body|legleft|legright|cape)$/i.test(o.name)
      const torsoGear =
        o.name === 'persona:head' || o.name === 'persona:hips' || o.name === 'persona:spine' || o.name === 'persona:chest' ||
        o.name.startsWith('gear:') || /^persona:(print-|backpack|keys|shirt-collar|kit-collar|cap|glasses|quiff|curls|spikes|ezgi-curls)/.test(o.name)
      if (bodyPart || shell || torsoGear) o.visible = !cockpit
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
      applyCockpit()
    },
    update: (dt, pose) => {
      avatar.updateDriver(dt, pose)
      if (pet && petId) animatePet(pet, petId, pose.time, dt)
    },
    dispose: () => {
      avatar.dispose()
      if (pet) disposePet(pet)
      group.clear()
    },
  }
}
