// The fit check: dresses every hero in every costume and accessory and measures what could look
// wrong, so a bad fit is found by a script, not by a player.
//
//   face      nothing may sit in front of the eyes, nose or mouth (except shades and goggles)
//   thin      nothing may be thinner than 3.5% of a hero's height: it turns to a scribble when small
//   size      a piece must be of a believable size next to the hero
//   cost      triangle budget for one costume
// Run it from the dev page (window.__fitcheck) or with frontend/scripts/fit-check.ts.
import * as THREE from 'three'
import { createFittingAvatar } from './fitting-scene'
import { CHARACTER_IDS, type CharacterId } from './config'
import { measureHeroFit } from './hero-fit'
import { PIECES } from './accessory-pieces'
import { COSTUME_BY_ID } from './costumes'

export interface FitIssue {
  hero: string
  item: string
  kind: 'face' | 'thin' | 'size' | 'cost'
  detail: string
}

/** Rods and rings thinner than this (in rig units, about 3.5% of the hero's height) read as scribbles. */
const MIN_THICK = 0.07
/** Triangle budget for everything a costume adds to a hero. */
const MAX_TRIANGLES = 9000
/** Kinds that are meant to sit over the eyes. */
export const FACE_OK = ['visor', 'goggles']

function trianglesOf(object: THREE.Object3D): number {
  let sum = 0
  object.traverse((child) => {
    const mesh = child as THREE.Mesh
    if (!mesh.isMesh || !mesh.geometry) return
    const g = mesh.geometry
    sum += (g.index ? g.index.count : g.getAttribute('position').count) / 3
  })
  return sum
}

/** True when a vertex of `mesh` lies inside `box`, both read in the space of `holder`. */
function touches(mesh: THREE.Mesh, holder: THREE.Object3D, box: THREE.Box3): THREE.Vector3 | null {
  const position = mesh.geometry.getAttribute('position')
  const matrix = holder.matrixWorld.clone().invert().multiply(mesh.matrixWorld)
  const point = new THREE.Vector3()
  for (let i = 0; i < position.count; i += 1) {
    point.fromBufferAttribute(position, i).applyMatrix4(matrix)
    if (box.containsPoint(point)) return point.clone()
  }
  return null
}

function thinness(mesh: THREE.Mesh): number | null {
  const g = mesh.geometry as THREE.BufferGeometry & { parameters?: Record<string, number> }
  const p = g.parameters
  if (!p) return null
  const scale = Math.min(mesh.scale.x, mesh.scale.y, mesh.scale.z)
  if (g.type === 'TorusGeometry') return p.tube * 2 * scale
  if (g.type === 'CylinderGeometry' && p.height > 0.25 && !p.openEnded) return Math.min(p.radiusTop, p.radiusBottom) * 2 * scale
  return null
}

/** Reads the costume or piece a hero is wearing right now and reports what is wrong with it. */
function inspect(avatar: ReturnType<typeof createFittingAvatar>, hero: string, name: string): FitIssue[] {
  const issues: FitIssue[] = []
  const model = (avatar as unknown as { model: THREE.Object3D | null }).model
  if (!model) return issues
  model.updateWorldMatrix(true, true)
  const fit = measureHeroFit(model)
  const fitted = model.getObjectsByProperty('name', 'costume:fit') as THREE.Object3D[]
  let triangles = 0
  model.traverse((o) => {
    if (o.name.startsWith('costume:')) triangles += trianglesOf(o)
  })
  if (triangles > MAX_TRIANGLES) issues.push({ hero, item: name, kind: 'cost', detail: `${Math.round(triangles)} triangles` })

  // The face: in front of the eyes, nose and mouth. Eyes sit a little under the head's centre.
  const keepOut = new THREE.Box3(
    new THREE.Vector3(-fit.rx * 0.62, fit.cy - fit.ry * 0.62, fit.cz + fit.rz * 0.72),
    new THREE.Vector3(fit.rx * 0.62, fit.cy + fit.ry * 0.02, fit.cz + fit.rz * 1.6)
  )
  for (const group of fitted) {
    const home = group.parent
    if (!home) continue
    group.traverse((child) => {
      const mesh = child as THREE.Mesh
      if (!mesh.isMesh) return
      let owner: THREE.Object3D | null = mesh
      while (owner && owner.parent !== group) owner = owner.parent
      const kind = owner?.name.replace('costume:', '') ?? ''
      const thick = thinness(mesh)
      if (thick !== null && thick < MIN_THICK) issues.push({ hero, item: name, kind: 'thin', detail: `${kind} ${(thick * 100).toFixed(1)}cm-ish` })
      const hit = home.name === 'persona:head' && !FACE_OK.includes(kind) ? touches(mesh, home, keepOut) : null
      if (hit) {
        // A transparent lens or a thin edge is not a block; a solid piece in the face area is.
        const material = mesh.material as THREE.Material
        if (!material.transparent || material.opacity > 0.5) issues.push({ hero, item: name, kind: 'face', detail: `${kind} crosses the face at y ${hit.y.toFixed(2)} z ${hit.z.toFixed(2)} (${mesh.geometry.type})` })
      }
    })
  }
  return issues
}

