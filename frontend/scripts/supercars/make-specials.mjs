// Special vehicles: generic models by vinish.dev (https://vinish.dev/free-3d-models/), CC BY 4.0,
// changed here (simplified, recoloured in game, renamed, wheel/material names normalised for the
// garage systems). No real make, badge or model name is used. Usage:
//   bun make-specials.mjs <folder with the full .glb files> <output folder>
import { NodeIO } from '@gltf-transform/core'
import { weld, prune, dedup, quantize, textureCompress, join } from '@gltf-transform/functions'
import { MeshoptSimplifier } from 'meshoptimizer'
import sharp from 'sharp'
import fs from 'node:fs'
import path from 'node:path'

const [from, to] = process.argv.slice(2)
if (!from || !to) throw new Error('usage: bun make-specials.mjs <input folder> <output folder>')
fs.mkdirSync(to, { recursive: true })
await MeshoptSimplifier.ready
const io = new NodeIO()

const VEHICLES = {
  senpu: 'formula-racer.glb',
  ryusei: 'endurance-prototype.glb',
  musashi: 'muscle-hardtop.glb',
  kazemoto: 'racing-superbike.glb',
  tabibito: 'cruiser-motorcycle.glb',
  daichi: 'container-semi.glb',
  mamoru: 'fire-engine.glb',
  akari: 'double-decker-bus.glb',
  ogosoka: 'luxury-limousine.glb',
  lachong: 'luxury-suv.glb',
}

// The surface the player's paint replaces. It is renamed Paint_Main so a two-tone
// model keeps its accent instead of whichever paint happens to have more triangles.
const MAIN_PAINT = {
  senpu: 'Paint_Red',
  ryusei: 'Paint_White',
  musashi: 'Paint_Plum',
  kazemoto: 'Paint_Orange',
  tabibito: 'Paint_Teal',
  daichi: 'Paint_Sky',
  mamoru: 'Paint_Fire',
  akari: 'Livery_Double',
  ogosoka: 'Paint_Champagne',
  lachong: 'Paint_Obsidian',
}

// Wheel nodes in the game's one convention. Front wheels steer; trailer/tag
// wheels only roll. Motorcycles keep Wheel_Front/Wheel_Rear inside Fork/Swingarm.
const WHEEL_NAMES = {
  Wheel_1_Left: 'Wheel_FL',
  Wheel_1_Right: 'Wheel_FR',
  Wheel_2_Left: 'Wheel_RL',
  Wheel_2_Right: 'Wheel_RR',
  Wheel_3_Left: 'Wheel_ML',
  Wheel_3_Right: 'Wheel_MR',
  Trailer_Wheel_1_Left: 'Wheel_TL1',
  Trailer_Wheel_1_Right: 'Wheel_TR1',
  Trailer_Wheel_2_Left: 'Wheel_TL2',
  Trailer_Wheel_2_Right: 'Wheel_TR2',
  Wheel_Front_L: 'Wheel_FL',
  Wheel_Front_R: 'Wheel_FR',
  Wheel_Rear_L: 'Wheel_RL',
  Wheel_Rear_R: 'Wheel_RR',
}

