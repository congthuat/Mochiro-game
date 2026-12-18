// Supercars: "<name>" by vinish.dev (https://vinish.dev/free-3d-models/), CC BY 4.0, changed here (made smaller, with the
// inside removed for the race size). Each full model is about 130,000 triangles and 4 MB, far too much for a grid of six:
//   <id>-race.glb    the outside only, about 25,000 triangles, for the race
//   <id>-garage.glb  the whole car, simplified, with its inside, for the garage
// Usage: bun make-supercars.mjs <folder with the full models> <output folder>
import { NodeIO } from '@gltf-transform/core'
import { weld, simplify, prune, dedup, quantize, textureCompress, join } from '@gltf-transform/functions'
import { MeshoptSimplifier } from 'meshoptimizer'
import sharp from 'sharp'
import fs from 'node:fs'
import path from 'node:path'

const [from, to] = process.argv.slice(2)
fs.mkdirSync(to, { recursive: true })
await MeshoptSimplifier.ready

// What is inside the car or under it: nobody sees it in a race.
const INSIDE = new Set(['Carpet', 'Headliner_Dark', 'Seat', 'Seat_Insert', 'Screens', 'Screen_Edge', 'Speaker', 'Belt', 'Belt_Red', 'Pedal', 'Skin', 'Under', 'Chassis', 'Spring', 'Damper', 'Pad', 'Exhaust', 'Bolt', 'Cap', 'Wiper', 'Seal', 'Disc'])

// Parts that are small, dark or seen for a moment get less of the budget than their size says.
const LESS = { Disc: 0.12, Disc_Hat: 0.3, Gap: 0.25, Caliper_Red: 0.3, Caliper: 0.3, Dark: 0.5, Carbon: 0.7, Trim: 0.6 }

// In the race size, the many dark plastics and the many plain metals are one material each, so a car is a few draw calls and not
// fifty. (The paint, the glass, the lamps and the rims keep their names: the game finds them by name.)
const AS = {
  Plastic: ['Gap', 'Arch', 'Under', 'Seal', 'Piano', 'Wiper', 'Frit', 'Lamp_Black', 'Lamp_Wall', 'Lamp_RedDark', 'Dark', 'Grille_Frame', 'Mesh_Hex', 'Mirror_Case', 'Trim', 'Plate_Back', 'Chassis', 'Alloy_Dark', 'Disc_Hat', 'Reflector', 'Projector'],
  Alu: ['Steel', 'Cast', 'Mirror', 'Bolt'],
  Tyre: ['Tread_Sport', 'Tread_Car', 'Sidewall'],
}

const CARS = {
  // supercars
  hayate: 'v-wedge-supercar.glb',
  raijin: 'v-gt-race-supercar.glb',
  kaminari: 'v-electric-hypercar.glb',
  kiriko: 'v-v12-grand-tourer.glb',
  mizuchi: 'v-widebody-drift-coupe.glb',
  tsubame: 'v-front-engine-track-supercar.glb',
  kurokage: 'v-electric-super-gt.glb',
  oni: 'v-american-v8-supercar.glb',
  shirogane: 'v-four-door-super-saloon.glb',
  taifu: 'v-super-suv.glb',
  honoo: 'v-hypercar.glb',
  // sports cars
  akatsuki: 'v-track-day-coupe.glb',
  aomi: 'v-mid-engine-sports-coupe.glb',
  gekko: 'v-v12-grand-coupe.glb',
  haruka: 'v-targa-sports-car.glb',
  ginga: 'v-super-saloon.glb',
  raiden: 'v-electric-sports-saloon.glb',
  // classics and hot hatches
  ronin: 'v-classic-v8-fastback.glb',
  kaen: 'v-drag-coupe.glb',
  yamabiko: 'v-rally-hatchback.glb',
  tanuki: 'v-pocket-rocket-hatch.glb',
}

const io = new NodeIO()
const count = (doc) => doc.getRoot().listMeshes().reduce((n, m) => n + m.listPrimitives().reduce((k, p) => k + (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3, 0), 0)

async function make(id, file, kind) {
  const doc = await io.read(path.join(from, file))
  const race = kind === 'race'
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh()
    if (!mesh) continue
    if (race && node.getName() === 'Steering_Wheel') {
      node.setMesh(null)
      continue
    }
    if (race) for (const p of mesh.listPrimitives()) if (INSIDE.has(p.getMaterial()?.getName() ?? '')) mesh.removePrimitive(p)
  }
  // The body and the wheels are made smaller by different amounts: a wheel is a small thing seen small, and a body is not.
  await doc.transform(weld({ tolerance: 0.0001 }))
  const shrink = (prim, ratio, error) => {
    const index = prim.getIndices()
    const position = prim.getAttribute('POSITION')
    if (!index || !position) return
    const source = Uint32Array.from(index.getArray())
    const target = Math.min(source.length, Math.max(12, Math.floor((source.length * ratio) / 3) * 3))
    const [reduced] = MeshoptSimplifier.simplify(source, position.getArray(), 3, target, error, [])
    index.setArray(index.getComponentSize() === 2 && position.getCount() < 65536 ? Uint16Array.from(reduced) : reduced)
  }
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh()
    if (!mesh) continue
    const wheel = /^Wheel_/.test(node.getName())
    for (const prim of mesh.listPrimitives()) {
      const less = race ? (LESS[prim.getMaterial()?.getName() ?? ''] ?? 1) : 1
      shrink(prim, (wheel ? (race ? 0.13 : 0.22) : race ? 0.27 : 0.4) * less, wheel ? (race ? 0.06 : 0.02) : race ? 0.006 : 0.003)
    }
  }
  // Re-index so the vertices nobody uses any more are dropped.
  await doc.transform(weld({ tolerance: 0 }))
  if (race) {
    const byName = new Map(doc.getRoot().listMaterials().map((m) => [m.getName(), m]))
    for (const [into, names] of Object.entries(AS)) {
      const target = byName.get(into) ?? byName.get(names.find((n) => byName.has(n)) ?? '')
      if (!target) continue
      for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) if (names.includes(prim.getMaterial()?.getName() ?? '')) prim.setMaterial(target)
    }
    await doc.transform(join({ keepMeshes: true, keepNamed: true }))
  }
  await doc.transform(
    prune(),
    dedup(),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: race ? [256, 256] : [1024, 1024] }),
    quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 })
  )
  const out = path.join(to, `${id}-${kind}.glb`)
  await io.write(out, doc)
  console.log(id, kind, Math.round(count(doc)), 'tris', Math.round(fs.statSync(out).size / 1024), 'KB')
}

for (const [id, file] of Object.entries(CARS)) {
  await make(id, file, 'race')
  await make(id, file, 'garage')
}
