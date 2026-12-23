// Trackside props from Kenney's Racing Kit (CC0, public/speed/props): barriers, flags, gantries, tents, cones, trees.
// They are plain, flat-coloured pieces; the world scales them to fit and plants them in bulk as instanced meshes.
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

const NAMES = ['barrierRed', 'barrierWhite', 'flagCheckers', 'flagRed', 'flagGreen', 'overheadLights', 'tent', 'tentClosed', 'pylon', 'treeLarge', 'treeSmall']

interface Part {
  geometry: THREE.BufferGeometry
  material: THREE.Material
}

const parts = new Map<string, Part[]>()
let loading: Promise<void> | null = null

export const propsReady = (): boolean => parts.size > 0

/** Loads the props once. Never rejects: without them the track keeps its plain walls and arch. */
export function preloadProps(): Promise<void> {
  if (!loading) {
    const loader = new GLTFLoader()
    loading = Promise.all(
      NAMES.map(async (name) => {
        try {
          const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}speed/props/${name}.gltf`)
          const list: Part[] = []
          // The files carry the spot they had in the kit's own layout; only the shapes are kept, standing on the
          // ground and centred over their own middle.
          const box = new THREE.Box3()
          gltf.scene.updateMatrixWorld(true)
          // Bake each node's transform into its geometry: several kit pieces (tents, flags) only
          // get their shape from the node matrix, and cloning the raw geometry left flat slabs.
          const baked: { geometry: THREE.BufferGeometry; material: THREE.Material }[] = []
          gltf.scene.traverse((o) => {
            const mesh = o as THREE.Mesh
            if (!mesh.isMesh) return
            const geometry = mesh.geometry.clone()
            geometry.applyMatrix4(mesh.matrixWorld)
            geometry.computeBoundingBox()
            box.union(geometry.boundingBox!)
            baked.push({ geometry, material: mesh.material as THREE.Material })
          })
          const centre = box.getCenter(new THREE.Vector3())
          for (const part of baked) {
            part.geometry.translate(-centre.x, -box.min.y, -centre.z)
            list.push(part)
          }
          parts.set(name, list)
        } catch {
          /* that prop is skipped */
        }
      })
    ).then(() => { if (parts.size === 0) loading = null })
  }
  return loading
}

export interface Placement {
  x: number
  y: number
  z: number
  /** Turn about the vertical axis: the model's own x axis ends up pointing along (cos, -sin). */
  turn: number
  scale: [number, number, number]
}

/** One instanced mesh per material of the prop, with every placement planted. Empty when the prop did not load. */
export function plant(name: string, placements: Placement[]): THREE.InstancedMesh[] {
  const list = parts.get(name)
  if (!list || !placements.length) return []
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const up = new THREE.Vector3(0, 1, 0)
  return list.map(({ geometry, material }) => {
    const mesh = new THREE.InstancedMesh(geometry, material, placements.length)
    placements.forEach((p, i) => {
      q.setFromAxisAngle(up, p.turn)
      m.compose(new THREE.Vector3(p.x, p.y, p.z), q, new THREE.Vector3(...p.scale))
      mesh.setMatrixAt(i, m)
    })
    mesh.instanceMatrix.needsUpdate = true
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.frustumCulled = false
    return mesh
  })
}