// Small hardware is most of these models' triangle count (a semi is 205k tris,
// 59k of them wheel rims and 17k bolts/nuts). It is simplified hardest; the
// silhouette, paint, glass, lamps and cabin keep the budget.
const LESS = {
  Bolt: 0.05, Nut: 0.05, Nipple: 0.05, Spoke: 0.16, Chain: 0.18, Disc: 0.12,
  Brake_Disc: 0.16, Carbon_Disc: 0.16, Caliper: 0.25, Caliper_Red: 0.25,
  Caliper_Gold: 0.25, Caliper_Grey: 0.25, Seal: 0.22, Frit: 0.25, Gap: 0.3,
  Grab: 0.2, Hose_Red: 0.25, Hose_Yellow: 0.25, Hose_Black: 0.25,
  Hose_Red2: 0.18, Hose_Yellow2: 0.2, Hose_White: 0.2, Shutter: 0.35,
  Seat: 0.35, Seat_Shell: 0.3, Seat_Coach: 0.25, Headliner: 0.35,
  Chrome: 0.45, Rim_Alu: 0.16, Rim: 0.18, Alloy: 0.2, Alloy_Dark: 0.2,
  Sidewall: 0.3, Tread_Drive: 0.25, Tread_Steer: 0.25, Tread_Car: 0.3,
  Tread_Cruise: 0.3, Dark: 0.5, Carbon: 0.65, Trim: 0.55, Chassis: 0.4,
  Axle: 0.3, Drum: 0.25, Hub: 0.3, Spring: 0.3, Damper: 0.3, Cast: 0.4,
  Steel: 0.4, Plastic: 0.55, Rubber: 0.45, Skin: 0.4, Skin_Tan: 0.4,
}

// Race-size material buckets: one draw call per family. Paint, glass, lamps,
// rims, seats and screens keep their names — the game finds them by name.
const AS = {
  Plastic: ['Gap', 'Arch', 'Under', 'Seal', 'Piano', 'Wiper', 'Frit', 'Lamp_Black', 'Lamp_Wall', 'Lamp_RedDark', 'Dark', 'Grille_Frame', 'Grille', 'Mesh_Hex', 'Mesh_Chrome', 'Mesh_Square', 'Mesh', 'Mirror_Case', 'Trim', 'Trim_Grey', 'Trim_Tan', 'Plate_Back', 'Chassis', 'Alloy_Dark', 'Disc_Hat', 'Reflector', 'Projector', 'Black_Matt', 'Black_Gloss', 'Frame_Black', 'Engine_Black', 'Intake', 'Door_Frame', 'Lining', 'Lining_Dark', 'Floor', 'Step', 'Step_Edge', 'Rubber', 'Grip', 'Cable', 'Belt', 'Engine', 'Conspicuity', 'Chevron', 'Labels', 'Signs', 'Decal', 'Screen', 'Fork_Gold', 'Chain', 'Gasket', 'Filter', 'Pad', 'Switch_Red', 'Switch_Grey', 'Dials', 'Dial', 'Sight', 'Bulb', 'Reflector_Chrome', 'Lamp_Glass', 'Handle_Red', 'Handle_Blue', 'Handle_Yellow', 'Handle_Green', 'Handle_White', 'Em_Cover', 'Em_Blue', 'Em_Decals', 'Line_Gold', 'Line_White', 'Roof_White', 'Shutter', 'Hose_Red', 'Hose_Yellow', 'Hose_Black', 'Hose_Red2', 'Hose_Yellow2', 'Hose_White'],
  Alu: ['Steel', 'Cast', 'Mirror', 'Bolt', 'Nut', 'Hub', 'Axle', 'Drum', 'Polished', 'Titanium', 'Brass', 'Panel_Steel', 'Chequer', 'Lamp_Chrome', 'Grille_Frame', 'Spoke', 'Nipple', 'Disc', 'Brake_Disc', 'Carbon_Disc', 'Caliper', 'Caliper_Red', 'Caliper_Gold', 'Caliper_Grey', 'Spring', 'Damper', 'Mirror'],
  Tyre: ['Tread_Sport', 'Tread_Car', 'Tread_Drive', 'Tread_Steer', 'Tread_Cruise', 'Sidewall', 'Tyre_White'],
  Interior: ['Carpet', 'Headliner', 'Speaker', 'Pedal', 'Belt', 'Belt_Red', 'Wood', 'Skin', 'Skin_Tan', 'Screen_Edge', 'Handle_Cup', 'Visor', 'Strap', 'Strap_Loop', 'Grab', 'Head_Cloth', 'Roof_Unit'],
}

