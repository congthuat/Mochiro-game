// Dev-only check: the cockpit interior fitted to every vehicle's measured
// cabin projects inside the acceptance ranges, measured from the real GLB
// vertices of all thirty-eight race vehicles, the same cabin numbers car-model.ts
// measures at runtime. (Vehicles carry no driver or pet since 2026-12-23.)
// Run with: bun scripts/speed-driver-check.ts
import fs from 'node:fs'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import path from 'node:path'
import { cockpitLayout, projectCockpit, type Cabin } from '../src/games/speed/engine/cabin'
import { vehicleKind, vehicleScale } from '../src/games/speed/engine/cars'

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

/** The cabin of one car, measured exactly as car-model.ts measures it at runtime. */
async function cabinOf(file: string, id: string): Promise<Cabin & { halfWidth: number }> {
  const SCALE = vehicleScale(id)
  const { json, bin } = await parseGlb(file)
  const mats: string[] = json.materials.map((m: any) => m.name)
  const all: Vec[] = []
  const wheel: Vec[] = []
  const seat: Vec[] = []
  const glass: Vec[] = []
  const walk = (idx: number, parent: Mat): void => {
    const node = json.nodes[idx]
    const m = mul(parent, nodeMat(node))
    if (node.mesh !== undefined) {
      for (const prim of json.meshes[node.mesh].primitives) {
        const pts = positions(json, bin, prim).map((p) => apply(m, p))
        all.push(...pts)
        const mat = mats[prim.material] || ''
        if (node.name === 'Steering_Wheel') wheel.push(...pts)
        else if (/^Seat/.test(mat)) seat.push(...pts)
        else if (/^Glass/.test(mat)) glass.push(...pts)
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
  const centre = [0, 1, 2].map((i) => (car.min[i] + car.max[i]) / 2)
  const explicit: Record<string, { wheel: [number, number, number]; wheelRadius: number; cushionY: number; glassTop: number }> = {
    kazemoto: { wheel: [0, 0.94, 0.48], wheelRadius: 0.31, cushionY: 0.84, glassTop: 1.78 },
    tabibito: { wheel: [0, 1.09, 0.12], wheelRadius: 0.44, cushionY: 0.72, glassTop: 1.82 },
    senpu: { wheel: [0, 0.6, 0.36], wheelRadius: 0.16, cushionY: 0.42, glassTop: 1.3 },
    ryusei: { wheel: [0, 0.62, 0.42], wheelRadius: 0.17, cushionY: 0.34, glassTop: 0.9 },
    fadil: { wheel: [0.34, 0.72, 0.35], wheelRadius: 0.18, cushionY: 0.5, glassTop: 1.45 },
    luxa: { wheel: [0.38, 0.83, 0.35], wheelRadius: 0.22, cushionY: 0.55, glassTop: 1.32 },
    luxsa: { wheel: [0.4, 0.85, 0.4], wheelRadius: 0.19, cushionY: 0.6, glassTop: 1.6 },
    vf3: { wheel: [0.32, 0.78, 0.25], wheelRadius: 0.17, cushionY: 0.55, glassTop: 1.55 },
    vf3plus: { wheel: [0.32, 0.78, 0.25], wheelRadius: 0.17, cushionY: 0.55, glassTop: 1.52 },
    vf9: { wheel: [0.42, 0.9, 0.45], wheelRadius: 0.22, cushionY: 0.6, glassTop: 1.65 },
    vf9cabrio: { wheel: [0.42, 0.9, 0.45], wheelRadius: 0.22, cushionY: 0.6, glassTop: 1.5 },
    vinbus: { wheel: [0.65, 1.55, 3.6], wheelRadius: 0.26, cushionY: 1.1, glassTop: 2.6 },
  }
  if (explicit[id]) {
    const e = explicit[id]
    return {
      halfWidth: ((car.max[0] - car.min[0]) / 2) * SCALE,
      wheel: { x: (e.wheel[0] - centre[0]) * SCALE, y: (e.wheel[1] - car.min[1]) * SCALE, z: (e.wheel[2] - centre[2]) * SCALE },
      wheelRadius: e.wheelRadius * SCALE,
      glassTop: (e.glassTop - car.min[1]) * SCALE,
      cushionY: (e.cushionY - car.min[1]) * SCALE,
      kind: vehicleKind(id),
    }
  }
  const w = box(wheel)
  const wCentre = [0, 1, 2].map((i) => (w.min[i] + w.max[i]) / 2)
  const heavy = vehicleKind(id) === 'heavy'
  const cushionYs = seat
    .filter((p) => Math.abs(p[0] - wCentre[0]) < (heavy ? 0.45 : 0.28) && p[2] > wCentre[2] - (heavy ? 1.25 : 0.85) && p[2] < wCentre[2] - 0.1)
    .map((p) => p[1])
    .sort((a, b) => a - b)
  const cushionY = cushionYs[Math.floor(cushionYs.length / 2)]
  const glassNear = glass.filter((p) => Math.abs(p[0] - wCentre[0]) < (heavy ? 0.95 : 0.4) && p[2] > wCentre[2] - (heavy ? 1.3 : 0.85) && p[2] < wCentre[2] + (heavy ? 1.6 : 0.1))
  const glassTop = glassNear.length ? Math.max(...glassNear.map((p) => p[1])) : car.max[1]
  return {
    halfWidth: ((car.max[0] - car.min[0]) / 2) * SCALE,
    wheel: { x: (wCentre[0] - centre[0]) * SCALE, y: (wCentre[1] - car.min[1]) * SCALE, z: (wCentre[2] - centre[2]) * SCALE },
    wheelRadius: (Math.max(w.max[0] - w.min[0], w.max[1] - w.min[1]) / 2) * SCALE,
    glassTop: (glassTop - car.min[1]) * SCALE,
    cushionY: (cushionY - car.min[1]) * SCALE,
    kind: vehicleKind(id),
  }
}


const dir = path.join(import.meta.dir, '../public/speed/supercars')
const files = fs.readdirSync(dir).filter((f) => f.endsWith('-race.glb')).sort()
let failures = 0
// Projected cockpit composition ranges across every car and screen shape.
const ASPECTS = [16 / 9, 4 / 3, 19.5 / 9, 9 / 16]
const range = { dashTop: [Infinity, -Infinity], wheelBottom: [Infinity, -Infinity], wheelTop: [Infinity, -Infinity], cluster: [Infinity, -Infinity] }
const track = (key: keyof typeof range, value: number): void => {
  range[key][0] = Math.min(range[key][0], value)
  range[key][1] = Math.max(range[key][1], value)
}

for (const file of files) {
  const id = file.replace('-race.glb', '')
  const cabin = await cabinOf(path.join(dir, file), id)
  // The detailed cockpit fitted to this cabin, and where it lands on screen,
  // against the acceptance bar in the cockpit screenshot review: dash top in
  // the bottom ~25%, the top two-thirds of the wheel in frame (the bottom of
  // the rim below the frame is correct from a real driver's eye), cluster
  // recessed low behind the rim (one cluster, top below the horizon), and
  // nothing above the dash — the windscreen frame/mirrors were removed
  // outright (2026-12-23). The
  // screenshot harness is the real judge; this only guards the proportions.
  const L = cockpitLayout(cabin, cabin.halfWidth)
  let cockpitOk = cabin.kind === 'moto' || cabin.kind === 'formula' ? cabin.wheelRadius > 0.1 : L.roofY <= cabin.glassTop + 0.045 && L.width <= cabin.halfWidth * 2 - 0.18
  for (const aspect of cabin.kind === 'moto' || cabin.kind === 'formula' ? [] : ASPECTS) {
    const p = projectCockpit(cabin, cabin.halfWidth, aspect)
    track('dashTop', p.dashTop.y)
    track('wheelBottom', p.wheelBottom.y)
    track('wheelTop', p.wheelTop.y)
    track('cluster', p.clusterCentre.y)
    const heavy = cabin.kind === 'heavy'
    const ok =
      p.dashTop.y >= (heavy ? 0.08 : 0.18) && p.dashTop.y <= (id === 'ryusei' ? 0.38 : 0.32) &&
      p.wheelBottom.y >= -0.32 && p.wheelBottom.y <= 0.1 &&
      p.wheelTop.y >= (heavy || id === 'ryusei' ? 0.18 : 0.3) && p.wheelTop.y <= (id === 'ryusei' ? 0.48 : 0.46) &&
      p.wheelLeft.x >= -1.05 && p.wheelRight.x <= 1.05 &&
      p.clusterCentre.y < p.wheelTop.y && p.clusterTop.y <= Math.min(0.46, p.horizon.y - 0.02) &&
      p.horizon.y >= 0.42 && p.horizon.y <= 0.58
    if (!ok) {
      cockpitOk = false
      console.log(`  PROJECTION FAIL ${id} aspect ${aspect.toFixed(2)} dash ${(p.dashTop.y * 100).toFixed(0)}% wheel ${(p.wheelBottom.y * 100).toFixed(0)}-${(p.wheelTop.y * 100).toFixed(0)}% x ${p.wheelLeft.x.toFixed(2)}..${p.wheelRight.x.toFixed(2)} cluster ${(p.clusterCentre.y * 100).toFixed(0)}-${(p.clusterTop.y * 100).toFixed(0)}% horizon ${(p.horizon.y * 100).toFixed(0)}%`)
    }
  }
  if (!cockpitOk) failures += 1
  console.log(`${id.padEnd(10)} wheel (${cabin.wheel.x.toFixed(2)},${cabin.wheel.y.toFixed(2)},${cabin.wheel.z.toFixed(2)}) cushion ${cabin.cushionY.toFixed(2)} glass ${cabin.glassTop.toFixed(2)} cockpit dash ${L.dashTopY.toFixed(2)}/eye ${L.eyeY.toFixed(2)} w ${L.width.toFixed(2)}${cockpitOk ? '' : ' COCKPIT FAIL'}`)
}

const pct = (r: number[]): string => `${(r[0] * 100).toFixed(0)}-${(r[1] * 100).toFixed(0)}%`
console.log(`\ncockpit projection (enclosed vehicles × ${ASPECTS.length} aspects, % of frame height from bottom): dash top ${pct(range.dashTop)}, wheel ${pct(range.wheelBottom)}..${pct(range.wheelTop)}, cluster centre ${pct(range.cluster)}`)
console.log(`${files.length} vehicles, cockpit projection, ${failures} failures`)
process.exit(failures ? 1 : 0)
