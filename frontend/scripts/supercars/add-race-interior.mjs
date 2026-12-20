// Puts the garage model's own interior (seats, dash trim, carpet, headliner, screens, belts and the
// steering wheel) into the race-size model, simplified hard and merged into a handful of materials.
// The race model used to have its interior stripped, and a procedural cabin built from the glass
// bounding box never fitted the tapered glasshouse: seats and the driver's head poked through the
// roof line. The original interior fits by construction, so the race car is the garage car.
//
// Usage: bun add-race-interior.mjs <folder with *-race.glb and *-garage.glb>
// Idempotent: a race model that already has an Interior node is left alone.
import { NodeIO } from '@gltf-transform/core'
import { prune, dedup, quantize } from '@gltf-transform/functions'
import { MeshoptSimplifier } from 'meshoptimizer'
import fs from 'node:fs'
import path from 'node:path'

const dir = process.argv[2] ?? '../../public/speed/supercars'
await MeshoptSimplifier.ready
const io = new NodeIO()

// Materials that only exist inside the cabin. Piano and Dark are left out: they also carry exterior
// pillars and underbody parts, which the race model already has (merged into Plastic), and copying
// them would double those surfaces.
const INTERIOR = new Set([
  'Carpet', 'Headliner', 'Headliner_Dark', 'Seat', 'Seat_Insert', 'Seat_Cream', 'Seat_Insert_Red',
  'Screens', 'Screen_Edge', 'Speaker', 'Belt', 'Belt_Red', 'Pedal', 'Skin', 'Trim', 'Wood',
])
// Merged buckets, so the whole interior is a few draw calls: the seats keep their colour, the
// screens keep their glow, everything else is one cabin material.
const bucketOf = (name) => (name.startsWith('Seat') ? 'Seat' : name === 'Screens' ? 'Screens' : 'Interior')

const tris = (prim) => (prim.getIndices() ? prim.getIndices().getCount() : prim.getAttribute('POSITION').getCount()) / 3

function simplified(prim, ratio) {
  const index = prim.getIndices()
  const position = prim.getAttribute('POSITION')
  if (!index || !position) return null
  const source = Uint32Array.from(index.getArray())
  if (source.length < 150) return source
  const target = Math.max(12, Math.floor((source.length * ratio) / 3) * 3)
  const raw = position.getArray()
  const floats = position.getNormalized() ? Float32Array.from(raw, (v) => v / 32767) : Float32Array.from(raw)
  const [reduced] = MeshoptSimplifier.simplify(source, floats, 3, target, 0.02, [])
  return reduced
}