// Source models range from 23k triangles (superbike) to 205k (semi), so one
// ratio would either butcher the light ones or leave the heavy ones too heavy
// for a six-vehicle grid on a phone.
const RATIO = {
  senpu: [0.72, 0.88],
  ryusei: [0.75, 0.9],
  musashi: [0.38, 0.52],
  kazemoto: [0.72, 0.88],
  tabibito: [0.3, 0.42],
  daichi: [0.3, 0.4],
  mamoru: [0.3, 0.42],
  akari: [0.42, 0.55],
  ogosoka: [0.32, 0.44],
  lachong: [0.22, 0.32],
}

const count = (doc) => doc.getRoot().listMeshes().reduce((n, m) => n + m.listPrimitives().reduce((k, p) => k + (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3, 0), 0)

// Lạc Hồng is reshaped from the generic seven-seat luxury SUV toward a big
// Vietnamese electric SUV: wider and lower, sloping tail, closed EV nose (the
// chrome grille goes piano black), a V-shaped front LED bar and a full-width
// rear light bar, cognac seats instead of cream. No real badge or name.
function reshapeLachong(doc) {
  const root = doc.getRoot()
  for (const node of [...root.listNodes()]) {
    if (/_LOD\d$/.test(node.getName()) || node.getName().startsWith('COL_')) node.dispose()
  }
  const drop = new Set(['Exhaust', 'Engine_Cover', 'Engine_Block', 'Engine_Alu', 'Bay', 'Hose', 'Reservoir', 'Fluid_Cap', 'Radiator'])
  for (const mesh of root.listMeshes()) {
    for (const prim of [...mesh.listPrimitives()]) if (drop.has(prim.getMaterial()?.getName() ?? '')) prim.dispose()
  }
  const tint = { Mesh_Chrome: [0.02, 0.02, 0.03], Mesh_Hex: [0.02, 0.02, 0.03], Grille_Frame: [0.03, 0.03, 0.04],
    Seat_Cream: [0.05, 0.025, 0.015], Seat_Insert_Cream: [0.035, 0.018, 0.01], Trim: [0.3, 0.3, 0.32], Skin: [0.26, 0.25, 0.26],
    Wood: [0.35, 0.2, 0.11], Plastic: [0.2, 0.2, 0.22], Headliner: [0.18, 0.17, 0.16] }
  for (const material of root.listMaterials()) {
    const name = material.getName()
    if (tint[name]) { material.setBaseColorFactor([...tint[name], 1]); if (name.startsWith('Mesh_') || name === 'Grille_Frame') { material.setMetallicFactor(0); material.setRoughnessFactor(0.65) } }
    if (name === 'Alloy_Polished') material.setName('Alloy')
    if (name === 'Glass') material.setName('Glass_Dark')
  }
  // Chrome grille slats become piano black: a closed EV nose, not a radiator.
  const piano = root.listMaterials().find((m) => m.getName() === 'Piano')
  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMaterial()?.getName() !== 'Chrome' || !piano) continue
      const pos = prim.getAttribute('POSITION')
      if (!pos) continue
      let cy = 0, cz = 0
      const arr = pos.getArray()
      for (let i = 0; i < arr.length; i += 3) { cy += arr[i + 1]; cz += arr[i + 2] }
      const n = arr.length / 3
      if (cz / n > 2.15 && cy / n < 1.15) prim.setMaterial(piano)
    }
  }
  const shape = (x, y, z) => {
    let ny = y > 1.05 ? 1.05 + (y - 1.05) * 0.87 : y
    if (z < -1.1 && ny > 1.25) ny -= (-z - 1.1) * 0.07 * (ny - 1.25)
    return [x * 1.04, ny, z]
  }
  const done = new Set()
  for (const node of root.listNodes()) {
    const mesh = node.getMesh()
    if (!mesh) continue
    if (/^Wheel_/.test(node.getName())) {
      const t = node.getTranslation()
      node.setScale([1.13, 1.13, 1.13])
      node.setTranslation([Math.sign(t[0]) * 0.88, 0.44, t[2] > 0 ? 1.5 : -1.72])
      continue
    }
    const t = node.getTranslation()
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION')
      if (!pos || done.has(pos)) continue
      done.add(pos)
      const arr = pos.getArray()
      for (let i = 0; i < arr.length; i += 3) {
        const [x, y, z] = shape(arr[i] + t[0], arr[i + 1] + t[1], arr[i + 2] + t[2])
        arr[i] = x - t[0]; arr[i + 1] = y - t[1]; arr[i + 2] = z - t[2]
      }
      pos.setArray(arr)
      const nor = prim.getAttribute('NORMAL')
      if (nor && !done.has(nor)) {
        done.add(nor)
        const na = nor.getArray()
        for (let i = 0; i < na.length; i += 3) {
          const nx = na[i] / 1.04, ny = na[i + 1] / 0.92, nz = na[i + 2]
          const l = Math.hypot(nx, ny, nz) || 1
          na[i] = nx / l; na[i + 1] = ny / l; na[i + 2] = nz / l
        }
        nor.setArray(na)
      }
    }
  }
  // LED bars as thin boxes laid over the nose and tail.
  const buffer = root.listBuffers()[0]
  const materials = new Map(root.listMaterials().map((m) => [m.getName(), m]))
  const bar = (name, material, cx, cy, cz, len, thick, angle) => {
    const hx = len / 2, hy = thick / 2, hz = 0.018
    const corners = [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, hy, -hz], [-hx, hy, -hz], [-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]]
    const faces = [[4, 5, 6, 7], [1, 0, 3, 2], [0, 4, 7, 3], [5, 1, 2, 6], [7, 6, 2, 3], [0, 1, 5, 4]]
    const pos = [], nor = [], idx = []
    const cos = Math.cos(angle), sin = Math.sin(angle)
    faces.forEach((f, fi) => {
      const base = pos.length / 3
      const n = [[0, 0, 1], [0, 0, -1], [-1, 0, 0], [1, 0, 0], [0, 1, 0], [0, -1, 0]][fi]
      for (const ci of f) {
        const [x, y, z] = corners[ci]
        pos.push(cx + x * cos - y * sin, cy + x * sin + y * cos, cz + z)
        nor.push(n[0] * cos - n[1] * sin, n[0] * sin + n[1] * cos, n[2])
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
    })
    const prim = doc.createPrimitive()
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buffer))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(nor)).setBuffer(buffer))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(idx)).setBuffer(buffer))
      .setMaterial(materials.get(material))
    const mesh = doc.createMesh(name).addPrimitive(prim)
    root.listScenes()[0].addChild(doc.createNode(name).setMesh(mesh))
  }
  const dip = Math.atan2(0.09, 0.84)
  bar('LED_V_Left', 'LED', -0.27, 0.88, 2.46, 0.56, 0.042, -dip)
  bar('LED_V_Right', 'LED', 0.27, 0.88, 2.46, 0.56, 0.042, dip)
  bar('LED_Rear', 'LED_Red', 0, 1.2, -2.72, 1.66, 0.055, 0)
}


