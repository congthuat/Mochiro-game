// Hero fit profile: how big a hero's head, hair and torso really are, in the rig's bind-pose units.
//
// Every hat, cape and pair of wings is modelled once, for a reference hero (REF_FIT). To put one on
// another hero it is wrapped in a "fit" transform that maps the reference head (or torso) onto the
// measured one. That is the same idea as the sockets and proportion profiles big dress-up games
// use: pieces are authored once and the character decides how they sit.
import * as THREE from 'three'
import { findMesh } from './persona'

export interface HeroFit {
  /** The head mesh's bind-pose box: centre and half-sizes. */
  cx: number
  cy: number
  cz: number
  rx: number
  ry: number
  rz: number
  top: number
  /** The highest point of the hair (or the head, when the hero has none) and how far it reaches sideways. */
  hairTop: number
  hairReach: number
  /** The torso's half-width and half-depth at the chest, and the chest's height range. */
  halfW: number
  halfD: number
  minY: number
  maxY: number
}

/** The hero everything is modelled on (Sam). */
export const REF_FIT: HeroFit = {
  cx: 0,
  cy: 1.72,
  cz: 0.023,
  rx: 0.507,
  ry: 0.504,
  rz: 0.509,
  top: 2.224,
  hairTop: 2.224,
  hairReach: 0.509,
  halfW: 0.402,
  halfD: 0.386,
  minY: 0.376,
  maxY: 1.293,
}

const HAIR = ['persona:quiff', 'persona:curls', 'persona:spikes', 'persona:ezgi-curls']

/** The bind-pose box of a node, found through the head bone's holder so the pose does not matter. */
function bindBox(object: THREE.Object3D, holder: THREE.Object3D): THREE.Box3 {
  const world = new THREE.Box3().setFromObject(object)
  const inverse = holder.matrixWorld.clone().invert()
  const local = new THREE.Box3()
  for (const x of [world.min.x, world.max.x]) {
    for (const y of [world.min.y, world.max.y]) {
      for (const z of [world.min.z, world.max.z]) local.expandByPoint(new THREE.Vector3(x, y, z).applyMatrix4(inverse))
    }
  }
  return local
}

/** Measures a dressed hero. Cheap enough to run every time a costume goes on. */
export function measureHeroFit(root: THREE.Object3D): HeroFit {
  const fit: HeroFit = { ...REF_FIT }
  const head = findMesh(root, '_head')
  if (head) {
    head.geometry.computeBoundingBox()
    const box = head.geometry.boundingBox
    if (box) {
      fit.cx = (box.min.x + box.max.x) / 2
      fit.cy = (box.min.y + box.max.y) / 2
      fit.cz = (box.min.z + box.max.z) / 2
      fit.rx = (box.max.x - box.min.x) / 2
      fit.ry = (box.max.y - box.min.y) / 2
      fit.rz = (box.max.z - box.min.z) / 2
      fit.top = box.max.y
      fit.hairTop = box.max.y
      fit.hairReach = Math.max(fit.rx, fit.rz)
    }
  }
  const torso = findMesh(root, '_body')
  if (torso) {
    torso.geometry.computeBoundingBox()
    const box = torso.geometry.boundingBox
    if (box) {
      fit.halfW = Math.max(box.max.x, -box.min.x)
      fit.halfD = Math.max(box.max.z, -box.min.z)
      fit.minY = box.min.y
      fit.maxY = box.max.y
    }
  }
  // Hair stands above and around the head: hats must clear it.
  root.updateWorldMatrix(true, true)
  root.traverse((object) => {
    if (!HAIR.includes(object.name) || !object.visible) return
    const holder = object.parent
    if (!holder) return
    const box = bindBox(object, holder)
    fit.hairTop = Math.max(fit.hairTop, box.max.y)
    fit.hairReach = Math.max(fit.hairReach, Math.abs(box.min.x - fit.cx), Math.abs(box.max.x - fit.cx), Math.abs(box.max.z - fit.cz) * 0.9)
  })
  return fit
}

/**
 * A transform that maps the reference head onto this hero's: wider or narrower, taller (to clear
 * hair), and moved to the hero's head centre. Hats stay a touch generous so they never sink in.
 */
export function headFitMatrix(fit: HeroFit): THREE.Matrix4 {
  // Hair that spreads far (Ezgi's curls) is let hang out below the rim, so it only widens a hat a little.
  const hair = Math.min(fit.hairReach, Math.max(fit.rx, fit.rz) * 1.28)
  const across = Math.max(fit.rx, fit.rz, hair * 0.94) / Math.max(REF_FIT.rx, REF_FIT.rz)
  // A little over the hair, so a spike tip never shows through the crown.
  const up = Math.max((fit.hairTop + 0.07 - fit.cy) / (REF_FIT.hairTop - REF_FIT.cy), fit.ry / REF_FIT.ry)
  const scale = new THREE.Vector3(across, up, across)
  const from = new THREE.Vector3(REF_FIT.cx, REF_FIT.cy, REF_FIT.cz)
  const to = new THREE.Vector3(fit.cx, fit.cy, fit.cz)
  const position = to.sub(from.clone().multiply(scale))
  return new THREE.Matrix4().compose(position, new THREE.Quaternion(), scale)
}

/** The same for the torso: capes, wings and pauldrons follow the hero's shoulders and back. */
export function chestFitMatrix(fit: HeroFit): THREE.Matrix4 {
  const sx = fit.halfW / REF_FIT.halfW
  const sz = fit.halfD / REF_FIT.halfD
  return new THREE.Matrix4().makeScale(sx, 1, sz)
}