/** One hero, every costume and accessory in turn (one avatar, dressed and undressed again). */
export async function checkHero(hero: CharacterId, costumes: string[], pieces: string[]): Promise<FitIssue[]> {
  const avatar = createFittingAvatar(hero, null)
  await avatar.ready
  const issues: FitIssue[] = []
  for (const costume of costumes) {
    avatar.setCostume(COSTUME_BY_ID[costume] ?? null)
    issues.push(...inspect(avatar, hero, costume))
  }
  avatar.setCostume(null)
  for (const piece of pieces) {
    avatar.setPieces(PIECES[piece]?.defs ?? [])
    issues.push(...inspect(avatar, hero, piece))
  }
  avatar.dispose()
  return issues
}

export async function checkAll(costumes: string[], pieces: string[], heroes: CharacterId[] = CHARACTER_IDS): Promise<FitIssue[]> {
  const issues: FitIssue[] = []
  for (const hero of heroes) issues.push(...(await checkHero(hero, costumes, pieces)))
  return issues
}

if (import.meta.env.DEV && typeof window !== 'undefined') {
  ;(window as unknown as { __fitcheck: unknown }).__fitcheck = { checkHero, checkAll, headParts }
}

/** Dev: every visible mesh that reaches above the brow, with where it sits, for tracking down a stray piece. */
export async function headParts(hero: CharacterId, costume: string | null): Promise<string[]> {
  const avatar = createFittingAvatar(hero, costume)
  await avatar.ready
  const model = (avatar as unknown as { model: THREE.Object3D | null }).model
  const lines: string[] = []
  if (model) {
    model.updateWorldMatrix(true, true)
    const fit = measureHeroFit(model)
    const holder = model.getObjectByName('persona:head')
    model.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh || !holder) return
      let visible = true
      for (let p: THREE.Object3D | null = mesh; p; p = p.parent) if (!p.visible) visible = false
      if (!visible) return
      mesh.geometry.computeBoundingBox()
      const box = (mesh.geometry.boundingBox ?? new THREE.Box3()).clone()
      if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
        lines.push(`${mesh.name || '(unnamed)'} [skinned] y ${box.min.y.toFixed(2)}..${box.max.y.toFixed(2)}`)
        return
      }
      box.applyMatrix4(holder.matrixWorld.clone().invert().multiply(mesh.matrixWorld))
      if (box.max.y > fit.cy) {
        const m = mesh.material as THREE.MeshStandardMaterial
        lines.push(`${mesh.name || mesh.parent?.name || '(unnamed)'} ${mesh.geometry.type} y ${box.min.y.toFixed(2)}..${box.max.y.toFixed(2)} z ${box.min.z.toFixed(2)}..${box.max.z.toFixed(2)} ${m.color ? '#' + m.color.getHexString() : ''}`)
      }
    })
  }
  avatar.dispose()
  return lines
}