function normalise(doc, id) {
  const root = doc.getRoot()
  for (const node of root.listNodes()) {
    if (WHEEL_NAMES[node.getName()]) node.setName(WHEEL_NAMES[node.getName()])
    // A parked cruiser's side stand has no business at racing lean angles.
    if (node.getName() === 'Side_Stand') node.dispose()
  }
  const materials = new Map(root.listMaterials().map((m) => [m.getName(), m]))
  const main = materials.get(MAIN_PAINT[id])
  if (main) main.setName('Paint_Main')
  // The container box takes the cab's paint: one colour choice dresses the rig.
  const container = materials.get('Container_Blue')
  if (container && main) {
    for (const mesh of root.listMeshes()) {
      for (const prim of mesh.listPrimitives()) if (prim.getMaterial() === container) prim.setMaterial(main)
    }
  }
  if (id === 'lachong') reshapeLachong(doc)
  for (const material of root.listMaterials()) {
    const name = material.getName()
    if (/^Rim(_|$)/.test(name)) material.setName('Alloy')
    else if (name === 'Glass_Tint' || name === 'Glass_Clear' || name === 'Screen_Glass') material.setName('Glass_Dark')
    else if (name === 'Lamp_LED' || name === 'Lamp' || name === 'Light' || name === 'Em_White') material.setName('LED')
    else if (name === 'Lamp_Red' || name === 'Em_Red') material.setName('LED_Red')
    else if (name === 'Seat_Brown' || name === 'Seat_Driver' || name === 'Seat_Coach' || name === 'Seat_Cream') material.setName('Seat')
    else if (name.startsWith('Seat_Insert')) material.setName('Seat_Insert')
  }
  doc.getRoot().getAsset().copyright = 'Generic vehicle model by vinish.dev, CC BY 4.0; simplified and renamed for Mochiro.'
}

