// Dev-only check: every race car carries its garage interior (not a procedural cabin), and that
// interior sits inside the glasshouse. Run with: bun scripts/speed-interior-check.ts
// Measures the real GLB vertices, transformed the way car-model.ts places the car, and reports the
// worst clearance between the top of the interior and the top of the glass.
import fs from 'node:fs'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import path from 'node:path'
import { CAR_DEF_BY_ID } from '../src/games/speed/engine/cars'

type Vec = [number, number, number]

async function parseGlb(file: string): Promise<{ json: any; bin: Buffer }> {
  const buf = fs.readFileSync(file)
  const jsonLen = buf.readUInt32LE(12)
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString())
  const off = 20 + jsonLen
  const binLen = buf.readUInt32LE(off)
  let bin: Buffer = buf.subarray(off + 8, off + 8 + binLen)
  // VinFast GLBs ship EXT_meshopt_compression; decode those bufferViews into
  // appended plain bytes so the raw vertex reads below keep working.
  for (const bv of json.bufferViews ?? []) {
    const ext = bv.extensions?.EXT_meshopt_compression
    if (!ext) continue
    const decoded = await MeshoptDecoder.decodeGltfBufferAsync(
      ext.count, ext.byteStride,
      new Uint8Array(bin.subarray(ext.byteOffset ?? 0, (ext.byteOffset ?? 0) + ext.byteLength)),
      ext.mode, ext.filter,
    )
    bv.byteOffset = bin.length
    bv.byteLength = decoded.length
    delete bv.extensions
    bin = Buffer.concat([bin, Buffer.from(decoded)])
  }
  return { json, bin }
}

function positions(json: any, bin: Buffer, prim: any): Vec[] {
  const acc = json.accessors[prim.attributes.POSITION]
  const bv = json.bufferViews[acc.bufferView]
  const compSize = { 5126: 4, 5123: 2, 5125: 4, 5122: 2 }[acc.componentType as number] ?? 4
  const stride = bv.byteStride || compSize * 3
  const out: Vec[] = []
  for (let i = 0; i < acc.count; i += 1) {
    const o = (bv.byteOffset || 0) + (acc.byteOffset || 0) + i * stride
    const read = (c: number): number => {
      const v =
        acc.componentType === 5126
          ? bin.readFloatLE(o + c * 4)
          : acc.componentType === 5122
            ? bin.readInt16LE(o + c * 2)
            : bin.readUInt16LE(o + c * 2)
      return acc.normalized ? v / 32767 : v
    }
    out.push([read(0), read(1), read(2)])
  }
  return out
}

type Mat = number[]
const mul = (a: Mat, b: Mat): Mat => {
  const o = new Array(16).fill(0)
  for (let c = 0; c < 4; c += 1) for (let r = 0; r < 4; r += 1) for (let k = 0; k < 4; k += 1) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]
  return o
}
function nodeMat(n: any): Mat {
  if (n.matrix) return n.matrix
  const t = n.translation || [0, 0, 0]
  const [x, y, z, w] = n.rotation || [0, 0, 0, 1]
  const s = n.scale || [1, 1, 1]
  const m = [
    1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0,
    2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
    2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0,
    0, 0, 0, 1,
  ]
  for (let c = 0; c < 3; c += 1) for (let r = 0; r < 3; r += 1) m[c * 4 + r] *= s[c]
  m[12] = t[0]
  m[13] = t[1]
  m[14] = t[2]
  return m
}
const apply = (m: Mat, p: Vec): Vec => [
  m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
  m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
  m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
]

const dir = path.join(import.meta.dir, '../public/speed/supercars')
const files = fs.readdirSync(dir).filter((f) => f.endsWith('-race.glb')).sort()
let failures = 0
let worstClearance = Infinity
let worstCar = ''