for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('-race.glb')).sort()) {
  const id = file.replace('-race.glb', '')
  const racePath = path.join(dir, file)
  const garagePath = path.join(dir, `${id}-garage.glb`)
  const race = await io.read(racePath)
  if (race.getRoot().listNodes().some((n) => n.getName() === 'Interior')) {
    console.log(id, 'already has interior, skipped')
    continue
  }
  const garage = await io.read(garagePath)
  const buffer = race.getRoot().listBuffers()[0]

  // One material per bucket, coloured like the garage original it stands for.
  const materials = new Map()
  const materialFor = (bucket, source) => {
    if (!materials.has(bucket)) {
      const m = race.createMaterial(bucket)
      if (source) {
        m.setBaseColorFactor(source.getBaseColorFactor())
        m.setRoughnessFactor(Math.max(source.getRoughnessFactor(), 0.7))
        m.setMetallicFactor(0)
        if (bucket === 'Screens') m.setEmissiveFactor([0.35, 0.55, 0.7])
      }
      materials.set(bucket, m)
    }
    return materials.get(bucket)
  }

  // Collect the interior primitives of the garage body (and the steering wheel node, which keeps
  // its own transform), simplify each, and merge by bucket into one mesh per bucket.
  const merged = new Map() // bucket -> { positions, normals, indices, material }
  const wheelMerged = new Map()
  const addPrim = (prim, into) => {
    const name = prim.getMaterial()?.getName() ?? ''
    const bucket = bucketOf(name)
    const reduced = simplified(prim, 0.22)
    if (!reduced) return
    const posAcc = prim.getAttribute('POSITION')
    const posRaw = posAcc.getArray()
    const pos = posAcc.getNormalized() ? Float32Array.from(posRaw, (v) => v / 32767) : posRaw
    const norAcc = prim.getAttribute('NORMAL')
    const norRaw = norAcc?.getArray()
    const nor = norRaw && norAcc.getNormalized() ? Float32Array.from(norRaw, (v) => v / 32767) : norRaw
    let slot = into.get(bucket)
    if (!slot) {
      slot = { positions: [], normals: [], indices: [], material: materialFor(bucket, prim.getMaterial()) }
      into.set(bucket, slot)
    }
    // Only the vertices the simplified indices still use are copied.
    const remap = new Map()
    for (const i of reduced) {
      let at = remap.get(i)
      if (at === undefined) {
        at = slot.positions.length / 3
        remap.set(i, at)
        slot.positions.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2])
        if (nor) slot.normals.push(nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2])
      }
      slot.indices.push(at)
    }
  }

  let steering = null
  for (const node of garage.getRoot().listNodes()) {
    const mesh = node.getMesh()
    if (!mesh) continue
    if (node.getName() === 'Steering_Wheel') {
      steering = node
      for (const prim of mesh.listPrimitives()) addPrim(prim, wheelMerged)
    } else if (!/^Wheel_/.test(node.getName())) {
      for (const prim of mesh.listPrimitives()) {
        if (INTERIOR.has(prim.getMaterial()?.getName() ?? '')) addPrim(prim, merged)
      }
    }
  }

  const buildMesh = (name, slots) => {
    const mesh = race.createMesh(name)
    let count = 0
    for (const slot of slots.values()) {
      const prim = race.createPrimitive()
      prim.setAttribute('POSITION', race.createAccessor().setType('VEC3').setArray(new Float32Array(slot.positions)).setBuffer(buffer))
      if (slot.normals.length) prim.setAttribute('NORMAL', race.createAccessor().setType('VEC3').setArray(new Float32Array(slot.normals)).setBuffer(buffer))
      const IndexArray = slot.positions.length / 3 < 65536 ? Uint16Array : Uint32Array
      prim.setIndices(race.createAccessor().setType('SCALAR').setArray(new IndexArray(slot.indices)).setBuffer(buffer))
      prim.setMaterial(slot.material)
      mesh.addPrimitive(prim)
      count += slot.indices.length / 3
    }
    return { mesh, count }
  }
  const interior = buildMesh('Interior', merged)
  const wheel = buildMesh('Steering_Wheel', wheelMerged)
  const added = interior.count + wheel.count
  // The interior lives in the same local space as the body mesh, so it hangs off the same parent
  // transform: find the unnamed body node (the one carrying the body mesh) and add a sibling with
  // the identical transform.
  const bodyNode = race.getRoot().listNodes().find((n) => n.getMesh() && !/^Wheel_/.test(n.getName()))
  const node = race.createNode('Interior').setMesh(interior.mesh)
  node.setTranslation(bodyNode.getTranslation())
  node.setRotation(bodyNode.getRotation())
  node.setScale(bodyNode.getScale())
  const parent = race.getRoot().listNodes().find((n) => n.listChildren().includes(bodyNode))
  const host = parent ?? race.getRoot().listScenes()[0]
  host.addChild(node)
  if (steering) {
    // The steering wheel node sits beside the body node in scene space; copy its transform as-is.
    const wheelNode = race.createNode('Steering_Wheel').setMesh(wheel.mesh)
    wheelNode.setTranslation(steering.getTranslation())
    wheelNode.setRotation(steering.getRotation())
    wheelNode.setScale(steering.getScale())
    host.addChild(wheelNode)
  }

  await race.transform(prune(), dedup(), quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 }))
  await io.write(racePath, race)
  console.log(id, 'interior +', Math.round(added), 'tris,', merged.size, 'draw calls,', Math.round(fs.statSync(racePath).size / 1024), 'KB')
}
