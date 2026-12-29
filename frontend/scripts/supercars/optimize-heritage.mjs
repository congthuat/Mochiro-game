// Di Sản Việt landmark derivatives from 3DLabTools downloads (Original Content
// License: commercial in-game use + modification allowed, standalone redistribution
// of the original file is not). Simplified to ~16% tris, maps dropped except base
// colour 1024 WebP, quantized. Gates get their centre arch carved to a fair
// drive-through opening (the AI models' arches are too narrow / solid at the base);
// the world lines the cut with a brick arch frame. Usage:
// node optimize-heritage.mjs <in.glb> <out.glb> [carveHalfW carveH]  (fractions of width/height)
import { NodeIO } from '@gltf-transform/core'
import { weld, prune, dedup, quantize, textureCompress } from '@gltf-transform/functions'
import { MeshoptSimplifier } from 'meshoptimizer'
import sharp from 'sharp'
import fs from 'node:fs'
const [from, to, carveW, carveH] = process.argv.slice(2)
await MeshoptSimplifier.ready
const io = new NodeIO()
const doc = await io.read(from)
const count = () => doc.getRoot().listMeshes().reduce((n, m) => n + m.listPrimitives().reduce((k, p) => k + (p.getIndices()?.getCount() ?? 0) / 3, 0), 0)
console.log('in', Math.round(count()), 'tris', Math.round(fs.statSync(from).size / 1024), 'KB')
for (const mat of doc.getRoot().listMaterials()) {
  mat.setNormalTexture(null); mat.setMetallicRoughnessTexture(null)
  mat.setMetallicFactor(0); mat.setRoughnessFactor(0.92); mat.setName('heritage')
}
await doc.transform(weld({ tolerance: 0.00005 }))
if (carveW) {
  // Arch profile: half-width shrinks with height like a round arch.
  for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION'); const idx = prim.getIndices()
    if (!pos || !idx) continue
    const a = pos.getArray(); let minX=1e9,maxX=-1e9,minY=1e9,maxY=-1e9
    for (let i=0;i<a.length;i+=3){minX=Math.min(minX,a[i]);maxX=Math.max(maxX,a[i]);minY=Math.min(minY,a[i+1]);maxY=Math.max(maxY,a[i+1])}
    const cx=(minX+maxX)/2, W=maxX-minX, H=maxY-minY, hw=Number(carveW)*W, hh=Number(carveH)*H
    const src = idx.getArray(); const kept=[]
    for (let i=0;i<src.length;i+=3){
      let x=0,y=0; for(let k=0;k<3;k++){x+=a[src[i+k]*3]/3;y+=a[src[i+k]*3+1]/3}
      const dy=(y-minY)/hh
      const inside = dy<1 && Math.abs(x-cx) < hw*Math.sqrt(Math.max(0,1-dy*dy*0.85))
      if(!inside) kept.push(src[i],src[i+1],src[i+2])
    }
    idx.setArray(new Uint32Array(kept))
    console.log('carved', Math.round((src.length-kept.length)/3), 'tris')
  }
}
for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
  const index = prim.getIndices(); const position = prim.getAttribute('POSITION')
  if (!index || !position) continue
  const source = Uint32Array.from(index.getArray())
  const target = Math.floor((source.length * 0.16) / 3) * 3
  const [reduced] = MeshoptSimplifier.simplify(source, position.getArray(), 3, target, 0.004, [])
  index.setArray(reduced)
}
await doc.transform(weld({ tolerance: 0 }), prune(), dedup(),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [1024, 1024] }),
  quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 }))
await io.write(to, doc)
console.log('out', Math.round(count()), 'tris', Math.round(fs.statSync(to).size / 1024), 'KB')
