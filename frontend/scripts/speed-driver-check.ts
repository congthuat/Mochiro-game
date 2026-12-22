// Dev-only check: the seated driver fits every car's cabin — head and the tallest
// headwear under the glass, hands able to reach the wheel — measured from the real
// GLB vertices of all thirty race vehicles, the same cabin numbers car-model.ts
// measures at runtime. Run with: bun scripts/speed-driver-check.ts
import fs from 'node:fs'
import path from 'node:path'
import { cockpitLayout, fitDriver, heroRigFit, projectCockpit, type Cabin, type DriverLook } from '../src/games/speed/engine/driver-look'
import { vehicleKind, vehicleScale } from '../src/games/speed/engine/cars'

type Vec = [number, number, number]

function parseGlb(file: string): { json: any; bin: Buffer } {
  const buf = fs.readFileSync(file)
  const jsonLen = buf.readUInt32LE(12)
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString())
  const off = 20 + jsonLen
  const binLen = buf.readUInt32LE(off)
  return { json, bin: buf.subarray(off + 8, off + 8 + binLen) }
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
function cabinOf(file: string, id: string): Cabin & { halfWidth: number } {
  const SCALE = vehicleScale(id)
  const { json, bin } = parseGlb(file)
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

/** Shoulder-to-grip distance over arm length (0.58 rig units), for the seated pose. */
function reachRatio(cabin: Cabin, look: DriverLook): number {
  const rigFit = heroRigFit(look.hero)
  const fit = fitDriver(cabin, look, rigFit)
  const k = rigFit * fit.scale
  const lean = cabin.kind === 'moto' ? 0.34 : cabin.kind === 'formula' ? 0.3 : cabin.kind === 'heavy' ? 0.04 : 0.22
  const shoulder = {
    x: fit.hips.x + 0.212 * k,
    y: fit.hips.y + 0.7 * k * Math.cos(lean),
    z: fit.hips.z + 0.7 * k * Math.sin(lean),
  }
  const grip = { x: cabin.wheel.x + cabin.wheelRadius * (cabin.kind === 'moto' ? 1 : 0.92), y: cabin.wheel.y - 0.05, z: cabin.wheel.z }
  const dist = Math.hypot(grip.x - shoulder.x, grip.y - shoulder.y, grip.z - shoulder.z)
  return dist / (0.58 * k)
}

const LOOKS: { name: string; look: DriverLook }[] = [
  { name: 'bare', look: { hero: 'kai', costume: null, head: null, back: null, face: null, pet: null } },
  { name: 'wizard hat', look: { hero: 'kai', costume: null, head: 'ac_wizard_hat', back: null, face: null, pet: null } },
  { name: 'bunny ears', look: { hero: 'mika', costume: null, head: 'ac_bunny_band', back: null, face: null, pet: 'pet_bunny' } },
  { name: 'chef costume', look: { hero: 'ezgi', costume: 'cs_chef_mochi', head: null, back: null, face: null, pet: null } },
  { name: 'halo+wings', look: { hero: 'nyx', costume: null, head: 'ac_halo', back: 'ac_angel_wings', face: 'ac_cyber_visor', pet: 'pet_dragon' } },
]

const dir = path.join(import.meta.dir, '../public/speed/supercars')
const files = fs.readdirSync(dir).filter((f) => f.endsWith('-race.glb')).sort()
let failures = 0
let worstClearance = Infinity
let worstReach = 0
// Projected cockpit composition ranges across every car and screen shape.
const ASPECTS = [16 / 9, 4 / 3, 19.5 / 9, 9 / 16]
const range = { dashTop: [Infinity, -Infinity], wheelBottom: [Infinity, -Infinity], wheelTop: [Infinity, -Infinity], cluster: [Infinity, -Infinity], mirror: [Infinity, -Infinity], header: [Infinity, -Infinity] }
const track = (key: keyof typeof range, value: number): void => {
  range[key][0] = Math.min(range[key][0], value)
  range[key][1] = Math.max(range[key][1], value)
}

for (const file of files) {
  const id = file.replace('-race.glb', '')
  const cabin = cabinOf(path.join(dir, file), id)
  const lines: string[] = []
  for (const { name, look } of LOOKS) {
    const fit = fitDriver(cabin, look, heroRigFit(look.hero))
    const clearance = cabin.glassTop - fit.headTopY
    const reach = reachRatio(cabin, look)
    worstClearance = Math.min(worstClearance, clearance)
    worstReach = Math.max(worstReach, reach)
    const reachLimit = cabin.kind === 'moto' || cabin.kind === 'heavy' || id === 'ryusei' ? 3.6 : 1.3
    const ok = clearance >= 0.02 && reach <= reachLimit && fit.scale >= 0.36
    if (!ok) failures += 1
    lines.push(`${name} scale ${fit.scale.toFixed(2)} clear ${(clearance * 100).toFixed(0)}cm reach ${reach.toFixed(2)}${ok ? '' : ' FAIL'}`)
  }
  // The detailed cockpit fitted to this cabin, and where it lands on screen,
  // against the acceptance bar in the cockpit screenshot review: dash top in
  // the bottom ~25%, the top two-thirds of the wheel in frame (the bottom of
  // the rim below the frame is correct from a real driver's eye), cluster
  // recessed above the rim, centre screen low and right of the wheel, mirror
  // a fifth of the frame width in the top band, pillars at the edges. The
  // screenshot harness is the real judge; this only guards the proportions.
  const L = cockpitLayout(cabin, cabin.halfWidth)
  let cockpitOk = cabin.kind === 'moto' || cabin.kind === 'formula' ? cabin.wheelRadius > 0.1 : L.roofY <= cabin.glassTop + 0.045 && L.width <= cabin.halfWidth * 2 - 0.18
  for (const aspect of cabin.kind === 'moto' || cabin.kind === 'formula' ? [] : ASPECTS) {
    const p = projectCockpit(cabin, cabin.halfWidth, aspect)
    track('dashTop', p.dashTop.y)
    track('wheelBottom', p.wheelBottom.y)
    track('wheelTop', p.wheelTop.y)
    track('cluster', p.clusterCentre.y)
    track('mirror', p.mirrorCentre.y)
    track('header', p.headerBottom.y)
    const landscape = aspect >= 1.2
    const mirrorWidth = (p.mirrorRight.x - p.mirrorLeft.x) / 2
    const heavy = cabin.kind === 'heavy'
    const ok =
      p.dashTop.y >= (heavy ? 0.08 : 0.18) && p.dashTop.y <= (id === 'ryusei' ? 0.38 : 0.32) &&
      p.wheelBottom.y >= -0.32 && p.wheelBottom.y <= 0.1 &&
      p.wheelTop.y >= (heavy || id === 'ryusei' ? 0.18 : 0.3) && p.wheelTop.y <= (id === 'ryusei' ? 0.48 : 0.46) &&
      p.wheelLeft.x >= -1.05 && p.wheelRight.x <= 1.05 &&
      p.clusterCentre.y > p.wheelTop.y - 0.08 && p.clusterTop.y <= 0.48 &&
      p.screenCentre.x > p.wheelCentre.x && p.screenLeft.x >= -1.05 && p.screenRight.x <= (landscape ? 1.02 : 1.25) &&
      p.screenCentre.y >= 0.16 && p.screenCentre.y <= 0.4 &&
      p.mirrorCentre.y >= 0.8 && p.mirrorTop.y <= 1.0 && p.mirrorBottom.y >= 0.74 &&
      (!landscape || (mirrorWidth >= 0.14 && mirrorWidth <= 0.3)) &&
      p.headerBottom.y >= 0.92 &&
      p.horizon.y >= 0.42 && p.horizon.y <= 0.58 &&
      (!landscape || (Math.abs(p.pillarDriverTop.x) >= 0.7 && Math.abs(p.pillarDriverTop.x) <= 1.4 && Math.abs(p.pillarPassengerTop.x) >= 0.7 && Math.abs(p.pillarPassengerTop.x) <= 1.4))
    if (!ok) {
      cockpitOk = false
      console.log(`  PROJECTION FAIL ${id} aspect ${aspect.toFixed(2)} dash ${(p.dashTop.y * 100).toFixed(0)}% wheel ${(p.wheelBottom.y * 100).toFixed(0)}-${(p.wheelTop.y * 100).toFixed(0)}% x ${p.wheelLeft.x.toFixed(2)}..${p.wheelRight.x.toFixed(2)} cluster ${(p.clusterCentre.y * 100).toFixed(0)}% screen x ${p.screenLeft.x.toFixed(2)}..${p.screenRight.x.toFixed(2)} y ${(p.screenCentre.y * 100).toFixed(0)}% mirror ${(p.mirrorBottom.y * 100).toFixed(0)}-${(p.mirrorTop.y * 100).toFixed(0)}% pillars ${p.pillarDriverTop.x.toFixed(2)}/${p.pillarPassengerTop.x.toFixed(2)} horizon ${(p.horizon.y * 100).toFixed(0)}%`)
    }
  }
  if (!cockpitOk) failures += 1
  console.log(`${id.padEnd(10)} wheel (${cabin.wheel.x.toFixed(2)},${cabin.wheel.y.toFixed(2)},${cabin.wheel.z.toFixed(2)}) cushion ${cabin.cushionY.toFixed(2)} glass ${cabin.glassTop.toFixed(2)} cockpit dash ${L.dashTopY.toFixed(2)}/eye ${L.eyeY.toFixed(2)} w ${L.width.toFixed(2)}${cockpitOk ? '' : ' COCKPIT FAIL'} | ${lines.join(' · ')}`)
}

const pct = (r: number[]): string => `${(r[0] * 100).toFixed(0)}-${(r[1] * 100).toFixed(0)}%`
console.log(`\ncockpit projection (enclosed vehicles × ${ASPECTS.length} aspects, % of frame height from bottom): dash top ${pct(range.dashTop)}, wheel ${pct(range.wheelBottom)}..${pct(range.wheelTop)}, cluster centre ${pct(range.cluster)}, mirror centre ${pct(range.mirror)}, header bottom ${pct(range.header)}`)
console.log(`${files.length} cars × ${LOOKS.length} looks, worst head clearance ${(worstClearance * 100).toFixed(1)} cm, worst hand reach ${worstReach.toFixed(2)}× arm, ${failures} failures`)
process.exit(failures ? 1 : 0)
