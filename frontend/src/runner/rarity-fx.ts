// What makes a costume look worth its price. Common is plain cloth; every step up adds something
// you can see from across a room:
//   uncommon   a trim stripe (already in the costume)
//   rare       a warmer glow on the cloth
//   epic       a band of light that slides across the cloth, and a few sparks drifting round the hero
//   legendary  all of that, more of it, a soft aura behind the hero and a ring of light at its feet
import * as THREE from 'three'
import type { CostumeRarity } from './costumes'

export interface RarityFx {
  /** The shared clock the cloth shader reads. */
  time: { value: number }
  /** How strong the sliding band is (0 for none). */
  shimmer: number
  /** The self-lit lift of the cloth. */
  glow: number
  update(dt: number): void
  dispose(): void
}

const SOFT = (): THREE.CanvasTexture => {
  const size = 64
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
    grad.addColorStop(0, 'rgba(255,255,255,1)')
    grad.addColorStop(0.35, 'rgba(255,255,255,0.45)')
    grad.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, size, size)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

export function createRarityFx(parent: THREE.Object3D, rarity: CostumeRarity, accent: string): RarityFx {
  const time = { value: 0 }
  // A player who asked their device for less motion gets the warmer glow, without the moving light.
  const calm = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const fx: RarityFx = {
    time,
    shimmer: calm ? 0 : rarity === 'epic' ? 0.4 : rarity === 'legendary' ? 0.6 : 0,
    glow: rarity === 'rare' ? 0.34 : rarity === 'epic' ? 0.4 : rarity === 'legendary' ? 0.46 : 0.26,
    update: (dt) => {
      time.value += dt
    },
    dispose: () => undefined,
  }
  if (calm || (rarity !== 'epic' && rarity !== 'legendary')) return fx

  const colour = new THREE.Color(accent)
  const soft = SOFT()
  const group = new THREE.Group()
  group.name = 'costume:fx'
  const disposables: { dispose(): void }[] = [soft]

  // Sparks drifting up and round the hero.
  const count = rarity === 'legendary' ? 18 : 10
  const positions = new Float32Array(count * 3)
  const sparkGeometry = new THREE.BufferGeometry()
  sparkGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  const sparkMaterial = new THREE.PointsMaterial({ color: colour, size: 0.16, map: soft, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true })
  const sparks = new THREE.Points(sparkGeometry, sparkMaterial)
  sparks.frustumCulled = false
  group.add(sparks)
  disposables.push(sparkGeometry, sparkMaterial)

  let aura: THREE.Sprite | null = null
  let ring: THREE.Mesh | null = null
  if (rarity === 'legendary') {
    const auraMaterial = new THREE.SpriteMaterial({ map: soft, color: colour, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending })
    aura = new THREE.Sprite(auraMaterial)
    aura.position.set(0, 0.95, -0.55)
    aura.scale.set(3.1, 3.1, 1)
    group.add(aura)
    const ringGeometry = new THREE.RingGeometry(0.62, 0.78, 40)
    const ringMaterial = new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })
    ring = new THREE.Mesh(ringGeometry, ringMaterial)
    ring.rotation.x = -Math.PI / 2
    ring.position.y = 0.03
    group.add(ring)
    disposables.push(auraMaterial, ringGeometry, ringMaterial)
  }
  parent.add(group)

  fx.update = (dt) => {
    time.value += dt
    const t = time.value
    for (let i = 0; i < count; i += 1) {
      const phase = (i / count) * Math.PI * 2
      const lift = (t * 0.22 + i * 0.37) % 1
      const radius = 0.78 + Math.sin(t * 0.7 + i) * 0.1
      positions[i * 3] = Math.sin(phase + t * 0.9) * radius
      positions[i * 3 + 1] = 0.15 + lift * 1.7
      positions[i * 3 + 2] = Math.cos(phase + t * 0.9) * radius * 0.8
    }
    sparkGeometry.attributes.position.needsUpdate = true
    if (aura) (aura.material as THREE.SpriteMaterial).opacity = 0.42 + Math.sin(t * 1.6) * 0.1
    if (ring) {
      const pulse = 1 + Math.sin(t * 2.2) * 0.05
      ring.scale.set(pulse, pulse, 1)
    }
  }
  fx.dispose = () => {
    group.removeFromParent()
    for (const item of disposables) item.dispose()
  }
  return fx
}