async function make(id, file, kind) {
  const doc = await io.read(path.join(from, file))
  normalise(doc, id)
  const race = kind === 'race'
  await doc.transform(weld({ tolerance: 0.0001 }))
  if (race) {
    const byName = new Map(doc.getRoot().listMaterials().map((m) => [m.getName(), m]))
    for (const [into, names] of Object.entries(AS)) {
      const target = byName.get(into) ?? byName.get(names.find((n) => byName.has(n)) ?? '')
      if (!target) continue
      if (target.getName() !== into) target.setName(into)
      for (const mesh of doc.getRoot().listMeshes()) {
        for (const prim of mesh.listPrimitives()) {
          if (names.includes(prim.getMaterial()?.getName() ?? '')) prim.setMaterial(target)
        }
      }
    }
  }
  // Join before simplifying: hundreds of tiny hardware primitives each refuse
  // to shrink below their own floor, while the same geometry merged by material
  // simplifies to the target. Named nodes (wheels, fork, trailer, steering)
  // stay separate, so the game can still turn and spin them.
  await doc.transform(join({ keepMeshes: false, keepNamed: true }))
  const shrink = (prim, ratio, error) => {
    const index = prim.getIndices()
    const position = prim.getAttribute('POSITION')
    if (!index || !position) return
    const source = Uint32Array.from(index.getArray())
    const target = Math.min(source.length, Math.max(12, Math.floor((source.length * ratio) / 3) * 3))
    const [reduced] = MeshoptSimplifier.simplify(source, position.getArray(), 3, target, error, ['Permissive', 'Prune'])
    index.setArray(index.getComponentSize() === 2 && position.getCount() < 65536 ? Uint16Array.from(reduced) : reduced)
  }
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh()
    if (!mesh) continue
    const wheel = /^Wheel_/.test(node.getName())
    for (const prim of mesh.listPrimitives()) {
      const less = LESS[prim.getMaterial()?.getName() ?? ''] ?? 1
      const base = RATIO[id][race ? 0 : 1] * (wheel ? 0.72 : 1)
      shrink(prim, base * less, wheel ? (race ? 0.09 : 0.04) : race ? 0.02 : 0.01)
    }
  }
  await doc.transform(weld({ tolerance: 0 }))
  await doc.transform(
    prune(),
    dedup(),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: race ? [256, 256] : [1024, 1024] }),
    quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 }),
  )
  const out = path.join(to, `${id}-${kind}.glb`)
  await io.write(out, doc)
  console.log(id, kind, Math.round(count(doc)), 'tris', Math.round(fs.statSync(out).size / 1024), 'KB')
}

const only = process.argv[4]
for (const [id, file] of Object.entries(VEHICLES)) {
  if (only && id !== only) continue
  await make(id, file, 'race')
  await make(id, file, 'garage')
}