for (const file of files) {
  const { json, bin } = await parseGlb(path.join(dir, file))
  const mats: string[] = json.materials.map((m: any) => m.name)
  const all: Vec[] = []
  const glass: Vec[] = []
  const interior: Vec[] = []
  const seats: Vec[] = []
  let interiorTris = 0
  let hasSteering = false
  const walk = (idx: number, parent: Mat): void => {
    const node = json.nodes[idx]
    const m = mul(parent, nodeMat(node))
    if (node.name === 'Steering_Wheel') hasSteering = true
    if (node.mesh !== undefined) {
      for (const prim of json.meshes[node.mesh].primitives) {
        const pts = positions(json, bin, prim).map((p) => apply(m, p))
        all.push(...pts)
        const mat = mats[prim.material] || ''
        if (/^Glass/.test(mat)) glass.push(...pts)
        if (node.name === 'Interior' || node.name === 'Steering_Wheel') {
          interior.push(...pts)
          if (/^Seat/.test(mat)) seats.push(...pts)
          interiorTris += (prim.indices !== undefined ? json.accessors[prim.indices].count : pts.length) / 3
        }
      }
    }
    for (const c of node.children || []) walk(c, m)
  }
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  for (const s of json.scenes[json.scene || 0].nodes) walk(s, identity)

  const box = (pts: Vec[]) => ({
    min: [0, 1, 2].map((i) => Math.min(...pts.map((p) => p[i]))),
    max: [0, 1, 2].map((i) => Math.max(...pts.map((p) => p[i]))),
  })
  const car = box(all)
  const id = file.replace('-race.glb', '')
  const def = CAR_DEF_BY_ID[id]
  if (def?.shopId) {
    const names = json.nodes.map((n: any) => n.name)
    const wheels = names.filter((n: string) => /^Wheel_/.test(n)).length
    const paint = mats.includes('Paint_Main')
    const controls = def.kind === 'moto' ? names.includes('Fork') : def.kind === 'formula' ? hasSteering : def.id === 'ryusei' || def.class === 'viet' ? glass.length > 0 : hasSteering // VinFast models are exterior-only; cabin is explicit in car-model.ts
    const trailer = def.id !== 'daichi' || names.includes('Trailer')
    const sizeOk = car.max[2] - car.min[2] > 1 && car.max[1] - car.min[1] > 0.5
    const ok = wheels >= 2 && paint && controls && trailer && sizeOk
    if (!ok) failures += 1
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${id} — special ${def.kind}, ${wheels} wheels, Paint_Main ${paint}, controls ${controls}, trailer ${trailer}, raw size ${(car.max[2] - car.min[2]).toFixed(2)}m`)
    continue
  }
  const g = box(glass)
  if (!interior.length || !hasSteering) {
    console.log(`FAIL ${id} — no garage interior (interior verts ${interior.length}, steering ${hasSteering})`)
    failures += 1
    continue
  }
  const inside = box(interior)
  const clearance = g.max[1] - inside.max[1]
  if (clearance < worstClearance) {
    worstClearance = clearance
    worstCar = id
  }
  // The floor and seat bases are wider than the glass (they sit low in the body shell); what must
  // never happen is the interior rising above the roof. The headliner sits under the roof panel,
  // a few cm above the top edge of the glass, so clearance is measured against the car's height.
  const ok = inside.max[1] <= car.max[1] + 0.005 && clearance >= -0.08
  if (!ok) failures += 1
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} ${id} — interior ${Math.round(interiorTris)} tris, top clearance under glass ${(clearance * 100).toFixed(1)} cm, ` +
      `seat top clearance under glass ${((g.max[1] - Math.max(...seats.map((p) => p[1]))) * 100).toFixed(1)} cm, interior top ${inside.max[1].toFixed(2)} vs car height ${car.max[1].toFixed(2)}`,
  )
}

console.log(`\n${files.length} cars, worst top clearance ${(worstClearance * 100).toFixed(1)} cm (${worstCar}), ${failures} failures`)
process.exit(failures ? 1 : 0)
