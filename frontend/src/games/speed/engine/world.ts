// What you see: the road, the scenery, the cars, the camera and the sparks. It only reads the race;
// nothing here changes how a car drives.
import * as THREE from 'three'
import { hasModel, loadGarageCar, makeModelCar, modelState, VIET_CLOSED_IDS, type Lod, type ModelCar } from './car-model'
import { addLivery } from './livery'
import { Studio, GarageCamera } from './studio'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js'
import { plant, preloadProps, propsReady, type Placement } from './props'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { forwardSpeed, speedOf, type CarState } from './car'
import type { Items } from './items'
import type { Race, Racer } from './race'
import { makeRng } from './rng'
import type { Track } from './track'
import type { Livery, PaintFinish, VehicleKind } from './cars'
import { buildCockpit, type Cockpit } from './cockpit'
import { tetDecorOn } from '../tet'
import { cockpitCamera, cockpitLayout, type Cabin } from './cabin'

export type Quality = 'low' | 'medium' | 'high'

/** Sakura weather variants, selectable with ?weather=golden|mist or setWeatherVariant(). */
export type WeatherVariant = 'default' | 'golden' | 'mist'

/** Multipliers (0 = off, 1 = as authored) for the ambient FX a weather preset drives. */
export interface WeatherFx {
  petals: number
  rain: number
  clouds: number
  spray: number
  bloom: number
}

/**
 * One weather preset struct drives the whole look of a track: sun, sky, fog,
 * wetness, exposure, wind and ambient FX. A variant (Sakura golden/mist) is
 * the same struct with different numbers, never a second code path.
 */
export interface WeatherPreset {
  sky: [number, number, number]
  fog: number
  fogNear: number
  fogFar: number
  hemi: [number, number, number]
  sun: [number, number]
  /** Direction from the car toward the sun/moon light, in metres (also places the sun disc). */
  sunDir: [number, number, number]
  ground: number
  asphalt: [number, number]
  centre: number
  kerb: [number, number]
  wall: [number, number]
  hill: number
  exposure: number
  /** 0 dry .. 1 soaked: one global knob darkening albedo and dropping roughness (see setWet). */
  wet: number
  /** Foliage/petal wind: strength 0..~1.2, a horizontal direction, and how gusty it is. */
  wind: { strength: number; direction: [number, number]; gust: number }
  fx: WeatherFx
  /** How strongly the cars reflect the room (less at night, when there is less to reflect). */
  envScale: number
  /** How brightly the lamps of the cars glow, and how much underglow they wear when not boosting. */
  lamps: number
  under: number
}

type Theme = WeatherPreset

/** What the auto-quality controller did, reported through SpeedWorld.onAutoQuality. */
export interface AutoQualityEvent {
  kind: 'scale-down' | 'scale-up' | 'scale-undo' | 'tier-down' | 'tier-trial-up' | 'tier-undo'
  /** The tier the controller now wants (never above the user's chosen ceiling). */
  quality: Quality
  previousQuality: Quality
  renderScale: number
  previousRenderScale: number
  emaMs: number
  ceiling: Quality
}

export interface AutoQualityState {
  enabled: boolean
  /** The quality the user chose: the controller never asks for more than this. */
  ceiling: Quality
  /** The tier the controller currently wants; the caller applies tier changes at menu/loading. */
  quality: Quality
  renderScale: number
  emaMs: number
  /** Locked render-scale ceiling after a failed scale-up trial (1 = no lock). */
  scaleCeiling: number
  /** Locked tier ceiling after a failed tier-up trial. */
  tierCeiling: Quality
  /** Current patience before the next upgrade trial, in ms (triples after a failed trial). */
  patienceMs: number
  trial: 'scale' | 'tier' | null
}

const QUALITY_ORDER: Quality[] = ['low', 'medium', 'high']

/**
 * Decor budget per quality tier: how many of the built instances may draw at
 * once, how far decor draws, and how far it still casts shadows. Nearest
 * instances win, so the roadside stays dense and the far field thins first.
 */
const LOD_FACTOR: Record<Quality, { count: number; draw: number; shadow: number }> = {
  low: { count: 0.65, draw: 0.62, shadow: 0.55 },
  medium: { count: 0.85, draw: 0.82, shadow: 0.75 },
  high: { count: 1, draw: 1, shadow: 1 },
}

/** The race cameras, in the order the C key (and the on-screen button) cycles them. */
export type CameraMode = 'far' | 'near' | 'cockpit' | 'hood'
export const CAMERA_MODES: CameraMode[] = ['far', 'near', 'cockpit', 'hood']

/** One car's place on the road, for drawing. */
export interface RenderPose {
  x: number
  z: number
  heading: number
}

/**
 * Render interpolation between fixed simulation steps: the race steps at 60 Hz, the screen
 * may refresh at 120/144 Hz, and drawing the raw step pose made every second frame stand
 * still then jump — judder, worst in the cockpit where the dash is centimetres away.
 * `prev` is each car's pose before the last step, `alpha` how far the render clock has
 * travelled from that step to the current one (0..1). Drawing lags the simulation by at
 * most one step (16.7 ms), the standard trade for smooth motion at any refresh rate.
 */
export interface PoseInterp {
  alpha: number
  prev: ReadonlyMap<number, RenderPose>
}

const THEMES: Record<'sakura' | 'neon' | 'saigon' | 'desert' | 'snow' | 'heritage' | 'phoco', WeatherPreset> = {
  sakura: {
    // Bright daylight: clear blue overhead, pale blue horizon, white-warm high sun.
    // The scene is lit by diffuse sky light; the paint's env reflection stays at the
    // calmer level set when the glare was fixed, so silver cars do not blow out again.
    sky: [0x2e7cd6, 0x74b6ec, 0xd9efff],
    fog: 0xcfe4f5,
    fogNear: 230,
    fogFar: 920,
    hemi: [0xd6ecff, 0x8fbf6a, 0.9],
    sun: [0xfff3e0, 2.55],
    ground: 0x74c257,
    asphalt: [0xffffff, 0xeef2f8],
    centre: 0xfff6d8,
    kerb: [0xff3d4d, 0xffffff],
    wall: [0xfff4f8, 0xffc9dc],
    hill: 0x6fb877,
    exposure: 1.04,
    lamps: 0.7,
    envScale: 0.72,
    under: 0,
    sunDir: [130, 235, 75],
    wet: 0,
    wind: { strength: 0.55, direction: [0.8, 0.35], gust: 0.5 },
    fx: { petals: 1, rain: 0, clouds: 1, spray: 0, bloom: 1 },
  },
  neon: {
    sky: [0x0a0828, 0x2a1858, 0xff5fa8],
    fog: 0x241850,
    fogNear: 90,
    fogFar: 850,
    hemi: [0x8a7cff, 0x241a4a, 0.78],
    sun: [0xb9a6ff, 0.45],
    ground: 0x141126,
    // Wet asphalt reads darker than dry.
    asphalt: [0xd9e2f8, 0xbcc9ea],
    centre: 0x6fe3f5,
    kerb: [0x17a8c8, 0xd84a92],
    wall: [0x2a2f55, 0x3a2a66],
    hill: 0x2b1f55,
    exposure: 1.0,
    lamps: 1.6,
    envScale: 0.8,
    under: 0.26,
    sunDir: [175, 150, 95],
    wet: 1,
    wind: { strength: 0.35, direction: [0.6, -0.4], gust: 0.3 },
    fx: { petals: 0, rain: 1, clouds: 0, spray: 1, bloom: 1 },
  },
  saigon: {
    // A warm old-quarter night, not Arc City's violet one: deep teal-blue overhead, amber
    // haze at the horizon from ten thousand shopfronts, sodium street light. Everything is
    // kept a notch dimmer than Neon — the first night pass there washed white, and lanterns
    // should glow, not glare.
    sky: [0x0b1626, 0x1d2f42, 0x8a5a34],
    fog: 0x2a2118,
    fogNear: 110,
    fogFar: 820,
    hemi: [0x7d8aa8, 0x2a1c12, 0.62],
    sun: [0xc8b498, 0.5],
    ground: 0x241a14,
    // Dry asphalt, warm-dark; the canal and the shopfronts do the reflecting, not the road.
    asphalt: [0xa89a8c, 0x97887a],
    centre: 0xffdf9e,
    kerb: [0xc94436, 0xf7ead0],
    wall: [0x4a3a2c, 0x5d4630],
    hill: 0x2c2118,
    exposure: 1.02,
    lamps: 1.45,
    envScale: 0.75,
    under: 0.16,
    sunDir: [175, 150, 95],
    wet: 0.05,
    wind: { strength: 0.25, direction: [0.5, 0.3], gust: 0.25 },
    fx: { petals: 0.6, rain: 0, clouds: 0, spray: 0, bloom: 1 },
  },
  desert: {
    // Sunset over sand: violet-blue overhead, a band of fire at the horizon,
    // warm bounce off the dunes. Bright like Sakura (it is still daylight),
    // but every colour is shifted amber so paint reads golden, not pink.
    sky: [0x3a4a8a, 0xd96a4a, 0xffc98a],
    fog: 0xe8a878,
    fogNear: 260,
    fogFar: 1050,
    hemi: [0xffd9b0, 0xc98a54, 0.85],
    sun: [0xffb070, 2.3],
    ground: 0xd9a86a,
    asphalt: [0xf2e2cc, 0xe8d4b8],
    centre: 0xffffff,
    kerb: [0xd15436, 0xfbf0da],
    wall: [0xb87a4e, 0x9c6238],
    hill: 0xc98a54,
    exposure: 1.03,
    lamps: 0.9,
    envScale: 0.75,
    under: 0.05,
    sunDir: [-260, 95, -70],
    wet: 0,
    wind: { strength: 0.9, direction: [1, 0.2], gust: 0.7 },
    fx: { petals: 0.7, rain: 0, clouds: 0, spray: 0, bloom: 1 },
  },
  snow: {
    // Cold dawn on the peak: pale steel-blue sky, a pink seam at the horizon,
    // blue shadow and white ground. Daylight-bright so the road reads, with
    // warm lamp heads as the only amber in the scene.
    sky: [0x5a7fb8, 0xa8c4e4, 0xf2d8dc],
    fog: 0xc4d4e8,
    fogNear: 220,
    fogFar: 950,
    hemi: [0xd8e8ff, 0x9ab4cc, 0.95],
    sun: [0xffe8d8, 2.2],
    ground: 0xe4ecf4,
    asphalt: [0xd4dde8, 0xc6d2e0],
    centre: 0xffe9a8,
    kerb: [0x2e6ab8, 0xf4f8fc],
    wall: [0x8aa4bc, 0x7490ac],
    hill: 0xaec6dc,
    exposure: 1.02,
    lamps: 1.0,
    envScale: 0.7,
    under: 0.04,
    sunDir: [240, 120, 90],
    wet: 0.12,
    wind: { strength: 0.7, direction: [-0.7, 0.3], gust: 0.6 },
    fx: { petals: 1, rain: 0, clouds: 1, spray: 0, bloom: 1 },
  },
  heritage: {
    // Clear Vietnamese morning: high blue sky, warm sun, green ground, red-gold
    // kerbs echoing the gates. Bright like Sakura so the landmarks read from far.
    sky: [0x2a74c8, 0x6fb2e8, 0xe4f2e2],
    fog: 0xd8ecd8,
    fogNear: 260,
    fogFar: 980,
    hemi: [0xd6ecff, 0x7ab85e, 0.92],
    sun: [0xfff2d8, 2.6],
    ground: 0x6ab854,
    asphalt: [0xffffff, 0xf2f0e6],
    centre: 0xffe9a8,
    kerb: [0xd92b20, 0xffd23a],
    wall: [0xf2e3c2, 0xd9b98a],
    hill: 0x5da84e,
    exposure: 1.04,
    lamps: 0.7,
    envScale: 0.72,
    under: 0,
    sunDir: [150, 240, 90],
    wet: 0,
    wind: { strength: 0.5, direction: [0.7, 0.3], gust: 0.45 },
    fx: { petals: 0.5, rain: 0, clouds: 1, spray: 0, bloom: 0.9 },
  },
  phoco: {
    // Clear old-quarter morning: high blue sky over ochre tube houses, warm
    // sun raking down the street canyon, pale haze at the end of each straight
    // so the next square corner reads before you reach it. Bright like Sakura
    // (the user asked for a clearly lit daytime street), ground is city earth.
    sky: [0x2e7cd6, 0x7ab8ec, 0xf2e8d2],
    fog: 0xe2e4d2,
    fogNear: 240,
    fogFar: 920,
    hemi: [0xd8ecff, 0xb09a72, 0.94],
    sun: [0xfff0d4, 2.6],
    ground: 0x9a8a76,
    asphalt: [0xf6efe2, 0xe9e0cc],
    centre: 0xffdf8a,
    kerb: [0xc23a2a, 0xf7ead0],
    wall: [0xb85c3e, 0x9a4a34],
    hill: 0x8a9a72,
    exposure: 1.04,
    lamps: 0.7,
    envScale: 0.72,
    under: 0,
    sunDir: [170, 250, 110],
    wet: 0,
    wind: { strength: 0.4, direction: [0.6, 0.3], gust: 0.4 },
    fx: { petals: 0.35, rain: 0, clouds: 1, spray: 0, bloom: 0.85 },
  },
}

/**
 * Sakura's two extra weathers. The default above stays the clear daylight the
 * track was tuned in; golden is a low warm sun, mist a pale damp morning.
 * Both are pure preset numbers over the same struct.
 */
const SAKURA_VARIANTS: Record<Exclude<WeatherVariant, 'default'>, WeatherPreset> = {
  golden: {
    ...THEMES.sakura,
    sky: [0x3a5a9c, 0xd98a5a, 0xffd9a0],
    fog: 0xf0c49a,
    fogNear: 190,
    fogFar: 780,
    hemi: [0xffd9b0, 0x7a9a58, 0.82],
    sun: [0xffb36b, 2.35],
    sunDir: [-280, 105, -60],
    ground: 0x6fae52,
    exposure: 1.06,
    envScale: 0.78,
    lamps: 0.95,
    wet: 0.05,
    wind: { strength: 0.7, direction: [0.9, 0.25], gust: 0.6 },
    fx: { petals: 1.25, rain: 0, clouds: 0.7, spray: 0, bloom: 1.15 },
  },
  mist: {
    ...THEMES.sakura,
    sky: [0x7d94a8, 0xaebfcc, 0xe2e9ec],
    fog: 0xc9d6dc,
    fogNear: 55,
    fogFar: 430,
    hemi: [0xcfe0e8, 0x7d9a72, 0.95],
    sun: [0xe8f0f2, 1.25],
    sunDir: [150, 190, 80],
    ground: 0x6da85e,
    asphalt: [0xe8edf2, 0xdde4ea],
    exposure: 1.0,
    envScale: 0.55,
    lamps: 1.05,
    wet: 0.32,
    wind: { strength: 0.3, direction: [0.5, 0.4], gust: 0.25 },
    fx: { petals: 0.45, rain: 0, clouds: 0.35, spray: 0.25, bloom: 0.7 },
  },
}

/** The two night tracks; Sakura, the desert sunset and the snow dawn are daylight. */
const isNight = (theme: string): boolean => theme === 'neon' || theme === 'saigon'

const TIER_COLOURS = [0x9fd8ff, 0x58b8ff, 0xffa63a, 0xc76bff]

interface CarView {
  group: THREE.Group
  bubble: THREE.Mesh
  body: THREE.Group
  wheels: THREE.Object3D[]
  front: THREE.Object3D[]
  flame: THREE.Mesh
  glow: THREE.Mesh
  beam: THREE.Mesh
  tailGlow: THREE.Mesh
  lampHalo: THREE.Group
  setLampGlow: ((value: number, brake?: number) => void) | null
  cabin: Cabin | null
  setSteer: ((steer: number) => void) | null
  /** Damped steering-wheel angle. */
  steerK: number
  prevVf: number
  flameK: number
  settleK: number
  /** Smoothed road height under the body and its vertical speed (spring, see syncCar). */
  yK: number | null
  yVel: number
  /** Damped pitch on the hill, so the nose follows the grade without stepping. */
  pitchK: number
  blob: THREE.Mesh
  spin: number
  wheelR: number
  /** Half the car's length in metres, for the hood camera. */
  half: number
  halfWidth: number
  height: number
  kind: VehicleKind
  setTrailer: ((angle: number) => void) | null
  trailerK: number
  prevHeading: number | null
  /** The glasshouse meshes: hidden from the cockpit so the tint never veils the road. */
  glass: THREE.Object3D[]
  /** The grafted light interior, hidden while the detailed cockpit shows. */
  interior: THREE.Object3D[]
  /** Detailed cockpit interior (player only), shown in cockpit view and the garage. */
  cockpit: Cockpit | null
  /** Exterior shell materials, clipped away behind the dash in cockpit view
      so only the low bonnet ahead of the windscreen remains. The body is one
      merged mesh per material, so hiding whole meshes would take the bonnet
      with the roof; a clipping plane at the dash keeps exactly the front. */
  shellMats: THREE.Material[]
  shellClip: THREE.Plane
  /** Car-local z of the clipping plane (just ahead of the dash pad). */
  shellClipZ: number
  shellMeshes: THREE.Object3D[]
  shellClipped: boolean
  /** The dressed model copy, when this view has one (repaint + dispose). */
  model: ModelCar | null
  /** Still waiting for its GLB: drawn as nothing in the studio, a faint ghost
   *  on the road — never the plain box car, which only stands in after a
   *  load has failed for real (retries included). */
  placeholder: boolean
  bodyId: string
  lod: Lod
  /** Fallback car's paint/stripe/glass, for repainting without a rebuild. */
  fallbackPaint: THREE.MeshStandardMaterial | null
  fallbackStripe: THREE.MeshStandardMaterial | null
  /** Frees everything this view alone owns. */
  disposeView: () => void
}

function standard(color: number | string, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.15, ...extra })
}

/**
 * The pool two headlamps throw on the asphalt: two overlapping lobes, brightest
 * just ahead of the bumper and feathered to nothing at every edge. Drawn once.
 * (The old radial ellipse stretched 10 m showed its rim; a volumetric cone was
 * worse — from the chase camera you sit inside a rival's cone and it reads as a
 * sheet of coloured glass across the road, which is exactly what the user
 * photographed. Light belongs on the road surface, not in a solid.)
 */
let headlightPool: THREE.CanvasTexture | null = null
function headlightPoolTexture(): THREE.CanvasTexture {
  if (!headlightPool) {
    const canvas = document.createElement('canvas')
    canvas.width = 128
    canvas.height = 256
    const ctx = canvas.getContext('2d')!
    ctx.globalCompositeOperation = 'lighter'
    // Canvas top is the bumper end of the pool once the plane is laid flat
    // (rotation.x = -PI/2 puts the plane's top edge toward the car), so the
    // bright heart of each lobe sits near the top and dies away forward.
    for (const cx of [42, 86]) {
      const g = ctx.createRadialGradient(cx, 34, 4, cx, 106, 118)
      g.addColorStop(0, 'rgba(255,255,255,0.95)')
      g.addColorStop(0.35, 'rgba(255,255,255,0.5)')
      g.addColorStop(0.7, 'rgba(255,255,255,0.16)')
      g.addColorStop(1, 'rgba(255,255,255,0)')
      ctx.fillStyle = g
      ctx.save()
      ctx.translate(cx, 106)
      ctx.scale(0.62, 1)
      ctx.translate(-cx, -106)
      ctx.fillRect(0, 0, 128, 256)
      ctx.restore()
    }
    // Guarantee alpha 0 at every rim whatever the lobes did: fade the texture
    // out toward all four edges so no plane border can ever show.
    ctx.globalCompositeOperation = 'destination-in'
    const fadeX = ctx.createLinearGradient(0, 0, 128, 0)
    fadeX.addColorStop(0, 'rgba(0,0,0,0)')
    fadeX.addColorStop(0.22, 'rgba(0,0,0,1)')
    fadeX.addColorStop(0.78, 'rgba(0,0,0,1)')
    fadeX.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = fadeX
    ctx.fillRect(0, 0, 128, 256)
    const fadeY = ctx.createLinearGradient(0, 0, 0, 256)
    fadeY.addColorStop(0, 'rgba(0,0,0,0)')
    fadeY.addColorStop(0.1, 'rgba(0,0,0,1)')
    fadeY.addColorStop(0.72, 'rgba(0,0,0,1)')
    fadeY.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = fadeY
    ctx.fillRect(0, 0, 128, 256)
    headlightPool = new THREE.CanvasTexture(canvas)
  }
  return headlightPool
}

/** Headlight pool on the road ahead, a small halo at each lamp, and the red halo
 *  of the tail lamps, for night driving. No volumetric cone: see above. */
function lampGlow(half: number, halfWidth = 1.05, height = 1.4, kind: VehicleKind = 'car'): { beam: THREE.Mesh; tailGlow: THREE.Mesh; lampHalo: THREE.Group } {
  const beam = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: headlightPoolTexture(), color: 0xffe2ae, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })
  )
  beam.rotation.x = -Math.PI / 2
  beam.scale.set(Math.max(1.6, halfWidth * 2 + 1.2), 9.5, 1)
  beam.position.set(0, 0.07, half + 4.9)
  beam.renderOrder = 2
  const tailGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(Math.max(0.7, halfWidth * 2), 0.75),
    new THREE.MeshBasicMaterial({ map: softGlowTexture(), color: 0xff2a2a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
  )
  tailGlow.position.set(0, Math.min(1.05, height * 0.45), -half - 0.18)
  // A small soft halo hugging each lamp, so the source of the pool reads without
  // a beam volume. Sprites always face the camera and stay lamp-sized.
  const lampHalo = new THREE.Group()
  const haloMat = new THREE.SpriteMaterial({ map: softGlowTexture(), color: 0xffe9c4, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })
  for (const side of [-1, 1]) {
    const halo = new THREE.Sprite(haloMat)
    halo.scale.set(0.85, 0.55, 1)
    halo.position.set(side * (kind === 'moto' ? 0 : Math.max(0.3, halfWidth - 0.34)), kind === 'heavy' ? 0.62 : kind === 'moto' ? height * 0.52 : 0.66, half + 0.1)
    lampHalo.add(halo)
  }
  return { beam, tailGlow, lampHalo }
}

/** A low-poly sports car in the racer's colour. Faces +z. */
/** What makes each car look like itself: the size of the body, where the wheels stand, and the wing it wears. */
const BODIES: Record<string, { w: number; h: number; l: number; track: number; base: number; hood: number; wing: 'small' | 'big' | 'none' }> = {
  mochi: { w: 2.1, h: 0.55, l: 4.3, track: 1.05, base: 1.4, hood: 1.5, wing: 'small' },
  daifuku: { w: 2.4, h: 0.62, l: 3.9, track: 1.2, base: 1.25, hood: 1.1, wing: 'none' },
  ramune: { w: 1.9, h: 0.45, l: 4.9, track: 1.0, base: 1.65, hood: 1.9, wing: 'big' },
  taiyaki: { w: 2.0, h: 0.55, l: 3.9, track: 1.05, base: 1.25, hood: 1.2, wing: 'none' },
  dango: { w: 2.1, h: 0.55, l: 4.1, track: 1.05, base: 1.35, hood: 1.4, wing: 'small' },
}

/** A round pool of light that fades to nothing at the rim (a flat disc shows its corners as a polygon). */
let softGlow: THREE.CanvasTexture | null = null
function softGlowTexture(): THREE.CanvasTexture {
  if (!softGlow) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 128
    const ctx = canvas.getContext('2d')!
    const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 64)
    g.addColorStop(0, 'rgba(255,255,255,1)')
    g.addColorStop(0.4, 'rgba(255,255,255,0.42)')
    g.addColorStop(0.72, 'rgba(255,255,255,0.14)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 128, 128)
    softGlow = new THREE.CanvasTexture(canvas)
  }
  return softGlow
}

/** Nitro flame: a soft outer cone with a bright core, never one solid cone
    (at Low, with no bloom, a single 0.85-opacity cone read as a lump of ice
    in the Sài Gòn chase screenshot). */
function makeFlame(): THREE.Mesh {
  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.23, 1.9, 12, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x5fd0ff, transparent: true, opacity: 0.38, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
  )
  const core = new THREE.Mesh(
    new THREE.ConeGeometry(0.11, 1.25, 10, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xd8f4ff, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
  )
  core.position.y = 0.28
  flame.add(core)
  flame.rotation.x = -Math.PI / 2
  flame.visible = false
  return flame
}

function buildCar(color: string, open: boolean, bodyId = 'mochi', stripeColour = '#ffffff'): { group: THREE.Group; body: THREE.Group; wheels: THREE.Object3D[]; front: THREE.Object3D[]; flame: THREE.Mesh; glow: THREE.Mesh; beam: THREE.Mesh; tailGlow: THREE.Mesh; lampHalo: THREE.Group; setLampGlow: null; half: number; paintMat: THREE.MeshPhysicalMaterial; stripeMat: THREE.MeshStandardMaterial } {
  const P = BODIES[bodyId] ?? BODIES.mochi
  const half = P.l / 2
  const group = new THREE.Group()
  const body = new THREE.Group()
  group.add(body)
  const paint = new THREE.MeshPhysicalMaterial({ color, roughness: 0.3, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.06 })
  const dark = standard(0x20232e, { roughness: 0.7 })
  const lower = new THREE.Mesh(new THREE.BoxGeometry(P.w, P.h, P.l), paint)
  lower.position.y = 0.62
  body.add(lower)
  const hood = new THREE.Mesh(new THREE.BoxGeometry(P.w - 0.2, 0.3, P.hood), paint)
  hood.position.set(0, 0.9, half - P.hood / 2 - 0.05)
  hood.rotation.x = -0.1
  body.add(hood)
  if (open) {
    // An open cockpit: a low windscreen in front of the seat and a roll hoop behind it.
    const glass = new THREE.Mesh(new THREE.BoxGeometry(P.w - 0.4, 0.5, 0.06), standard(0x9fd8ff, { roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.45 }))
    glass.material.name = 'Glass' // hidden from the cockpit, like the model cars' glass
    glass.position.set(0, 1.2, 0.55)
    glass.rotation.x = -0.55
    body.add(glass)
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.07, 8, 16, Math.PI), paint)
    hoop.position.set(0, 0.9, -0.85)
    body.add(hoop)
  } else {
    // A closed cabin shell.
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(P.w - 0.45, 0.55, 1.9), standard(0x8fb8d4, { roughness: 0.12, metalness: 0.2, transparent: true, opacity: 0.4, depthWrite: false }))
    cabin.material.name = 'Glass'
    cabin.position.set(0, 1.12, -0.25)
    body.add(cabin)
    const roof = new THREE.Mesh(new THREE.BoxGeometry(P.w - 0.6, 0.12, 1.2), paint)
    roof.position.set(0, 1.44, -0.3)
    body.add(roof)
  }
  // A seat, dash and wheel, so the fallback car is not an empty shell either.
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.62, 0.16), standard(0x3a2e3f, { roughness: 0.85 }))
  seat.position.set(0.42, 0.94, -0.62)
  seat.rotation.x = -0.2
  body.add(seat)
  const dash = new THREE.Mesh(new THREE.BoxGeometry(P.w - 0.5, 0.22, 0.35), dark)
  dash.position.set(0, 1.0, 0.45)
  body.add(dash)
  const swheel = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.028, 8, 20), dark)
  swheel.position.set(0.42, 1.12, 0.18)
  swheel.rotation.x = -0.45
  body.add(swheel)
  if (P.wing !== 'none') {
    const big = P.wing === 'big'
    const wing = new THREE.Mesh(new THREE.BoxGeometry(big ? 2.3 : 2.0, 0.08, big ? 0.7 : 0.5), dark)
    wing.position.set(0, big ? 1.55 : 1.35, -half + 0.1)
    body.add(wing)
    for (const x of big ? [-0.9, 0.9] : [-0.8, 0.8]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, big ? 0.9 : 0.5, 0.12), dark)
      post.position.set(x, big ? 1.1 : 1.05, -half + 0.15)
      body.add(post)
    }
  }
  if (bodyId === 'taiyaki') {
    // A fish: a forked tail and a fin on its back.
    for (const x of [-0.5, 0.5]) {
      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.4, 1.3, 4), paint)
      tail.rotation.set(-Math.PI / 2 - 0.35, 0, x > 0 ? -0.5 : 0.5)
      tail.position.set(x, 0.95, -half - 0.35)
      body.add(tail)
    }
    const fin = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.9, 4), standard(stripeColour, { roughness: 0.5 }))
    fin.rotation.x = -0.5
    fin.position.set(0, 1.4, -1.4)
    body.add(fin)
  }
  if (bodyId === 'dango') {
    // Three dumplings on a stick behind the seat.
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.9, 6), standard(0xc9a46a, { roughness: 0.8 }))
    stick.position.set(0, 1.75, -1.45)
    body.add(stick)
    ;[0xff8fb8, 0xffffff, 0x8fdc9b].forEach((c, i) => {
      const bead = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 10), standard(c, { roughness: 0.6 }))
      bead.position.set(0, 1.2 + i * 0.55, -1.45)
      body.add(bead)
    })
  }
  const lights = new THREE.MeshBasicMaterial({ color: 0xfff3c4 })
  const tails = new THREE.MeshBasicMaterial({ color: 0xff3b3b })
  for (const x of [-0.7, 0.7]) {
    const head1 = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.14, 0.08), lights)
    head1.position.set(x * (P.w / 2.1), 0.72, half + 0.02)
    body.add(head1)
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.14, 0.08), tails)
    tail.position.set(x * (P.w / 2.1), 0.78, -half - 0.02)
    body.add(tail)
  }
  const stripeMat = standard(stripeColour, { roughness: 0.4 })
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.02, P.l + 0.02), stripeMat)
  stripe.position.set(0, 0.905, 0)
  body.add(stripe)
  const wheels: THREE.Object3D[] = []
  const front: THREE.Object3D[] = []
  const tyre = standard(0x14161c, { roughness: 0.9, metalness: 0 })
  const hub = standard(0xd8dde6, { roughness: 0.35, metalness: 0.6 })
  for (const [x, z] of [[-P.track, P.base], [P.track, P.base], [-P.track, -P.base], [P.track, -P.base]]) {
    // Steer pivot -> spin pivot -> tyre: the same arrangement as the model cars, so the front
    // wheels turn with the steering and every wheel rolls about the car's x axis.
    const steerPivot = new THREE.Group()
    steerPivot.position.set(x, 0.44, z)
    const spinPivot = new THREE.Group()
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, bodyId === 'daifuku' ? 0.55 : 0.4, 14), tyre)
    wheel.rotation.z = Math.PI / 2
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, (bodyId === 'daifuku' ? 0.55 : 0.4) + 0.02, 10), hub)
    cap.rotation.z = Math.PI / 2
    spinPivot.add(wheel, cap)
    steerPivot.add(spinPivot)
    group.add(steerPivot)
    wheels.push(spinPivot)
    if (z > 0) front.push(steerPivot)
  }
  // Nitro: a flame out of the back, and an underglow.
  const flame = makeFlame()
  flame.position.set(0, 0.7, -half - 1.0)
  body.add(flame)
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: softGlowTexture(), color: 0x58b8ff, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false }))
  glow.rotation.x = -Math.PI / 2
  glow.scale.set(4.1, 6.9, 1)
  glow.position.y = 0.06
  group.add(glow)
  const { beam, tailGlow, lampHalo } = lampGlow(half)
  group.add(beam, tailGlow, lampHalo)
  return { group, body, wheels, front, flame, glow, beam, tailGlow, lampHalo, setLampGlow: null, half, paintMat: paint, stripeMat }
}

/** Procedural ground/road texture drawn in code (no downloads): speckle noise over a base. */
function noiseTexture(base: string, flecks: string[], count: number, size = 256): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = base
  ctx.fillRect(0, 0, size, size)
  let seed = 1234567
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
  for (let i = 0; i < count; i += 1) {
    ctx.fillStyle = flecks[Math.floor(rnd() * flecks.length)]
    ctx.globalAlpha = 0.12 + rnd() * 0.3
    const w = 1 + rnd() * 3
    ctx.fillRect(rnd() * size, rnd() * size, w, w * (0.5 + rnd()))
  }
  ctx.globalAlpha = 1
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

/**
 * Asphalt as a proper PBR set, drawn in code: colour, normal and roughness from one height
 * field of aggregate speckle, patch seams and worn blotches. Wet night asphalt gets smoother
 * (darker in the roughness map) patches, so the neon smears in some places and not others.
 */
function asphaltMaps(night: boolean, own: <T extends { dispose(): void }>(t: T) => T, aniso: number): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const size = 512
  const height = new Float32Array(size * size)
  let seed = night ? 987654 : 1234567
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
  // Large worn blotches first, then aggregate grain on top.
  const blotch = new Float32Array(size * size)
  for (let b = 0; b < 90; b += 1) {
    const bx = rnd() * size
    const by = rnd() * size
    const br = 30 + rnd() * 110
    const amp = (rnd() - 0.5) * 0.9
    for (let y = Math.max(0, Math.floor(by - br)); y < Math.min(size, by + br); y += 1) {
      for (let x = Math.max(0, Math.floor(bx - br)); x < Math.min(size, bx + br); x += 1) {
        const d = Math.hypot(x - bx, y - by) / br
        if (d < 1) blotch[y * size + x] += amp * (1 - d) * (1 - d)
      }
    }
  }
  for (let i = 0; i < size * size; i += 1) height[i] = 0.5 + blotch[i] * 0.35 + (rnd() - 0.5) * 0.55
  const colour = document.createElement('canvas')
  const normal = document.createElement('canvas')
  const rough = document.createElement('canvas')
  colour.width = colour.height = normal.width = normal.height = rough.width = rough.height = size
  const cctx = colour.getContext('2d')!
  const nctx = normal.getContext('2d')!
  const rctx = rough.getContext('2d')!
  const cimg = cctx.createImageData(size, size)
  const nimg = nctx.createImageData(size, size)
  const rimg = rctx.createImageData(size, size)
  const base = night ? [74, 84, 112] : [116, 124, 138] // wet, not pitch black: Low has no bloom/env to lift it
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const i = y * size + x
      const h = height[i]
      const shade = 0.72 + h * 0.55 + blotch[i] * 0.22
      const k = i * 4
      cimg.data[k] = Math.min(255, base[0] * shade)
      cimg.data[k + 1] = Math.min(255, base[1] * shade)
      cimg.data[k + 2] = Math.min(255, base[2] * shade * (night ? 1.08 : 1.02))
      cimg.data[k + 3] = 255
      const dx = (height[y * size + ((x + 1) % size)] - height[y * size + ((x + size - 1) % size)]) * 1.6
      const dy = (height[((y + 1) % size) * size + x] - height[((y + size - 1) % size) * size + x]) * 1.6
      const inv = 1 / Math.hypot(dx, dy, 1)
      nimg.data[k] = ((-dx * inv) * 0.5 + 0.5) * 255
      nimg.data[k + 1] = ((-dy * inv) * 0.5 + 0.5) * 255
      nimg.data[k + 2] = inv * 255
      nimg.data[k + 3] = 255
      // Roughness: dry asphalt is rough everywhere with grain; wet asphalt is smooth in the
      // blotches (standing water) and merely damp between them.
      const r = night ? Math.max(0.08, Math.min(0.62, 0.34 - blotch[i] * 0.3 + (h - 0.5) * 0.18)) : Math.max(0.7, Math.min(1, 0.92 + (h - 0.5) * 0.16))
      rimg.data[k] = rimg.data[k + 1] = rimg.data[k + 2] = r * 255
      rimg.data[k + 3] = 255
    }
  }
  cctx.putImageData(cimg, 0, 0)
  nctx.putImageData(nimg, 0, 0)
  rctx.putImageData(rimg, 0, 0)
  const make = (canvas: HTMLCanvasElement, srgb: boolean): THREE.CanvasTexture => {
    const tex = own(new THREE.CanvasTexture(canvas))
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping
    tex.repeat.set(3, 1)
    tex.anisotropy = aniso
    if (srgb) tex.colorSpace = THREE.SRGBColorSpace
    return tex
  }
  return { map: make(colour, true), normalMap: make(normal, false), roughnessMap: make(rough, false) }
}

/** Painted road markings, worn: white paint with the asphalt showing through in speckles. */
function markingTexture(dashed: boolean, own: <T extends { dispose(): void }>(t: T) => T): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 256
  const ctx = canvas.getContext('2d')!
  ctx.clearRect(0, 0, 64, 256)
  ctx.fillStyle = '#ffffff'
  // The ribbon's v runs along the road; a dash covers the first 55% of each tile.
  ctx.fillRect(0, 0, 64, dashed ? 140 : 256)
  let seed = dashed ? 555 : 777
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
  ctx.globalCompositeOperation = 'destination-out'
  for (let i = 0; i < 900; i += 1) {
    ctx.globalAlpha = 0.25 + rnd() * 0.75
    ctx.fillRect(rnd() * 64, rnd() * (dashed ? 140 : 256), 1 + rnd() * 4, 1 + rnd() * 7)
  }
  // Faded edges.
  const grad = ctx.createLinearGradient(0, 0, 64, 0)
  grad.addColorStop(0, 'rgba(0,0,0,0.55)')
  grad.addColorStop(0.18, 'rgba(0,0,0,0)')
  grad.addColorStop(0.82, 'rgba(0,0,0,0)')
  grad.addColorStop(1, 'rgba(0,0,0,0.55)')
  ctx.globalAlpha = 1
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 64, 256)
  const tex = own(new THREE.CanvasTexture(canvas))
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

/** A supercar, dressed (the player's in the colours they chose), or null when the model has not loaded. */
function buildModelCar(body: string, lod: Lod, look: { paint: string; rims: string; livery?: Livery; finish?: PaintFinish; glass?: { colour: string; opacity: number } } | undefined, lamps: number, env: THREE.Texture | null, envScale: number): { group: THREE.Group; body: THREE.Group; wheels: THREE.Object3D[]; front: THREE.Object3D[]; flame: THREE.Mesh; glow: THREE.Mesh; beam: THREE.Mesh; tailGlow: THREE.Mesh; lampHalo: THREE.Group; setLampGlow: (value: number, brake?: number) => void; wheelR: number; cabin: Cabin | null; setSteer: (steer: number) => void; half: number; halfWidth: number; height: number; kind: VehicleKind; setTrailer: (angle: number) => void; model: ModelCar } | null {
  const model = makeModelCar(body, lod, { paint: look?.paint, rims: look?.rims, livery: look?.livery, finish: look?.finish, glass: look?.glass, env, envScale })
  if (!model) return null
  model.setGlow(lamps)
  const group = new THREE.Group()
  const pivot = new THREE.Group()
  group.add(pivot)
  pivot.add(model.root)
  const flame = makeFlame()
  flame.position.set(0, model.kind === 'formula' ? 0.34 : model.kind === 'heavy' ? 0.62 : 0.55, -model.half - 0.95)
  pivot.add(flame)
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: softGlowTexture(), color: 0x58b8ff, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false }))
  glow.rotation.x = -Math.PI / 2
  glow.scale.set(model.halfWidth * 2 + 1.7, model.half * 2 + 1.8, 1)
  glow.position.y = 0.06
  group.add(glow)
  const { beam, tailGlow, lampHalo } = lampGlow(model.half, model.halfWidth, model.height, model.kind)
  group.add(beam, tailGlow, lampHalo)
  return { group, body: pivot, wheels: model.wheels, front: model.front, flame, glow, beam, tailGlow, lampHalo, setLampGlow: model.setGlow, wheelR: model.wheelRadius, cabin: model.cabin, setSteer: model.setSteer, half: model.half, halfWidth: model.halfWidth, height: model.height, kind: model.kind, setTrailer: model.setTrailer, model }
}

/** Ribbons between two edges of the road, with a colour per segment. */
function ribbon(points: { l: THREE.Vector3; r: THREE.Vector3 }[], colour: (i: number) => THREE.Color, lift = 0, closed = true): THREE.BufferGeometry {
  const n = points.length
  const segments = closed ? n : n - 1
  const pos = new Float32Array(segments * 6 * 3)
  const col = new Float32Array(segments * 6 * 3)
  const uv = new Float32Array(segments * 6 * 2)
  let o = 0
  for (let i = 0; i < segments; i += 1) {
    const a = points[i]
    const b = points[(i + 1) % n]
    const c = colour(i)
    const quad = [a.l, a.r, b.l, a.r, b.r, b.l]
    const quadUv: [number, number][] = [[0, i], [1, i], [0, i + 1], [1, i], [1, i + 1], [0, i + 1]]
    quad.forEach((v, k) => {
      pos[o] = v.x
      pos[o + 1] = v.y + lift
      pos[o + 2] = v.z
      col[o] = c.r
      col[o + 1] = c.g
      col[o + 2] = c.b
      uv[(o / 3) * 2] = quadUv[k][0]
      uv[(o / 3) * 2 + 1] = quadUv[k][1] * 0.35
      o += 3
    })
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  g.computeVertexNormals()
  return g
}

/**
 * One critically-damped spring step toward `target`, fed the target's own velocity so a
 * steady climb is tracked with no lag while shake above ~omega/2pi Hz is filtered out.
 * Sub-stepped so a long frame (tab switch, slow phone) cannot make it oscillate.
 */
function stepSpring(state: { y: number; vy: number }, target: number, targetVel: number, omega: number, dt: number): void {
  if (dt <= 0) return
  const n = Math.min(16, Math.max(1, Math.ceil(dt * 240)))
  const h = dt / n
  for (let i = 0; i < n; i += 1) {
    const accel = omega * omega * (target - state.y) + 2 * omega * (targetVel - state.vy)
    state.vy += accel * h
    state.y += state.vy * h
  }
}


/**
 * Shared shader uniforms for the weather systems. One object per world, handed
 * to every material that opts in, so a single value change (wet, wind, sun)
 * reaches the road, the facades and the foliage in the same frame.
 */
interface WeatherUniforms {
  uWet: { value: number }
  uWindTime: { value: number }
  uWindStrength: { value: number }
  uWindGust: { value: number }
  uWindDir: { value: THREE.Vector2 }
  uSunDir: { value: THREE.Vector3 }
  uSunColour: { value: THREE.Color }
}

type Shader = { uniforms: Record<string, { value: unknown }>; vertexShader: string; fragmentShader: string }

/**
 * The global wet knob on one material: albedo scales dry->wet and roughness
 * is pulled toward a wet floor. Neon is calibrated wet-end-first (dry > 1,
 * wet = 1) so its authored soaked look is exactly what wet = 1 already was;
 * dry tracks darken from their authored look as wet rises.
 */
function injectWet(shader: Shader, uniforms: WeatherUniforms, dryAlbedo: number, wetAlbedo: number, dryRough: number, wetRoughFloor: number): void {
  shader.uniforms.uWet = uniforms.uWet
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform float uWet;')
    .replace(
      '#include <map_fragment>',
      `#include <map_fragment>
       diffuseColor.rgb *= mix(${dryAlbedo.toFixed(3)}, ${wetAlbedo.toFixed(3)}, uWet);`
    )
    .replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
       roughnessFactor = clamp(mix(roughnessFactor * ${dryRough.toFixed(3)}, min(roughnessFactor, ${wetRoughFloor.toFixed(3)}), uWet), 0.03, 1.0);`
    )
}

interface FoliageShaderOpts {
  /** Local y range that maps to flex 0..1 (the crown top bends, the trunk end does not). */
  flexMin: number
  flexMax: number
  /** Bend amplitude in local units at full flex and wind strength 1; kept small. */
  amplitude: number
  /** Forward-scatter strength when looking through the canopy toward the sun. */
  translucency: number
  /** Alpha mip-compensation for alphaTest foliage, so distant leaves do not thin away. */
  alphaMip: boolean
}

/**
 * Wind flex + translucency for instanced foliage. The bend is a spatial gust
 * field (phase from the instance's world place) scaled by a height flex, so
 * neighbouring crowns move together and one crown does not shear. The same
 * vertex chunk goes into the shadow depth material, so the shadow sways with
 * the crown. Translucency is forward scatter: looking toward the sun through
 * the canopy, the leaf colour itself glows, wrapped by the surface normal.
 */
function injectFoliage(shader: Shader, uniforms: WeatherUniforms, opts: FoliageShaderOpts, withNormal: boolean): void {
  shader.uniforms.uWindTime = uniforms.uWindTime
  shader.uniforms.uWindStrength = uniforms.uWindStrength
  shader.uniforms.uWindGust = uniforms.uWindGust
  shader.uniforms.uWindDir = uniforms.uWindDir
  shader.vertexShader =
    `uniform float uWindTime;
     uniform float uWindStrength;
     uniform float uWindGust;
     uniform vec2 uWindDir;
     varying vec3 vFoliageWorld;
     ${withNormal ? 'varying vec3 vFoliageNormal;' : ''}
    ` +
    shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       {
         float flex = clamp((position.y - ${opts.flexMin.toFixed(3)}) / ${Math.max(0.001, opts.flexMax - opts.flexMin).toFixed(3)}, 0.0, 1.0);
         flex *= flex;
         vec4 fLocal = vec4(transformed, 1.0);
         #ifdef USE_INSTANCING
           fLocal = instanceMatrix * fLocal;
         #endif
         vec4 fWorld = modelMatrix * fLocal;
         float phase = fWorld.x * 0.32 + fWorld.z * 0.26;
         float gust = mix(1.0, 0.55 + 0.45 * sin(uWindTime * 0.7 + phase * 0.16), uWindGust);
         float sway = sin(uWindTime * 1.9 + phase) + 0.45 * sin(uWindTime * 3.7 + phase * 1.7);
         vec2 bend = uWindDir * (sway * ${opts.amplitude.toFixed(4)} * uWindStrength * gust * flex);
         transformed.x += bend.x;
         transformed.z += bend.y;
         transformed.y -= length(bend) * 0.35 * flex;
         vFoliageWorld = fWorld.xyz + vec3(bend.x, 0.0, bend.y);
         ${withNormal ? 'vFoliageNormal = inverseTransformDirection(normalize(transformedNormal), viewMatrix);' : ''}
       }`
    )
  if (!withNormal) return
  shader.uniforms.uSunDir = uniforms.uSunDir
  shader.uniforms.uSunColour = uniforms.uSunColour
  shader.fragmentShader =
    `uniform vec3 uSunDir;
     uniform vec3 uSunColour;
     varying vec3 vFoliageWorld;
     varying vec3 vFoliageNormal;
    ` + shader.fragmentShader
  if (opts.alphaMip) {
    // Coverage-preserving alpha test: as the mip chain averages leaf and gap,
    // rescale alpha by its screen-space derivative so the tested coverage
    // stays put instead of the canopy dissolving with distance.
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <alphatest_fragment>',
      `#ifdef USE_ALPHATEST
         diffuseColor.a = clamp((diffuseColor.a - alphaTest) / max(fwidth(diffuseColor.a), 0.0001) + 0.5, 0.0, 1.0);
       #endif
       #include <alphatest_fragment>`
    )
  }
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <opaque_fragment>',
    `{
       vec3 fView = normalize(cameraPosition - vFoliageWorld);
       vec3 fSun = normalize(uSunDir);
       float fBack = pow(clamp(-dot(fView, fSun), 0.0, 1.0), 3.0);
       float fWrap = clamp(dot(normalize(vFoliageNormal), fSun) * 0.5 + 0.5, 0.0, 1.0);
       outgoingLight += diffuseColor.rgb * uSunColour * (${opts.translucency.toFixed(3)} * fBack * (0.35 + 0.65 * fWrap));
     }
     #include <opaque_fragment>`
  )
}

/** One registered decor family: instanced meshes sharing one placement list. */
interface DecorPart {
  mesh: THREE.InstancedMesh
  /** Instances per placement (2 crown blobs per sakura tree, 2 arms per cactus). */
  per: number
  matrices: Float32Array
  colours: Float32Array | null
  /** Shadow-only subset mesh (near instances only), or null when nothing casts. */
  shadowMesh: THREE.InstancedMesh | null
}

interface DecorSet {
  parts: DecorPart[]
  xs: Float32Array
  zs: Float32Array
  dists: Float32Array
  order: number[]
  drawDist: number
  shadowDist: number
  cap: number
}

export class SpeedWorld {
  readonly renderer: THREE.WebGLRenderer
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.5, 900)
  private track: Track
  private get theme(): Theme {
    if (this.track.def.theme === 'sakura' && this.weatherVariant !== 'default') return SAKURA_VARIANTS[this.weatherVariant]
    return THEMES[this.track.def.theme]
  }
  private readonly views = new Map<number, CarView>()
  private camHeading = 0
  private camReady = false
  private shake = 0
  /** Damped 0..1 blends so entering/leaving a drift or boost is one continuous move, never a cut. */
  private camDrift = 0
  private camBoost = 0
  /** Damped blend of car heading and velocity heading: where the chase camera aims. */
  private camVelHeading = 0
  /** Damped chase FOV (speed + nitro); cockpit/hood keep their own lens math. */
  private camFov = 62
  private camBack = 8.5
  private camInto = 0
  private camRoll = 0
  /** The chosen race camera and the one it is swooping away from (blend 0..1). */
  private camMode: CameraMode = 'far'
  private camPrevMode: CameraMode = 'far'
  private camBlend = 1
  /** Damped look heading for the in-car cameras: it turns into the corner in a drift. */
  private camLookHeading = 0
  /**
   * Where a camera change swoops from: the pose the camera actually had when
   * the change was asked for, kept in car-local coordinates so it travels
   * with the car. Capturing the real pose (not the previous mode's pose) is
   * what makes rapid C presses continuous instead of a small jump each time.
   */
  private camFrom: { x: number; y: number; z: number; lx: number; ly: number; lz: number; fov: number; roll: number; near: number } | null = null
  private camLastCar: { x: number; z: number; heading: number; groundY: number } | null = null
  private camLastLook = { x: 0, y: 0, z: 0 }
  private camLastRoll = 0
  /**
   * The in-car eye's height, on its own spring: the head is not bolted to the floorpan.
   * The spring is fed the road's vertical speed, so it tracks a climb with no lag but
   * filters the high-frequency shake (sample kinks, settle, wall scrapes) that made the
   * cockpit feel like it was rattling. Updated every frame whatever the camera, so
   * swooping into the seat never starts from a stale height.
   */
  private camEyeY: number | null = null
  private camEyeVy = 0
  /** Damped grade along the car: the share of the hill the in-car lens pitches with. */
  private camGrade = 0
  /** Damped sideways lean of the in-car lens in a turn / drift. */
  private camLean = 0
  private particles!: { pos: Float32Array; vel: Float32Array; life: Float32Array; col: Float32Array; points: THREE.Points; next: number }
  private readonly owned: { dispose(): void }[] = []
  private time = 0
  private itemsRef: Items | null = null
  private boxMesh: THREE.InstancedMesh | null = null
  private hazardPool: THREE.Group[] = []
  private missilePool: THREE.Mesh[] = []
  private sunLight: THREE.DirectionalLight | null = null
  private hemiLight: THREE.HemisphereLight | null = null
  /** 0 in daylight, 1 deep in the tunnel: drives the dimming and the tunnel lamp. */
  private tunnelGlow = 0
  private tunnelLight: THREE.PointLight | null = null
  private waterTex: THREE.CanvasTexture | null = null
  private camY: number | null = null
  private petals: { pos: Float32Array; points: THREE.Points } | null = null
  private smoke!: { pos: Float32Array; vel: Float32Array; life: Float32Array; fade: Float32Array; points: THREE.Points; next: number }
  /** Rain over the night city: streak segments in a box that follows the player, plus splashes. */
  private rain: { pos: Float32Array; seg: Float32Array; lines: THREE.LineSegments } | null = null
  private splashes: { pos: Float32Array; life: Float32Array; points: THREE.Points } | null = null
  /** Water spray thrown up by the tyres on the wet Neon road. */
  private spray!: { pos: Float32Array; vel: Float32Array; life: Float32Array; points: THREE.Points; next: number }
  /** The player asked the OS for less motion: calm the camera shake and the FOV stretch. */
  private reducedMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  private disposed = false
  /** Bumped on track swap/dispose so async prop loads land only where they belong. */
  private generation = 0
  private clouds: THREE.InstancedMesh | null = null
  /** Bloom post-processing, Neon at medium/high only (Sakura and Low render straight). */
  private composer: EffectComposer | null = null
  /** Cinematic grade (vignette, gentle saturation/contrast, boost pulse) after tone mapping. */
  private grade: ShaderPass | null = null
  /** Neon signs that flicker: material, resting opacity, phase and rate. */
  private flicker: { mat: THREE.MeshBasicMaterial; base: number; phase: number; rate: number }[] = []
  private beaconMat: THREE.MeshBasicMaterial | null = null
  /** Sakura weather variant (default clear daylight unless ?weather= or setWeatherVariant says otherwise). */
  private weatherVariant: WeatherVariant = 'default'
  private skyDome: THREE.Mesh | null = null
  private sunDisc: THREE.Mesh | null = null
  private sunHalo: THREE.Mesh | null = null
  private bloomPass: UnrealBloomPass | null = null
  private bloomBase = 0
  private petalsBaseOpacity = 0.9
  private cloudsBaseOpacity = 0.9
  /** The one set of weather uniforms every wet/foliage material shares. */
  private readonly weatherUniforms: WeatherUniforms = {
    uWet: { value: 0 },
    uWindTime: { value: 0 },
    uWindStrength: { value: 0.5 },
    uWindGust: { value: 0.5 },
    uWindDir: { value: new THREE.Vector2(0.8, 0.35) },
    uSunDir: { value: new THREE.Vector3(130, 235, 75) },
    uSunColour: { value: new THREE.Color(0xfff3e0) },
  }
  /** Materials whose env reflection follows the wet knob, with their dry/wet env factors. */
  private wetMats: { mat: THREE.MeshStandardMaterial; envBase: number; dryEnv: number; wetEnv: number }[] = []
  /** Puddles and wet reflections: opacity scales with wet, gone when dry. */
  private wetFades: { mat: THREE.MeshBasicMaterial; base: number }[] = []
  /** Registered decor families under instance cap / draw-distance / shadow LOD. */
  private decorSets: DecorSet[] = []
  private decorCamX = Infinity
  private decorCamZ = Infinity
  private decorForce = true
  // Auto dynamic resolution + auto quality (see stepAutoQuality). The tier the
  // user chose is the ceiling; scale moves first, tier only reports outward.
  /** Called for every auto-quality decision; tier changes are for the caller to apply at menu/loading. */
  onAutoQuality: ((event: AutoQualityEvent) => void) | null = null
  private autoEnabled = true
  private qualityCeiling: Quality = 'high'
  private autoQuality: Quality = 'high'
  private autoEmaMs = 16.7
  private autoLastNow = 0
  private autoSlowFor = 0
  private autoFastFor = 0
  private autoCooldown = 0
  private autoPatienceMs = 6000
  private autoScaleCeiling = 1
  private autoTierCeiling: Quality = 'high'
  private autoTrial: { kind: 'scale' | 'tier'; previousScale: number; previousQuality: Quality; left: number } | null = null
  private autoHoldUntil = 0

  constructor(canvas: HTMLCanvasElement, track: Track, quality: Quality) {
    this.track = track
    this.qualityCeiling = quality
    this.autoQuality = quality
    this.autoTierCeiling = quality
    // ?weather=golden|mist picks a Sakura variant for this session.
    try {
      const asked = new URLSearchParams(window.location.search).get('weather')
      if (asked === 'golden' || asked === 'mist') this.weatherVariant = asked
    } catch {
      /* no URL to read (harness): default weather */
    }
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'low', powerPreference: 'high-performance' })
    this.basePixelRatio = Math.min(window.devicePixelRatio || 1, quality === 'high' ? 2 : quality === 'medium' ? 1.5 : 1)
    this.renderer.setPixelRatio(this.basePixelRatio)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.05
    this.renderer.shadowMap.enabled = quality !== 'low'
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.renderer.localClippingEnabled = true
    // What the paint and the glass reflect is made per track in build(): the actual sky of
    // that place (golden Sakura / neon night), not a generic studio room.
    this.studio = new Studio(this.renderer, quality)
    this.quality = quality
    this.build()
    this.resize()
    this.loadProps()
  }

  private quality: Quality
  /** Low has no bloom/shadows to lift a night scene, so night themes get a small exposure+ambient lift there. */
  private exposureScale = 1
  private pixelScale = 1
  private basePixelRatio = 1

  private build(): void {
    this.flicker = []
    this.wetMats = []
    this.wetFades = []
    this.decorSets = []
    this.decorForce = true
    this.skyDome = null
    this.sunDisc = null
    this.sunHalo = null
    this.bloomPass = null
    this.clouds = null
    this.petals = null
    this.rain = null
    this.splashes = null
    this.waterTex = null
    this.tunnelLight = null
    this.sunLight = null
    this.hemiLight = null
    this.buildEnv()
    this.beaconMat = null
    const theme = this.theme
    this.exposureScale = this.quality === 'low' && isNight(this.track.def.theme) ? 1.08 : 1
    this.renderer.toneMappingExposure = theme.exposure * this.exposureScale
    this.scene.background = new THREE.Color(theme.sky[1])
    this.scene.fog = new THREE.Fog(theme.fog, theme.fogNear, theme.fogFar)
    this.buildSky()
    this.scene.add(this.studio.group)
    this.buildLights()
    this.buildRoad()
    this.buildScenery(this.quality)
    this.particles = this.buildParticles()
    this.smoke = this.buildSmoke()
    this.spray = this.buildSpray()
    if (this.track.def.theme === 'sakura') {
      this.buildClouds()
      this.buildPetals()
    } else if (this.track.def.theme === 'desert') {
      // Heat dust drifting through the sunset light, no clouds worth the name.
      this.buildPetals(0xffc98a, 0.45)
    } else if (this.track.def.theme === 'snow') {
      // Light snowfall around the car (the petal system, white and slower to read).
      this.buildClouds()
      this.buildPetals(0xffffff, 0.85)
    } else if (this.track.def.theme === 'heritage' || this.track.def.theme === 'phoco') {
      this.buildClouds()
      this.buildPetals(0xffd9a8, 0.4)
    } else if (this.track.def.theme === 'saigon') {
      // A dry, warm night: no rain here (that is Arc City's weather), just dust motes
      // drifting through the lantern light.
      this.buildPetals(0xffc98a, 0.5)
    } else if (this.quality !== 'low') {
      // Rain only over the night city, and not on Low: weak phones keep the wet road and spray.
      this.buildRain()
    }
    if (propsReady()) this.buildProps()
    this.buildComposer()
    this.applyWeather()
  }

  /**
   * The reflection environment for this track, rendered once with PMREM from a tiny procedural
   * scene: gradient sky, ground, and the bright things a car body would mirror — the low sun
   * and pink tree line at Sakura, coloured neon slabs at night. This is most of why the paint
   * in the reference videos looks deep: it reflects a place, not a grey room.
   */
  private buildEnv(): void {
    if (this.env) {
      this.env.dispose()
      this.env = null
    }
    if (this.quality === 'low') return
    const themeId = this.track.def.theme
    const night = isNight(themeId)
    const scene = new THREE.Scene()
    const domeGeo = new THREE.SphereGeometry(50, 24, 16)
    const colours: number[] = []
    const variant = themeId === 'sakura' && this.weatherVariant !== 'default'
    const top = new THREE.Color(variant ? this.theme.sky[0] : themeId === 'saigon' ? 0x101c2c : themeId === 'desert' ? 0x3a4a8a : themeId === 'snow' ? 0x5a7fb8 : night ? 0x0d0a2e : 0x3d7fd4)
    const horizon = new THREE.Color(variant ? this.theme.sky[2] : themeId === 'saigon' ? 0x4a3420 : themeId === 'desert' ? 0xff9a5a : themeId === 'snow' ? 0xf2d8dc : night ? 0x3a1c5e : 0xcfe6f7)
    const groundC = new THREE.Color(variant ? this.theme.ground : themeId === 'saigon' ? 0x241a14 : themeId === 'desert' ? 0xc98a54 : themeId === 'snow' ? 0xe4ecf4 : night ? 0x141126 : 0x5d9c48)
    const pos = domeGeo.getAttribute('position')
    for (let i = 0; i < pos.count; i += 1) {
      const h = pos.getY(i) / 50
      const c = h >= 0 ? horizon.clone().lerp(top, Math.pow(h, 0.6)) : horizon.clone().lerp(groundC, Math.min(1, -h * 2.2))
      colours.push(c.r, c.g, c.b)
    }
    domeGeo.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
    scene.add(new THREE.Mesh(domeGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })))
    const glow = (colour: number, intensity: number): THREE.MeshBasicMaterial => {
      const mat = new THREE.MeshBasicMaterial({ color: colour })
      mat.color.multiplyScalar(intensity)
      return mat
    }
    if (!night) {
      // The sun, a pale sky bounce opposite, and a band of canopy/dunes/pines
      // around the horizon — each daylight track reflects its own place.
      const sun = new THREE.Mesh(new THREE.SphereGeometry(4.5, 12, 10), glow(variant ? this.theme.sun[0] : themeId === 'desert' ? 0xff9a4a : 0xffe9bb, themeId === 'desert' ? 3.2 : variant && this.weatherVariant === 'mist' ? 1.1 : 2.6))
      if (variant) sun.position.set(this.theme.sunDir[0], this.theme.sunDir[1], this.theme.sunDir[2]).normalize().multiplyScalar(42)
      else sun.position.set(themeId === 'desert' ? -38 : 34, themeId === 'sakura' ? 17 : 8, 18)
      scene.add(sun)
      const bounce = new THREE.Mesh(new THREE.PlaneGeometry(46, 10), glow(0xd8ecff, 0.5))
      bounce.position.set(-38, 4, -20)
      bounce.lookAt(0, 2, 0)
      scene.add(bounce)
      for (let i = 0; i < 14; i += 1) {
        const a = (i / 14) * Math.PI * 2
        const blob = new THREE.Mesh(new THREE.SphereGeometry(4.6, 8, 6), glow(themeId === 'desert' ? (i % 3 ? 0xd9a86a : 0xb87a4e) : themeId === 'snow' ? (i % 3 ? 0x2e5a44 : 0xe4ecf4) : themeId === 'phoco' ? (i % 3 ? 0xe8c97a : 0x7a9a5e) : i % 3 ? 0xffa8c8 : 0x77b75e, 0.38))
        blob.position.set(Math.cos(a) * 42, 2.5, Math.sin(a) * 42)
        blob.scale.y = 0.55
        scene.add(blob)
      }
    } else if (themeId === 'saigon') {
      // Warm shopfront bands low down and a scatter of lantern colours above them, all a
      // notch dimmer than Arc City's neon slabs so the paint glows amber, never white.
      const lanterns: [number, number][] = [[0xffb23a, 1.9], [0xff6a4a, 1.7], [0x3ec6b8, 1.3], [0xff8fb8, 1.4], [0xffd23a, 1.8], [0xe84a3a, 1.6]]
      lanterns.forEach(([colour, intensity], i) => {
        const a = (i / lanterns.length) * Math.PI * 2 + 0.3
        const shop = new THREE.Mesh(new THREE.PlaneGeometry(22, 2.6), glow(0xffc98a, 1.25))
        shop.position.set(Math.cos(a) * 42, 1.8, Math.sin(a) * 42)
        shop.lookAt(0, 1.8, 0)
        scene.add(shop)
        for (let k = 0; k < 3; k += 1) {
          const dot = new THREE.Mesh(new THREE.SphereGeometry(1.15, 8, 6), glow(colour, intensity))
          const aa = a + (k - 1) * 0.22
          dot.position.set(Math.cos(aa) * 40, 6.5 + (k % 2) * 2.2, Math.sin(aa) * 40)
          scene.add(dot)
        }
      })
      const moon = new THREE.Mesh(new THREE.SphereGeometry(2.0, 10, 8), glow(0xf2e3c2, 1.9))
      moon.position.set(24, 34, -26)
      scene.add(moon)
    } else {
      // Neon slabs and warm shopfronts around the car, at the heights signs actually sit.
      const slabs: [number, number][] = [[0xff4fa5, 3.2], [0x19e3ff, 2.8], [0xffb23a, 2.2], [0xb78bff, 2.6], [0xff5a5a, 2.0], [0x7dff8a, 1.7]]
      slabs.forEach(([colour, intensity], i) => {
        const a = (i / slabs.length) * Math.PI * 2 + 0.4
        const slab = new THREE.Mesh(new THREE.PlaneGeometry(17, 3.2), glow(colour, intensity))
        slab.position.set(Math.cos(a) * 40, 7 + (i % 3) * 3.5, Math.sin(a) * 40)
        slab.lookAt(0, 4, 0)
        scene.add(slab)
        const shop = new THREE.Mesh(new THREE.PlaneGeometry(20, 2), glow(0xffc98a, 1.1))
        shop.position.set(Math.cos(a + 0.5) * 42, 1.6, Math.sin(a + 0.5) * 42)
        shop.lookAt(0, 1.6, 0)
        scene.add(shop)
      })
      const moon = new THREE.Mesh(new THREE.SphereGeometry(2.2, 10, 8), glow(0xdfe8ff, 2.4))
      moon.position.set(-26, 34, -22)
      scene.add(moon)
    }
    const pmrem = new THREE.PMREMGenerator(this.renderer)
    this.env = pmrem.fromScene(scene, 0.06).texture
    pmrem.dispose()
    scene.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (mesh.isMesh) {
        mesh.geometry.dispose()
        ;(mesh.material as THREE.Material).dispose()
      }
    })
  }

  /** Bloom + cinematic grade + SMAA on desktop tiers, both tracks. HalfFloat target with MSAA
   *  samples keeps the edges the plain renderer had; OutputPass does the ACES tone mapping,
   *  then the grade works in display space: a soft vignette, a whisper of saturation and
   *  contrast, warm highlights at Sakura / cool shadows at Neon, and a boost pulse that
   *  deepens the vignette and lifts saturation slightly. All of it deliberately subtle —
   *  the first Neon pass washed white, and that lesson is baked into these numbers. */
  private disposeComposer(): void {
    this.bloomPass = null
    if (!this.composer) return
    for (const pass of this.composer.passes) {
      const disposable = pass as { dispose?: () => void }
      try { disposable.dispose?.() } catch { /* a pass that cannot dispose must not block the rest */ }
    }
    this.composer.dispose()
    this.composer = null
    this.grade = null
  }

  private buildComposer(): void {
    this.disposeComposer()
    this.grade = null
    if (this.quality === 'low') return
    const themeId = this.track.def.theme
    const night = isNight(themeId)
    const canvas = this.renderer.domElement
    const w = canvas.clientWidth || 640
    const h = canvas.clientHeight || 360
    const target = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.quality === 'high' ? 4 : 2 })
    const composer = new EffectComposer(this.renderer, target)
    composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality === 'high' ? 2 : 1.5))
    composer.addPass(new RenderPass(this.scene, this.camera))
    // Sài Gòn blooms less than Arc City and only above a higher threshold: lanterns and
    // sign letters catch it, shopfronts and paint do not. Warm grade, not cool.
    const bloom =
      themeId === 'saigon'
        ? new UnrealBloomPass(new THREE.Vector2(w, h), this.quality === 'high' ? 0.22 : 0.18, 0.4, 0.88)
        : night
          ? new UnrealBloomPass(new THREE.Vector2(w, h), this.quality === 'high' ? 0.32 : 0.28, 0.45, 0.85)
          : new UnrealBloomPass(new THREE.Vector2(w, h), this.quality === 'high' ? 0.08 : 0.06, 0.45, 0.95)
    composer.addPass(bloom)
    this.bloomPass = bloom
    this.bloomBase = bloom.strength
    composer.addPass(new OutputPass())
    const grade = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null },
        uBoost: { value: 0 },
        uWarm: { value: themeId === 'saigon' ? 0.012 : themeId === 'desert' ? 0.018 : themeId === 'snow' ? -0.004 : night ? -0.012 : 0.004 },
        uVignette: { value: themeId === 'saigon' ? 0.3 : night ? 0.34 : 0.15 },
        uLift: { value: night ? 0 : 0.05 },
        uContrast: { value: themeId === 'saigon' ? 1.03 : night ? 1.045 : 1.015 },
      },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: [
        'uniform sampler2D tDiffuse;',
        'uniform float uBoost;',
        'uniform float uWarm;',
        'uniform float uVignette;',
        'uniform float uLift;',
        'uniform float uContrast;',
        'varying vec2 vUv;',
        'void main() {',
        '  vec4 c = texture2D(tDiffuse, vUv);',
        '  float luma = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));',
        '  c.rgb = mix(vec3(luma), c.rgb, 1.07 + uBoost * 0.1);',
        '  c.rgb = (c.rgb - 0.5) * uContrast + 0.5;',
        '  c.rgb += uLift * pow(1.0 - luma, 2.0);',
        '  c.rgb += vec3(uWarm, uWarm * 0.35, -uWarm) * smoothstep(0.35, 1.0, luma);',
        '  c.rgb += vec3(-uWarm * 0.6, 0.0, uWarm * 0.6) * (1.0 - smoothstep(0.0, 0.45, luma));',
        '  float d = distance(vUv, vec2(0.5, 0.46));',
        '  c.rgb *= 1.0 - smoothstep(0.52, 0.98, d) * (uVignette + uBoost * 0.22);',
        '  gl_FragColor = c;',
        '}',
      ].join('\n'),
    })
    composer.addPass(grade)
    this.grade = grade
    if (this.quality === 'high') composer.addPass(new SMAAPass())
    this.composer = composer
  }

  /** The props load in the background; when they are here the track is dressed with them. */
  loadProps(): void {
    const generation = this.generation
    void preloadProps().then(() => {
      if (this.disposed || generation !== this.generation) return
      if (propsReady()) this.buildProps()
    })
  }

  /** Kenney's barriers, flags, gantry, tents, cones and trees, planted along the road. */
  private buildProps(): void {
    const t = this.track
    const half = t.width / 2
    const old = this.scene.getObjectByName('props')
    if (old) {
      // InstancedMesh.dispose frees only the instance buffers; the geometry
      // and material belong to the props cache and must survive.
      old.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose() })
      this.scene.remove(old)
      const parkedAt = this.away.findIndex((a) => a.object === old)
      if (parkedAt >= 0) this.away.splice(parkedAt, 1)
    }
    const group = new THREE.Group()
    group.name = 'props'
    // The plain walls give way to the kit barriers.
    this.scene.traverse((o) => {
      if (o.name === 'wall') {
        o.visible = false
        // In the studio the wall is parked in `away`; keep it parked for good,
        // or leaving the studio would bring the plain walls back over the kit.
        const parked = this.away.find((a) => a.object === o)
        if (parked) parked.was = false
      }
    })
        if (t.def.theme === 'phoco') {
      // The old quarter's barrier is the brick planter line built with the
      // street (buildOldQuarter); jersey barriers, flags and cones would
      // stand in the stalls and motorbikes. Walls stay hidden for good.
      this.scene.add(group)
      if (this.orbit) {
        group.visible = false
        this.away.push({ object: group, was: true })
      }
      return
    }
    const rng = makeRng(404 + t.count)
    const turnAlong = (i: number): number => {
      const s = t.at(i)
      return Math.atan2(-s.t.z, s.t.x)
    }
    const at = (i: number, side: number, off: number, y = 0): { x: number; y: number; z: number } => {
      const s = t.at(i)
      // Beside the road things stand on the land; on the road's own shoulder they stand on the road.
      const base = off > half + 6 ? this.groundYAt(i, off) : s.p.y
      return { x: s.p.x + s.n.x * side * off, y: base + y, z: s.p.z + s.n.z * side * off }
    }
    const add = (name: string, placements: Placement[]): void => {
      for (const mesh of plant(name, placements)) group.add(mesh)
    }
    // Jersey barriers along both edges, red then white in runs.
    const red: Placement[] = []
    const white: Placement[] = []
    for (let i = 0; i < t.count; i += 1) {
      if (t.onBridge(i)) continue // the bridge railing stands here instead
      for (const side of [-1, 1]) {
        const p = { ...at(i, side, half + 5.3), turn: turnAlong(i), scale: [12, 6.5, 6] as [number, number, number] }
        ;(Math.floor(i / 6) % 2 === 0 ? red : white).push(p)
      }
    }
    add('barrierRed', red)
    add('barrierWhite', white)
    // The start gantry is built procedurally in buildRoad: scaling the kit's overheadLights
    // non-uniformly to span the road turned it into a thick plain-grey slab.
    // Flags on both sides of the start straight.
    const flags: Record<string, Placement[]> = { flagRed: [], flagGreen: [], flagCheckers: [] }
    const names = ['flagRed', 'flagGreen', 'flagCheckers']
    for (let k = 0; k < 6; k += 1) {
      for (const index of [(t.count - 4 - k * 5 + t.count) % t.count, 4 + k * 5]) {
        for (const side of [-1, 1]) flags[names[(k + (side > 0 ? 1 : 0)) % 3]].push({ ...at(index, side, half + 4.6), turn: turnAlong(index) + Math.PI / 2, scale: [4.2, 4.2, 4.2] })
      }
    }
    for (const name of names) add(name, flags[name])
    // Canopies behind the barriers beside the start straight.
    const tents: Placement[] = []
    const closed: Placement[] = []
    for (let j = 0; j < 8; j += 1) {
      const index = 8 + j * 5
      if (t.onBridge(index) || t.inTunnel(index)) continue
      const side = j % 2 ? 1 : -1
      ;(j % 3 === 0 ? closed : tents).push({ ...at(index, side, half + 22), turn: turnAlong(index), scale: [6, 6, 6] })
    }
    if (t.def.theme === 'sakura') {
      add('tent', tents)
      add('tentClosed', closed)
    }
    // Cones on the inside of the sharp corners.
    const cones: Placement[] = []
    for (let i = 0; i < t.count && cones.length < 90; i += 1) {
      if (t.onBridge(i)) continue
      const c = t.at(i).curve
      if (Math.abs(c) > 0.018 && i % 2 === 0) cones.push({ ...at(i, c > 0 ? 1 : -1, half + 2.2), turn: 0, scale: [7, 7, 7] })
    }
    add('pylon', cones)
    // Tall cypresses scattered behind the barriers (the cherry trees stay).
    if (t.def.theme === 'sakura') {
      const trees: Placement[] = []
      for (let n = 0; n < 40; n += 1) {
        const index = Math.floor(rng() * t.count)
        if (t.onBridge(index) || t.inTunnel(index)) continue
        trees.push({ ...at(index, rng() < 0.5 ? -1 : 1, half + 20 + rng() * 42), turn: rng() * 6.28, scale: [5.5, 5 + rng() * 2.5, 5.5] })
      }
      add('treeLarge', trees)
    }
    this.scene.add(group)
    // Props arrive async and can land while the studio showcase is up: park
    // them with everything else so the home/garage stays a clean dark room,
    // and leaving the studio brings them back.
    if (this.orbit) {
      group.visible = false
      this.away.push({ object: group, was: true })
    }
  }


  /** Swaps in another track: the old scenery is thrown away and the new one built. */
  setTrack(track: Track): void {
    this.generation += 1
    if (this.orbit) {
      this.garageCam.detach()
      this.orbit = false
    }
    this.away = []
    this.kept = null
    this.reset()
    this.clearItems()
    this.clearGhost()
    // Instance buffers (props, clouds, beacons) are per-scene even when
    // their geometry/material are cached or owned elsewhere.
    this.scene.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose() })
    for (const item of this.owned) item.dispose()
    this.owned.length = 0
    this.scene.clear()
    this.studio.group.visible = false
    this.track = track
    this.build()
    if (!propsReady()) this.loadProps()
  }

  /** The settings screen's reduce-motion choice, live in the world. */
  setReduceMotion(on: boolean): void {
    this.reducedMotion = on
  }

  /** 0..1 through a camera swoop (1 = settled); the checks wait on this. */
  get cameraBlend(): number {
    return this.camBlend
  }

  /** The weather preset currently driving the scene (read-only numbers). */
  get weather(): Readonly<WeatherPreset> {
    return this.theme
  }

  getWeatherVariant(): WeatherVariant {
    return this.weatherVariant
  }

  /**
   * Switches Sakura's weather live (default clear daylight / golden / mist):
   * sky, fog, sun, exposure, wet, wind, FX and the reflection env all follow
   * the preset struct; no scene rebuild, so it is safe from a settings toggle.
   * On other tracks the choice is remembered and applies when Sakura loads.
   */
  setWeatherVariant(variant: WeatherVariant): boolean {
    if (variant === this.weatherVariant) return false
    this.weatherVariant = variant
    if (this.track.def.theme !== 'sakura') return true
    const oldEnv = this.env
    this.buildEnv()
    if (oldEnv && this.env !== oldEnv) {
      // Road paint, kerbs and car shells point at the env they were built
      // with; move them to the new sky instead of a disposed texture. The
      // studio keeps its own env and is left alone.
      this.scene.traverse((o) => {
        let inStudio = false
        for (let q: THREE.Object3D | null = o; q; q = q.parent) if (q === this.studio.group) inStudio = true
        if (inStudio) return
        const mesh = o as THREE.Mesh
        if (!mesh.isMesh) return
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        for (const m of mats) {
          const std = m as THREE.MeshStandardMaterial
          if (std.envMap === oldEnv) std.envMap = this.env
        }
      })
    }
    this.applyWeather()
    return true
  }

  /** Pushes the current preset into the live scene: light, fog, sky, wet, wind, FX. */
  private applyWeather(): void {
    const th = this.theme
    const u = this.weatherUniforms
    u.uWindStrength.value = th.wind.strength
    u.uWindGust.value = th.wind.gust
    const dirLen = Math.hypot(th.wind.direction[0], th.wind.direction[1]) || 1
    u.uWindDir.value.set(th.wind.direction[0] / dirLen, th.wind.direction[1] / dirLen)
    u.uSunDir.value.set(th.sunDir[0], th.sunDir[1], th.sunDir[2])
    u.uSunColour.value.setHex(th.sun[0]).multiplyScalar(Math.min(th.sun[1], 2) * 0.45)
    if (!this.orbit) {
      this.scene.background = new THREE.Color(th.sky[1])
      if (this.scene.fog) {
        const fog = this.scene.fog as THREE.Fog
        fog.color.setHex(th.fog)
        fog.near = th.fogNear
        fog.far = th.fogFar
      } else {
        this.scene.fog = new THREE.Fog(th.fog, th.fogNear, th.fogFar)
      }
      this.renderer.toneMappingExposure = th.exposure * this.exposureScale
    }
    if (this.hemiLight && !this.orbit) {
      this.hemiLight.color.setHex(th.hemi[0])
      this.hemiLight.groundColor.setHex(th.hemi[1])
      this.hemiLight.intensity = th.hemi[2] * (this.quality === 'low' && isNight(this.track.def.theme) ? 1.55 : 1)
    }
    if (this.sunLight && !this.orbit) {
      this.sunLight.color.setHex(th.sun[0])
      this.sunLight.intensity = th.sun[1]
    }
    // Sky dome gradient recoloured in place.
    if (this.skyDome) {
      const geometry = this.skyDome.geometry
      const pos = geometry.getAttribute('position')
      const colours = geometry.getAttribute('color')
      const top = new THREE.Color(th.sky[0])
      const mid = new THREE.Color(th.sky[1])
      const low = new THREE.Color(th.sky[2])
      const c = new THREE.Color()
      for (let i = 0; i < pos.count; i += 1) {
        const h = Math.max(0, pos.getY(i) / 700)
        if (h > 0.25) c.copy(mid).lerp(top, (h - 0.25) / 0.75)
        else c.copy(low).lerp(mid, h / 0.25)
        colours.setXYZ(i, c.r, c.g, c.b)
      }
      colours.needsUpdate = true
    }
    // The sun disc follows the preset direction; Sakura's default keeps its
    // authored spot exactly, golden drops it to the horizon.
    if (this.sunDisc && this.sunHalo) {
      const legacy = this.track.def.theme === 'sakura' && this.weatherVariant === 'default'
      const at = legacy ? new THREE.Vector3(430, 640, 260) : new THREE.Vector3(th.sunDir[0], th.sunDir[1], th.sunDir[2]).normalize().multiplyScalar(780)
      if (this.track.def.theme === 'desert') at.set(-620, 120, -180)
      if (this.track.def.theme === 'snow') at.set(430, 190, 260)
      this.sunDisc.position.copy(at)
      this.sunDisc.lookAt(0, 0, 0)
      ;(this.sunDisc.material as THREE.MeshBasicMaterial).color.setHex(
        this.track.def.theme === 'desert' ? 0xffb070 : this.track.def.theme === 'snow' ? 0xffe8dc : this.weatherVariant === 'golden' ? 0xffc98a : this.weatherVariant === 'mist' ? 0xeef2f2 : 0xfff6d8
      )
      this.sunHalo.position.copy(at)
      this.sunHalo.lookAt(0, 0, 0)
      ;(this.sunHalo.material as THREE.MeshBasicMaterial).opacity = 0.24 * (this.weatherVariant === 'mist' ? 0.35 : this.weatherVariant === 'golden' ? 1.5 : 1)
    }
    // Ambient FX follow the preset multipliers.
    if (this.petals) {
      const mat = this.petals.points.material as THREE.PointsMaterial
      mat.opacity = this.petalsBaseOpacity * th.fx.petals
      this.petals.points.visible = th.fx.petals > 0.02
    }
    if (this.clouds) {
      const mat = this.clouds.material as THREE.MeshLambertMaterial
      mat.opacity = this.cloudsBaseOpacity * Math.min(1, th.fx.clouds)
      this.clouds.visible = th.fx.clouds > 0.02
    }
    if (this.rain) {
      ;(this.rain.lines.material as THREE.LineBasicMaterial).opacity = 0.5 * th.fx.rain
      this.rain.lines.visible = th.fx.rain > 0.02
    }
    if (this.bloomPass) this.bloomPass.strength = this.bloomBase * th.fx.bloom
    if (this.spray) (this.spray.points.material as THREE.PointsMaterial).opacity = 0.09 * th.fx.spray
    this.setWet(th.wet)
  }

  /** The global wetness, 0 dry .. 1 soaked (Neon defaults to 1). */
  get wet(): number {
    return this.weatherUniforms.uWet.value
  }

  /**
   * One knob for how wet the world is: albedo and roughness of the road,
   * paint, kerbs, walls, ground, pavements and facades, their env reflection,
   * and the puddle/reflection overlays all follow. Safe to call live.
   */
  setWet(value: number): void {
    const wet = Math.max(0, Math.min(1, value))
    this.weatherUniforms.uWet.value = wet
    for (const entry of this.wetMats) {
      entry.mat.envMapIntensity = entry.envBase * (entry.dryEnv + (entry.wetEnv - entry.dryEnv) * wet)
    }
    for (const fade of this.wetFades) {
      fade.mat.opacity = fade.base * wet
      fade.mat.visible = wet > 0.02
    }
  }

  /**
   * Opts a material into the wet knob. Profiles: 'road' moves most, 'paint'
   * (lines/kerbs) less, 'surface' (walls/ground/facades) least. On Neon the
   * calibration is wet-end-first so wet = 1 is the authored look unchanged.
   */
  private applyWet(mat: THREE.MeshStandardMaterial | THREE.MeshBasicMaterial, profile: 'road' | 'paint' | 'surface'): void {
    const neon = this.track.def.theme === 'neon'
    const table = neon
      ? { road: [1.3, 1, 1.7, 1, 0.45, 1], paint: [1.22, 1, 1.6, 0.5, 0.55, 1], surface: [1.18, 1, 1.5, 0.45, 0.7, 1] }
      : { road: [1, 0.68, 1, 0.32, 1, 1.7], paint: [1, 0.78, 1, 0.4, 1, 1.5], surface: [1, 0.82, 1, 0.5, 1, 1.35] }
    const [dryAlbedo, wetAlbedo, dryRough, wetFloor, dryEnv, wetEnv] = table[profile]
    mat.onBeforeCompile = (shader) => injectWet(shader as Shader, this.weatherUniforms, dryAlbedo, wetAlbedo, dryRough, wetFloor)
    mat.customProgramCacheKey = () => `wet-${neon ? 'neon' : 'dry'}-${profile}`
    const std = mat as THREE.MeshStandardMaterial
    if ('envMapIntensity' in std) this.wetMats.push({ mat: std, envBase: std.envMapIntensity, dryEnv, wetEnv })
  }

  /** A foliage material with wind flex + translucency (alphaTest gets mip-compensation). */
  private foliageMaterial(params: THREE.MeshStandardMaterialParameters, opts: FoliageShaderOpts): THREE.MeshStandardMaterial {
    const mat = this.own(new THREE.MeshStandardMaterial(params))
    const withAlphaMip = opts.alphaMip && (params.alphaTest ?? 0) > 0
    const full = { ...opts, alphaMip: withAlphaMip }
    mat.onBeforeCompile = (shader) => injectFoliage(shader as Shader, this.weatherUniforms, full, true)
    mat.customProgramCacheKey = () => `foliage-${full.flexMin}-${full.flexMax}-${full.amplitude}-${full.translucency}-${full.alphaMip}`
    return mat
  }

  /** The matching shadow-depth material, so a swaying crown casts a swaying shadow. */
  private foliageDepthMaterial(opts: FoliageShaderOpts): THREE.MeshDepthMaterial {
    const mat = this.own(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }))
    mat.onBeforeCompile = (shader) => injectFoliage(shader as Shader, this.weatherUniforms, opts, false)
    mat.customProgramCacheKey = () => `foliage-depth-${opts.flexMin}-${opts.flexMax}-${opts.amplitude}`
    return mat
  }

  /**
   * Puts a decor family under the LOD budget: at most cap instances draw
   * (nearest first, cap scaled by quality), nothing draws past the
   * draw-distance cap, and only the near subset casts shadows through a
   * shadow-only mesh. Matrices/colours are snapshotted; compaction rewrites
   * the instance buffers when the camera has moved enough to matter.
   */
  private registerDecor(
    parts: { mesh: THREE.InstancedMesh; per: number; foliage?: boolean }[],
    opts: { drawDist: number; shadowDist: number; castShadow: boolean; foliage?: FoliageShaderOpts }
  ): void {
    if (!parts.length) return
    const lod = LOD_FACTOR[this.quality]
    const total = Math.floor(parts[0].mesh.count / parts[0].per)
    if (total <= 0) return
    const xs = new Float32Array(total)
    const zs = new Float32Array(total)
    const first = parts[0].mesh.instanceMatrix.array as Float32Array
    for (let i = 0; i < total; i += 1) {
      const o = i * parts[0].per * 16
      xs[i] = first[o + 12]
      zs[i] = first[o + 14]
    }
    const decorParts: DecorPart[] = parts.map(({ mesh, per, foliage }) => {
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      if (mesh.instanceColor) mesh.instanceColor.setUsage(THREE.DynamicDrawUsage)
      mesh.computeBoundingSphere()
      let shadowMesh: THREE.InstancedMesh | null = null
      if (opts.castShadow && this.quality !== 'low') {
        // Colour/depth writes off: this mesh exists only for the shadow pass,
        // holding the near subset while the main mesh draws everything in range.
        const ghost = this.own(new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false }))
        shadowMesh = new THREE.InstancedMesh(mesh.geometry, ghost, mesh.count)
        shadowMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
        shadowMesh.castShadow = true
        shadowMesh.receiveShadow = false
        shadowMesh.boundingSphere = mesh.boundingSphere ? mesh.boundingSphere.clone() : null
        if (opts.foliage && foliage) shadowMesh.customDepthMaterial = this.foliageDepthMaterial(opts.foliage)
        this.scene.add(shadowMesh)
        mesh.castShadow = false
      }
      return {
        mesh,
        per,
        matrices: new Float32Array(mesh.instanceMatrix.array as Float32Array),
        colours: mesh.instanceColor ? new Float32Array(mesh.instanceColor.array as Float32Array) : null,
        shadowMesh,
      }
    })
    this.decorSets.push({
      parts: decorParts,
      xs,
      zs,
      dists: new Float32Array(total),
      order: Array.from({ length: total }, (_, i) => i),
      drawDist: opts.drawDist * lod.draw,
      shadowDist: Math.min(opts.shadowDist * lod.shadow, opts.drawDist * lod.draw),
      cap: Math.max(1, Math.floor(total * lod.count)),
    })
    this.decorForce = true
  }

  /** Recompacts every decor family around the camera when it has moved ~8 m. */
  private updateDecor(camX: number, camZ: number): void {
    if (!this.decorForce && Math.hypot(camX - this.decorCamX, camZ - this.decorCamZ) < 8) return
    this.decorForce = false
    this.decorCamX = camX
    this.decorCamZ = camZ
    for (const set of this.decorSets) {
      const { xs, zs, dists, order } = set
      for (let i = 0; i < xs.length; i += 1) {
        const dx = xs[i] - camX
        const dz = zs[i] - camZ
        dists[i] = dx * dx + dz * dz
      }
      order.sort((a, b) => dists[a] - dists[b])
      const draw2 = set.drawDist * set.drawDist
      const shadow2 = set.shadowDist * set.shadowDist
      let visible = 0
      while (visible < Math.min(set.cap, order.length) && dists[order[visible]] <= draw2) visible += 1
      let shadowVisible = 0
      while (shadowVisible < visible && dists[order[shadowVisible]] <= shadow2) shadowVisible += 1
      for (const part of set.parts) {
        const write = (target: THREE.InstancedMesh, count: number, withColours: boolean): void => {
          const dst = target.instanceMatrix.array as Float32Array
          const dstCol = withColours && target.instanceColor ? (target.instanceColor.array as Float32Array) : null
          for (let slot = 0; slot < count; slot += 1) {
            const src = order[slot] * part.per
            for (let j = 0; j < part.per; j += 1) {
              dst.set(part.matrices.subarray((src + j) * 16, (src + j) * 16 + 16), (slot * part.per + j) * 16)
              if (dstCol && part.colours) dstCol.set(part.colours.subarray((src + j) * 3, (src + j) * 3 + 3), (slot * part.per + j) * 3)
            }
          }
          target.count = count * part.per
          target.instanceMatrix.needsUpdate = true
          if (dstCol && target.instanceColor) target.instanceColor.needsUpdate = true
        }
        write(part.mesh, visible, true)
        if (part.shadowMesh) write(part.shadowMesh, shadowVisible, false)
      }
    }
  }

  /** Turns the auto controller on/off (the user's quality stays the ceiling either way). */
  setAutoQualityEnabled(on: boolean): void {
    this.autoEnabled = on
    this.autoSlowFor = 0
    this.autoFastFor = 0
    this.autoTrial = null
  }

  /** The quality the user picked: a hard ceiling the controller never crosses. */
  setQualityCeiling(quality: Quality): void {
    this.qualityCeiling = quality
    if (QUALITY_ORDER.indexOf(this.autoQuality) > QUALITY_ORDER.indexOf(quality)) this.autoQuality = quality
    if (QUALITY_ORDER.indexOf(this.autoTierCeiling) > QUALITY_ORDER.indexOf(quality)) this.autoTierCeiling = quality
    this.autoTrial = null
  }

  /**
   * Restores controller state after the caller rebuilds the world at a new
   * tier (applying a tier-down/trial event), so patience and locks survive.
   */
  restoreAutoQuality(state: { quality: Quality; renderScale?: number; scaleCeiling?: number; tierCeiling?: Quality; patienceMs?: number }): void {
    this.autoQuality = QUALITY_ORDER.indexOf(state.quality) > QUALITY_ORDER.indexOf(this.qualityCeiling) ? this.qualityCeiling : state.quality
    if (state.scaleCeiling !== undefined) this.autoScaleCeiling = Math.max(0.5, Math.min(1, state.scaleCeiling))
    if (state.tierCeiling) this.autoTierCeiling = state.tierCeiling
    if (state.patienceMs) this.autoPatienceMs = Math.max(1000, Math.min(60000, state.patienceMs))
    if (state.renderScale !== undefined) this.applyPixelScale(state.renderScale)
    this.autoSlowFor = 0
    this.autoFastFor = 0
    this.autoTrial = null
    this.autoCooldown = 2
  }

  getAutoQualityState(): AutoQualityState {
    return {
      enabled: this.autoEnabled,
      ceiling: this.qualityCeiling,
      quality: this.autoQuality,
      renderScale: this.pixelScale,
      emaMs: this.autoEmaMs,
      scaleCeiling: this.autoScaleCeiling,
      tierCeiling: this.autoTierCeiling,
      patienceMs: this.autoPatienceMs,
      trial: this.autoTrial ? this.autoTrial.kind : null,
    }
  }

  private emitAuto(kind: AutoQualityEvent['kind'], previousQuality: Quality, previousScale: number): void {
    this.onAutoQuality?.({
      kind,
      quality: this.autoQuality,
      previousQuality,
      renderScale: this.pixelScale,
      previousRenderScale: previousScale,
      emaMs: this.autoEmaMs,
      ceiling: this.qualityCeiling,
    })
  }

  /** The render-scale floor: a pixel budget (~360k) and never below half size. */
  private pixelScaleFloor(): number {
    const canvas = this.renderer.domElement
    const w = canvas.clientWidth || 640
    const h = canvas.clientHeight || 360
    const full = w * h * this.basePixelRatio * this.basePixelRatio
    return Math.max(0.5, Math.min(1, Math.sqrt(360000 / Math.max(1, full))))
  }

  /**
   * Auto dynamic resolution + auto quality, fed by an EMA of real frame time.
   * Order of retreat: render scale steps down (x0.9, pixel-budget floor)
   * first, only then a tier-down is reported through onAutoQuality for the
   * caller to apply at menu/loading — the tier never changes mid-race here.
   * Recovery is a trial: after a patience of fast frames the scale (then the
   * tier) steps up; if frame time sours during the trial it is undone, that
   * ceiling is locked, and patience triples before the next attempt. The
   * user's chosen quality is always the ceiling.
   */
  private stepAutoQuality(nowMs: number, dt: number): void {
    if (!this.autoEnabled || this.orbit || dt <= 0 || (typeof document !== 'undefined' && document.hidden)) {
      this.autoLastNow = nowMs
      return
    }
    const frameMs = nowMs - this.autoLastNow
    this.autoLastNow = nowMs
    if (!(frameMs > 2 && frameMs < 250)) return
    const alpha = 1 - Math.exp(-frameMs / 750)
    this.autoEmaMs += (frameMs - this.autoEmaMs) * alpha
    if (nowMs < this.autoHoldUntil) return
    const step = frameMs / 1000
    this.autoCooldown = Math.max(0, this.autoCooldown - step)
    const slow = this.autoEmaMs > 21
    const fast = this.autoEmaMs < 17.5
    this.autoSlowFor = slow ? this.autoSlowFor + step : 0
    this.autoFastFor = fast ? this.autoFastFor + step : 0

    // A trial in flight is judged first: sour frame time undoes it and locks
    // that ceiling; surviving the window keeps it and resets patience.
    if (this.autoTrial) {
      this.autoTrial.left -= step
      if (slow && this.autoSlowFor > 0.8) {
        const trial = this.autoTrial
        this.autoTrial = null
        this.autoPatienceMs = Math.min(60000, this.autoPatienceMs * 3)
        this.autoFastFor = 0
        this.autoCooldown = 2
        if (trial.kind === 'scale') {
          const prevScale = this.pixelScale
          this.autoScaleCeiling = trial.previousScale
          this.applyPixelScale(trial.previousScale)
          this.emitAuto('scale-undo', this.autoQuality, prevScale)
        } else {
          const prevQuality = this.autoQuality
          this.autoTierCeiling = trial.previousQuality
          this.autoQuality = trial.previousQuality
          this.emitAuto('tier-undo', prevQuality, this.pixelScale)
        }
      } else if (this.autoTrial.left <= 0) {
        this.autoTrial = null
        this.autoPatienceMs = 6000
        this.autoFastFor = 0
        this.autoCooldown = 1
      }
      return
    }
    if (this.autoCooldown > 0) return

    if (slow && this.autoSlowFor > 1.2) {
      const floor = this.pixelScaleFloor()
      if (this.pixelScale > floor + 0.001) {
        const prevScale = this.pixelScale
        this.applyPixelScale(Math.max(floor, this.pixelScale * 0.9))
        this.autoSlowFor = 0
        this.autoCooldown = 1.5
        this.emitAuto('scale-down', this.autoQuality, prevScale)
      } else if (this.autoSlowFor > 4 && QUALITY_ORDER.indexOf(this.autoQuality) > 0) {
        const prevQuality = this.autoQuality
        this.autoQuality = QUALITY_ORDER[QUALITY_ORDER.indexOf(this.autoQuality) - 1]
        this.autoSlowFor = 0
        this.autoCooldown = 8
        this.emitAuto('tier-down', prevQuality, this.pixelScale)
      }
      return
    }

    if (fast && this.autoFastFor * 1000 > this.autoPatienceMs) {
      const scaleCap = Math.min(1, this.autoScaleCeiling)
      if (this.pixelScale < scaleCap - 0.001) {
        const prevScale = this.pixelScale
        this.applyPixelScale(Math.min(scaleCap, this.pixelScale / 0.9))
        this.autoTrial = { kind: 'scale', previousScale: prevScale, previousQuality: this.autoQuality, left: 3 }
        this.autoFastFor = 0
        this.emitAuto('scale-up', this.autoQuality, prevScale)
      } else if (
        QUALITY_ORDER.indexOf(this.autoQuality) < Math.min(QUALITY_ORDER.indexOf(this.qualityCeiling), QUALITY_ORDER.indexOf(this.autoTierCeiling))
      ) {
        const prevQuality = this.autoQuality
        this.autoQuality = QUALITY_ORDER[QUALITY_ORDER.indexOf(this.autoQuality) + 1]
        this.autoTrial = { kind: 'tier', previousScale: this.pixelScale, previousQuality: prevQuality, left: 4 }
        this.autoFastFor = 0
        this.emitAuto('tier-trial-up', prevQuality, this.pixelScale)
      } else {
        this.autoFastFor = 0
      }
    }
  }

  private own<T extends { dispose(): void }>(thing: T): T {
    this.owned.push(thing)
    return thing
  }

  private buildSky(): void {
    // A dome that fades from blue overhead to a warm pink at the horizon.
    const geometry = this.own(new THREE.SphereGeometry(700, 24, 16))
    const colours: number[] = []
    const top = new THREE.Color(this.theme.sky[0])
    const mid = new THREE.Color(this.theme.sky[1])
    const low = new THREE.Color(this.theme.sky[2])
    const pos = geometry.getAttribute('position')
    for (let i = 0; i < pos.count; i += 1) {
      const h = Math.max(0, pos.getY(i) / 700)
      const c = h > 0.25 ? mid.clone().lerp(top, (h - 0.25) / 0.75) : low.clone().lerp(mid, h / 0.25)
      colours.push(c.r, c.g, c.b)
    }
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3))
    const dome = new THREE.Mesh(geometry, this.own(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })))
    dome.name = 'sky'
    this.skyDome = dome
    this.scene.add(dome)
    if (isNight(this.track.def.theme)) {
      // Stars over the city and a pale moon with a halo. Sài Gòn's warm haze eats most of
      // the stars and yellows the moon; Arc City keeps the full field.
      const saigon = this.track.def.theme === 'saigon'
      const starCount = saigon ? (this.quality === 'low' ? 120 : 300) : this.quality === 'low' ? 350 : 800
      const starPos = new Float32Array(starCount * 3)
      const srng = makeRng(31337)
      for (let i = 0; i < starCount; i += 1) {
        const a = srng() * Math.PI * 2
        const e = 0.12 + srng() * 1.25
        const r = 660
        starPos[i * 3] = Math.cos(a) * Math.cos(e) * r
        starPos[i * 3 + 1] = Math.sin(e) * r
        starPos[i * 3 + 2] = Math.sin(a) * Math.cos(e) * r
      }
      const starGeo = this.own(new THREE.BufferGeometry())
      starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3))
      const stars = new THREE.Points(starGeo, this.own(new THREE.PointsMaterial({ color: saigon ? 0xe8dcc2 : 0xcfe4ff, size: 1.6, sizeAttenuation: false, map: softGlowTexture(), transparent: true, opacity: saigon ? 0.45 : 0.85, depthWrite: false, fog: false })))
      stars.frustumCulled = false
      this.scene.add(stars)
      const moon = new THREE.Mesh(this.own(new THREE.CircleGeometry(26, 32)), this.own(new THREE.MeshBasicMaterial({ color: saigon ? 0xf2e3c2 : 0xf4f0ff, fog: false, depthWrite: false })))
      moon.position.set(-420, 430, -360)
      moon.lookAt(0, 0, 0)
      const moonHalo = new THREE.Mesh(this.own(new THREE.PlaneGeometry(190, 190)), this.own(new THREE.MeshBasicMaterial({ map: softGlowTexture(), color: saigon ? 0xd8a86a : 0xb9a6ff, transparent: true, opacity: saigon ? 0.2 : 0.3, fog: false, depthWrite: false, blending: THREE.AdditiveBlending })))
      moonHalo.position.copy(moon.position)
      moonHalo.lookAt(0, 0, 0)
      this.scene.add(moon, moonHalo)
    }
    if (!isNight(this.track.def.theme)) {
      // Sakura's high sun; the desert's huge low one in the west; the snow
      // peak's pale dawn disc just over the ridge.
      const desert = this.track.def.theme === 'desert'
      const snow = this.track.def.theme === 'snow'
      const sunDisc = new THREE.Mesh(this.own(new THREE.CircleGeometry(desert ? 52 : 34, 32)), this.own(new THREE.MeshBasicMaterial({ color: desert ? 0xffb070 : snow ? 0xffe8dc : 0xfff6d8, fog: false, depthWrite: false })))
      sunDisc.position.set(desert ? -620 : 430, desert ? 120 : snow ? 190 : 640, desert ? -180 : snow ? 260 : 260)
      this.sunDisc = sunDisc
      sunDisc.lookAt(0, 0, 0)
      const halo = new THREE.Mesh(this.own(new THREE.PlaneGeometry(300, 300)), this.own(new THREE.MeshBasicMaterial({ map: softGlowTexture(), color: 0xfff0d0, transparent: true, opacity: 0.24, fog: false, depthWrite: false, blending: THREE.AdditiveBlending })))
      this.sunHalo = halo
      halo.position.copy(sunDisc.position)
      halo.lookAt(0, 0, 0)
      this.scene.add(sunDisc, halo)
    }
  }

  /** Puffy low-poly clouds: one instanced mesh of flattened blobs, drifting slowly. */
  private buildClouds(): void {
    const count = this.quality === 'low' ? 60 : this.quality === 'medium' ? 110 : 170
    const geo = this.own(new THREE.IcosahedronGeometry(1, 1))
    this.cloudsBaseOpacity = 0.9
    const mat = this.own(new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0xa8bfd8, transparent: true, opacity: 0.9, fog: false }))
    const mesh = new THREE.InstancedMesh(geo, mat, count)
    const rng = makeRng(90210)
    const m = new THREE.Matrix4()
    for (let i = 0; i < count; i += 1) {
      const cluster = Math.floor(i / 5)
      const a = (cluster / Math.ceil(count / 5)) * Math.PI * 2 + rng() * 0.4
      const r = 380 + rng() * 260
      const x = Math.cos(a) * r + (rng() - 0.5) * 70
      const z = Math.sin(a) * r + (rng() - 0.5) * 70
      const y = 120 + rng() * 90
      const k = 14 + rng() * 22
      m.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rng() * 3, 0)), new THREE.Vector3(k, k * 0.32, k * 0.7))
      mesh.setMatrixAt(i, m)
    }
    mesh.frustumCulled = false
    this.clouds = mesh
    this.scene.add(mesh)
  }

  /** Falling sakura petals (or, in Sài Gòn, dust motes in the lantern light) around the
   *  player: one Points cloud, wrapped in a box that follows the car. */
  private buildPetals(colour = 0xffb6d5, opacity = 0.9): void {
    const count = this.quality === 'low' ? 0 : this.quality === 'medium' ? 180 : 340
    if (!count) return
    const pos = new Float32Array(count * 3)
    const rng = makeRng(4242)
    for (let i = 0; i < count; i += 1) {
      pos[i * 3] = (rng() - 0.5) * 130
      pos[i * 3 + 1] = rng() * 26
      pos[i * 3 + 2] = (rng() - 0.5) * 130
    }
    const geo = this.own(new THREE.BufferGeometry())
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    this.petalsBaseOpacity = opacity
    const mat = this.own(new THREE.PointsMaterial({ color: colour, size: 0.42, map: softGlowTexture(), transparent: true, opacity, depthWrite: false, sizeAttenuation: true }))
    const points = new THREE.Points(geo, mat)
    points.frustumCulled = false
    this.petals = { pos, points }
    this.scene.add(points)
  }

  /** Tyre smoke for drifts: small grey puffs that grow and fade over their life, and fade
   *  out entirely as the camera passes through them — fixed-size bright points read as
   *  soap bubbles in the foreground. */
  private buildSmoke(): SpeedWorld['smoke'] {
    const count = this.quality === 'low' ? 90 : 220
    const pos = new Float32Array(count * 3)
    const vel = new Float32Array(count * 3)
    const life = new Float32Array(count)
    const fade = new Float32Array(count)
    for (let i = 0; i < count; i += 1) pos[i * 3 + 1] = -100
    const geo = this.own(new THREE.BufferGeometry())
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geo.setAttribute('aFade', new THREE.BufferAttribute(fade, 1))
    const mat = this.own(new THREE.ShaderMaterial({
      uniforms: { uMap: { value: softGlowTexture() }, uScale: { value: 400 } },
      transparent: true,
      depthWrite: false,
      vertexShader: [
        'attribute float aFade;',
        'uniform float uScale;',
        'varying float vAlpha;',
        'void main() {',
        '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
        '  float age = 1.0 - aFade;',
        '  float size = mix(1.1, 2.3, age);',
        '  gl_PointSize = size * uScale / max(1.0, -mv.z);',
        '  float near = smoothstep(2.5, 7.0, -mv.z);',
        '  vAlpha = sin(3.14159 * aFade) * 0.2 * near;',
        '  gl_Position = projectionMatrix * mv;',
        '}',
      ].join('\n'),
      fragmentShader: [
        'uniform sampler2D uMap;',
        'varying float vAlpha;',
        'void main() {',
        '  vec4 tex = texture2D(uMap, gl_PointCoord);',
        '  gl_FragColor = vec4(vec3(0.78, 0.8, 0.83), tex.a * vAlpha);',
        '}',
      ].join('\n'),
    }))
    const points = new THREE.Points(geo, mat)
    points.frustumCulled = false
    this.scene.add(points)
    return { pos, vel, life, fade, points, next: 0 }
  }

  private puff(x: number, y: number, z: number, vx: number, vy: number, vz: number): void {
    const p = this.smoke
    const i = p.next
    p.next = (p.next + 1) % p.life.length
    p.pos.set([x, y, z], i * 3)
    p.vel.set([vx, vy, vz], i * 3)
    p.life[i] = 0.9
  }

  /** Tyre spray on the wet road: fine, low, translucent mist — never a white column. */
  private buildSpray(): SpeedWorld['spray'] {
    const count = this.quality === 'low' ? 120 : this.quality === 'medium' ? 340 : 560
    const pos = new Float32Array(count * 3)
    const vel = new Float32Array(count * 3)
    const life = new Float32Array(count)
    for (let i = 0; i < count; i += 1) pos[i * 3 + 1] = -100
    const geo = this.own(new THREE.BufferGeometry())
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    const mat = this.own(new THREE.PointsMaterial({ color: 0x7d93b4, size: 0.8, map: softGlowTexture(), transparent: true, opacity: 0.09, depthWrite: false, sizeAttenuation: true }))
    const points = new THREE.Points(geo, mat)
    points.frustumCulled = false
    this.scene.add(points)
    return { pos, vel, life, points, next: 0 }
  }

  private sprayPuff(x: number, y: number, z: number, vx: number, vy: number, vz: number): void {
    const p = this.spray
    const i = p.next
    p.next = (p.next + 1) % p.life.length
    p.pos.set([x, y, z], i * 3)
    p.vel.set([vx, vy, vz], i * 3)
    p.life[i] = 0.34
  }

  /**
   * Rain over Arc City: short streaks in a box that follows the player, slanted by the car's
   * own speed so they rush past the camera, and faint specks where drops land near the car.
   * Kept dim (the city was already toned down once for glare): pale blue, well under bloom.
   */
  private buildRain(): void {
    const count = this.quality === 'medium' ? 520 : 900
    const pos = new Float32Array(count * 3)
    const seg = new Float32Array(count * 6)
    const rng = makeRng(5150)
    for (let i = 0; i < count; i += 1) {
      pos[i * 3] = (rng() - 0.5) * 85
      pos[i * 3 + 1] = rng() * 38
      pos[i * 3 + 2] = (rng() - 0.5) * 85
    }
    const geo = this.own(new THREE.BufferGeometry())
    geo.setAttribute('position', new THREE.BufferAttribute(seg, 3))
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 6), 3))
    const mat = this.own(new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.5, depthWrite: false }))
    const lines = new THREE.LineSegments(geo, mat)
    lines.frustumCulled = false
    this.scene.add(lines)
    this.rain = { pos, seg, lines }
    // Splashes: tiny soft specks near the car only — rings read as bubbles, so none.
    const splashCount = this.quality === 'medium' ? 60 : 110
    const spos = new Float32Array(splashCount * 3)
    const slife = new Float32Array(splashCount)
    for (let i = 0; i < splashCount; i += 1) {
      spos[i * 3] = (rng() - 0.5) * 60
      spos[i * 3 + 1] = 0.09
      spos[i * 3 + 2] = (rng() - 0.5) * 60
      slife[i] = rng() * 0.45
    }
    const sgeo = this.own(new THREE.BufferGeometry())
    sgeo.setAttribute('position', new THREE.BufferAttribute(spos, 3))
    const smat = this.own(new THREE.PointsMaterial({ color: 0x93a9c9, size: 0.16, map: softGlowTexture(), transparent: true, opacity: 0.16, depthWrite: false, sizeAttenuation: true }))
    const points = new THREE.Points(sgeo, smat)
    points.frustumCulled = false
    this.scene.add(points)
    this.splashes = { pos: spos, life: slife, points }
  }

  private stepRain(dt: number, c: CarState, groundY: number): void {
    if (dt <= 0) return
    if (this.rain) {
      const { pos, seg } = this.rain
      // Drops fall, drift on a light wind, and stream backwards past the moving car.
      const vx = 1.6 - c.vx * 0.82
      const vz = 0.9 - c.vz * 0.82
      const vy = -27
      const len = 0.34 + Math.min(0.4, speedOf(c) * 0.007)
      const inv = len / Math.hypot(vx, vy, vz)
      const dx = vx * inv
      const dy = vy * inv
      const dz = vz * inv
      for (let i = 0; i < pos.length; i += 3) {
        pos[i] += vx * dt
        pos[i + 1] += vy * dt
        pos[i + 2] += vz * dt
        if (pos[i + 1] < groundY + 0.1) pos[i + 1] += 38
        if (pos[i] - c.x > 43) pos[i] -= 86
        if (pos[i] - c.x < -43) pos[i] += 86
        if (pos[i + 2] - c.z > 43) pos[i + 2] -= 86
        if (pos[i + 2] - c.z < -43) pos[i + 2] += 86
        const k = i * 2
        // Fade with distance from the car: near streaks read, far ones melt into the night.
        const dist = Math.hypot(pos[i] - c.x, pos[i + 2] - c.z)
        const fade = Math.max(0.04, 0.34 - dist * 0.007)
        const col = this.rain.lines.geometry.attributes.color.array as Float32Array
        col[k] = 0.62 * fade; col[k + 1] = 0.72 * fade; col[k + 2] = 0.92 * fade
        col[k + 3] = 0.62 * fade * 0.4; col[k + 4] = 0.72 * fade * 0.4; col[k + 5] = 0.92 * fade * 0.4
        seg[k] = pos[i]
        seg[k + 1] = pos[i + 1]
        seg[k + 2] = pos[i + 2]
        seg[k + 3] = pos[i] - dx
        seg[k + 4] = pos[i + 1] - dy
        seg[k + 5] = pos[i + 2] - dz
      }
      this.rain.lines.geometry.attributes.position.needsUpdate = true
      this.rain.lines.geometry.attributes.color.needsUpdate = true
    }
    if (this.splashes) {
      const { pos, life } = this.splashes
      for (let i = 0; i < life.length; i += 1) {
        life[i] -= dt
        if (life[i] <= 0 || Math.abs(pos[i * 3] - c.x) > 34 || Math.abs(pos[i * 3 + 2] - c.z) > 34) {
          // Respawn near the car, on the road's own height (Neon is flat, but stay honest).
          const a = Math.random() * Math.PI * 2
          const r = 2 + Math.random() * 13
          pos[i * 3] = c.x + Math.cos(a) * r
          pos[i * 3 + 2] = c.z + Math.sin(a) * r
          pos[i * 3 + 1] = this.track.heightAtPoint(pos[i * 3], pos[i * 3 + 2]) + 0.09
          life[i] = 0.16 + Math.random() * 0.18
        }
      }
      this.splashes.points.geometry.attributes.position.needsUpdate = true
    }
  }

  private buildLights(): void {
    const th = this.theme
    this.hemiLight = new THREE.HemisphereLight(th.hemi[0], th.hemi[1], th.hemi[2] * (this.quality === 'low' && isNight(this.track.def.theme) ? 1.55 : 1))
    this.scene.add(this.hemiLight)
    if (this.track.def.tunnel && this.quality !== 'low') {
      this.tunnelLight = new THREE.PointLight(0xffd9a0, 0, 75, 1.8)
      this.scene.add(this.tunnelLight)
    }
    const day = !isNight(this.track.def.theme)
    const sun = new THREE.DirectionalLight(th.sun[0], th.sun[1])
    // The preset's sun direction: desert low in the west, snow dawn in the
    // east, Sakura high noon (or golden's low sun / mist's pale one).
    const at = th.sunDir
    sun.position.set(at[0], at[1], at[2])
    if (this.quality !== 'low') {
      sun.castShadow = true
      const extent = this.quality === 'high' ? 95 : 75
      sun.shadow.camera.left = -extent
      sun.shadow.camera.right = extent
      sun.shadow.camera.top = extent
      sun.shadow.camera.bottom = -extent
      sun.shadow.camera.near = 40
      sun.shadow.camera.far = 640
      sun.shadow.mapSize.set(this.quality === 'high' ? 2048 : 1024, this.quality === 'high' ? 2048 : 1024)
      sun.shadow.bias = -0.0002
      // A big normalBias (0.6) detached shadows from cars/trees until they washed out entirely.
      sun.shadow.normalBias = this.quality === 'high' ? 0.07 : 0.12
      sun.shadow.radius = day ? 3.5 : 2
      // Daylight shadows are filled by sky light, not near-black.
      sun.shadow.intensity = day ? 0.68 : 1
    }
    this.sunLight = sun
    this.scene.add(sun, sun.target)
  }

  /** How much of the bridge / tunnel character the land beside sample `i` has (0..1, eased at the ends). */
  private featureWeight(range: [number, number] | undefined, i: number): number {
    if (!range) return 0
    const u = i / this.track.count
    const fade = 0.02
    const up = Math.max(0, Math.min(1, (u - (range[0] - fade)) / fade))
    const down = Math.max(0, Math.min(1, (range[1] + fade - u) / fade))
    const t = Math.min(up, down)
    return t * t * (3 - 2 * t)
  }

  /**
   * Height of the land beside the road at sample `i`, `off` metres from the centre line: grass
   * falling away from a hill road, banks dropping to the lake at the bridge, and the mountain
   * rising over the tunnel. Everything planted beside the road stands on this.
   */
  private groundYAt(i: number, off: number): number {
    const s = this.track.at(i)
    const theme = this.track.def.theme
    if (isNight(theme) || theme === 'phoco' || off <= this.track.width / 2 + 1.6) return s.p.y
    const half = this.track.width / 2
    const stops = [half + 1.6, half + 4.5, half + 10.5, half + 20.5, half + 37.5, half + 62.5]
    const profiles = {
      // Sakura's grassy hill and the snow peak's mountainside fall away the
      // same way; the desert stays flatter — dunes, not cliffs.
      hill: theme === 'desert' ? [-0.1, -0.3, -0.9, -2.0, -3.8, -6.5] : [-0.15, -0.5, -1.5, -3.4, -6.5, -11],
      bridge: [-0.25, -1.4, -3.8, -6.3, -7.7, -8.4],
      tunnel: [0, 1.6, 4.5, 9, 14, 19],
    }
    const at = (profile: number[]): number => {
      if (off >= stops[stops.length - 1]) return profile[profile.length - 1]
      let k = 0
      while (off > stops[k + 1]) k += 1
      const t = (off - stops[k]) / (stops[k + 1] - stops[k])
      return profile[k] + (profile[k + 1] - profile[k]) * t
    }
    let rel = at(profiles.hill)
    const bw = this.featureWeight(this.track.def.bridge, i)
    if (bw > 0) rel = rel * (1 - bw) + at(profiles.bridge) * bw
    const tw = this.featureWeight(this.track.def.tunnel, i)
    if (tw > 0) rel = rel * (1 - tw) + at(profiles.tunnel) * tw
    return s.p.y + rel
  }

  /** Grassy banks hugging the road, so a hill road sits on a hill instead of floating over a plain. */
  private buildTerrain(): void {
    const t = this.track
    const half = t.width / 2
    const stops = [half + 1.6, half + 4.5, half + 10.5, half + 20.5, half + 37.5, half + 62.5]
    // The bank palette per daylight track: grass, sand, snow.
    const greens = (
      t.def.theme === 'desert'
        ? [0xd9a86a, 0xcfa05e, 0xe4b878, 0xc2924e]
        : t.def.theme === 'snow'
          ? [0xe8f0f8, 0xdce8f4, 0xf2f6fc, 0xd2e0ee]
          : [0x7cbf5f, 0x6db254, 0x8ccc6e, 0x5da84e]
    ).map((c) => new THREE.Color(c))
    const bank = new THREE.Color(0xb8a888)
    const rock = new THREE.Color(0x7d7a72)
    const moss = new THREE.Color(0x5f8f57)
    const mat = this.own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }))
    this.applyWet(mat, 'surface')
    for (const side of [-1, 1]) {
      for (let band = 0; band < stops.length - 1; band += 1) {
        const pts = Array.from({ length: t.count }, (_, i) => {
          const s = t.at(i)
          const inner = s.p.clone().addScaledVector(s.n, side * stops[band]).setY(this.groundYAt(i, stops[band]) - 0.03)
          const outer = s.p.clone().addScaledVector(s.n, side * stops[band + 1]).setY(this.groundYAt(i, stops[band + 1]) - 0.03)
          return side < 0 ? { l: outer, r: inner } : { l: inner, r: outer }
        })
        const geo = ribbon(pts, (i) => {
          // Deterministic patchiness, sandy banks at the lake, rock on the tunnel mountain.
          const jitter = ((i * 37 + band * 11) % 7) / 7
          const c = greens[Math.floor(jitter * greens.length)].clone()
          const bw = this.featureWeight(t.def.bridge, i)
          if (bw > 0) c.lerp(bank, bw * (band >= 2 ? 0.85 : 0.4))
          const tw = this.featureWeight(t.def.tunnel, i)
          if (tw > 0) c.lerp(band >= 2 ? rock : moss, tw * 0.8)
          return c
        })
        const mesh = new THREE.Mesh(this.own(geo), mat)
        mesh.receiveShadow = true
        this.scene.add(mesh)
      }
    }
  }

  /** The bridge over the lake: deck, girders, piers, railings and the water below. */
  private buildBridge(): void {
    const t = this.track
    const range = t.def.bridge
    if (!range) return
    const half = t.width / 2
    const from = Math.floor(range[0] * t.count)
    const to = Math.ceil(range[1] * t.count)
    const idx: number[] = []
    for (let i = from - 2; i <= to + 2; i += 1) idx.push(i)
    const concrete = this.own(new THREE.MeshStandardMaterial({ color: 0xb9bcc4, roughness: 0.85 }))
    const steel = this.own(new THREE.MeshStandardMaterial({ color: 0x3d4a63, roughness: 0.4, metalness: 0.7 }))
    const pink = this.own(new THREE.MeshStandardMaterial({ color: 0xff4d7e, roughness: 0.45, metalness: 0.3 }))
    const strip = (offL: number, offR: number, yL: number, yR: number, mat: THREE.Material) => {
      const pts = idx.map((i) => {
        const s = t.at(i)
        return {
          l: s.p.clone().addScaledVector(s.n, offL).setY(s.p.y + yL),
          r: s.p.clone().addScaledVector(s.n, offR).setY(s.p.y + yR),
        }
      })
      const mesh = new THREE.Mesh(this.own(ribbon(pts, () => new THREE.Color(0xffffff), 0, false)), mat)
      mesh.receiveShadow = true
      mesh.castShadow = true
      this.scene.add(mesh)
      return mesh
    }
    // Deck slab under the road and kerbs, with deep girders down its edges.
    strip(-(half + 5.9), half + 5.9, -0.28, -0.28, concrete)
    for (const side of [-1, 1]) {
      strip(side * (half + 5.9), side * (half + 5.9), -0.28, -1.7, steel)
      // Railings where the barriers would stand: posts and two rails, pink on top.
      strip(side * (half + 5.45), side * (half + 5.45), 0.92, 1.08, pink)
      strip(side * (half + 5.45), side * (half + 5.45), 0.5, 0.6, steel)
    }
    const postGeo = this.own(new THREE.BoxGeometry(0.16, 1.05, 0.16))
    const posts = new THREE.InstancedMesh(postGeo, steel, idx.length * 2)
    const m = new THREE.Matrix4()
    idx.forEach((i, k) => {
      const s = t.at(i)
      for (const side of [-1, 1]) {
        m.compose(
          new THREE.Vector3(s.p.x + s.n.x * side * (half + 5.45), s.p.y + 0.52, s.p.z + s.n.z * side * (half + 5.45)),
          new THREE.Quaternion(),
          new THREE.Vector3(1, 1, 1)
        )
        posts.setMatrixAt(k * 2 + (side > 0 ? 1 : 0), m)
      }
    })
    posts.castShadow = this.quality !== 'low'
    this.scene.add(posts)
    // Piers standing in the lake, with a cross beam under the deck.
    const pierGeo = this.own(new THREE.CylinderGeometry(1.1, 1.4, 1, 10))
    const beamGeo = this.own(new THREE.BoxGeometry(half * 2 + 9, 1.1, 1.6))
    for (const frac of [0.22, 0.5, 0.78]) {
      const i = Math.round(from + (to - from) * frac)
      const s = t.at(i)
      const deckY = s.p.y - 1.7
      for (const side of [-1, 1]) {
        const pier = new THREE.Mesh(pierGeo, concrete)
        pier.scale.y = deckY
        pier.position.set(s.p.x + s.n.x * side * (half + 1.5), deckY / 2, s.p.z + s.n.z * side * (half + 1.5))
        pier.castShadow = true
        this.scene.add(pier)
      }
      const beam = new THREE.Mesh(beamGeo, concrete)
      beam.position.set(s.p.x, deckY + 0.4, s.p.z)
      beam.rotation.y = Math.atan2(s.t.x, s.t.z) + Math.PI / 2
      beam.castShadow = true
      this.scene.add(beam)
    }
    // Abutments where the deck meets the hill at each end.
    const abutGeo = this.own(new THREE.BoxGeometry(half * 2 + 13, 8, 5))
    for (const i of [from - 3, to + 3]) {
      const s = t.at(i)
      const abut = new THREE.Mesh(abutGeo, concrete)
      abut.position.set(s.p.x, s.p.y - 4.2, s.p.z)
      abut.rotation.y = Math.atan2(s.t.x, s.t.z)
      abut.castShadow = true
      abut.receiveShadow = true
      this.scene.add(abut)
    }
    // The lake: a wide sheet under the span, gently moving, catching the sky.
    const waterTex = this.own(noiseTexture('#2e7fa8', ['#3fa7c8', '#57bcd8', '#2a6f96', '#8fd8e8'], 2600))
    waterTex.repeat.set(3, 14)
    this.waterTex = waterTex
    const waterPts = idx.map((i) => {
      const s = t.at(i)
      return {
        l: s.p.clone().addScaledVector(s.n, -95).setY(0.55),
        r: s.p.clone().addScaledVector(s.n, 95).setY(0.55),
      }
    })
    const water = new THREE.Mesh(
      this.own(ribbon(waterPts, () => new THREE.Color(0xffffff), 0, false)),
      this.own(
        new THREE.MeshStandardMaterial({
          map: waterTex,
          color: 0x9fd4e8,
          roughness: 0.12,
          metalness: 0.35,
          transparent: true,
          opacity: 0.9,
          envMap: this.env ?? undefined,
          envMapIntensity: 1.4,
        })
      )
    )
    water.receiveShadow = true
    this.scene.add(water)
  }

  /** The tunnel through the south hill: arched tube, portal faces, ribs and warm lights. */
  private buildTunnel(): void {
    const t = this.track
    const range = t.def.tunnel
    if (!range) return
    const from = Math.floor(range[0] * t.count)
    const to = Math.ceil(range[1] * t.count)
    const idx: number[] = []
    for (let i = from; i <= to; i += 1) idx.push(i)
    const R = this.track.width / 2 + 6.3 // inner half-width: barriers and signs of the road fit inside
    const H = 8.8
    const arcSteps = 16
    const arcPoint = (k: number): [number, number] => {
      const a = (k / arcSteps) * Math.PI
      // Superellipse-ish: near-vertical walls, a flattish crown.
      const x = Math.cos(a) * R
      const y = Math.pow(Math.sin(a), 0.72) * H
      return [x, y]
    }
    const pos: number[] = []
    const col: number[] = []
    const wall = new THREE.Color(0x6b655c)
    const crown = new THREE.Color(0x4a463f)
    const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, colour: THREE.Color) => {
      for (const v of [a, b, c, b, d, c]) {
        pos.push(v.x, v.y, v.z)
        col.push(colour.r, colour.g, colour.b)
      }
    }
    const ringPoint = (i: number, k: number, shrink = 0): THREE.Vector3 => {
      const s = t.at(i)
      const [x, y] = arcPoint(k)
      const scale = shrink ? (R - shrink) / R : 1
      return s.p.clone().addScaledVector(s.n, x * scale).setY(s.p.y - 0.1 + y * (shrink ? (H - shrink) / H : 1))
    }
    for (let j = 0; j < idx.length - 1; j += 1) {
      for (let k = 0; k < arcSteps; k += 1) {
        const colour = wall.clone().lerp(crown, Math.sin((k / arcSteps) * Math.PI))
        quad(ringPoint(idx[j], k), ringPoint(idx[j], k + 1), ringPoint(idx[j + 1], k), ringPoint(idx[j + 1], k + 1), colour)
      }
    }
    const tubeGeo = new THREE.BufferGeometry()
    tubeGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    tubeGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    tubeGeo.computeVertexNormals()
    const tube = new THREE.Mesh(this.own(tubeGeo), this.own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide })))
    this.scene.add(tube)
    // Ribs every few samples and a line of warm lamps along the crown.
    const ribMat = this.own(new THREE.MeshStandardMaterial({ color: 0x8a8578, roughness: 0.8 }))
    const lampMat = this.own(new THREE.MeshBasicMaterial({ color: 0xffd9a0 }))
    const lampGeo = this.own(new THREE.BoxGeometry(1.7, 0.14, 0.5))
    const lamps: number[] = []
    for (let j = 0; j < idx.length; j += 3) lamps.push(idx[j])
    const lampMesh = new THREE.InstancedMesh(lampGeo, lampMat, lamps.length)
    const m = new THREE.Matrix4()
    lamps.forEach((i, k) => {
      const s = t.at(i)
      m.compose(
        new THREE.Vector3(s.p.x, s.p.y + H - 0.35, s.p.z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.atan2(s.t.x, s.t.z), 0)),
        new THREE.Vector3(1, 1, 1)
      )
      lampMesh.setMatrixAt(k, m)
    })
    this.scene.add(lampMesh)
    for (let j = 2; j < idx.length - 2; j += 5) {
      const ribPos: number[] = []
      for (let k = 0; k < arcSteps; k += 1) {
        const a = ringPoint(idx[j], k, 0.22)
        const b = ringPoint(idx[j], k + 1, 0.22)
        const c = ringPoint(idx[j] + 1, k, 0.22)
        const d = ringPoint(idx[j] + 1, k + 1, 0.22)
        for (const v of [a, b, c, b, d, c]) ribPos.push(v.x, v.y, v.z)
      }
      const ribGeo = new THREE.BufferGeometry()
      ribGeo.setAttribute('position', new THREE.Float32BufferAttribute(ribPos, 3))
      ribGeo.computeVertexNormals()
      this.scene.add(new THREE.Mesh(this.own(ribGeo), ribMat))
    }
    // Portal faces: a rock/concrete wall with the arch cut out, pink trim and a name board.
    const shape = new THREE.Shape()
    shape.moveTo(-34, -1)
    shape.lineTo(34, -1)
    shape.lineTo(34, 21)
    shape.lineTo(-34, 21)
    shape.closePath()
    const hole = new THREE.Path()
    for (let k = 0; k <= arcSteps; k += 1) {
      const [x, y] = arcPoint(k)
      if (k === 0) hole.moveTo(x, y - 0.1)
      else hole.lineTo(x, y - 0.1)
    }
    hole.lineTo(-R, -1)
    hole.lineTo(R, -1)
    hole.closePath()
    shape.holes.push(hole)
    const faceGeo = this.own(new THREE.ShapeGeometry(shape, 4))
    const faceMat = this.own(new THREE.MeshStandardMaterial({ color: 0x8d867a, roughness: 0.95, side: THREE.DoubleSide }))
    const trimMat = this.own(new THREE.MeshStandardMaterial({ color: 0xff4d7e, roughness: 0.5 }))
    const boardCanvas = document.createElement('canvas')
    boardCanvas.width = 512
    boardCanvas.height = 96
    const bctx = boardCanvas.getContext('2d')
    if (bctx) {
      bctx.fillStyle = '#17233f'
      bctx.fillRect(0, 0, 512, 96)
      bctx.textAlign = 'center'
      bctx.textBaseline = 'middle'
      bctx.font = '900 52px system-ui, sans-serif'
      bctx.fillStyle = '#ffffff'
      bctx.fillText('🌸 SAKURA TUNNEL', 256, 50)
    }
    const boardTex = this.own(new THREE.CanvasTexture(boardCanvas))
    boardTex.colorSpace = THREE.SRGBColorSpace
    const boardMat = this.own(new THREE.MeshStandardMaterial({ map: boardTex, roughness: 0.6, side: THREE.DoubleSide }))
    for (const i of [from, to]) {
      const s = t.at(i)
      const face = new THREE.Mesh(faceGeo, faceMat)
      face.position.copy(s.p).y -= 0.1
      face.rotation.y = Math.atan2(s.t.x, s.t.z)
      face.castShadow = true
      face.receiveShadow = true
      this.scene.add(face)
      const trim = new THREE.Mesh(this.own(new THREE.TorusGeometry(R + 0.15, 0.32, 8, 28, Math.PI)), trimMat)
      trim.scale.y = H / R
      trim.position.copy(s.p).y -= 0.1
      trim.rotation.y = Math.atan2(s.t.x, s.t.z)
      this.scene.add(trim)
      const board = new THREE.Mesh(this.own(new THREE.PlaneGeometry(13, 2.4)), boardMat)
      board.position.copy(s.p).add(new THREE.Vector3(0, H + 2.2, 0))
      board.rotation.y = Math.atan2(s.t.x, s.t.z) + Math.PI
      this.scene.add(board)
    }
  }

  private buildRoad(): void {
    const t = this.track
    const half = t.width / 2
    const edge = (i: number, off: number) => {
      const s = t.at(i)
      return { l: s.p.clone().addScaledVector(s.n, -off), r: s.p.clone().addScaledVector(s.n, off) }
    }
    const th = this.theme
    const asphalt = new THREE.Color(th.asphalt[0])
    const asphalt2 = new THREE.Color(th.asphalt[1])
    const road = ribbon(Array.from({ length: t.count }, (_, i) => edge(i, half)), (i) => (Math.floor(i / 3) % 2 ? asphalt : asphalt2), 0.02)
    // Only Arc City's asphalt is wet; Sài Gòn's is dry and warm-dark (its theme tint).
    const night = t.def.theme === 'neon'
    // Both night tracks: the road and its paint carry a faint emissive lift so
    // the surface and lane lines read at speed. Exposure stays put — the whole
    // scene must not wash out just to make the asphalt legible.
    const dark = isNight(t.def.theme)
    const maps = asphaltMaps(night, (x) => this.own(x), Math.min(8, this.renderer.capabilities.getMaxAnisotropy()))
    const roadMat = this.own(
        new THREE.MeshStandardMaterial({
          map: maps.map,
          normalMap: maps.normalMap,
          normalScale: new THREE.Vector2(night ? 0.35 : 0.7, night ? 0.35 : 0.7),
          roughnessMap: maps.roughnessMap,
          vertexColors: true,
          // Night asphalt is wet: the roughness map makes standing-water patches mirror the
          // neon env while the rest stays damp. Env intensity stays modest so the road never
          // washes white (the glare fix).
          roughness: 1,
          emissive: dark ? th.asphalt[0] : 0x000000,
          emissiveMap: dark ? maps.map : undefined,
          emissiveIntensity: dark ? 0.38 : 0,
          metalness: night ? 0.08 : 0,
          envMap: this.env ?? undefined,
          envMapIntensity: night ? 0.85 : 0.35,
          side: THREE.DoubleSide,
        })
      )
    this.applyWet(roadMat, 'road')
    const roadMesh = new THREE.Mesh(this.own(road), roadMat)
    roadMesh.receiveShadow = true
    this.scene.add(roadMesh)
    // Worn painted lines just inside the kerbs: real paint, scuffed through to the asphalt.
    const edgeTex = markingTexture(false, (x) => this.own(x))
    const lineMat = this.own(
      new THREE.MeshStandardMaterial({
        map: edgeTex,
        color: night ? 0xb9c4da : t.def.theme === 'saigon' ? 0xf5ead2 : 0xffffff,
        emissive: dark ? (night ? 0xb9c4da : 0xf5ead2) : 0x000000,
        emissiveMap: dark ? edgeTex : undefined,
        emissiveIntensity: dark ? 0.7 : 0,
        transparent: true,
        roughness: night ? 0.35 : 0.65,
        metalness: 0,
        envMap: this.env ?? undefined,
        envMapIntensity: night ? 0.7 : 0.3,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        side: THREE.DoubleSide,
      })
    )
    this.applyWet(lineMat, 'paint')
    for (const side of [-1, 1]) {
      const pts = Array.from({ length: t.count }, (_, i) => {
        const a = edge(i, half - 0.55)
        const b = edge(i, half - 0.2)
        return side < 0 ? { l: b.l, r: a.l } : { l: a.r, r: b.r }
      })
      const line = ribbon(pts, () => new THREE.Color(0xffffff), 0.055)
      const mesh = new THREE.Mesh(this.own(line), lineMat)
      mesh.receiveShadow = true
      this.scene.add(mesh)
    }
    // The dashed centre line, worn the same way.
    const centreTex = markingTexture(true, (x) => this.own(x))
    centreTex.repeat.set(1, 0.55)
    const centre = ribbon(Array.from({ length: t.count }, (_, i) => edge(i, 0.22)), () => new THREE.Color(0xffffff), 0.05)
    const centreMat = this.own(
        new THREE.MeshStandardMaterial({
          map: centreTex,
          color: th.centre,
          emissive: dark ? th.centre : 0x000000,
          emissiveMap: dark ? centreTex : undefined,
          emissiveIntensity: dark ? 0.75 : 0,
          transparent: true,
          roughness: night ? 0.35 : 0.65,
          envMap: this.env ?? undefined,
          envMapIntensity: night ? 0.7 : 0.3,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
          side: THREE.DoubleSide,
        })
      )
    this.applyWet(centreMat, 'paint')
    const centreMesh = new THREE.Mesh(this.own(centre), centreMat)
    centreMesh.receiveShadow = true
    this.scene.add(centreMesh)
    // Rubber laid down on the racing line through the corners: two dark bands that appear
    // where the road bends and fade where it straightens.
    {
      const pos: number[] = []
      const col: number[] = []
      const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, alpha: number) => {
        for (const v of [a, b, c, b, d, c]) {
          pos.push(v.x, v.y, v.z)
          col.push(0.02, 0.02, 0.03, alpha)
        }
      }
      for (const band of [-3.1, 3.1]) {
        for (let i = 0; i < t.count; i += 1) {
          const j = (i + 1) % t.count
          const strength = Math.min(1, Math.abs(t.at(i).curve) / 0.02)
          if (strength < 0.12) continue
          const inside = t.at(i).curve > 0 ? -1 : 1
          const off = band + inside * strength * 1.1
          const pt = (k: number, o: number) => {
            const sm = t.at(k)
            return sm.p.clone().addScaledVector(sm.n, o).setY(sm.p.y + 0.045)
          }
          quad(pt(i, off - 0.55), pt(i, off + 0.55), pt(j, off - 0.55), pt(j, off + 0.55), strength * (night ? 0.16 : 0.3))
        }
      }
      if (pos.length) {
        const geo = new THREE.BufferGeometry()
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
        geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4))
        geo.computeVertexNormals()
        const marks = new THREE.Mesh(
          this.own(geo),
          this.own(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }))
        )
        this.scene.add(marks)
      }
    }
    // Kerbs: raised, bevelled, red and white (teal and magenta at night), scuffed paint.
    const kerbTex = this.own(noiseTexture('#d8d8d8', ['#b9b9b9', '#efefef', '#9a9a9a'], 2600))
    const kerbMat = this.own(
      new THREE.MeshStandardMaterial({ map: kerbTex, vertexColors: true, roughness: night ? 0.4 : 0.75, envMap: this.env ?? undefined, envMapIntensity: night ? 0.6 : 0.25, side: THREE.DoubleSide })
    )
    this.applyWet(kerbMat, 'paint')
    for (const side of [-1, 1]) {
      const kerbColour = (i: number) => (Math.floor(i / 2) % 2 ? new THREE.Color(th.kerb[0]) : new THREE.Color(th.kerb[1]))
      // Slope up from the asphalt, flat top, then drop to the shoulder.
      const profile: [number, number][] = [[half, 0.03], [half + 0.45, 0.14], [half + 1.25, 0.14], [half + 1.6, 0.02]]
      for (let band = 0; band < profile.length - 1; band += 1) {
        const pts = Array.from({ length: t.count }, (_, i) => {
          const s = t.at(i)
          const inner = s.p.clone().addScaledVector(s.n, side * profile[band][0]).setY(s.p.y + profile[band][1])
          const outer = s.p.clone().addScaledVector(s.n, side * profile[band + 1][0]).setY(s.p.y + profile[band + 1][1])
          return side < 0 ? { l: outer, r: inner } : { l: inner, r: outer }
        })
        const kerb = new THREE.Mesh(this.own(ribbon(pts, kerbColour)), kerbMat)
        kerb.receiveShadow = true
        this.scene.add(kerb)
      }
      // The wall: a low band standing a little outside the kerb. Phố Cổ's
      // barrier is its brick planter line (buildOldQuarter), so no wall here.
      if (t.def.theme === 'phoco') continue
      const wallOff = half + 5
      const wallPts = Array.from({ length: t.count }, (_, i) => {
        const s = t.at(i)
        const base = s.p.clone().addScaledVector(s.n, side * wallOff)
        // On the bridge the railing does this job; the plain wall would double it.
        if (t.onBridge(i)) base.y -= 3
        return { l: base, r: base.clone().add(new THREE.Vector3(0, 1.3, 0)) }
      })
      const wall = ribbon(wallPts, (i) => (Math.floor(i / 8) % 2 ? new THREE.Color(th.wall[0]) : new THREE.Color(th.wall[1])), 0)
      const wallMat = this.own(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8 }))
      this.applyWet(wallMat, 'surface')
      const wallMesh = new THREE.Mesh(this.own(wall), wallMat)
      wallMesh.name = 'wall'
      this.scene.add(wallMesh)
    }
    // The ground: a big plane well below the road's own height — grass at Sakura, dark
    // city earth in the two night tracks (warm in Sài Gòn, violet in Arc City).
    const grassTex =
      t.def.theme === 'phoco'
        ? this.own(noiseTexture('#a3947e', ['#97876e', '#b3a48c', '#8a7a62', '#c0b096'], 7000))
        : t.def.theme === 'sakura' || t.def.theme === 'heritage'
        ? this.own(noiseTexture('#79bd5e', ['#68ab4f', '#8ccc6e', '#5c9c46', '#a5d98a'], 7000))
        : t.def.theme === 'desert'
          ? this.own(noiseTexture('#d9a86a', ['#cfa05e', '#e4b878', '#c2924e', '#eac088'], 7000))
          : t.def.theme === 'snow'
            ? this.own(noiseTexture('#e4ecf4', ['#d8e4f0', '#f0f4fa', '#ccdcee'], 7000))
            : t.def.theme === 'saigon'
              ? this.own(noiseTexture('#2a2019', ['#33261c', '#211812', '#3d2c20'], 7000))
              : this.own(noiseTexture('#16122f', ['#1d1840', '#120e28'], 7000))
    grassTex.repeat.set(90, 90)
    const groundMat = this.own(new THREE.MeshStandardMaterial({ map: grassTex, roughness: 1 }))
    this.applyWet(groundMat, 'surface')
    const ground = new THREE.Mesh(this.own(new THREE.PlaneGeometry(2400, 2400)), groundMat)
    ground.receiveShadow = true
    ground.rotation.x = -Math.PI / 2
    ground.position.y = -0.4
    this.scene.add(ground)
    if (!isNight(t.def.theme) && t.def.theme !== 'phoco') {
      this.buildTerrain()
      if (t.def.theme === 'sakura') {
        this.buildBridge()
        this.buildTunnel()
      }
    } else if (t.def.theme === 'saigon') {
      this.buildSaigonRoadside()
    } else if (t.def.theme === 'phoco') {
      // Pavements and the planter barrier are built with the street itself.
    } else {
      // City pavements either side of the kerbs, with a thin neon strip along their edge.
      const paveTex = this.own(noiseTexture('#262040', ['#1d1836', '#2f2850', '#191430'], 3600))
      paveTex.repeat.set(2, 60)
      const paveMat = this.own(new THREE.MeshStandardMaterial({ map: paveTex, roughness: 0.55, metalness: 0.1 }))
      this.applyWet(paveMat, 'surface')
      for (const side of [-1, 1]) {
        const pts = Array.from({ length: t.count }, (_, i) => {
          const a = edge(i, half + 1.6)
          const b = edge(i, half + 7.2)
          return side < 0 ? { l: b.l, r: a.l } : { l: a.r, r: b.r }
        })
        const pave = new THREE.Mesh(this.own(ribbon(pts, () => new THREE.Color(0xffffff), 0.03)), paveMat)
        pave.receiveShadow = true
        this.scene.add(pave)
        const stripPts = Array.from({ length: t.count }, (_, i) => {
          const a = edge(i, half + 1.75)
          const b = edge(i, half + 2.05)
          return side < 0 ? { l: b.l, r: a.l } : { l: a.r, r: b.r }
        })
        const strip = ribbon(stripPts, (i) => new THREE.Color(Math.floor(i / 6) % 2 ? 0xa83272 : 0x0f7f9c), 0.07)
        this.scene.add(new THREE.Mesh(this.own(strip), this.own(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }))))
        // The strip smeared in the wet asphalt just inside the kerb: a faint additive ribbon.
        const reflPts = Array.from({ length: t.count }, (_, i) => {
          const a = edge(i, half - 1.7)
          const b = edge(i, half - 0.65)
          return side < 0 ? { l: b.l, r: a.l } : { l: a.r, r: b.r }
        })
        const refl = ribbon(reflPts, (i) => new THREE.Color(Math.floor(i / 6) % 2 ? 0xa83272 : 0x0f7f9c), 0.065)
        const reflMat = this.own(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }))
        this.wetFades.push({ mat: reflMat, base: 0.07 })
        this.scene.add(new THREE.Mesh(this.own(refl), reflMat))
      }
      // Puddles: irregular dark wet patches with a soft, feathered edge and a faint neon
      // smear inside — painted into one texture, never a hard-edged grey ellipse.
      const puddleCanvas = document.createElement('canvas')
      puddleCanvas.width = puddleCanvas.height = 256
      const pctx = puddleCanvas.getContext('2d')
      if (pctx) {
        const prngTex = makeRng(9182)
        // Overlapping soft blobs make one lopsided pool instead of a perfect ellipse.
        for (let b = 0; b < 9; b += 1) {
          const bx = 128 + (prngTex() - 0.5) * 110
          const by = 128 + (prngTex() - 0.5) * 70
          const br = 34 + prngTex() * 58
          const g = pctx.createRadialGradient(bx, by, 2, bx, by, br)
          g.addColorStop(0, 'rgba(10,16,34,0.52)')
          g.addColorStop(0.7, 'rgba(12,20,42,0.34)')
          g.addColorStop(1, 'rgba(12,20,42,0)')
          pctx.fillStyle = g
          pctx.beginPath()
          pctx.ellipse(bx, by, br, br * 0.62, prngTex() * 0.8 - 0.4, 0, Math.PI * 2)
          pctx.fill()
        }
        // A whisper of reflected neon inside the water.
        for (const [sx, colour] of [[96, 'rgba(255,77,150,0.16)'], [150, 'rgba(64,200,255,0.14)']] as const) {
          const g = pctx.createLinearGradient(sx, 70, sx + 14, 190)
          g.addColorStop(0, 'rgba(0,0,0,0)')
          g.addColorStop(0.5, colour)
          g.addColorStop(1, 'rgba(0,0,0,0)')
          pctx.fillStyle = g
          pctx.fillRect(sx - 7, 70, 14, 120)
        }
      }
      const puddleCount = this.quality === 'low' ? 18 : this.quality === 'medium' ? 32 : 48
      const puddleGeo = this.own(new THREE.PlaneGeometry(1, 1))
      puddleGeo.rotateX(-Math.PI / 2)
      const puddleMat = this.own(
        new THREE.MeshBasicMaterial({
          map: this.own(new THREE.CanvasTexture(puddleCanvas)),
          transparent: true,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        })
      )
      this.wetFades.push({ mat: puddleMat, base: 1 })
      const puddles = new THREE.InstancedMesh(puddleGeo, puddleMat, puddleCount)
      const prng = makeRng(2718)
      const pm = new THREE.Matrix4()
      const pq = new THREE.Quaternion()
      const pe = new THREE.Euler()
      for (let k = 0; k < puddleCount; k += 1) {
        const s = t.at(Math.floor(prng() * t.count))
        const off = (prng() - 0.5) * (t.width - 5)
        pe.set(0, Math.atan2(s.t.x, s.t.z) + (prng() - 0.5) * 1.2, 0)
        pq.setFromEuler(pe)
        pm.compose(
          new THREE.Vector3(s.p.x + s.n.x * off, s.p.y + 0.055, s.p.z + s.n.z * off),
          pq,
          new THREE.Vector3(3.2 + prng() * 4.2, 1, 5 + prng() * 6.5)
        )
        puddles.setMatrixAt(k, pm)
      }
      this.scene.add(puddles)
    }
    // The start gantry: a procedural steel truss with a painted banner, standing over the line.
    // (The kit's overheadLights, scaled non-uniformly to span the road, read as a plain grey slab.)
    const s0 = t.at(0)
    const arch = new THREE.Group()
    const steel = this.own(new THREE.MeshStandardMaterial({ color: 0x3d4a63, roughness: 0.35, metalness: 0.75 }))
    const accent = this.own(new THREE.MeshStandardMaterial({ color: 0xff4d7e, roughness: 0.45, metalness: 0.25 }))
    const beam = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, rz = 0) => {
      const mesh = new THREE.Mesh(this.own(new THREE.BoxGeometry(w, h, d)), mat)
      mesh.position.set(x, y, z)
      mesh.rotation.z = rz
      mesh.castShadow = true
      arch.add(mesh)
      return mesh
    }
    for (const side of [-1, 1]) {
      const x = side * (half + 2.4)
      // Twin legs with cross braces and a coloured foot.
      beam(0.55, 9.6, 0.55, x, 4.8, -0.85, steel)
      beam(0.55, 9.6, 0.55, x, 4.8, 0.85, steel)
      for (let i = 0; i < 4; i += 1) beam(0.28, 2.5, 0.28, x, 1.6 + i * 2.3, 0, steel, 0)
      for (const y of [2.6, 5.2, 7.8]) beam(0.3, 0.3, 2.2, x, y, 0, accent)
      beam(1.7, 0.7, 2.6, x, 0.35, 0, accent)
    }
    // Top truss: two chords and diagonals between them.
    beam(t.width + 5.6, 0.5, 0.5, 0, 9.55, -0.85, steel)
    beam(t.width + 5.6, 0.5, 0.5, 0, 9.55, 0.85, steel)
    beam(t.width + 5.6, 0.42, 0.42, 0, 7.35, -0.85, steel)
    beam(t.width + 5.6, 0.42, 0.42, 0, 7.35, 0.85, steel)
    const bays = 10
    for (let i = 0; i < bays; i += 1) {
      const x = -((t.width + 4.8) / 2) + ((i + 0.5) / bays) * (t.width + 4.8)
      for (const z of [-0.85, 0.85]) beam(0.24, 2.7, 0.24, x, 8.45, z, steel, i % 2 ? 0.72 : -0.72)
    }
    // The banner: navy board, chequered strips, the game's name. Drawn in code, readable both ways.
    const bannerCanvas = document.createElement('canvas')
    bannerCanvas.width = 1024
    bannerCanvas.height = 160
    const bctx = bannerCanvas.getContext('2d')
    if (bctx) {
      bctx.fillStyle = '#17233f'
      bctx.fillRect(0, 0, 1024, 160)
      for (const y0 of [0, 128]) {
        for (let x = 0; x < 32; x += 1) for (let y = 0; y < 2; y += 1) {
          bctx.fillStyle = (x + y) % 2 ? '#101318' : '#ffffff'
          bctx.fillRect(x * 32, y0 + y * 16, 32, 16)
        }
      }
      bctx.textAlign = 'center'
      bctx.textBaseline = 'middle'
      bctx.font = '900 74px system-ui, sans-serif'
      bctx.fillStyle = '#ffffff'
      bctx.fillText('MOCHI SPEED', 512, 72)
      bctx.font = '700 30px system-ui, sans-serif'
      bctx.fillStyle = '#ffb6d5'
      bctx.fillText('★ START · FINISH ★', 512, 122)
    }
    const bannerTex = this.own(new THREE.CanvasTexture(bannerCanvas))
    bannerTex.colorSpace = THREE.SRGBColorSpace
    bannerTex.anisotropy = 8
    const bannerMat = this.own(new THREE.MeshStandardMaterial({ map: bannerTex, roughness: 0.55, emissive: 0xffffff, emissiveMap: bannerTex, emissiveIntensity: 0.62 }))
    for (const flip of [0, Math.PI]) {
      const banner = new THREE.Mesh(this.own(new THREE.PlaneGeometry(t.width + 3.6, 2.5)), bannerMat)
      banner.position.set(0, 8.45, flip ? -1.02 : 1.02)
      banner.receiveShadow = false
      banner.rotation.y = flip
      arch.add(banner)
    }
    // Start lights under the banner.
    for (let i = 0; i < 5; i += 1) {
      const lamp = new THREE.Mesh(
        this.own(new THREE.SphereGeometry(0.3, 12, 10)),
        this.own(new THREE.MeshStandardMaterial({ color: 0x2a0d12, emissive: i < 2 ? 0xff2a3c : 0x1d5c34, emissiveIntensity: 1.6 }))
      )
      lamp.position.set((i - 2) * 1.5, 6.85, 0)
      arch.add(lamp)
    }
    arch.position.copy(s0.p)
    arch.rotation.y = Math.atan2(s0.t.x, s0.t.z)
    arch.name = 'arch'
    this.scene.add(arch)
    // The start line itself: a chequered band across the whole road, square to the direction of
    // travel and centred under the gantry. Built from the sample's own axes — a rotated plane
    // ended up as a narrow strip running along the road instead of across it.
    const checkCanvas = document.createElement('canvas')
    checkCanvas.width = 512
    checkCanvas.height = 128
    const cctx = checkCanvas.getContext('2d')
    if (cctx) {
      for (let x = 0; x < 16; x += 1) for (let y = 0; y < 4; y += 1) {
        cctx.fillStyle = (x + y) % 2 ? '#14161c' : '#ffffff'
        cctx.fillRect(x * 32, y * 32, 32, 32)
      }
    }
    const checkTex = this.own(new THREE.CanvasTexture(checkCanvas))
    checkTex.colorSpace = THREE.SRGBColorSpace
    checkTex.anisotropy = 8
    const lineHalf = half - 0.18
    const lineDepth = 1.7
    const corner = (side: number, along: number) =>
      s0.p.clone().addScaledVector(s0.n, side * lineHalf).addScaledVector(s0.t, along * lineDepth).setY(s0.p.y + 0.09)
    const lineGeo = new THREE.BufferGeometry()
    const lc = [corner(-1, -1), corner(1, -1), corner(-1, 1), corner(1, 1)]
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(lc.flatMap((v) => [v.x, v.y, v.z]), 3))
    lineGeo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2))
    lineGeo.setIndex([0, 1, 2, 1, 3, 2])
    lineGeo.computeVertexNormals()
    const startLine = new THREE.Mesh(
      this.own(lineGeo),
      this.own(new THREE.MeshStandardMaterial({ map: checkTex, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }))
    )
    startLine.receiveShadow = true
    this.scene.add(startLine)
    this.buildSigns()
  }

  /** Trackside boards with something on them: chevrons, the game's name, a sakura roundel. */
  private buildSigns(): void {
    // The night tracks have their own signs; these boards belong to the
    // daylight tracks (chevrons matter most on the snow hairpins).
    if (isNight(this.track.def.theme) || this.track.def.theme === 'phoco') return
    const theme = this.track.def.theme
    const t = this.track
    const half = t.width / 2
    const designs: ((ctx: CanvasRenderingContext2D) => void)[] = [
      (ctx) => {
        ctx.fillStyle = '#17233f'
        ctx.fillRect(0, 0, 256, 128)
        ctx.fillStyle = '#ffd23a'
        for (let i = 0; i < 3; i += 1) {
          ctx.beginPath()
          ctx.moveTo(48 + i * 64, 24)
          ctx.lineTo(96 + i * 64, 64)
          ctx.lineTo(48 + i * 64, 104)
          ctx.lineTo(48 + i * 64, 78)
          ctx.lineTo(70 + i * 64, 64)
          ctx.lineTo(48 + i * 64, 50)
          ctx.closePath()
          ctx.fill()
        }
      },
      (ctx) => {
        ctx.fillStyle = '#ff4d7e'
        ctx.fillRect(0, 0, 256, 128)
        ctx.fillStyle = '#ffffff'
        ctx.textAlign = 'center'
        ctx.font = '900 52px system-ui, sans-serif'
        ctx.fillText('MOCHI', 128, 58)
        ctx.font = '800 34px system-ui, sans-serif'
        ctx.fillText('SPEED', 128, 100)
      },
      (ctx) => {
        // The roundel: sakura blossom, desert sun over dunes, snowflake.
        if (theme === 'desert') {
          ctx.fillStyle = '#7a3a5c'
          ctx.fillRect(0, 0, 256, 128)
          ctx.fillStyle = '#ffb070'
          ctx.beginPath()
          ctx.arc(128, 72, 30, Math.PI, 0)
          ctx.fill()
          ctx.fillStyle = '#d9a86a'
          ctx.beginPath()
          ctx.moveTo(0, 128)
          ctx.quadraticCurveTo(80, 78, 150, 104)
          ctx.quadraticCurveTo(210, 122, 256, 96)
          ctx.lineTo(256, 128)
          ctx.closePath()
          ctx.fill()
          return
        }
        if (theme === 'snow') {
          ctx.fillStyle = '#2e5a8a'
          ctx.fillRect(0, 0, 256, 128)
          ctx.strokeStyle = '#ffffff'
          ctx.lineWidth = 9
          ctx.lineCap = 'round'
          for (let i = 0; i < 6; i += 1) {
            const a = (i / 6) * Math.PI * 2
            ctx.beginPath()
            ctx.moveTo(128, 64)
            ctx.lineTo(128 + Math.cos(a) * 40, 64 + Math.sin(a) * 40)
            ctx.stroke()
            const bx = 128 + Math.cos(a) * 26
            const by = 64 + Math.sin(a) * 26
            for (const da of [-0.7, 0.7]) {
              ctx.beginPath()
              ctx.moveTo(bx, by)
              ctx.lineTo(bx + Math.cos(a + da) * 15, by + Math.sin(a + da) * 15)
              ctx.stroke()
            }
          }
          return
        }
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, 256, 128)
        ctx.fillStyle = '#ffb6d5'
        for (let i = 0; i < 5; i += 1) {
          const a = (i / 5) * Math.PI * 2 - Math.PI / 2
          ctx.beginPath()
          ctx.ellipse(128 + Math.cos(a) * 26, 64 + Math.sin(a) * 26, 20, 13, a, 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.fillStyle = '#ff4d7e'
        ctx.beginPath()
        ctx.arc(128, 64, 11, 0, Math.PI * 2)
        ctx.fill()
      },
      (ctx) => {
        ctx.fillStyle = '#0f7a5c'
        ctx.fillRect(0, 0, 256, 128)
        ctx.fillStyle = '#ffffff'
        ctx.textAlign = 'center'
        ctx.font = '900 64px system-ui, sans-serif'
        ctx.fillText('100', 128, 82)
      },
    ]
    const mats = designs.map((draw) => {
      const canvas = document.createElement('canvas')
      canvas.width = 256
      canvas.height = 128
      const ctx = canvas.getContext('2d')
      if (ctx) {
        draw(ctx)
        // A pale frame, so a board reads as a sign at distance instead of a blank slab.
        ctx.strokeStyle = 'rgba(255,255,255,0.85)'
        ctx.lineWidth = 10
        ctx.strokeRect(5, 5, 246, 118)
      }
      const tex = this.own(new THREE.CanvasTexture(canvas))
      tex.colorSpace = THREE.SRGBColorSpace
      tex.anisotropy = 4
      return this.own(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.38 }))
    })
    const postMat = this.own(new THREE.MeshStandardMaterial({ color: 0x3d4a63, roughness: 0.4, metalness: 0.7 }))
    const panelGeo = this.own(new THREE.BoxGeometry(5.6, 2.8, 0.18))
    const postGeo = this.own(new THREE.CylinderGeometry(0.14, 0.14, 3.4, 8))
    let n = 0
    for (let i = 14; i < t.count; i += 16) {
      if (t.onBridge(i) || t.inTunnel(i)) continue
      const s = t.at(i)
      const side = n % 2 ? -1 : 1
      const off = half + 8.6
      const x = s.p.x + s.n.x * side * off
      const z = s.p.z + s.n.z * side * off
      const board = new THREE.Group()
      const panel = new THREE.Mesh(panelGeo, mats[n % mats.length])
      panel.position.y = 4.1
      panel.castShadow = true
      board.add(panel)
      for (const px of [-2.2, 2.2]) {
        const post = new THREE.Mesh(postGeo, postMat)
        post.position.set(px, 1.7, 0)
        board.add(post)
      }
      board.position.set(x, this.groundYAt(i, off), z)
      // Face the cars coming up the road (mostly up-track, tilted a little toward the road),
      // so the board reads on approach instead of showing a blank edge or back.
      board.rotation.y = Math.atan2(-s.t.x - s.n.x * side * 0.4, -s.t.z - s.n.z * side * 0.4)
      this.scene.add(board)
      n += 1
    }
  }

  /** A building front at night: dark facade, lit windows in warm/white/cyan, drawn in code. */
  private facadeTexture(rows: number, base: string, rng: () => number): THREE.CanvasTexture {
    const canvas = document.createElement('canvas')
    canvas.width = 128
    canvas.height = 256
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = base
    ctx.fillRect(0, 0, 128, 256)
    const cols = 8
    const lit = ['#c9a86a', '#d8c9a3', '#cbb98a', '#8fb4c9', '#c49ab4', '#d6cdb4']
    // Pilasters between window bays and a floor slab line per storey, so the front has relief.
    ctx.fillStyle = 'rgba(255,255,255,0.07)'
    for (let x = 0; x <= cols; x += 1) ctx.fillRect(1 + x * 15.5, 0, 2.5, 256)
    ctx.fillStyle = 'rgba(0,0,0,0.28)'
    for (let y = 0; y <= rows; y += 1) ctx.fillRect(0, 3 + y * (244 / rows), 128, 2)
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        const r = rng()
        const wx = 5 + x * 15.5
        const wy = 6 + y * (244 / rows)
        const wh = Math.max(3, 244 / rows - 5)
        ctx.fillStyle = '#0d0a26'
        ctx.fillRect(wx - 1.2, wy - 1.2, 11.4, wh + 2.4)
        ctx.fillStyle = r < 0.3 ? lit[Math.floor(rng() * lit.length)] : r < 0.46 ? '#332f5c' : '#1e1a42'
        ctx.globalAlpha = r < 0.3 ? 0.5 + rng() * 0.3 : 1
        ctx.fillRect(wx, wy, 9, wh)
        if (r < 0.3) {
          // A mullion cross and a brighter top pane: lit rooms, not flat stickers.
          ctx.globalAlpha = 0.35
          ctx.fillStyle = '#ffffff'
          ctx.fillRect(wx, wy, 9, wh * 0.32)
          ctx.globalAlpha = 0.5
          ctx.fillStyle = '#14102e'
          ctx.fillRect(wx + 4, wy, 1.2, wh)
        }
        ctx.globalAlpha = 1
      }
    }
    // Ground floor: a warm shopfront band with awnings, brighter than the rooms above.
    const shopY = 256 - 244 / rows - 4
    ctx.fillStyle = '#241a3e'
    ctx.fillRect(0, shopY - 5, 128, 5)
    for (let x = 0; x < 4; x += 1) {
      const warm = rng() < 0.75
      ctx.fillStyle = warm ? '#e8c88f' : '#2c2850'
      ctx.globalAlpha = warm ? 0.75 + rng() * 0.25 : 1
      ctx.fillRect(4 + x * 31, shopY, 26, 256 - shopY - 2)
      ctx.globalAlpha = 0.4
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(4 + x * 31, shopY, 26, 3)
      ctx.globalAlpha = 1
      ctx.fillStyle = 'rgba(20,14,44,0.85)'
      for (let mull = 1; mull < 3; mull += 1) ctx.fillRect(4 + x * 31 + mull * 8.6, shopY, 1.6, 256 - shopY - 2)
    }
    ctx.globalAlpha = 1
    const tex = this.own(new THREE.CanvasTexture(canvas))
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 4
    return tex
  }

  /** A neon sign face: dark panel, glowing border and letters. All words invented for the city. */
  private neonSignTexture(text: string, colour: string, vertical = false): THREE.CanvasTexture {
    const canvas = document.createElement('canvas')
    canvas.width = vertical ? 128 : 512
    canvas.height = vertical ? 512 : 128
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = 'rgba(12,9,34,0.92)'
    ctx.beginPath()
    ctx.roundRect(4, 4, canvas.width - 8, canvas.height - 8, 18)
    ctx.fill()
    ctx.strokeStyle = colour
    ctx.lineWidth = 5
    ctx.shadowColor = colour
    ctx.shadowBlur = 16
    ctx.beginPath()
    ctx.roundRect(10, 10, canvas.width - 20, canvas.height - 20, 14)
    ctx.stroke()
    ctx.stroke()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.shadowBlur = 22
    if (vertical) {
      ctx.save()
      ctx.translate(64, 256)
      ctx.rotate(-Math.PI / 2)
      ctx.font = '900 64px system-ui, sans-serif'
      ctx.fillStyle = colour
      ctx.fillText(text, 0, 0)
      ctx.fillStyle = '#ffffff'
      ctx.shadowBlur = 8
      ctx.fillText(text, 0, 0)
      ctx.restore()
    } else {
      const size = text.length > 7 ? 58 : 76
      ctx.font = `900 ${size}px system-ui, sans-serif`
      ctx.fillStyle = colour
      ctx.fillText(text, 256, 68)
      ctx.fillStyle = '#ffffff'
      ctx.shadowBlur = 9
      ctx.fillText(text, 256, 68)
    }
    const tex = this.own(new THREE.CanvasTexture(canvas))
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 8
    return tex
  }

  /** Distance from a point to the nearest part of the centre line, every bend included. */
  private trackDistance(x: number, z: number): number {
    const t = this.track
    let best = Infinity
    for (let i = 0; i < t.count; i += 1) {
      const p = t.at(i).p
      const dx = p.x - x
      const dz = p.z - z
      const d = dx * dx + dz * dz
      if (d < best) best = d
    }
    return Math.sqrt(best)
  }

  /**
   * The largest footprint radius scenery at (x, z) may have without reaching
   * anywhere a car can be: the barrier face stands 4.94 m past the road edge
   * (race.ts BARRIER_FACE), and decor keeps 1.6 m beyond that. Dunes and snow
   * banks were placed by centre distance alone, so a wide dune's flank crossed
   * the barrier and buried the road — cars drove through sand with no
   * collision because the mesh, not the barrier, was in the wrong place.
   * Returns <= 0 when the spot itself is inside the drivable band.
   */
  private decorRadius(x: number, z: number, want: number): number {
    const limit = this.trackDistance(x, z) - (this.track.width / 2 + 4.94 + 1.6)
    return Math.min(want, limit)
  }

  /** Is a point clear of every part of the road (buildings must not crowd another corner)? */
  private clearOfTrack(x: number, z: number, minDist: number): boolean {
    const t = this.track
    for (let i = 0; i < t.count; i += 3) {
      const p = t.at(i).p
      const dx = p.x - x
      const dz = p.z - z
      if (dx * dx + dz * dz < minDist * minDist) return false
    }
    return true
  }

  /**
   * Arc City at night, Las Vegas style: two rows of lit towers either side of the road, neon
   * signs on their faces and on pylons, street lights pooling on the asphalt, rooftop beacons
   * and a far skyline. Everything is instanced or shared-texture; nothing is downloaded.
   */
  private buildCity(quality: Quality): void {
    const t = this.track
    const half = t.width / 2
    const rng = makeRng(777)
    interface Tower { x: number; z: number; rot: number; w: number; h: number; d: number; side: number; nx: number; nz: number; cx: number; cz: number; tx: number; tz: number }
    const towers: Tower[] = []
    const rows: { step: number; off: [number, number]; h: [number, number]; w: [number, number] }[] =
      quality === 'low'
        ? [
            { step: 9, off: [half + 21, half + 28], h: [15, 40], w: [13, 17] },
            { step: 14, off: [half + 42, half + 66], h: [30, 70], w: [16, 24] },
          ]
        : quality === 'medium'
          ? [
              { step: 7, off: [half + 21, half + 28], h: [15, 44], w: [13, 17] },
              { step: 11, off: [half + 42, half + 72], h: [32, 78], w: [16, 25] },
            ]
          : [
              { step: 6, off: [half + 21, half + 28], h: [15, 46], w: [13, 17] },
              { step: 9, off: [half + 42, half + 72], h: [32, 84], w: [16, 25] },
            ]
    for (const row of rows) {
      for (let i = 0; i < t.count; i += row.step) {
        for (const side of [-1, 1]) {
          if (rng() < 0.12) continue // a gap now and then: a side street, a car park
          const s = t.at(i + Math.floor(rng() * 3))
          const off = row.off[0] + rng() * (row.off[1] - row.off[0])
          const w = row.w[0] + rng() * (row.w[1] - row.w[0])
          const d = 12 + rng() * 6
          const h = row.h[0] + rng() * (row.h[1] - row.h[0])
          const x = s.p.x + s.n.x * side * off
          const z = s.p.z + s.n.z * side * off
          if (!this.clearOfTrack(x, z, half + d / 2 + 9)) continue
          towers.push({ x, z, rot: Math.atan2(-s.t.z, s.t.x), w, h, d, side, nx: s.n.x, nz: s.n.z, cx: s.p.x, cz: s.p.z, tx: s.t.x, tz: s.t.z })
        }
      }
    }
    // Three facade heights so windows stay window-sized on short and tall towers alike.
    const facades = [
      { max: 26, tex: this.facadeTexture(9, '#1b1740', rng) },
      { max: 52, tex: this.facadeTexture(17, '#171233', rng) },
      { max: Infinity, tex: this.facadeTexture(27, '#121a38', rng) },
    ]
    const box = this.own(new THREE.BoxGeometry(1, 1, 1))
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const e = new THREE.Euler()
    for (const facade of facades) {
      const group = towers.filter((tw) => tw.h <= facade.max && (facade.max === 26 || tw.h > (facade.max === 52 ? 26 : 52)))
      if (!group.length) continue
      const facadeMat = this.own(new THREE.MeshBasicMaterial({ map: facade.tex, color: 0xbdb6d4 }))
      this.applyWet(facadeMat, 'surface')
      const mesh = new THREE.InstancedMesh(box, facadeMat, group.length)
      group.forEach((tw, k) => {
        e.set(0, tw.rot, 0)
        q.setFromEuler(e)
        m.compose(new THREE.Vector3(tw.x, tw.h / 2 - 0.4, tw.z), q, new THREE.Vector3(tw.w, tw.h, tw.d))
        mesh.setMatrixAt(k, m)
      })
      this.scene.add(mesh)
    }
    // Roof slabs (so no windows on the roof), air-con boxes, antennas with red beacons,
    // and a neon strip along the top front edge of every tower.
    const roofMat = this.own(new THREE.MeshStandardMaterial({ color: 0x1a1633, roughness: 0.95 }))
    this.applyWet(roofMat, 'surface')
    const roof = new THREE.InstancedMesh(box, roofMat, towers.length)
    const ac = new THREE.InstancedMesh(box, this.own(new THREE.MeshStandardMaterial({ color: 0x2c2850, roughness: 0.9 })), towers.length)
    const stripMat = this.own(new THREE.MeshBasicMaterial({ color: 0xffffff }))
    stripMat.color.setRGB(1.45, 1.45, 1.45) // over 1 so the bloom pass catches it
    const strips = new THREE.InstancedMesh(box, stripMat, towers.length)
    const neonColours = [0xff4fa5, 0x19e3ff, 0xb78bff, 0xffb23a, 0x7dff8a, 0xff5a5a]
    const col = new THREE.Color()
    const antennas: Tower[] = []
    towers.forEach((tw, k) => {
      e.set(0, tw.rot, 0)
      q.setFromEuler(e)
      m.compose(new THREE.Vector3(tw.x, tw.h - 0.15, tw.z), q, new THREE.Vector3(tw.w + 0.5, 0.55, tw.d + 0.5))
      roof.setMatrixAt(k, m)
      const acScale = rng() < 0.65 ? 1 : 0.0001
      m.compose(
        new THREE.Vector3(tw.x + (rng() - 0.5) * tw.w * 0.4, tw.h + 0.7, tw.z + (rng() - 0.5) * tw.d * 0.4),
        q,
        new THREE.Vector3((2 + rng() * 2.4) * acScale, 1.3 * acScale, (2 + rng() * 2) * acScale)
      )
      ac.setMatrixAt(k, m)
      const fx = tw.x - tw.nx * tw.side * (tw.d / 2 + 0.12)
      const fz = tw.z - tw.nz * tw.side * (tw.d / 2 + 0.12)
      m.compose(new THREE.Vector3(fx, tw.h - 0.75, fz), q, new THREE.Vector3(tw.w, 0.3, 0.3))
      strips.setMatrixAt(k, m)
      strips.setColorAt(k, col.setHex(neonColours[Math.floor(rng() * neonColours.length)]))
      if (tw.h > 36 && rng() < 0.55) antennas.push(tw)
    })
    this.scene.add(roof, ac, strips)
    if (antennas.length) {
      const mast = new THREE.InstancedMesh(
        this.own(new THREE.CylinderGeometry(0.09, 0.16, 1, 5)),
        this.own(new THREE.MeshStandardMaterial({ color: 0x3a3660, roughness: 0.7 })),
        antennas.length
      )
      this.beaconMat = this.own(new THREE.MeshBasicMaterial({ color: 0xff2a3c, transparent: true, opacity: 0.9 }))
      this.beaconMat.color.setRGB(1.8, 0.3, 0.38)
      const beacons = new THREE.InstancedMesh(this.own(new THREE.SphereGeometry(0.42, 8, 6)), this.beaconMat, antennas.length)
      antennas.forEach((tw, k) => {
        const mastH = 6 + rng() * 9
        m.compose(new THREE.Vector3(tw.x, tw.h + mastH / 2, tw.z), new THREE.Quaternion(), new THREE.Vector3(1, mastH, 1))
        mast.setMatrixAt(k, m)
        m.compose(new THREE.Vector3(tw.x, tw.h + mastH + 0.4, tw.z), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1))
        beacons.setMatrixAt(k, m)
      })
      this.scene.add(mast, beacons)
    }
    // Neon signs: on tower faces and on pylons by the road. Instanced per design, with a
    // handful of individual flickering ones.
    const designs: [string, string][] = [
      ['MOCHI', '#ff4fa5'],
      ['SPEED', '#19e3ff'],
      ['ARC CITY', '#b78bff'],
      ['RAMEN', '#ffb23a'],
      ['HOTEL', '#ff5a5a'],
      ['24H', '#7dff8a'],
      ['KARAOKE', '#ff7ad0'],
      ['SUSHI', '#6ff3ff'],
      ['NOODLE', '#ffd23a'],
      ['CLUB MOCHI', '#c76bff'],
      ['BAR', '#ff9a3a'],
      ['ARCADE', '#58b8ff'],
    ]
    const signMats = designs.map(([text, colour]) => {
      const mat = this.own(new THREE.MeshBasicMaterial({ map: this.neonSignTexture(text, colour), transparent: true, depthWrite: false }))
      mat.color.setRGB(1.35, 1.35, 1.35)
      return mat
    })
    const verticalMats = designs.slice(0, 6).map(([text, colour]) => {
      const mat = this.own(new THREE.MeshBasicMaterial({ map: this.neonSignTexture(text, colour, true), transparent: true, depthWrite: false }))
      mat.color.setRGB(1.35, 1.35, 1.35)
      return mat
    })
    interface Sign { x: number; y: number; z: number; rot: number; w: number; h: number; design: number; vertical: boolean }
    const signs: Sign[] = []
    // Wet-road reflections: each sign and lamp smears a dim coloured streak along the asphalt.
    // Additive but faint (opacity ~0.09) so the road stays dark, never washed white.
    interface Streak { x: number; z: number; rot: number; w: number; l: number; colour: string; strength: number }
    const streaks: Streak[] = []
    let signCount = 0
    const addSign = (sign: Sign, streak?: Streak): void => {
      if (streak) streaks.push(streak)
      signCount += 1
      // Every ninth sign is its own mesh so it can flicker; the rest are instanced.
      if (signCount % 9 === 4 && quality !== 'low') {
        const base = sign.vertical ? verticalMats[sign.design % verticalMats.length] : signMats[sign.design]
        const mat = base.clone()
        mat.transparent = true
        this.own(mat)
        const mesh = new THREE.Mesh(this.own(new THREE.PlaneGeometry(sign.w, sign.h)), mat)
        mesh.position.set(sign.x, sign.y, sign.z)
        mesh.rotation.y = sign.rot
        this.scene.add(mesh)
        this.flicker.push({ mat, base: 1, phase: rng() * 20, rate: 9 + rng() * 14 })
      } else {
        signs.push(sign)
      }
    }
    towers.forEach((tw, k) => {
      if (tw.h < 17 || rng() < 0.42) return
      const vertical = rng() < 0.24
      const fx = tw.x - tw.nx * tw.side * (tw.d / 2 + 0.25)
      const fz = tw.z - tw.nz * tw.side * (tw.d / 2 + 0.25)
      addSign(
        {
          x: fx,
          y: vertical ? Math.min(tw.h - 5, 11) : 7 + rng() * Math.max(2, tw.h - 13),
          z: fz,
          rot: Math.atan2(-tw.nx * tw.side, -tw.nz * tw.side),
          w: vertical ? 2.1 : Math.min(tw.w * 0.88, 13.5),
          h: vertical ? 8.4 : 2.9,
          design: k % designs.length,
          vertical,
        },
        {
          x: tw.cx + tw.nx * tw.side * (half - 2.6),
          z: tw.cz + tw.nz * tw.side * (half - 2.6),
          rot: Math.atan2(tw.tx, tw.tz),
          w: 2.6,
          l: 15,
          colour: designs[k % designs.length][1],
          strength: 0.5,
        }
      )
    })
    // Pylon signs by the pavement, readable both ways.
    const pylonPosts: { x: number; z: number }[] = []
    let pylonN = 0
    for (let i = 10; i < t.count; i += quality === 'low' ? 34 : 24) {
      const s = t.at(i)
      const side = pylonN % 2 ? -1 : 1
      const off = half + 11
      const x = s.p.x + s.n.x * side * off
      const z = s.p.z + s.n.z * side * off
      if (!this.clearOfTrack(x, z, half + 6)) { pylonN += 1; continue }
      const rot = Math.atan2(-s.n.x * side, -s.n.z * side)
      for (const flip of [0, Math.PI]) {
        addSign(
          { x, y: 5.6, z, rot: rot + flip, w: 8.6, h: 2.7, design: (pylonN * 3 + 1) % designs.length, vertical: false },
          flip === 0
            ? {
                x: s.p.x + s.n.x * side * (half - 2.4),
                z: s.p.z + s.n.z * side * (half - 2.4),
                rot: Math.atan2(s.t.x, s.t.z),
                w: 3,
                l: 17,
                colour: designs[(pylonN * 3 + 1) % designs.length][1],
                strength: 0.62,
              }
            : undefined
        )
      }
      pylonPosts.push({ x: x + s.t.x * 3, z: z + s.t.z * 3 }, { x: x - s.t.x * 3, z: z - s.t.z * 3 })
      pylonN += 1
    }
    if (pylonPosts.length) {
      const posts = new THREE.InstancedMesh(
        this.own(new THREE.CylinderGeometry(0.16, 0.2, 4.4, 6)),
        this.own(new THREE.MeshStandardMaterial({ color: 0x2c2850, roughness: 0.6, metalness: 0.5 })),
        pylonPosts.length
      )
      pylonPosts.forEach((p, k) => {
        m.compose(new THREE.Vector3(p.x, 2.2, p.z), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1))
        posts.setMatrixAt(k, m)
      })
      this.scene.add(posts)
    }
    const plane = this.own(new THREE.PlaneGeometry(1, 1))
    designs.forEach((_, design) => {
      for (const vertical of [false, true]) {
        const group = signs.filter((sg) => sg.design === design && sg.vertical === vertical)
        if (!group.length) continue
        const mat = vertical ? verticalMats[design % verticalMats.length] : signMats[design]
        const mesh = new THREE.InstancedMesh(plane, mat, group.length)
        group.forEach((sg, k) => {
          e.set(0, sg.rot, 0)
          q.setFromEuler(e)
          m.compose(new THREE.Vector3(sg.x, sg.y, sg.z), q, new THREE.Vector3(sg.w, sg.h, 1))
          mesh.setMatrixAt(k, m)
        })
        this.scene.add(mesh)
      }
    })
    // Street lights both sides: pole, arm over the road, warm head, a pool of light on the
    // asphalt and a soft halo. Instanced throughout; the pools do the lighting work.
    const lampIdx: number[] = []
    for (let i = 2; i < t.count; i += quality === 'low' ? 12 : 8) lampIdx.push(i)
    const lampCount = lampIdx.length * 2
    const poleMat = this.own(new THREE.MeshStandardMaterial({ color: 0x35315e, roughness: 0.5, metalness: 0.6 }))
    const poles = new THREE.InstancedMesh(this.own(new THREE.CylinderGeometry(0.14, 0.2, 8.4, 6)), poleMat, lampCount)
    const arms = new THREE.InstancedMesh(this.own(new THREE.BoxGeometry(2.8, 0.16, 0.16)), poleMat, lampCount)
    const headMat = this.own(new THREE.MeshBasicMaterial({ color: 0xffffff }))
    headMat.color.setRGB(1.5, 1.2, 0.72)
    const heads = new THREE.InstancedMesh(this.own(new THREE.BoxGeometry(1.1, 0.2, 0.5)), headMat, lampCount)
    const poolGeo = this.own(new THREE.PlaneGeometry(1, 1))
    poolGeo.rotateX(-Math.PI / 2)
    const pools = new THREE.InstancedMesh(
      poolGeo,
      this.own(new THREE.MeshBasicMaterial({ map: softGlowTexture(), color: 0xffc98a, transparent: true, opacity: 0.09, blending: THREE.AdditiveBlending, depthWrite: false })),
      lampCount
    )
    const haloPos = new Float32Array(lampCount * 3)
    let lampK = 0
    for (const i of lampIdx) {
      const s = t.at(i)
      for (const side of [-1, 1]) {
        const off = half + 6.8
        const x = s.p.x + s.n.x * side * off
        const z = s.p.z + s.n.z * side * off
        const towardX = -s.n.x * side
        const towardZ = -s.n.z * side
        const armRot = Math.atan2(-towardZ, towardX)
        m.compose(new THREE.Vector3(x, 4.2, z), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1))
        poles.setMatrixAt(lampK, m)
        e.set(0, armRot, 0)
        q.setFromEuler(e)
        m.compose(new THREE.Vector3(x + towardX * 1.3, 8.35, z + towardZ * 1.3), q, new THREE.Vector3(1, 1, 1))
        arms.setMatrixAt(lampK, m)
        m.compose(new THREE.Vector3(x + towardX * 2.6, 8.25, z + towardZ * 2.6), q, new THREE.Vector3(1, 1, 1))
        heads.setMatrixAt(lampK, m)
        haloPos[lampK * 3] = x + towardX * 2.6
        haloPos[lampK * 3 + 1] = 8.25
        haloPos[lampK * 3 + 2] = z + towardZ * 2.6
        e.set(0, Math.atan2(s.t.x, s.t.z), 0)
        q.setFromEuler(e)
        const poolOff = half - 1.6
        m.compose(new THREE.Vector3(s.p.x + s.n.x * side * poolOff, 0.1, s.p.z + s.n.z * side * poolOff), q, new THREE.Vector3(10, 1, 8))
        pools.setMatrixAt(lampK, m)
        // The lamp drawn out long in the wet asphalt, toward the middle of the road.
        streaks.push({
          x: s.p.x + s.n.x * side * (half - 3.4),
          z: s.p.z + s.n.z * side * (half - 3.4),
          rot: Math.atan2(s.t.x, s.t.z),
          w: 1.7,
          l: 14,
          colour: '#ffc98a',
          strength: 0.42,
        })
        lampK += 1
      }
    }
    this.scene.add(poles, arms, heads, pools)
    // No volumetric cone under the street heads either: the pool on the asphalt
    // and the halo at the head carry it, and a cone the camera passes through
    // reads as a sheet of glass (the headlight lesson).
    const haloGeo = this.own(new THREE.BufferGeometry())
    haloGeo.setAttribute('position', new THREE.BufferAttribute(haloPos, 3))
    const halos = new THREE.Points(
      haloGeo,
      this.own(new THREE.PointsMaterial({ color: 0xffd9a0, size: 3.2, map: softGlowTexture(), transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }))
    )
    halos.frustumCulled = false
    this.scene.add(halos)
    // The wet streaks themselves: one instanced plane per sign/lamp, a gradient that fades
    // at both ends and both edges, additive at low opacity so colours smear without glare.
    if (streaks.length) {
      const sc = document.createElement('canvas')
      sc.width = 64
      sc.height = 256
      const sctx = sc.getContext('2d')
      if (sctx) {
        const img = sctx.createImageData(64, 256)
        for (let y = 0; y < 256; y += 1) {
          const along = Math.sin((y / 255) * Math.PI)
          for (let x = 0; x < 64; x += 1) {
            const across = Math.sin((x / 63) * Math.PI)
            const a = Math.pow(along, 1.6) * Math.pow(across, 2.2)
            const k = (y * 64 + x) * 4
            img.data[k] = 255
            img.data[k + 1] = 255
            img.data[k + 2] = 255
            img.data[k + 3] = Math.round(a * 255)
          }
        }
        sctx.putImageData(img, 0, 0)
      }
      const streakTex = this.own(new THREE.CanvasTexture(sc))
      const streakGeo = this.own(new THREE.PlaneGeometry(1, 1))
      streakGeo.rotateX(-Math.PI / 2)
      const streakMesh = new THREE.InstancedMesh(
        streakGeo,
        this.own(new THREE.MeshBasicMaterial({ map: streakTex, transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false })),
        streaks.length
      )
      streaks.forEach((st, k) => {
        e.set(0, st.rot, 0)
        q.setFromEuler(e)
        m.compose(new THREE.Vector3(st.x, 0.085, st.z), q, new THREE.Vector3(st.w, 1, st.l))
        streakMesh.setMatrixAt(k, m)
        streakMesh.setColorAt(k, col.set(st.colour).multiplyScalar(st.strength))
      })
      this.scene.add(streakMesh)
    }
    // Far skyline ring so the horizon is city in every direction.
    const skyCount = quality === 'low' ? 44 : 72
    const skyline = new THREE.InstancedMesh(box, this.own(new THREE.MeshBasicMaterial({ map: facades[2].tex, color: 0x9a94c8 })), skyCount)
    for (let i = 0; i < skyCount; i += 1) {
      const a = (i / skyCount) * Math.PI * 2 + rng() * 0.06
      const r = 500 + rng() * 150
      const h = 70 + rng() * 120
      const w = 34 + rng() * 34
      e.set(0, -a + Math.PI / 2, 0)
      q.setFromEuler(e)
      m.compose(new THREE.Vector3(Math.cos(a) * r, h / 2 - 4, Math.sin(a) * r), q, new THREE.Vector3(w, h, w * 0.8))
      skyline.setMatrixAt(i, m)
    }
    this.scene.add(skyline)
  }

  /**
   * Sài Gòn's roadside, built with the road: warm concrete pavements, the canal along the
   * south straight (water, embankment, railing, a far bank and moored boats) and the bridge
   * over the canal channel on the west straight, ramps skirted in concrete so the elevated
   * road never floats. The buildings and street life are in buildSaigon.
   */
  private buildSaigonRoadside(): void {
    const t = this.track
    const half = t.width / 2
    const edge = (i: number, off: number, y: number) => {
      const s = t.at(i)
      return { l: s.p.clone().addScaledVector(s.n, -off).setY(y), r: s.p.clone().addScaledVector(s.n, off).setY(y) }
    }
    // Pavements at street level. Beside the bridge ramps the road climbs away from them,
    // which is why their height is fixed, not the road's.
    const paveTex = this.own(noiseTexture('#4a3b2e', ['#3d3026', '#574636', '#33281e'], 3600))
    paveTex.repeat.set(2, 60)
    const paveMat = this.own(new THREE.MeshStandardMaterial({ map: paveTex, roughness: 0.85 }))
    this.applyWet(paveMat, 'surface')
    for (const side of [-1, 1]) {
      const pts = Array.from({ length: t.count }, (_, i) => {
        const a = edge(i, half + 1.6, 0.03)
        const b = edge(i, half + 9.4, 0.03)
        return side < 0 ? { l: b.l, r: a.l } : { l: a.r, r: b.r }
      })
      const pave = new THREE.Mesh(this.own(ribbon(pts, () => new THREE.Color(0xffffff))), paveMat)
      pave.receiveShadow = true
      this.scene.add(pave)
    }
    // Canal water: dark teal, catching the shopfront env. One texture scrolls slowly.
    const waterTex = this.own(noiseTexture('#17333a', ['#1f454e', '#12262c', '#2a5a5e', '#8a6a3a'], 2200))
    waterTex.repeat.set(2, 16)
    this.waterTex = waterTex
    const waterMat = this.own(
      new THREE.MeshStandardMaterial({
        map: waterTex,
        color: 0xb8c8c2,
        roughness: 0.14,
        metalness: 0.3,
        transparent: true,
        opacity: 0.95,
        envMap: this.env ?? undefined,
        envMapIntensity: 1.15,
      })
    )
    const concrete = this.own(new THREE.MeshStandardMaterial({ color: 0x6a5c4c, roughness: 0.9, side: THREE.DoubleSide }))
    const idxRange = (from: number, to: number): number[] => {
      const out: number[] = []
      for (let i = Math.floor(from * t.count); i <= Math.ceil(to * t.count); i += 1) out.push(((i % t.count) + t.count) % t.count)
      return out
    }
    const strip = (idx: number[], offL: number, offR: number, yL: number, yR: number, mat: THREE.Material, roadY = false) => {
      const pts = idx.map((i) => {
        const s = t.at(i)
        const base = roadY ? s.p.y : 0
        return {
          l: s.p.clone().addScaledVector(s.n, offL).setY(base + yL),
          r: s.p.clone().addScaledVector(s.n, offR).setY(base + yR),
        }
      })
      const mesh = new THREE.Mesh(this.own(ribbon(pts, () => new THREE.Color(0xffffff), 0, false)), mat)
      mesh.receiveShadow = true
      this.scene.add(mesh)
      return mesh
    }
    // The canal along the south straight, on the right as you race east (side +1).
    const canal = [...idxRange(0.885, 1), ...idxRange(0, 0.215)]
    strip(canal, half + 11, half + 33, -0.32, -0.32, waterMat)
    strip(canal, half + 10.2, half + 11, 0.16, -0.4, concrete) // near embankment
    strip(canal, half + 33, half + 33.8, -0.4, 0.16, concrete) // far embankment
    strip(canal, half + 33.8, half + 41, 0.05, 0.05, paveMat) // far bank walk
    // Railing along the near bank: posts and two rails, painted a tired green.
    const railMat = this.own(new THREE.MeshStandardMaterial({ color: 0x2e5d4a, roughness: 0.55, metalness: 0.4, side: THREE.DoubleSide }))
    strip(canal, half + 9.7, half + 9.7, 0.95, 1.05, railMat)
    strip(canal, half + 9.7, half + 9.7, 0.5, 0.58, railMat)
    const postGeo = this.own(new THREE.BoxGeometry(0.13, 1.05, 0.13))
    const canalPosts = canal.filter((_, k) => k % 2 === 0)
    const posts = new THREE.InstancedMesh(postGeo, railMat, canalPosts.length)
    const m = new THREE.Matrix4()
    canalPosts.forEach((i, k) => {
      const s = t.at(i)
      m.compose(new THREE.Vector3(s.p.x + s.n.x * (half + 9.7), 0.52, s.p.z + s.n.z * (half + 9.7)), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1))
      posts.setMatrixAt(k, m)
    })
    this.scene.add(posts)
    // Moored boats on the canal: a hull, a canopy and one warm lantern each. Original,
    // generic river boats — no names, no logos.
    const hullMat = this.own(new THREE.MeshStandardMaterial({ color: 0x5d4630, roughness: 0.85 }))
    const canopyMat = this.own(new THREE.MeshStandardMaterial({ color: 0x8a6a42, roughness: 0.9, side: THREE.DoubleSide }))
    const boatLampMat = this.own(new THREE.MeshBasicMaterial({ color: 0xffc98a }))
    boatLampMat.color.setRGB(1.5, 1.15, 0.62)
    for (const u of [0.03, 0.1, 0.17]) {
      const s = t.at(Math.floor(u * t.count))
      const boat = new THREE.Group()
      const hull = new THREE.Mesh(this.own(new THREE.BoxGeometry(2.6, 0.9, 9.5)), hullMat)
      hull.position.y = 0.1
      const bow = new THREE.Mesh(this.own(new THREE.ConeGeometry(1.3, 2.6, 4)), hullMat)
      bow.rotation.set(Math.PI / 2, Math.PI / 4, 0)
      bow.scale.set(1, 1, 0.5)
      bow.position.set(0, 0.1, 6)
      const canopy = new THREE.Mesh(this.own(new THREE.CylinderGeometry(1.35, 1.35, 4.6, 10, 1, true, 0, Math.PI)), canopyMat)
      canopy.rotation.set(0, 0, Math.PI / 2)
      canopy.rotation.y = Math.PI / 2
      canopy.position.y = 0.55
      const lamp = new THREE.Mesh(this.own(new THREE.SphereGeometry(0.22, 8, 6)), boatLampMat)
      lamp.position.set(0, 1.7, 3.4)
      boat.add(hull, bow, canopy, lamp)
      const off = half + 21 + (u * 37) % 5
      boat.position.set(s.p.x + s.n.x * off, -0.25, s.p.z + s.n.z * off)
      boat.rotation.y = Math.atan2(s.t.x, s.t.z) + (u > 0.08 ? Math.PI : 0)
      this.scene.add(boat)
    }
    // The canal channel under the bridge, cutting across the west straight.
    const channel = idxRange(0.79, 0.84)
    strip(channel, -115, 115, -0.32, -0.32, waterMat)
    // The bridge: deck and girders following the road, red railings where the barriers
    // give way, piers in the channel, and concrete skirts down both ramps.
    const deck = idxRange(0.78, 0.85)
    strip(deck, -(half + 5.9), half + 5.9, -0.3, -0.3, concrete, true)
    const steel = this.own(new THREE.MeshStandardMaterial({ color: 0x4a3a30, roughness: 0.45, metalness: 0.6, side: THREE.DoubleSide }))
    const red = this.own(new THREE.MeshStandardMaterial({ color: 0xa83a2c, roughness: 0.5, metalness: 0.25, side: THREE.DoubleSide }))
    for (const side of [-1, 1]) {
      strip(deck, side * (half + 5.9), side * (half + 5.9), -0.3, -1.6, steel, true)
      strip(deck, side * (half + 5.45), side * (half + 5.45), 0.92, 1.06, red, true)
      strip(deck, side * (half + 5.45), side * (half + 5.45), 0.48, 0.58, steel, true)
    }
    const bridgePosts = new THREE.InstancedMesh(postGeo, steel, deck.length * 2)
    deck.forEach((i, k) => {
      const s = t.at(i)
      for (const side of [-1, 1]) {
        m.compose(
          new THREE.Vector3(s.p.x + s.n.x * side * (half + 5.45), s.p.y + 0.5, s.p.z + s.n.z * side * (half + 5.45)),
          new THREE.Quaternion(),
          new THREE.Vector3(1, 1, 1)
        )
        bridgePosts.setMatrixAt(k * 2 + (side > 0 ? 1 : 0), m)
      }
    })
    this.scene.add(bridgePosts)
    const pierGeo = this.own(new THREE.CylinderGeometry(1.0, 1.3, 1, 10))
    for (const u of [0.805, 0.825]) {
      const s = t.at(Math.floor(u * t.count))
      for (const side of [-1, 1]) {
        const pier = new THREE.Mesh(pierGeo, concrete)
        pier.scale.y = s.p.y
        pier.position.set(s.p.x + s.n.x * side * (half + 1.5), s.p.y / 2 - 0.4, s.p.z + s.n.z * side * (half + 1.5))
        this.scene.add(pier)
      }
    }
    // Ramp skirts: from the deck edge down to street level, so the climb reads as a
    // built ramp over the canal corridor, not a floating road.
    const ramps = idxRange(0.735, 0.9)
    for (const side of [-1, 1]) {
      const pts = ramps.map((i) => {
        const s = t.at(i)
        return {
          l: s.p.clone().addScaledVector(s.n, side * (half + 5.9)).setY(s.p.y - 0.3),
          r: s.p.clone().addScaledVector(s.n, side * (half + 5.9)).setY(-0.45),
        }
      })
      const skirt = new THREE.Mesh(this.own(ribbon(pts, () => new THREE.Color(0xffffff), 0, false)), concrete)
      skirt.receiveShadow = true
      this.scene.add(skirt)
    }
  }

  /**
   * A tube-house front at night, drawn in code: narrow bays, a balcony with railings on
   * every floor, lit and dark windows, an air-con box or two, plants on the rail, and a
   * warm shopfront under a striped awning at street level. All colours muted for night.
   */
  private tubeHouseTexture(floors: number, base: string, trim: string, rng: () => number): THREE.CanvasTexture {
    const canvas = document.createElement('canvas')
    canvas.width = 128
    canvas.height = 256
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = base
    ctx.fillRect(0, 0, 128, 256)
    // Grime and rain streaks down the front.
    for (let i = 0; i < 26; i += 1) {
      ctx.fillStyle = `rgba(20,14,8,${0.04 + rng() * 0.08})`
      ctx.fillRect(rng() * 128, rng() * 60, 2 + rng() * 5, 60 + rng() * 160)
    }
    const shopH = 52
    const floorH = (256 - shopH) / floors
    const lit = ['#e8c88f', '#d9b878', '#cfe0d8', '#e8d8b0']
    for (let f = 0; f < floors; f += 1) {
      const y = f * floorH
      // Balcony slab shadow and the slab itself.
      ctx.fillStyle = 'rgba(0,0,0,0.35)'
      ctx.fillRect(0, y + floorH - 7, 128, 3)
      ctx.fillStyle = trim
      ctx.fillRect(0, y + floorH - 4, 128, 4)
      // Two openings per floor: a door onto the balcony and a window.
      for (const [ox, ow] of [[14, 34], [72, 42]] as const) {
        const warm = rng() < 0.52
        ctx.fillStyle = '#171008'
        ctx.fillRect(ox - 2, y + 5, ow + 4, floorH - 13)
        ctx.fillStyle = warm ? lit[Math.floor(rng() * lit.length)] : '#241a12'
        ctx.globalAlpha = warm ? 0.72 + rng() * 0.28 : 1
        ctx.fillRect(ox, y + 7, ow, floorH - 17)
        ctx.globalAlpha = 1
        if (warm) {
          ctx.fillStyle = 'rgba(255,255,255,0.35)'
          ctx.fillRect(ox, y + 7, ow, 4)
          ctx.fillStyle = 'rgba(30,20,10,0.8)'
          ctx.fillRect(ox + ow / 2 - 1, y + 7, 2, floorH - 17)
        }
      }
      // Railing bars across the balcony front.
      ctx.fillStyle = 'rgba(16,12,8,0.85)'
      for (let x = 4; x < 128; x += 7) ctx.fillRect(x, y + floorH - 20, 2, 14)
      ctx.fillRect(0, y + floorH - 21, 128, 2.5)
      // An air-con box and a plant pot, now and then.
      if (rng() < 0.7) {
        ctx.fillStyle = '#9a948a'
        ctx.fillRect(52 + rng() * 8, y + 10, 15, 11)
        ctx.fillStyle = 'rgba(0,0,0,0.3)'
        ctx.fillRect(52, y + 14, 15, 1.6)
      }
      if (rng() < 0.55) {
        ctx.fillStyle = '#2e5d33'
        ctx.beginPath()
        ctx.ellipse(20 + rng() * 88, y + floorH - 24, 7, 5, 0, 0, Math.PI * 2)
        ctx.fill()
      }
    }
    // Shopfront: warm interior, mullions, a striped awning. The 3D sign sits above it.
    const sy = 256 - shopH
    ctx.fillStyle = '#e0b878'
    ctx.globalAlpha = 0.88
    ctx.fillRect(6, sy + 12, 116, shopH - 14)
    ctx.globalAlpha = 1
    ctx.fillStyle = 'rgba(255,246,220,0.5)'
    ctx.fillRect(6, sy + 12, 116, 6)
    ctx.fillStyle = 'rgba(40,26,12,0.9)'
    for (let x = 6; x <= 122; x += 29) ctx.fillRect(x, sy + 12, 3, shopH - 14)
    // Figures and shelves inside, suggested with dark blocks.
    for (let i = 0; i < 7; i += 1) {
      ctx.fillStyle = `rgba(60,36,16,${0.35 + rng() * 0.3})`
      ctx.fillRect(10 + rng() * 104, sy + 22 + rng() * 14, 8 + rng() * 16, 12 + rng() * 10)
    }
    for (let x = 0; x < 128; x += 16) {
      ctx.fillStyle = (x / 16) % 2 ? trim : '#e8dcc2'
      ctx.beginPath()
      ctx.moveTo(x, sy + 2)
      ctx.lineTo(x + 16, sy + 2)
      ctx.lineTo(x + 13, sy + 13)
      ctx.lineTo(x + 3, sy + 13)
      ctx.closePath()
      ctx.fill()
    }
    const tex = this.own(new THREE.CanvasTexture(canvas))
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 4
    return tex
  }

  /** A painted shop sign: coloured board, bold letters. Every name invented and generic —
   *  dishes and trades, no real business. Painted, not neon tube: that is Arc City's. */
  private shopSignTexture(text: string, bg: string, fg: string): THREE.CanvasTexture {
    const canvas = document.createElement('canvas')
    canvas.width = 512
    canvas.height = 96
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = bg
    ctx.beginPath()
    ctx.roundRect(2, 2, 508, 92, 10)
    ctx.fill()
    ctx.strokeStyle = fg
    ctx.lineWidth = 4
    ctx.beginPath()
    ctx.roundRect(9, 9, 494, 78, 7)
    ctx.stroke()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const size = text.length > 8 ? 46 : 58
    ctx.font = `900 ${size}px system-ui, sans-serif`
    ctx.fillStyle = 'rgba(0,0,0,0.35)'
    ctx.fillText(text, 258, 53)
    ctx.fillStyle = fg
    ctx.fillText(text, 256, 50)
    const tex = this.own(new THREE.CanvasTexture(canvas))
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 8
    return tex
  }

  /**
   * Sài Gòn Đêm: a low-rise old quarter, warm where Arc City is violet. Tube houses with
   * balconies crowd both pavements, painted shop signs and lantern strings hang over the
   * road, power lines sag between poles, motorbikes park along the kerb, market stalls
   * fill the night-market sector and the roundabout island, and tamarind trees lean over
   * it all. Everything instanced or shared-texture; every name invented and generic.
   * Brightness is kept a notch under Arc City's — lanterns glow, they do not glare.
   */
  private buildSaigon(quality: Quality): void {
    const t = this.track
    const half = t.width / 2
    const rng = makeRng(20261222)
    const box = this.own(new THREE.BoxGeometry(1, 1, 1))
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const e = new THREE.Euler()
    const col = new THREE.Color()
    const uOf = (i: number): number => i / t.count
    /** The canal runs along the right of the south straight; no front row there. */
    const canalSide = (i: number, side: number): boolean => side === 1 && (uOf(i) < 0.215 || uOf(i) > 0.885)
    /** The bridge and its ramps: the canal channel corridor stays clear of buildings. */
    const bridgeSector = (i: number): boolean => uOf(i) > 0.73 && uOf(i) < 0.905
    const island = { x: -193, z: -10 }
    const nearIsland = (x: number, z: number, r: number): boolean => Math.hypot(x - island.x, z - island.z) < r

    interface House { x: number; z: number; rot: number; w: number; h: number; d: number; side: number; nx: number; nz: number; tx: number; tz: number; floors: number; front: boolean; tex: number }
    const houses: House[] = []
    const rows =
      quality === 'low'
        ? [
            { step: 7, off: [half + 15.5, half + 18], h: [9.5, 15], w: [7.5, 10.5], front: true },
            { step: 11, off: [half + 36, half + 50], h: [14, 26], w: [11, 17], front: false },
          ]
        : quality === 'medium'
          ? [
              { step: 5, off: [half + 15.5, half + 18], h: [9.5, 16], w: [7.5, 10.5], front: true },
              { step: 8, off: [half + 36, half + 50], h: [14, 27], w: [11, 17], front: false },
            ]
          : [
              { step: 3, off: [half + 15.5, half + 18], h: [9.5, 16.5], w: [7.5, 10.5], front: true },
              { step: 6, off: [half + 36, half + 50], h: [14, 27], w: [11, 17], front: false },
            ]
    for (const row of rows) {
      for (let i = 0; i < t.count; i += row.step) {
        for (const side of [-1, 1]) {
          if (bridgeSector(i)) continue
          if (row.front && canalSide(i, side)) continue
          if (rng() < 0.06) continue // a gap now and then: an alley mouth, a yard
          const s = t.at(i + Math.floor(rng() * 2))
          // In the night-market sector the front row steps back to make room for stalls;
          // across the canal the back row stands on the far bank.
          const market = row.front && uOf(i) > 0.33 && uOf(i) < 0.47
          let off = row.off[0] + rng() * (row.off[1] - row.off[0]) + (market ? 2.5 : 0)
          if (!row.front && canalSide(i, side)) off = half + 46 + rng() * 8
          const w = row.w[0] + rng() * (row.w[1] - row.w[0])
          const d = row.front ? 10 + rng() * 3 : 12 + rng() * 4
          const h = row.h[0] + rng() * (row.h[1] - row.h[0])
          const x = s.p.x + s.n.x * side * off
          const z = s.p.z + s.n.z * side * off
          if (nearIsland(x, z, 54)) continue
          if (!this.clearOfTrack(x, z, half + d / 2 + 8)) continue
          const floors = row.front ? (h < 11.5 ? 3 : h < 14 ? 4 : 5) : 5
          houses.push({ x, z, rot: Math.atan2(-s.t.z, s.t.x), w, h, d, side, nx: s.n.x, nz: s.n.z, tx: s.t.x, tz: s.t.z, floors, front: row.front, tex: 0 })
        }
      }
    }
    // Six facade variants (two colourways per floor count), dimmed warm for night.
    const facadeDefs: [number, string, string][] = [
      [3, '#8a7a5c', '#6a5a42'],
      [3, '#7d8a7a', '#5c6a58'],
      [4, '#96826a', '#74624e'],
      [4, '#8a6a62', '#6a4e48'],
      [5, '#7a8296', '#5a6274'],
      [5, '#a08a68', '#7c6a4e'],
    ]
    const facades = facadeDefs.map(([floors, base, trim]) => this.tubeHouseTexture(floors, base, trim, rng))
    houses.forEach((house) => {
      const options = facadeDefs.map((def, k) => (def[0] === house.floors ? k : -1)).filter((k) => k >= 0)
      house.tex = options[Math.floor(rng() * options.length)]
    })
    facades.forEach((tex, texIndex) => {
      const group = houses.filter((house) => house.tex === texIndex)
      if (!group.length) return
      const mesh = new THREE.InstancedMesh(box, this.own(new THREE.MeshBasicMaterial({ map: tex, color: 0xa89a86 })), group.length)
      group.forEach((house, k) => {
        e.set(0, house.rot, 0)
        q.setFromEuler(e)
        m.compose(new THREE.Vector3(house.x, house.h / 2 - 0.4, house.z), q, new THREE.Vector3(house.w, house.h, house.d))
        mesh.setMatrixAt(k, m)
      })
      this.scene.add(mesh)
    })
    // Balcony slabs on the front row, roof slabs, water tanks and the odd tiled pyramid roof.
    const frontHouses = houses.filter((house) => house.front)
    const slabCount = frontHouses.reduce((sum, house) => sum + house.floors, 0)
    const slabs = new THREE.InstancedMesh(box, this.own(new THREE.MeshStandardMaterial({ color: 0x8a7a66, roughness: 0.9 })), Math.max(1, slabCount))
    const roofs = new THREE.InstancedMesh(box, this.own(new THREE.MeshStandardMaterial({ color: 0x3d2f24, roughness: 0.95 })), houses.length)
    const tanks = new THREE.InstancedMesh(
      this.own(new THREE.CylinderGeometry(0.95, 0.95, 1.5, 10)),
      this.own(new THREE.MeshStandardMaterial({ color: 0x9aa4ac, roughness: 0.45, metalness: 0.55 })),
      houses.length
    )
    const pyramidHouses = frontHouses.filter(() => rng() < 0.22)
    const pyramids = new THREE.InstancedMesh(
      this.own(new THREE.ConeGeometry(1, 1, 4)),
      this.own(new THREE.MeshStandardMaterial({ color: 0x8a4632, roughness: 0.9, flatShading: true })),
      Math.max(1, pyramidHouses.length)
    )
    let slabK = 0
    houses.forEach((house, k) => {
      e.set(0, house.rot, 0)
      q.setFromEuler(e)
      m.compose(new THREE.Vector3(house.x, house.h - 0.25, house.z), q, new THREE.Vector3(house.w + 0.5, 0.45, house.d + 0.5))
      roofs.setMatrixAt(k, m)
      const tankScale = rng() < 0.55 ? 1 : 0.0001
      m.compose(
        new THREE.Vector3(house.x + (rng() - 0.5) * house.w * 0.4, house.h + 0.7, house.z + (rng() - 0.5) * house.d * 0.4),
        q,
        new THREE.Vector3(tankScale, tankScale, tankScale)
      )
      tanks.setMatrixAt(k, m)
      if (!house.front) return
      const fx = house.x - house.nx * house.side * (house.d / 2 + 0.42)
      const fz = house.z - house.nz * house.side * (house.d / 2 + 0.42)
      for (let f = 0; f < house.floors; f += 1) {
        // Slab heights match the texture's floor lines (shopfront is the bottom fifth).
        const y = house.h * (1 - ((f + 1) * (204 / house.floors)) / 256) - 0.4
        m.compose(new THREE.Vector3(fx, y, fz), q, new THREE.Vector3(house.w * 0.98, 0.18, 0.95))
        slabs.setMatrixAt(slabK, m)
        slabK += 1
      }
    })
    pyramidHouses.forEach((house, k) => {
      e.set(0, house.rot + Math.PI / 4, 0)
      q.setFromEuler(e)
      m.compose(new THREE.Vector3(house.x, house.h + 1.0, house.z), q, new THREE.Vector3(house.w * 0.74, 2.3, house.d * 0.74))
      pyramids.setMatrixAt(k, m)
    })
    this.scene.add(slabs, roofs, tanks, pyramids)

    // Painted shop signs: flat boards over the shopfronts and blade signs sticking out
    // over the pavement, readable as you approach. A few buzz and stutter.
    const signDesigns: [string, string, string][] = [
      ['PHỞ BÒ', '#7a2e22', '#ffd23a'],
      ['CÀ PHÊ', '#2e4a3a', '#f2e3c2'],
      ['TRÀ ĐÁ', '#1f4a5a', '#bfe8e0'],
      ['SỬA XE', '#333a44', '#ffb23a'],
      ['BÁNH MÌ', '#8a5a1e', '#fff2d8'],
      ['HỦ TIẾU', '#5a2e4a', '#ffc2da'],
      ['CƠM TẤM', '#6a3a1e', '#ffe8b8'],
      ['TẠP HÓA', '#2e5a6a', '#d8f2f2'],
      ['SINH TỐ', '#7a3a5a', '#ffd8ec'],
      ['BÚN CHẢ', '#4a5a2e', '#eef2c8'],
    ]
    const signMats = signDesigns.map(([text, bg, fg]) => {
      const mat = this.own(new THREE.MeshBasicMaterial({ map: this.shopSignTexture(text, bg, fg), side: THREE.DoubleSide }))
      mat.color.setRGB(1.14, 1.14, 1.14)
      return mat
    })
    interface Sign { x: number; y: number; z: number; rot: number; w: number; h: number; design: number }
    const signs: Sign[] = []
    let signCount = 0
    const addSign = (sign: Sign): void => {
      signCount += 1
      if (signCount % 14 === 5 && quality !== 'low') {
        const mat = signMats[sign.design].clone()
        mat.transparent = true
        this.own(mat)
        const mesh = new THREE.Mesh(this.own(new THREE.PlaneGeometry(sign.w, sign.h)), mat)
        mesh.position.set(sign.x, sign.y, sign.z)
        mesh.rotation.y = sign.rot
        this.scene.add(mesh)
        this.flicker.push({ mat, base: 1, phase: rng() * 20, rate: 8 + rng() * 12 })
      } else {
        signs.push(sign)
      }
    }
    frontHouses.forEach((house, k) => {
      const fx = house.x - house.nx * house.side * (house.d / 2 + 0.95)
      const fz = house.z - house.nz * house.side * (house.d / 2 + 0.95)
      if (rng() < 0.78) {
        addSign({
          x: fx,
          y: 4.15,
          z: fz,
          rot: Math.atan2(-house.nx * house.side, -house.nz * house.side),
          w: Math.min(house.w * 0.94, 8.6),
          h: 1.18,
          design: k % signDesigns.length,
        })
      }
      if (rng() < 0.3) {
        addSign({
          x: fx + house.tx * (house.w / 2 - 0.4),
          y: 4.7,
          z: fz + house.tz * (house.w / 2 - 0.4),
          rot: Math.atan2(house.tx, house.tz),
          w: 2.9,
          h: 1.02,
          design: (k * 3 + 1) % signDesigns.length,
        })
      }
    })
    const signPlane = this.own(new THREE.PlaneGeometry(1, 1))
    signDesigns.forEach((_, design) => {
      const group = signs.filter((sign) => sign.design === design)
      if (!group.length) return
      const mesh = new THREE.InstancedMesh(signPlane, signMats[design], group.length)
      group.forEach((sign, k) => {
        e.set(0, sign.rot, 0)
        q.setFromEuler(e)
        m.compose(new THREE.Vector3(sign.x, sign.y, sign.z), q, new THREE.Vector3(sign.w, sign.h, 1))
        mesh.setMatrixAt(k, m)
      })
      this.scene.add(mesh)
    })

    // Lantern strings across the road: dense over the night market, sparser along the
    // canal and round the roundabout. Sagging wires, flattened glowing spheres.
    const lanternColours = [0xffb23a, 0xe84a3a, 0x3ec6b8, 0xff8fb8, 0xffd23a, 0xff7a45]
    const lanternSpots: { x: number; y: number; z: number; colour: number }[] = []
    const wirePts: number[] = []
    const stringAt = (i: number): void => {
      const s = t.at(i)
      const per = quality === 'low' ? 9 : quality === 'medium' ? 13 : 17
      const ax = s.p.x - s.n.x * (half + 7)
      const az = s.p.z - s.n.z * (half + 7)
      const bx = s.p.x + s.n.x * (half + 7)
      const bz = s.p.z + s.n.z * (half + 7)
      const topY = s.p.y + 7.7
      let prev: [number, number, number] | null = null
      for (let k = 0; k <= per; k += 1) {
        const f = k / per
        const x = ax + (bx - ax) * f
        const z = az + (bz - az) * f
        const y = topY - 1.35 * 4 * f * (1 - f)
        if (prev) wirePts.push(prev[0], prev[1] + 0.32, prev[2], x, y + 0.32, z)
        prev = [x, y, z]
        if (k > 0 && k < per) lanternSpots.push({ x, y, z, colour: lanternColours[(k + i) % lanternColours.length] })
      }
    }
    for (let i = 0; i < t.count; i += 1) {
      const u = uOf(i)
      if (u > 0.335 && u < 0.465 && i % 9 === 0) stringAt(i)
      else if (u > 0.66 && u < 0.735 && i % 11 === 0) stringAt(i)
      else if (u > 0.02 && u < 0.19 && i % 16 === 0) stringAt(i)
      else if (u > 0.955 && i % 12 === 0) stringAt(i)
    }
    // Lanterns with a little volume: a shaded material whose emissive term is
    // the instance colour scaled by how squarely the surface faces the camera,
    // so each one reads as a glowing ball with a bright heart and darker rim
    // instead of a flat coloured disc. Dark caps top and bottom finish it.
    const lanternMat = this.own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0, envMapIntensity: 0.25 }))
    lanternMat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         float lanternFacing = abs(dot(normalize(vNormal), normalize(vViewPosition)));
         totalEmissiveRadiance += diffuseColor.rgb * (0.5 + 0.85 * lanternFacing);`
      )
    }
    const lanterns = new THREE.InstancedMesh(this.own(new THREE.SphereGeometry(0.34, 12, 10)), lanternMat, Math.max(1, lanternSpots.length))
    const capMat = this.own(new THREE.MeshStandardMaterial({ color: 0x3a2418, roughness: 0.85 }))
    const caps = new THREE.InstancedMesh(this.own(new THREE.CylinderGeometry(0.13, 0.16, 0.1, 8)), capMat, Math.max(1, lanternSpots.length * 2))
    lanternSpots.forEach((spot, k) => {
      m.compose(new THREE.Vector3(spot.x, spot.y, spot.z), new THREE.Quaternion(), new THREE.Vector3(0.92, 1.06, 0.92))
      lanterns.setMatrixAt(k, m)
      lanterns.setColorAt(k, col.setHex(spot.colour))
      m.compose(new THREE.Vector3(spot.x, spot.y + 0.37, spot.z), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1))
      caps.setMatrixAt(k * 2, m)
      m.compose(new THREE.Vector3(spot.x, spot.y - 0.37, spot.z), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1))
      caps.setMatrixAt(k * 2 + 1, m)
    })
    this.scene.add(lanterns, caps)

    // Power poles along one pavement, three sagging wires between them and messy drops
    // into the houses — the skyline of every old-quarter street.
    const poleSpots: { x: number; z: number; nx: number; nz: number; i: number }[] = []
    for (let i = 4; i < t.count; i += 12) {
      if (bridgeSector(i)) continue
      const s = t.at(i)
      const x = s.p.x - s.n.x * (half + 8.6)
      const z = s.p.z - s.n.z * (half + 8.6)
      if (nearIsland(x, z, 50)) continue
      poleSpots.push({ x, z, nx: s.n.x, nz: s.n.z, i })
    }
    const poleMat = this.own(new THREE.MeshStandardMaterial({ color: 0x4a4038, roughness: 0.8 }))
    const poles = new THREE.InstancedMesh(this.own(new THREE.CylinderGeometry(0.16, 0.22, 9.2, 7)), poleMat, Math.max(1, poleSpots.length))
    const crossarms = new THREE.InstancedMesh(box, poleMat, Math.max(1, poleSpots.length))
    poleSpots.forEach((pole, k) => {
      m.compose(new THREE.Vector3(pole.x, 4.6, pole.z), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1))
      poles.setMatrixAt(k, m)
      e.set(0, Math.atan2(-pole.nz, pole.nx), 0)
      q.setFromEuler(e)
      m.compose(new THREE.Vector3(pole.x, 8.7, pole.z), q, new THREE.Vector3(2.2, 0.14, 0.14))
      crossarms.setMatrixAt(k, m)
    })
    this.scene.add(poles, crossarms)
    const sagWire = (a: [number, number, number], b: [number, number, number], sag: number): void => {
      let prev = a
      for (let k = 1; k <= 6; k += 1) {
        const f = k / 6
        const p: [number, number, number] = [
          a[0] + (b[0] - a[0]) * f,
          a[1] + (b[1] - a[1]) * f - sag * 4 * f * (1 - f),
          a[2] + (b[2] - a[2]) * f,
        ]
        wirePts.push(prev[0], prev[1], prev[2], p[0], p[1], p[2])
        prev = p
      }
    }
    for (let k = 0; k + 1 < poleSpots.length; k += 1) {
      const a = poleSpots[k]
      const b = poleSpots[k + 1]
      if (Math.hypot(b.x - a.x, b.z - a.z) > 70) continue // the bridge gap: no wire across the channel
      for (const [off, y] of [[-0.85, 8.7], [0, 9.05], [0.85, 8.7]] as const) {
        sagWire([a.x + a.nx * off, y, a.z + a.nz * off], [b.x + b.nx * off, y, b.z + b.nz * off], 0.85)
      }
      if (quality !== 'low') {
        // Drops from the pole into the nearest house fronts, at untidy heights.
        for (let drop = 0; drop < 2; drop += 1) {
          const house = frontHouses[Math.floor(rng() * frontHouses.length)]
          if (!house || Math.hypot(house.x - a.x, house.z - a.z) > 46) continue
          sagWire(
            [a.x, 8.4 - drop * 0.5, a.z],
            [house.x - house.nx * house.side * (house.d / 2), 5.5 + rng() * 3, house.z - house.nz * house.side * (house.d / 2)],
            0.6
          )
        }
      }
    }
    if (wirePts.length) {
      const wireGeo = this.own(new THREE.BufferGeometry())
      wireGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(wirePts), 3))
      const wires = new THREE.LineSegments(
        wireGeo,
        this.own(new THREE.LineBasicMaterial({ color: 0x14100c, transparent: true, opacity: 0.55 }))
      )
      wires.frustumCulled = false
      this.scene.add(wires)
    }

    // Sodium street lamps both sides: pole, arm, warm head, a soft pool on the asphalt.
    const lampIdx: number[] = []
    for (let i = 2; i < t.count; i += quality === 'low' ? 14 : quality === 'medium' ? 10 : 8) lampIdx.push(i)
    const lampSpots: { x: number; z: number; baseY: number; roadY: number; nx: number; nz: number; side: number; tx: number; tz: number; cx: number; cz: number }[] = []
    for (const i of lampIdx) {
      const s = t.at(i)
      for (const side of [-1, 1]) {
        const onBridge = bridgeSector(i)
        const off = onBridge ? half + 5.2 : half + 6.6
        const x = s.p.x + s.n.x * side * off
        const z = s.p.z + s.n.z * side * off
        if (!onBridge && nearIsland(x, z, 48)) continue
        lampSpots.push({ x, z, baseY: onBridge ? s.p.y : 0, roadY: s.p.y, nx: s.n.x, nz: s.n.z, side, tx: s.t.x, tz: s.t.z, cx: s.p.x, cz: s.p.z })
      }
    }
    const lampPoleMat = this.own(new THREE.MeshStandardMaterial({ color: 0x3d3630, roughness: 0.55, metalness: 0.5 }))
    const lampPoles = new THREE.InstancedMesh(this.own(new THREE.CylinderGeometry(0.13, 0.19, 7.6, 6)), lampPoleMat, lampSpots.length)
    const lampArms = new THREE.InstancedMesh(box, lampPoleMat, lampSpots.length)
    const headMat = this.own(new THREE.MeshBasicMaterial({ color: 0xffffff }))
    headMat.color.setRGB(1.4, 1.08, 0.62)
    const lampHeads = new THREE.InstancedMesh(box, headMat, lampSpots.length)
    const poolGeo = this.own(new THREE.PlaneGeometry(1, 1))
    poolGeo.rotateX(-Math.PI / 2)
    const pools = new THREE.InstancedMesh(
      poolGeo,
      this.own(new THREE.MeshBasicMaterial({ map: softGlowTexture(), color: 0xffb86a, transparent: true, opacity: 0.075, blending: THREE.AdditiveBlending, depthWrite: false })),
      lampSpots.length
    )
    const haloPos = new Float32Array(lampSpots.length * 3)
    lampSpots.forEach((lamp, k) => {
      const towardX = -lamp.nx * lamp.side
      const towardZ = -lamp.nz * lamp.side
      const armRot = Math.atan2(-towardZ, towardX)
      m.compose(new THREE.Vector3(lamp.x, lamp.baseY + 3.8, lamp.z), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1))
      lampPoles.setMatrixAt(k, m)
      e.set(0, armRot, 0)
      q.setFromEuler(e)
      m.compose(new THREE.Vector3(lamp.x + towardX * 1.15, lamp.baseY + 7.55, lamp.z + towardZ * 1.15), q, new THREE.Vector3(2.5, 0.14, 0.14))
      lampArms.setMatrixAt(k, m)
      m.compose(new THREE.Vector3(lamp.x + towardX * 2.3, lamp.baseY + 7.45, lamp.z + towardZ * 2.3), q, new THREE.Vector3(1.05, 0.18, 0.46))
      lampHeads.setMatrixAt(k, m)
      haloPos[k * 3] = lamp.x + towardX * 2.3
      haloPos[k * 3 + 1] = lamp.baseY + 7.45
      haloPos[k * 3 + 2] = lamp.z + towardZ * 2.3
      e.set(0, Math.atan2(lamp.tx, lamp.tz), 0)
      q.setFromEuler(e)
      const poolOff = half - 1.8
      m.compose(
        new THREE.Vector3(lamp.cx + lamp.nx * lamp.side * poolOff, lamp.roadY + 0.09, lamp.cz + lamp.nz * lamp.side * poolOff),
        q,
        new THREE.Vector3(9.5, 1, 7.5)
      )
      pools.setMatrixAt(k, m)
    })
    this.scene.add(lampPoles, lampArms, lampHeads, pools)
    const haloGeo = this.own(new THREE.BufferGeometry())
    haloGeo.setAttribute('position', new THREE.BufferAttribute(haloPos, 3))
    const halos = new THREE.Points(
      haloGeo,
      this.own(new THREE.PointsMaterial({ color: 0xffc98a, size: 2.7, map: softGlowTexture(), transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }))
    )
    halos.frustumCulled = false
    this.scene.add(halos)

    // Tamarind trees leaning over the pavement: a tapered trunk and two flattened dark
    // canopies. Along the canal they stand by the railing instead.
    interface Tree { x: number; z: number; lean: number; k: number }
    const trees: Tree[] = []
    const treeTarget = quality === 'low' ? 34 : quality === 'medium' ? 62 : 96
    for (let n = 0; n < treeTarget * 3 && trees.length < treeTarget; n += 1) {
      const i = Math.floor(rng() * t.count)
      if (bridgeSector(i)) continue
      const s = t.at(i)
      const side = rng() < 0.5 ? -1 : 1
      const off = canalSide(i, side) ? half + 8.4 : half + 6.3
      const x = s.p.x + s.n.x * side * off
      const z = s.p.z + s.n.z * side * off
      if (nearIsland(x, z, 50)) continue
      if (!this.clearOfTrack(x, z, half + 4.5)) continue
      trees.push({ x, z, lean: (rng() - 0.5) * 0.16, k: 0.8 + rng() * 0.45 })
    }
    const trunks = new THREE.InstancedMesh(
      this.own(new THREE.CylinderGeometry(0.22, 0.42, 4.6, 7)),
      this.own(new THREE.MeshStandardMaterial({ color: 0x4a3626, roughness: 0.95 })),
      Math.max(1, trees.length)
    )
    const canopies = new THREE.InstancedMesh(
      this.own(new THREE.IcosahedronGeometry(2.3, 1)),
      this.own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true })),
      Math.max(1, trees.length * 2)
    )
    trunks.castShadow = canopies.castShadow = quality !== 'low'
    const leafPalette = [0x2e5d33, 0x38683a, 0x274e2c, 0x416f3a]
    trees.forEach((tree, k) => {
      e.set(tree.lean, rng() * 6.28, tree.lean)
      q.setFromEuler(e)
      m.compose(new THREE.Vector3(tree.x, 2.3 * tree.k, tree.z), q, new THREE.Vector3(tree.k, tree.k, tree.k))
      trunks.setMatrixAt(k, m)
      m.compose(new THREE.Vector3(tree.x, 5.9 * tree.k, tree.z), q, new THREE.Vector3(tree.k * 1.25, tree.k * 0.62, tree.k * 1.25))
      canopies.setMatrixAt(k * 2, m)
      canopies.setColorAt(k * 2, col.setHex(leafPalette[Math.floor(rng() * leafPalette.length)]))
      m.compose(
        new THREE.Vector3(tree.x + (rng() - 0.5) * 2.4, 6.9 * tree.k, tree.z + (rng() - 0.5) * 2.4),
        q,
        new THREE.Vector3(tree.k * 0.85, tree.k * 0.5, tree.k * 0.85)
      )
      canopies.setMatrixAt(k * 2 + 1, m)
      canopies.setColorAt(k * 2 + 1, col.setHex(leafPalette[Math.floor(rng() * leafPalette.length)]))
    })
    this.scene.add(trunks, canopies)

    // Parked motorbikes along the pavement, behind the barriers where they can never
    // touch the racing line: wheels, body, seat, leg shield and handlebar, instanced.
    interface Bike { x: number; z: number; rot: number; colour: number }
    const bikes: Bike[] = []
    const bikeTarget = quality === 'low' ? 38 : quality === 'medium' ? 72 : 112
    const bikeColours = [0xa83a2c, 0x2e4a6a, 0x2a2a2e, 0xd8cbb8, 0x2e6a62, 0x8a8a92, 0x6a3a5a]
    for (let n = 0; n < bikeTarget * 3 && bikes.length < bikeTarget; n += 1) {
      const i = Math.floor(rng() * t.count)
      if (bridgeSector(i)) continue
      const s = t.at(i)
      const side = rng() < 0.5 ? -1 : 1
      const off = canalSide(i, side) ? half + 7.9 : half + 6.1 + rng() * 1.5
      const x = s.p.x + s.n.x * side * off
      const z = s.p.z + s.n.z * side * off
      if (nearIsland(x, z, 49)) continue
      if (!this.clearOfTrack(x, z, half + 4.2)) continue
      const alongRoad = Math.atan2(s.t.x, s.t.z)
      bikes.push({ x, z, rot: alongRoad + (rng() < 0.25 ? Math.PI / 2 : 0) + (rng() - 0.5) * 0.5, colour: bikeColours[Math.floor(rng() * bikeColours.length)] })
    }
    const bikePart = (geo: THREE.BufferGeometry, mat: THREE.Material, local: [number, number, number], scale: [number, number, number], perBike = 1, tiltX = 0): THREE.InstancedMesh => {
      const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, bikes.length * perBike))
      const bikeM = new THREE.Matrix4()
      const partM = new THREE.Matrix4()
      bikes.forEach((bike, k) => {
        e.set(0, bike.rot, 0.06) // a parked lean
        q.setFromEuler(e)
        bikeM.compose(new THREE.Vector3(bike.x, 0.03, bike.z), q, new THREE.Vector3(1, 1, 1))
        for (let j = 0; j < perBike; j += 1) {
          const zOff = perBike === 2 ? (j === 0 ? 0.62 : -0.62) : local[2]
          e.set(tiltX, 0, 0)
          q.setFromEuler(e)
          partM.compose(new THREE.Vector3(local[0], local[1], zOff), q, new THREE.Vector3(scale[0], scale[1], scale[2]))
          mesh.setMatrixAt(k * perBike + j, bikeM.clone().multiply(partM))
        }
      })
      this.scene.add(mesh)
      return mesh
    }
    const wheelGeo = this.own(new THREE.CylinderGeometry(0.31, 0.31, 0.09, 12))
    wheelGeo.rotateZ(Math.PI / 2)
    bikePart(wheelGeo, this.own(new THREE.MeshStandardMaterial({ color: 0x1a1a1e, roughness: 0.9 })), [0, 0.31, 0], [1, 1, 1], 2)
    const bikeBodies = bikePart(box, this.own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0.25 })), [0, 0.58, -0.05], [0.42, 0.5, 1.2])
    bikes.forEach((bike, k) => bikeBodies.setColorAt(k, col.setHex(bike.colour)))
    bikePart(box, this.own(new THREE.MeshStandardMaterial({ color: 0x24201c, roughness: 0.85 })), [0, 0.9, -0.32], [0.36, 0.14, 0.66])
    bikePart(box, this.own(new THREE.MeshStandardMaterial({ color: 0xd8d2c6, roughness: 0.5 })), [0, 0.76, 0.52], [0.46, 0.74, 0.1], 1, -0.28)
    bikePart(box, this.own(new THREE.MeshStandardMaterial({ color: 0x3a3a40, roughness: 0.5, metalness: 0.5 })), [0, 1.1, 0.44], [0.58, 0.06, 0.06])

    // Market stalls: counter, striped canopy, posts, crates and a string of warm bulbs.
    // They fill the night-market sector and ring the roundabout island.
    interface Stall { x: number; z: number; rot: number }
    const stalls: Stall[] = []
    for (let i = 0; i < t.count; i += 6) {
      const u = uOf(i)
      if (u < 0.335 || u > 0.465) continue
      const s = t.at(i)
      for (const side of [-1, 1]) {
        if (rng() < 0.18) continue
        const off = half + 8.8
        stalls.push({ x: s.p.x + s.n.x * side * off, z: s.p.z + s.n.z * side * off, rot: Math.atan2(-s.n.x * side, -s.n.z * side) })
      }
    }
    for (let k = 0; k < 8; k += 1) {
      const a = (k / 8) * Math.PI * 2 + 0.4
      stalls.push({ x: island.x + Math.cos(a) * 34, z: island.z + Math.sin(a) * 34, rot: Math.atan2(Math.cos(a), Math.sin(a)) })
    }
    const stripeTex = (a: string, b: string): THREE.CanvasTexture => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 128
      const ctx = canvas.getContext('2d')!
      for (let x = 0; x < 128; x += 16) {
        ctx.fillStyle = (x / 16) % 2 ? a : b
        ctx.fillRect(x, 0, 16, 128)
      }
      const tex = this.own(new THREE.CanvasTexture(canvas))
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping
      tex.colorSpace = THREE.SRGBColorSpace
      return tex
    }
    const canopyMats = [
      this.own(new THREE.MeshStandardMaterial({ map: stripeTex('#a83a2c', '#e8dcc2'), roughness: 0.9 })),
      this.own(new THREE.MeshStandardMaterial({ map: stripeTex('#2e6a62', '#e8dcc2'), roughness: 0.9 })),
      this.own(new THREE.MeshStandardMaterial({ map: stripeTex('#c8862e', '#f2e3c2'), roughness: 0.9 })),
    ]
    const counters = new THREE.InstancedMesh(box, this.own(new THREE.MeshStandardMaterial({ color: 0x6a4e34, roughness: 0.9 })), stalls.length)
    const stallPosts = new THREE.InstancedMesh(this.own(new THREE.CylinderGeometry(0.06, 0.06, 2.5, 6)), poleMat, stalls.length * 4)
    const crates = new THREE.InstancedMesh(box, this.own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 })), stalls.length * 3)
    const bulbMat = this.own(new THREE.MeshBasicMaterial({ color: 0xffffff }))
    bulbMat.color.setRGB(1.45, 1.12, 0.66)
    const bulbs = new THREE.InstancedMesh(this.own(new THREE.SphereGeometry(0.09, 6, 5)), bulbMat, stalls.length * 5)
    const crateColours = [0xc8862e, 0x7a9a3a, 0xa83a2c, 0xd8b878, 0x5a7a8a]
    stalls.forEach((stall, k) => {
      const fx = Math.sin(stall.rot)
      const fz = Math.cos(stall.rot)
      const rx = Math.cos(stall.rot)
      const rz = -Math.sin(stall.rot)
      e.set(0, stall.rot, 0)
      q.setFromEuler(e)
      m.compose(new THREE.Vector3(stall.x, 0.55, stall.z), q, new THREE.Vector3(2.7, 1.1, 1.7))
      counters.setMatrixAt(k, m)
      for (let j = 0; j < 4; j += 1) {
        const px = stall.x + rx * (j % 2 ? 1.3 : -1.3) + fx * (j < 2 ? 0.95 : -0.95)
        const pz = stall.z + rz * (j % 2 ? 1.3 : -1.3) + fz * (j < 2 ? 0.95 : -0.95)
        m.compose(new THREE.Vector3(px, 1.25, pz), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1))
        stallPosts.setMatrixAt(k * 4 + j, m)
      }
      for (let j = 0; j < 3; j += 1) {
        const px = stall.x + rx * (1.7 + rng() * 0.5) + fx * (rng() - 0.5)
        const pz = stall.z + rz * (1.7 + rng() * 0.5) + fz * (rng() - 0.5)
        e.set(0, stall.rot + rng() * 0.8, 0)
        q.setFromEuler(e)
        const cs = 0.5 + rng() * 0.3
        m.compose(new THREE.Vector3(px, cs / 2, pz), q, new THREE.Vector3(cs, cs, cs))
        crates.setMatrixAt(k * 3 + j, m)
        crates.setColorAt(k * 3 + j, col.setHex(crateColours[Math.floor(rng() * crateColours.length)]))
      }
      for (let j = 0; j < 5; j += 1) {
        const along = (j - 2) * 0.62
        m.compose(
          new THREE.Vector3(stall.x + rx * along + fx * 1.12, 2.28 - Math.abs(j - 2) * 0.05, stall.z + rz * along + fz * 1.12),
          new THREE.Quaternion(),
          new THREE.Vector3(1, 1, 1)
        )
        bulbs.setMatrixAt(k * 5 + j, m)
      }
    })
    this.scene.add(counters, stallPosts, crates, bulbs)
    canopyMats.forEach((mat, matIndex) => {
      const group = stalls.filter((_, k) => k % canopyMats.length === matIndex)
      if (!group.length) return
      const canopies = new THREE.InstancedMesh(box, mat, group.length)
      group.forEach((stall, k) => {
        e.set(0.16, stall.rot, 0)
        q.setFromEuler(e)
        m.compose(new THREE.Vector3(stall.x, 2.62, stall.z), q, new THREE.Vector3(3.1, 0.12, 2.5))
        canopies.setMatrixAt(k, m)
      })
      this.scene.add(canopies)
    })

    // The roundabout island: a paved apron behind the barriers, a kerbed disc with
    // stalls and trees, and a lantern tower with the night market's name board.
    const apron = new THREE.Mesh(
      this.own(new THREE.CylinderGeometry(50, 50, 0.22, 40)),
      this.own(new THREE.MeshStandardMaterial({ color: 0x4a3b2e, roughness: 0.9 }))
    )
    apron.position.set(island.x, -0.08, island.z)
    apron.receiveShadow = true
    const disc = new THREE.Mesh(
      this.own(new THREE.CylinderGeometry(44, 44, 0.5, 40)),
      this.own(new THREE.MeshStandardMaterial({ color: 0x55432f, roughness: 0.9 }))
    )
    disc.position.set(island.x, -0.13, island.z)
    disc.receiveShadow = true
    const kerbRing = new THREE.Mesh(
      this.own(new THREE.TorusGeometry(44, 0.34, 8, 48)),
      this.own(new THREE.MeshStandardMaterial({ color: 0xa83a2c, roughness: 0.7 }))
    )
    kerbRing.rotation.x = Math.PI / 2
    kerbRing.position.set(island.x, 0.14, island.z)
    const towerPole = new THREE.Mesh(this.own(new THREE.CylinderGeometry(0.22, 0.3, 11.5, 8)), poleMat)
    towerPole.position.set(island.x, 5.75, island.z)
    this.scene.add(apron, disc, kerbRing, towerPole)
    const towerLanterns = new THREE.InstancedMesh(this.own(new THREE.SphereGeometry(1, 12, 10)), lanternMat, 5)
    for (let k = 0; k < 5; k += 1) {
      const r = 1.35 - k * 0.18
      m.compose(new THREE.Vector3(island.x, 7.6 + k * 1.05, island.z), new THREE.Quaternion(), new THREE.Vector3(r, r * 0.82, r))
      towerLanterns.setMatrixAt(k, m)
      towerLanterns.setColorAt(k, col.setHex(lanternColours[k % lanternColours.length]))
    }
    this.scene.add(towerLanterns)
    const boardMat = this.own(new THREE.MeshBasicMaterial({ map: this.shopSignTexture('CHỢ ĐÊM', '#7a2e22', '#ffd23a'), side: THREE.DoubleSide }))
    boardMat.color.setRGB(1.14, 1.14, 1.14)
    for (const rot of [0.6, 0.6 + Math.PI / 2]) {
      const board = new THREE.Mesh(this.own(new THREE.PlaneGeometry(7.5, 1.4)), boardMat)
      board.position.set(island.x, 6.2, island.z)
      board.rotation.y = rot
      this.scene.add(board)
    }
    // Radial lantern strings from the tower to the island edge.
    const radialSpots: { x: number; y: number; z: number; colour: number }[] = []
    const radialWires: number[] = []
    for (let k = 0; k < 8; k += 1) {
      const a = (k / 8) * Math.PI * 2 + 0.2
      let prev: [number, number, number] | null = null
      for (let j = 0; j <= 10; j += 1) {
        const f = j / 10
        const r = 2 + f * 38
        const x = island.x + Math.cos(a) * r
        const z = island.z + Math.sin(a) * r
        const y = 11.2 - f * 5.4 - Math.sin(f * Math.PI) * 0.9
        if (prev) radialWires.push(prev[0], prev[1] + 0.3, prev[2], x, y + 0.3, z)
        prev = [x, y, z]
        if (j > 0 && j < 10) radialSpots.push({ x, y, z, colour: lanternColours[(j + k) % lanternColours.length] })
      }
    }
    const radialLanterns = new THREE.InstancedMesh(this.own(new THREE.SphereGeometry(0.34, 10, 8)), lanternMat, radialSpots.length)
    radialSpots.forEach((spot, k) => {
      m.compose(new THREE.Vector3(spot.x, spot.y, spot.z), new THREE.Quaternion(), new THREE.Vector3(1, 0.82, 1))
      radialLanterns.setMatrixAt(k, m)
      radialLanterns.setColorAt(k, col.setHex(spot.colour))
    })
    const radialWireGeo = this.own(new THREE.BufferGeometry())
    radialWireGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(radialWires), 3))
    const radialWireMesh = new THREE.LineSegments(
      radialWireGeo,
      this.own(new THREE.LineBasicMaterial({ color: 0x14100c, transparent: true, opacity: 0.5 }))
    )
    radialWireMesh.frustumCulled = false
    this.scene.add(radialLanterns, radialWireMesh)
    // Island trees.
    const islandTrees = new THREE.InstancedMesh(
      this.own(new THREE.IcosahedronGeometry(2.3, 1)),
      this.own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true })),
      12
    )
    const islandTrunks = new THREE.InstancedMesh(
      this.own(new THREE.CylinderGeometry(0.22, 0.42, 4.6, 7)),
      this.own(new THREE.MeshStandardMaterial({ color: 0x4a3626, roughness: 0.95 })),
      6
    )
    for (let k = 0; k < 6; k += 1) {
      const a = (k / 6) * Math.PI * 2 + 0.9
      const x = island.x + Math.cos(a) * 22
      const z = island.z + Math.sin(a) * 22
      m.compose(new THREE.Vector3(x, 2.3, z), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1))
      islandTrunks.setMatrixAt(k, m)
      m.compose(new THREE.Vector3(x, 5.9, z), new THREE.Quaternion(), new THREE.Vector3(1.25, 0.62, 1.25))
      islandTrees.setMatrixAt(k * 2, m)
      islandTrees.setColorAt(k * 2, col.setHex(leafPalette[k % leafPalette.length]))
      m.compose(new THREE.Vector3(x + 1.2, 6.8, z - 0.8), new THREE.Quaternion(), new THREE.Vector3(0.85, 0.5, 0.85))
      islandTrees.setMatrixAt(k * 2 + 1, m)
      islandTrees.setColorAt(k * 2 + 1, col.setHex(leafPalette[(k + 1) % leafPalette.length]))
    }
    this.scene.add(islandTrunks, islandTrees)

    // Far skyline: low-rise blocks in warm haze, a few taller ones behind.
    const skyCount = quality === 'low' ? 40 : 64
    const skyline = new THREE.InstancedMesh(box, this.own(new THREE.MeshBasicMaterial({ map: facades[4], color: 0x6f6252 })), skyCount)
    for (let k = 0; k < skyCount; k += 1) {
      const a = (k / skyCount) * Math.PI * 2 + rng() * 0.08
      const r = 470 + rng() * 160
      const h = 24 + rng() * (rng() < 0.18 ? 62 : 30)
      const w = 30 + rng() * 30
      e.set(0, -a + Math.PI / 2, 0)
      q.setFromEuler(e)
      m.compose(new THREE.Vector3(Math.cos(a) * r, h / 2 - 4, Math.sin(a) * r), q, new THREE.Vector3(w, h, w * 0.8))
      skyline.setMatrixAt(k, m)
    }
    this.scene.add(skyline)
  }

  /** Trees, lamp posts and far hills: close things going past are what makes speed feel fast. */

  /** A spot beside the road for scenery: sample, side and offset, clear of the start straight. */
  private roadside(rng: () => number, near: number, far: number): { idx: number; x: number; y: number; z: number } {
    const t = this.track
    let idx = Math.floor(rng() * t.count)
    if (idx < 14 || idx > t.count - 20) idx = 14 + Math.floor(rng() * (t.count - 34))
    const s = t.at(idx)
    const side = rng() < 0.5 ? -1 : 1
    const d = t.width / 2 + near + rng() * far
    return { idx, x: s.p.x + s.n.x * side * d, y: this.groundYAt(idx, d), z: s.p.z + s.n.z * side * d }
  }

  /**
   * Sa Mạc Hoàng Hôn: dune fields either side of the road, saguaro cacti,
   * scattered rocks and dry scrub, and flat-topped mesas ringing the horizon
   * under the low sun. Everything instanced and authored in code — no assets.
   */
  /**
   * Tet on the Saigon track: strings of paper lanterns sagging across the
   * street and potted apricot-blossom (hoa mai) trees along the pavements,
   * red and gold against the warm night. Instanced throughout; the strings
   * sit well above the tallest vehicle and clear of the start gantry.
   */
  private buildTetDecor(quality: Quality): void {
    const t = this.track
    const half = t.width / 2
    const rng = makeRng(20270206)
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const col = new THREE.Color()
    const palette = [0xe03a2f, 0xffb03a, 0xff5a3c, 0xffd23a, 0xe03a2f, 0xff8a5c]

    // Lantern strings across the road.
    const step = quality === 'low' ? 18 : 12
    const perString = 9
    const strings: number[] = []
    for (let i = 8; i < t.count - 4; i += step) strings.push(i)
    const lanterns = new THREE.InstancedMesh(
      this.own(new THREE.SphereGeometry(0.58, 12, 10)),
      this.own(new THREE.MeshBasicMaterial({ color: 0xffffff })),
      strings.length * perString
    )
    const caps = new THREE.InstancedMesh(
      this.own(new THREE.CylinderGeometry(0.16, 0.2, 0.16, 8)),
      this.own(new THREE.MeshBasicMaterial({ color: 0xffd23a })),
      strings.length * perString
    )
    const linePts: number[] = []
    let k = 0
    for (const i of strings) {
      const s = t.at(i)
      let prev: THREE.Vector3 | null = null
      for (let j = 0; j < perString; j += 1) {
        const u = j / (perString - 1) // 0..1 across the street
        const off = (u - 0.5) * (t.width + 7)
        const sag = Math.sin(u * Math.PI) * 1.5
        const x = s.p.x + s.n.x * off
        const z = s.p.z + s.n.z * off
        const y = s.p.y + 8.1 - sag
        const scale = 0.85 + rng() * 0.4
        m.compose(new THREE.Vector3(x, y - 0.55, z), q, new THREE.Vector3(scale, scale * 1.18, scale))
        lanterns.setMatrixAt(k, m)
        lanterns.setColorAt(k, col.setHex(palette[Math.floor(rng() * palette.length)]))
        m.compose(new THREE.Vector3(x, y - 0.02, z), q, new THREE.Vector3(scale, 1, scale))
        caps.setMatrixAt(k, m)
        const top = new THREE.Vector3(x, y + 0.06, z)
        if (prev) linePts.push(prev.x, prev.y, prev.z, top.x, top.y, top.z)
        prev = top
        k += 1
      }
    }
    const lineGeo = this.own(new THREE.BufferGeometry())
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePts, 3))
    const lines = new THREE.LineSegments(lineGeo, this.own(new THREE.LineBasicMaterial({ color: 0x8a6a3a, transparent: true, opacity: 0.8 })))
    this.scene.add(lanterns, caps, lines)

    // Potted hoa mai: red pot, dark gnarled trunk, yellow blossom canopy.
    const treeStep = quality === 'low' ? 26 : 17
    const spots: { x: number; y: number; z: number; k: number }[] = []
    for (let i = 5; i < t.count - 3; i += treeStep) {
      const s = t.at(i)
      const side = (i / treeStep) % 2 < 1 ? -1 : 1
      const off = half + 9.6
      const x = s.p.x + s.n.x * side * off
      const z = s.p.z + s.n.z * side * off
      if (!this.clearOfTrack(x, z, half + 6.5)) continue
      spots.push({ x, y: s.p.y, z, k: 0.85 + rng() * 0.5 })
    }
    const pots = new THREE.InstancedMesh(
      this.own(new THREE.CylinderGeometry(0.85, 0.62, 0.95, 10)),
      this.own(new THREE.MeshStandardMaterial({ color: 0xa8231c, roughness: 0.7 })),
      Math.max(1, spots.length)
    )
    const trunks = new THREE.InstancedMesh(
      this.own(new THREE.CylinderGeometry(0.13, 0.3, 2.1, 7)),
      this.own(new THREE.MeshStandardMaterial({ color: 0x3a2a1c, roughness: 0.95 })),
      Math.max(1, spots.length)
    )
    const canopy = new THREE.InstancedMesh(
      this.own(new THREE.IcosahedronGeometry(1.55, 1)),
      this.own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, flatShading: true, emissive: 0x664d00, emissiveIntensity: 0.55 })),
      Math.max(1, spots.length * 2)
    )
    const maiPalette = [0xffd23a, 0xffc233, 0xffe066, 0xffb03a]
    spots.forEach((spot, idx) => {
      m.compose(new THREE.Vector3(spot.x, spot.y + 0.48 * spot.k, spot.z), q, new THREE.Vector3(spot.k, spot.k, spot.k))
      pots.setMatrixAt(idx, m)
      m.compose(
        new THREE.Vector3(spot.x, spot.y + (0.95 + 1.0) * spot.k, spot.z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler((rng() - 0.5) * 0.22, 0, (rng() - 0.5) * 0.22)),
        new THREE.Vector3(spot.k, spot.k, spot.k)
      )
      trunks.setMatrixAt(idx, m)
      m.compose(
        new THREE.Vector3(spot.x, spot.y + 3.6 * spot.k, spot.z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rng() * 6, 0)),
        new THREE.Vector3(spot.k, spot.k * 0.82, spot.k)
      )
      canopy.setMatrixAt(idx * 2, m)
      canopy.setColorAt(idx * 2, col.setHex(maiPalette[Math.floor(rng() * maiPalette.length)]))
      m.compose(
        new THREE.Vector3(spot.x + (rng() - 0.5) * 1.8 * spot.k, spot.y + 4.35 * spot.k, spot.z + (rng() - 0.5) * 1.8 * spot.k),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rng() * 6, 0)),
        new THREE.Vector3(spot.k * 0.62, spot.k * 0.52, spot.k * 0.62)
      )
      canopy.setMatrixAt(idx * 2 + 1, m)
      canopy.setColorAt(idx * 2 + 1, col.setHex(maiPalette[Math.floor(rng() * maiPalette.length)]).lerp(new THREE.Color(0xffffff), 0.25))
    })
    this.scene.add(pots, trunks, canopy)
  }

  private buildDesert(quality: Quality): void {
    const rng = makeRng(60606)
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const e = new THREE.Euler()
    const colour = new THREE.Color()
    // Dunes: flattened spheres in sand shades, near ones low so they never
    // hide the road, far ones tall enough to layer the horizon.
    const duneCount = quality === 'low' ? 90 : quality === 'medium' ? 170 : 260
    const dunes = new THREE.InstancedMesh(
      this.own(new THREE.SphereGeometry(1, 10, 7)),
      this.own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true })),
      duneCount,
    )
    const sandPalette = [0xd9a86a, 0xe4b878, 0xcfa05e, 0xeac088, 0xc2924e]
    for (let i = 0; i < duneCount; i += 1) {
      const far = i % 3 === 0
      const spot = this.roadside(rng, far ? 80 : 34, far ? 200 : 78)
      const want = far ? 55 + rng() * 80 : 14 + rng() * 22
      // Cap the footprint so the flank never crosses the barrier into the
      // drivable band (or onto another bend); height follows the shrink so a
      // capped dune stays a dune, not a spike. Too tight a spot hides it.
      const w = this.decorRadius(spot.x, spot.z, want)
      const h = (far ? 12 + rng() * 20 : 2.5 + rng() * 5) * (w > 0 ? Math.sqrt(w / want) : 0)
      e.set(0, rng() * Math.PI, 0)
      q.setFromEuler(e)
      if (w < 4) {
        m.compose(new THREE.Vector3(spot.x, spot.y - 60, spot.z), q, new THREE.Vector3(0.001, 0.001, 0.001))
        dunes.setMatrixAt(i, m)
        dunes.setColorAt(i, colour.setHex(sandPalette[Math.floor(rng() * sandPalette.length)]))
        rng()
        continue
      }
      m.compose(new THREE.Vector3(spot.x, spot.y - h * 0.35, spot.z), q, new THREE.Vector3(w, h, w * (0.45 + rng() * 0.3)))
      dunes.setMatrixAt(i, m)
      dunes.setColorAt(i, colour.setHex(sandPalette[Math.floor(rng() * sandPalette.length)]))
    }
    dunes.receiveShadow = quality !== 'low'
    this.scene.add(dunes)
    this.registerDecor([{ mesh: dunes, per: 1 }], { drawDist: 680, shadowDist: 0, castShadow: false })
    // Saguaro cacti: a trunk and two bent arms, three instanced meshes sharing
    // one placement list so the arms always meet the trunk.
    const cactusCount = quality === 'low' ? 75 : quality === 'medium' ? 120 : 180
    const cactusMat = this.own(new THREE.MeshStandardMaterial({ color: 0x3e7a4a, roughness: 0.9, flatShading: true }))
    const trunks = new THREE.InstancedMesh(this.own(new THREE.CylinderGeometry(0.32, 0.42, 1, 7)), cactusMat, cactusCount)
    const arms = new THREE.InstancedMesh(this.own(new THREE.CylinderGeometry(0.2, 0.24, 1, 6)), cactusMat, cactusCount * 2)
    trunks.castShadow = arms.castShadow = quality !== 'low'
    for (let i = 0; i < cactusCount; i += 1) {
      const spot = this.roadside(rng, 9, 46)
      // Arms reach ~1 m from the trunk; a spot that cannot keep that clear of
      // every bend (another corner may pass close) grows no cactus.
      const fits = this.decorRadius(spot.x, spot.z, 1.1) >= 1.1
      const h = (2.6 + rng() * 2.6) * (fits ? 1 : 0.001)
      const turn = rng() * Math.PI * 2
      const cos = Math.cos(turn)
      const sin = Math.sin(turn)
      e.set(0, turn, 0)
      q.setFromEuler(e)
      const girth = fits ? 1 : 0.001
      m.compose(new THREE.Vector3(spot.x, spot.y + h / 2, spot.z), q, new THREE.Vector3(girth, h, girth))
      trunks.setMatrixAt(i, m)
      for (let a = 0; a < 2; a += 1) {
        const side = a === 0 ? -1 : 1
        const armH = h * (0.34 + rng() * 0.14)
        const baseY = spot.y + h * (0.42 + rng() * 0.16)
        // The arm rises beside the trunk; a short horizontal stub joins them
        // (folded into the same cylinder by tilting it a touch).
        e.set(side * 0.1, turn, side * 0.06)
        q.setFromEuler(e)
        m.compose(
          new THREE.Vector3(spot.x + cos * side * 0.72, baseY + armH / 2, spot.z - sin * side * 0.72),
          q,
          new THREE.Vector3(girth, armH, girth),
        )
        arms.setMatrixAt(i * 2 + a, m)
      }
    }
    this.scene.add(trunks, arms)
    this.registerDecor(
      [
        { mesh: trunks, per: 1 },
        { mesh: arms, per: 2 },
      ],
      { drawDist: 300, shadowDist: 95, castShadow: quality !== 'low' }
    )
    // Rocks and dry scrub close to the road: near detail sells the speed.
    const scatter = (geo: THREE.BufferGeometry, count: number, near: number, far: number, scale: [number, number], palette: number[]) => {
      const mesh = new THREE.InstancedMesh(geo, this.own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true })), count)
      for (let i = 0; i < count; i += 1) {
        const spot = this.roadside(rng, near, far)
        // Footprint stays outside the barrier band on every bend.
        const k = Math.max(0.001, Math.min(scale[0] + rng() * (scale[1] - scale[0]), this.decorRadius(spot.x, spot.z, scale[1])))
        e.set(rng() * 0.4, rng() * Math.PI * 2, rng() * 0.4)
        q.setFromEuler(e)
        m.compose(new THREE.Vector3(spot.x, spot.y + k * 0.35, spot.z), q, new THREE.Vector3(k, k * (0.6 + rng() * 0.5), k))
        mesh.setMatrixAt(i, m)
        mesh.setColorAt(i, colour.setHex(palette[Math.floor(rng() * palette.length)]))
      }
      mesh.castShadow = quality === 'high'
      this.scene.add(mesh)
      this.registerDecor([{ mesh, per: 1 }], { drawDist: 220, shadowDist: 75, castShadow: quality === 'high' })
    }
    scatter(this.own(new THREE.DodecahedronGeometry(0.9, 0)), quality === 'low' ? 40 : quality === 'medium' ? 90 : 150, 7, 34, [0.5, 2.2], [0xa86a44, 0x8a5636, 0xba7c50, 0x7a4a30])
    scatter(this.own(new THREE.ConeGeometry(0.7, 1.1, 6)), quality === 'low' ? 60 : quality === 'medium' ? 140 : 230, 6.5, 26, [0.6, 1.4], [0xb89a54, 0xa88a48, 0xc4aa66])
    // Mesas on the horizon: flat-topped cylinders in red rock, two layers.
    for (const layer of [
      { count: 14, dist: 790, h: [45, 90] as [number, number], colour: 0xb0704e },
      { count: 10, dist: 1040, h: [90, 160] as [number, number], colour: 0x96626a },
    ]) {
      const mesas = new THREE.InstancedMesh(
        this.own(new THREE.CylinderGeometry(0.72, 1, 1, 9)),
        this.own(new THREE.MeshStandardMaterial({ color: layer.colour, roughness: 1, flatShading: true })),
        layer.count,
      )
      for (let i = 0; i < layer.count; i += 1) {
        const a = (i / layer.count) * Math.PI * 2 + rng() * 0.3
        const h = layer.h[0] + rng() * (layer.h[1] - layer.h[0])
        const r = Math.max(1, this.decorRadius(Math.cos(a) * layer.dist, Math.sin(a) * layer.dist, h * (1.1 + rng() * 0.9)))
        e.set(0, rng() * Math.PI, 0)
        q.setFromEuler(e)
        m.compose(new THREE.Vector3(Math.cos(a) * layer.dist, h / 2 - 8, Math.sin(a) * layer.dist), q, new THREE.Vector3(r, h, r * (0.7 + rng() * 0.4)))
        mesas.setMatrixAt(i, m)
      }
      this.scene.add(mesas)
    }
  }

  /**
   * Đỉnh Tuyết: a pine forest dusted with snow, snow banks along the road,
   * grey rocks, and white peaks ringing the dawn sky. Instanced throughout;
   * the trees thin out on Low so weak phones keep the frame rate.
   */
  private buildSnow(quality: Quality): void {
    const rng = makeRng(112233)
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const e = new THREE.Euler()
    const colour = new THREE.Color()
    // Pines: trunk plus three cone layers, the top one snow-dusted pale.
    const treeCount = quality === 'low' ? 130 : quality === 'medium' ? 260 : 420
    const trunks = new THREE.InstancedMesh(
      this.own(new THREE.CylinderGeometry(0.22, 0.4, 1, 6)),
      this.own(new THREE.MeshStandardMaterial({ color: 0x5a4230, roughness: 1 })),
      treeCount,
    )
    const pineFoliage: FoliageShaderOpts = { flexMin: -0.5, flexMax: 0.5, amplitude: 0.02, translucency: 0.3, alphaMip: true }
    const layers: THREE.InstancedMesh[] = [0, 1, 2].map(
      () =>
        new THREE.InstancedMesh(
          this.own(new THREE.ConeGeometry(1, 1, 8)),
          this.foliageMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true }, pineFoliage),
          treeCount,
        ),
    )
    trunks.castShadow = quality !== 'low'
    for (const layer of layers) layer.castShadow = quality !== 'low'
    const pinePalette = [0x2e5a44, 0x35654c, 0x284f3c, 0x3d7050]
    for (let i = 0; i < treeCount; i += 1) {
      const spot = this.roadside(rng, 10, 62)
      // Canopy radius is h * 0.30; shrink the whole pine if another bend
      // passes close enough for branches to reach the drivable band.
      const wantH = 5.5 + rng() * 5
      const h = Math.max(0.001, Math.min(wantH, this.decorRadius(spot.x, spot.z, wantH * 0.3) / 0.3))
      const turn = rng() * Math.PI * 2
      e.set(0, turn, 0)
      q.setFromEuler(e)
      m.compose(new THREE.Vector3(spot.x, spot.y + h * 0.16, spot.z), q, new THREE.Vector3(1, h * 0.34, 1))
      trunks.setMatrixAt(i, m)
      const tint = pinePalette[Math.floor(rng() * pinePalette.length)]
      const widths = [0.30, 0.23, 0.15]
      const heights = [0.42, 0.38, 0.34]
      const bases = [0.30, 0.52, 0.72]
      for (let l = 0; l < 3; l += 1) {
        const w = h * widths[l]
        const lh = h * heights[l]
        m.compose(new THREE.Vector3(spot.x, spot.y + h * bases[l] + lh / 2, spot.z), q, new THREE.Vector3(w, lh, w))
        layers[l].setMatrixAt(i, m)
        // Snow settles on the upper layers: green below, pale on top.
        layers[l].setColorAt(i, colour.setHex(tint).lerp(new THREE.Color(0xeef4fa), l * 0.34))
      }
    }
    this.scene.add(trunks, ...layers)
    this.registerDecor(
      [{ mesh: trunks, per: 1 }, ...layers.map((mesh) => ({ mesh, per: 1, foliage: true }))],
      { drawDist: 430, shadowDist: 105, castShadow: quality !== 'low', foliage: pineFoliage }
    )
    // Snow banks hugging the road edges and grey rocks through the drifts.
    const bankCount = quality === 'low' ? 70 : quality === 'medium' ? 140 : 220
    const banks = new THREE.InstancedMesh(
      this.own(new THREE.SphereGeometry(1, 9, 6)),
      this.own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true })),
      bankCount,
    )
    for (let i = 0; i < bankCount; i += 1) {
      const spot = this.roadside(rng, 3.2, 7)
      // Same rule as the dunes: the bank's edge stops outside the barrier
      // band, so no car ever drives through a snow mound. Tight spots hide.
      const w = this.decorRadius(spot.x, spot.z, 2.2 + rng() * 4.5)
      e.set(0, rng() * Math.PI, 0)
      q.setFromEuler(e)
      if (w < 1.2) {
        m.compose(new THREE.Vector3(spot.x, spot.y - 60, spot.z), q, new THREE.Vector3(0.001, 0.001, 0.001))
        banks.setMatrixAt(i, m)
        banks.setColorAt(i, colour.setHex([0xf2f6fc, 0xe4ecf4, 0xdce8f4][Math.floor(rng() * 3)]))
        rng()
        continue
      }
      m.compose(new THREE.Vector3(spot.x, spot.y - 0.25, spot.z), q, new THREE.Vector3(w, 0.55 + rng() * 0.7, w * 0.5))
      banks.setMatrixAt(i, m)
      banks.setColorAt(i, colour.setHex([0xf2f6fc, 0xe4ecf4, 0xdce8f4][Math.floor(rng() * 3)]))
    }
    banks.receiveShadow = quality !== 'low'
    this.scene.add(banks)
    this.registerDecor([{ mesh: banks, per: 1 }], { drawDist: 240, shadowDist: 0, castShadow: false })
    const rockCount = quality === 'low' ? 30 : quality === 'medium' ? 70 : 120
    const rocks = new THREE.InstancedMesh(
      this.own(new THREE.DodecahedronGeometry(0.9, 0)),
      this.own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true })),
      rockCount,
    )
    for (let i = 0; i < rockCount; i += 1) {
      const spot = this.roadside(rng, 7, 36)
      const k = Math.max(0.001, Math.min(0.5 + rng() * 1.7, this.decorRadius(spot.x, spot.z, 2.2)))
      e.set(rng() * 0.5, rng() * Math.PI * 2, rng() * 0.5)
      q.setFromEuler(e)
      m.compose(new THREE.Vector3(spot.x, spot.y + k * 0.3, spot.z), q, new THREE.Vector3(k, k * 0.75, k))
      rocks.setMatrixAt(i, m)
      rocks.setColorAt(i, colour.setHex([0x7d8a96, 0x6a7884, 0x93a2ae][Math.floor(rng() * 3)]))
    }
    rocks.castShadow = quality === 'high'
    this.scene.add(rocks)
    this.registerDecor([{ mesh: rocks, per: 1 }], { drawDist: 240, shadowDist: 80, castShadow: quality === 'high' })
    // White peaks ringing the horizon, blue in the dawn shadow.
    for (const layer of [
      { count: 18, dist: 600, h: [90, 170] as [number, number], colour: 0x9ab8d4 },
      { count: 14, dist: 830, h: [180, 310] as [number, number], colour: 0xc4d8ec },
    ]) {
      const peaks = new THREE.InstancedMesh(
        this.own(new THREE.ConeGeometry(1, 1, 7)),
        this.own(new THREE.MeshStandardMaterial({ color: layer.colour, roughness: 1, flatShading: true })),
        layer.count,
      )
      const caps = new THREE.InstancedMesh(
        this.own(new THREE.ConeGeometry(1, 1, 7)),
        this.own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true })),
        layer.count,
      )
      for (let i = 0; i < layer.count; i += 1) {
        const a = (i / layer.count) * Math.PI * 2 + rng() * 0.25
        const h = layer.h[0] + rng() * (layer.h[1] - layer.h[0])
        const x = Math.cos(a) * layer.dist
        const z = Math.sin(a) * layer.dist
        const r = Math.max(1, this.decorRadius(x, z, h * (0.9 + rng() * 0.5)))
        e.set(0, rng() * Math.PI, 0)
        q.setFromEuler(e)
        m.compose(new THREE.Vector3(x, h / 2 - 8, z), q, new THREE.Vector3(r, h, r))
        peaks.setMatrixAt(i, m)
        m.compose(new THREE.Vector3(x, h - 8 - h * 0.15, z), q, new THREE.Vector3(r * 0.32, h * 0.3, r * 0.32))
        caps.setMatrixAt(i, m)
      }
      this.scene.add(peaks, caps)
    }
  }

  /**
   * Di Sản Việt: the lap drives THROUGH four citadel gates standing astride the
   * road (Đoan Môn, Ô Quan Chưởng, Ngọ Môn, Khuê Văn Các), with Tháp Rùa, Nhà thờ
   * Đức Bà, Tháp Phước Duyên and Ponagar beside the road, tube houses, lantern
   * strings, bamboo, a lotus pond and flags filling both sides. Landmark models
   * (3DLabTools, see public/speed/CREDITS.md) lazy-load only on this track; the
   * gates' centre arches were carved wider in the derivative so the full road
   * width passes through, and a brick arch frame lines each cut. The barrier
   * band is unchanged, so bots and collision treat a gate like any straight.
   */
  private buildHeritage(quality: Quality): void {
    const t = this.track
    const half = t.width / 2
    const rng = makeRng(20261229)
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const e = new THREE.Euler()
    const colour = new THREE.Color()
    const generation = this.generation

    interface Gate { file: string; name: string; anchor: [number, number]; width: number; height: number; depth: number; archHalf: number; archH: number }
    const gates: Gate[] = [
      { file: 'doan-mon', name: 'ĐOAN MÔN', anchor: [20, -175], width: 64, height: 32, depth: 23, archHalf: 8.3, archH: 13.4 },
      { file: 'o-quan-chuong', name: 'Ô QUAN CHƯỞNG', anchor: [410, -10], width: 60, height: 40, depth: 23, archHalf: 7.2, archH: 18 },
      { file: 'ngo-mon', name: 'NGỌ MÔN', anchor: [20, 176], width: 72, height: 30, depth: 24, archHalf: 8.6, archH: 12 },
      { file: 'khue-van-cac', name: 'KHUÊ VĂN CÁC', anchor: [-412, -20], width: 48, height: 36, depth: 30, archHalf: 10, archH: 15 },
    ]
    const nearest = (x: number, z: number): number => {
      let best = 0
      let bestD = Infinity
      for (let i = 0; i < t.count; i += 1) {
        const p = t.at(i).p
        const d = (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z)
        if (d < bestD) { bestD = d; best = i }
      }
      return best
    }
    const gateIdx = gates.map((g) => nearest(g.anchor[0], g.anchor[1]))
    const nearGate = (x: number, z: number, r: number): boolean =>
      gates.some((g) => (g.anchor[0] - x) * (g.anchor[0] - x) + (g.anchor[1] - z) * (g.anchor[1] - z) < r * r)

    // Brick arch frames + name boards are procedural and appear at once; the
    // landmark models stream in behind them.
    const brick = this.own(new THREE.MeshStandardMaterial({ color: 0x9a4a38, roughness: 0.9 }))
    gates.forEach((g, gi) => {
      const s = t.at(gateIdx[gi])
      const group = new THREE.Group()
      group.position.set(s.p.x, 0, s.p.z)
      group.rotation.y = Math.atan2(s.t.x, s.t.z)
      for (const side of [-1, 1]) {
        for (const face of [-1, 1]) {
          const pillar = new THREE.Mesh(this.own(new THREE.BoxGeometry(1.6, g.archH, 2.6)), brick)
          pillar.position.set(side * (half + 1.1), g.archH / 2, face * (g.depth / 2 - 0.6))
          pillar.castShadow = pillar.receiveShadow = quality !== 'low'
          group.add(pillar)
        }
      }
      const arch = new THREE.Mesh(this.own(new THREE.TorusGeometry(half + 1.1, 0.85, 8, 24, Math.PI)), brick)
      arch.position.y = g.archH - (half + 1.1) * 0.55
      arch.scale.set(1, 0.62, 1)
      arch.castShadow = quality !== 'low'
      group.add(arch)
      this.scene.add(group)
      // Name board before the gate, on the right verge.
      const before = t.at(gateIdx[gi], -16)
      const canvas = document.createElement('canvas')
      canvas.width = 512
      canvas.height = 128
      const ctx = canvas.getContext('2d')
      if (ctx) {
        ctx.fillStyle = '#7a2e22'
        ctx.fillRect(0, 0, 512, 128)
        ctx.strokeStyle = '#ffd23a'
        ctx.lineWidth = 8
        ctx.strokeRect(10, 10, 492, 108)
        ctx.fillStyle = '#ffe9b0'
        ctx.textAlign = 'center'
        ctx.font = '900 54px system-ui, sans-serif'
        ctx.fillText(g.name, 256, 84)
      }
      const tex = this.own(new THREE.CanvasTexture(canvas))
      tex.colorSpace = THREE.SRGBColorSpace
      const board = new THREE.Mesh(
        this.own(new THREE.PlaneGeometry(11, 2.75)),
        this.own(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, side: THREE.DoubleSide })),
      )
      board.position.set(before.p.x + before.n.x * (half + 8), 3.4, before.p.z + before.n.z * (half + 8))
      board.rotation.y = Math.atan2(-before.t.x, -before.t.z)
      this.scene.add(board)
      const post = new THREE.Mesh(this.own(new THREE.CylinderGeometry(0.14, 0.14, 3.4, 6)), brick)
      post.position.set(board.position.x, 1.7, board.position.z)
      this.scene.add(post)
    })

    // Tube houses both sides. Local axes after `turn`: x = depth toward the
    // road, z = frontage along the road. (The first cut swapped w/d, so signs
    // and windows floated on the side walls.) Detail is all instanced: gabled
    // tile roofs with the gable facing the street, balconies with railings and
    // plants, shopfront glass, awnings, doors, shutters, floor cornices, AC
    // boxes and text signs — about a dozen draw calls for the whole street.
    interface House { x: number; z: number; turn: number; w: number; h: number; d: number; toward: number; nx: number; nz: number; tx: number; tz: number }
    const houses: House[] = []
    const step = quality === 'low' ? 8 : 5
    for (let i = 0; i < t.count; i += step) {
      const s = t.at(i)
      for (const side of [-1, 1]) {
        if (rng() < 0.08) continue
        const off = half + 13.5 + rng() * 6
        const x = s.p.x + s.n.x * side * off
        const z = s.p.z + s.n.z * side * off
        if (nearGate(x, z, 58) || !this.clearOfTrack(x, z, half + 9.5)) continue
        houses.push({
          x, z, turn: Math.atan2(s.t.x, s.t.z),
          w: 6.5 + rng() * 3.5, h: 7.5 + rng() * 8.5, d: 8 + rng() * 4,
          toward: -side, nx: s.n.x, nz: s.n.z, tx: s.t.x, tz: s.t.z,
        })
      }
    }
    const canvasTex = (w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture => {
      const cv = document.createElement('canvas')
      cv.width = w; cv.height = h
      const ctx = cv.getContext('2d')
      if (ctx) draw(ctx)
      const tex = this.own(new THREE.CanvasTexture(cv))
      tex.colorSpace = THREE.SRGBColorSpace
      tex.anisotropy = 4
      return tex
    }
    // Plaster with floor bands + skirting; instance colour tints it per house.
    const plaster = canvasTex(128, 256, (c) => {
      c.fillStyle = '#f4ead6'; c.fillRect(0, 0, 128, 256)
      for (let i = 0; i < 500; i += 1) {
        c.fillStyle = `rgba(120,95,60,${0.03 + Math.random() * 0.05})`
        c.fillRect(Math.random() * 128, Math.random() * 256, 3, 3)
      }
      c.fillStyle = 'rgba(90,70,45,0.35)'
      for (const y of [62, 124, 186]) c.fillRect(0, y, 128, 4)
      // Painted windows: side (party) walls read as lived-in, the road facade
      // gets real geometry on top of these.
      for (const wy of [18, 80, 142]) {
        for (const wx of [14, 52, 90]) {
          c.fillStyle = '#f7f1de'; c.fillRect(wx - 3, wy - 3, 30, 42)
          c.fillStyle = '#33566b'; c.fillRect(wx, wy, 24, 36)
          c.fillStyle = 'rgba(255,255,255,0.35)'; c.fillRect(wx + 3, wy + 3, 7, 30)
          c.fillStyle = 'rgba(20,30,40,0.6)'; c.fillRect(wx + 11, wy, 2, 36)
        }
      }
      c.fillStyle = 'rgba(70,55,40,0.55)'; c.fillRect(0, 238, 128, 18)
    })
    plaster.wrapS = plaster.wrapT = THREE.RepeatWrapping
    // Roof tiles: rows of curved-tile shading.
    const tiles = canvasTex(128, 128, (c) => {
      c.fillStyle = '#f2eadc'; c.fillRect(0, 0, 128, 128)
      for (let x = 0; x < 128; x += 16) {
        const g = c.createLinearGradient(x, 0, x + 16, 0)
        g.addColorStop(0, 'rgba(0,0,0,0.42)'); g.addColorStop(0.5, 'rgba(255,255,255,0.20)'); g.addColorStop(1, 'rgba(0,0,0,0.42)')
        c.fillStyle = g; c.fillRect(x, 0, 16, 128)
      }
      c.fillStyle = 'rgba(0,0,0,0.30)'
      for (let y = 0; y < 128; y += 32) c.fillRect(0, y, 128, 3)
    })
    tiles.wrapS = tiles.wrapT = THREE.RepeatWrapping
    tiles.repeat.set(3, 2)
    // Gabled roof prism: ridge front-to-back, gable facing the street.
    const roofGeo = ((): THREE.BufferGeometry => {
      const A = [-0.5, 0, -0.5], B = [0.5, 0, -0.5], C = [0, 1, -0.5]
      const D = [-0.5, 0, 0.5], E = [0.5, 0, 0.5], F = [0, 1, 0.5]
      const tris = [A, C, F, A, F, D, B, E, F, B, F, C, A, B, C, D, F, E, A, D, E, A, E, B]
      const pos = new Float32Array(tris.flat())
      const uv = new Float32Array(tris.length * 2)
      tris.forEach((v, i) => { uv[i * 2] = v[2] + 0.5; uv[i * 2 + 1] = v[1] })
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
      g.computeVertexNormals()
      return this.own(g)
    })()
    const bodies = new THREE.InstancedMesh(
      this.own(new THREE.BoxGeometry(1, 1, 1)),
      this.own(new THREE.MeshStandardMaterial({ map: plaster, roughness: 0.92 })),
      houses.length,
    )
    const roofs = new THREE.InstancedMesh(
      roofGeo,
      this.own(new THREE.MeshStandardMaterial({ map: tiles, roughness: 0.95 })),
      houses.length,
    )
    const eaves = new THREE.InstancedMesh(
      this.own(new THREE.BoxGeometry(1, 1, 1)),
      this.own(new THREE.MeshStandardMaterial({ color: 0x6e4a34, roughness: 0.9 })),
      houses.length,
    )
    const wallPalette = [0xf2e3c2, 0xe8c9a0, 0xf6ead2, 0xd9e4d0, 0xf0d4b8, 0xe4d8ee, 0xf3cf9e, 0xd7e6ea]
    const roofPalette = [0xe0704f, 0xbb7a4a, 0x93a894, 0xe8845a, 0xb06044]
    const signPalette = [0xd93a2e, 0x1f7a5c, 0xe89a1e, 0x2a5a9c, 0xc94a7a, 0x7a3a9c]
    const front = (h: House, out: number, along: number): [number, number] => [
      h.x + h.nx * h.toward * out + h.tx * along,
      h.z + h.nz * h.toward * out + h.tz * along,
    ]
    houses.forEach((h, i) => {
      e.set(0, h.turn, 0); q.setFromEuler(e)
      m.compose(new THREE.Vector3(h.x, h.h / 2 - 0.3, h.z), q, new THREE.Vector3(h.d, h.h, h.w))
      bodies.setMatrixAt(i, m)
      bodies.setColorAt(i, colour.setHex(wallPalette[Math.floor(rng() * wallPalette.length)]))
      m.compose(new THREE.Vector3(h.x, h.h - 0.45, h.z), q, new THREE.Vector3(h.d + 1.5, 2.9 + rng() * 0.9, h.w + 1.3))
      roofs.setMatrixAt(i, m)
      roofs.setColorAt(i, colour.setHex(roofPalette[Math.floor(rng() * roofPalette.length)]))
      m.compose(new THREE.Vector3(h.x, h.h - 0.55, h.z), q, new THREE.Vector3(h.d + 1.1, 0.32, h.w + 1.1))
      eaves.setMatrixAt(i, m)
    })
    bodies.castShadow = roofs.castShadow = quality !== 'low'
    bodies.receiveShadow = true
    this.scene.add(bodies, roofs, eaves)
    this.registerDecor(
      [{ mesh: bodies, per: 1 }, { mesh: roofs, per: 1 }, { mesh: eaves, per: 1 }],
      { drawDist: 520, shadowDist: 130, castShadow: quality !== 'low' },
    )

    // Text signs, one instanced mesh per shop name.
    const signWords = ['PHỞ BÒ', 'CÀ PHÊ', 'TRÀ ĐÁ', 'BÁNH MÌ', 'CƠM TẤM', 'TẠP HÓA']
    signWords.forEach((word, wi2) => {
      const mine = houses.filter((_, i) => i % signWords.length === wi2)
      if (!mine.length) return
      const bg = ['#c22e22', '#14532d', '#b45309', '#1e40af', '#9d2460', '#5b21b6'][wi2]
      const tex = canvasTex(512, 128, (c) => {
        c.fillStyle = bg; c.fillRect(0, 0, 512, 128)
        c.strokeStyle = '#ffd23a'; c.lineWidth = 7; c.strokeRect(9, 9, 494, 110)
        c.fillStyle = '#fff7dd'; c.textAlign = 'center'
        c.font = '900 62px system-ui, sans-serif'
        c.fillText(word, 256, 88)
      })
      const mesh = new THREE.InstancedMesh(
        this.own(new THREE.BoxGeometry(0.2, 1, 1)),
        this.own(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.65 })),
        mine.length,
      )
      mine.forEach((h, i) => {
        const [sx, sz] = front(h, h.d / 2 + 0.18, 0)
        e.set(0, h.turn, 0); q.setFromEuler(e)
        m.compose(new THREE.Vector3(sx, 4.15, sz), q, new THREE.Vector3(1, 1.45, h.w * 0.84))
        mesh.setMatrixAt(i, m)
      })
      this.scene.add(mesh)
      this.registerDecor([{ mesh, per: 1 }], { drawDist: 420, shadowDist: 0, castShadow: false })
    })

    // Facade detail: windows+frames+shutters, balconies+railings+plants,
    // cornices, shopfront, door, awning, AC. Fixed slots per house, hidden
    // below ground when the house is too short for that floor.
    const FLOORS = 3
    const detailMeshes: { mesh: THREE.InstancedMesh; per: number }[] = []
    const detail = (
      geo: THREE.BufferGeometry, mat: THREE.Material, per: number,
    ): THREE.InstancedMesh => {
      const mesh = new THREE.InstancedMesh(this.own(geo), this.own(mat), houses.length * per)
      this.scene.add(mesh)
      detailMeshes.push({ mesh, per })
      return mesh
    }
    const frames = detail(new THREE.BoxGeometry(0.12, 1.78, 1.42), new THREE.MeshStandardMaterial({ color: 0xf7f1de, roughness: 0.8 }), FLOORS * 3)
    const windows = detail(new THREE.BoxGeometry(0.14, 1.55, 1.18), new THREE.MeshStandardMaterial({ color: 0x2e4a5e, roughness: 0.3, metalness: 0.25 }), FLOORS * 3)
    const shutters = detail(new THREE.BoxGeometry(0.1, 1.6, 0.42), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 }), FLOORS * 6)
    const balconies = detail(new THREE.BoxGeometry(1.5, 0.2, 1), new THREE.MeshStandardMaterial({ color: 0xe8dcc4, roughness: 0.9 }), FLOORS)
    const railings = detail(new THREE.BoxGeometry(0.07, 0.8, 1), new THREE.MeshStandardMaterial({ color: 0x3a4a42, roughness: 0.6, metalness: 0.4 }), FLOORS)
    const plants = detail(new THREE.IcosahedronGeometry(0.42, 1), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true }), FLOORS * 2)
    const cornices = detail(new THREE.BoxGeometry(0.22, 0.24, 1), new THREE.MeshStandardMaterial({ color: 0xf7f1de, roughness: 0.85 }), FLOORS)
    const acs = detail(new THREE.BoxGeometry(0.55, 0.62, 0.85), new THREE.MeshStandardMaterial({ color: 0xd8dde2, roughness: 0.7 }), FLOORS)
    const shopGlass = detail(new THREE.BoxGeometry(0.12, 2.5, 1), new THREE.MeshStandardMaterial({ color: 0x35586a, roughness: 0.25, metalness: 0.3 }), 1)
    const doors = detail(new THREE.BoxGeometry(0.14, 2.7, 1.35), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }), 1)
    const awnings = detail(new THREE.BoxGeometry(2.3, 0.12, 1), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, side: THREE.DoubleSide }), 1)
    const pots = detail(new THREE.CylinderGeometry(0.34, 0.26, 0.55, 8), new THREE.MeshStandardMaterial({ color: 0xa85438, roughness: 0.9 }), 2)
    const put = (
      mesh: THREE.InstancedMesh, idx: number, h: House, out: number, along: number, y: number,
      sx: number, sy: number, sz: number, tilt = 0,
    ): void => {
      const [px, pz] = front(h, out, along)
      e.set(0, h.turn, tilt * h.toward, 'YZX'); q.setFromEuler(e)
      m.compose(new THREE.Vector3(px, y, pz), q, new THREE.Vector3(sx, sy, sz))
      mesh.setMatrixAt(idx, m)
    }
    houses.forEach((h, hi) => {
      const shutterCol = signPalette[Math.floor(rng() * signPalette.length)]
      for (let floor = 0; floor < FLOORS; floor += 1) {
        const y = 5.9 + floor * 3.05
        const live = y < h.h - 0.9
        const yy = live ? y : -6
        for (let col = -1; col <= 1; col += 1) {
          const along = col * h.w * 0.29
          const wi = hi * FLOORS * 3 + floor * 3 + (col + 1)
          put(frames, wi, h, h.d / 2 + 0.05, along, yy, 1, 1, 1)
          put(windows, wi, h, h.d / 2 + 0.09, along, yy, 1, 1, 1)
          for (const sd of [-1, 1]) {
            const si = hi * FLOORS * 6 + floor * 6 + (col + 1) * 2 + (sd + 1) / 2
            put(shutters, si, h, h.d / 2 + 0.07, along + sd * 0.86, yy, 1, 1, 1)
            shutters.setColorAt(si, colour.setHex(shutterCol))
          }
        }
        const bi = hi * FLOORS + floor
        put(balconies, bi, h, h.d / 2 + 0.72, 0, live ? y - 1.05 : -6, 1, 1, h.w * 0.88)
        put(railings, bi, h, h.d / 2 + 1.42, 0, live ? y - 0.55 : -6, 1, 1, h.w * 0.88)
        put(cornices, bi, h, h.d / 2 + 0.08, 0, live ? y + 1.28 : -6, 1, 1, h.w * 0.97)
        put(acs, bi, h, h.d / 2 + 0.3, h.w * 0.38, live && rng() < 0.75 ? y - 0.4 : -6, 1, 1, 1)
        for (let pi = 0; pi < 2; pi += 1) {
          const idx = hi * FLOORS * 2 + floor * 2 + pi
          put(plants, idx, h, h.d / 2 + 1.05, (pi ? 1 : -1) * h.w * 0.34, live ? y - 0.55 : -6, 1, 0.85, 1)
          plants.setColorAt(idx, colour.setHex([0x4c9440, 0x5da84e, 0xe86a9a, 0x3e7a3a][Math.floor(rng() * 4)]))
        }
      }
      put(shopGlass, hi, h, h.d / 2 + 0.07, -h.w * 0.14, 1.55, 1, 1, h.w * 0.52)
      put(doors, hi, h, h.d / 2 + 0.08, h.w * 0.32, 1.35, 1, 1, 1)
      doors.setColorAt(hi, colour.setHex([0x7a3a26, 0x1f5c46, 0x2a4a7a, 0x8a2e2e][Math.floor(rng() * 4)]))
      put(awnings, hi, h, h.d / 2 + 1.05, -h.w * 0.05, 3.15, 1, 1, h.w * 0.86, 0.42)
      awnings.setColorAt(hi, colour.setHex(signPalette[Math.floor(rng() * signPalette.length)]))
      for (let pi = 0; pi < 2; pi += 1) {
        put(pots, hi * 2 + pi, h, h.d / 2 + 0.75, (pi ? 1 : -1) * h.w * 0.42, 0.28, 1, 1, 1)
      }
    })

    // Register only now: the LOD system snapshots instance matrices, so
    // registering before `put` would snapshot zeroes and erase the detail.
    for (const d of detailMeshes) {
      this.registerDecor([{ mesh: d.mesh, per: d.per }], { drawDist: 420, shadowDist: 0, castShadow: false })
    }

    // Lantern strings sagging across the road between the gates.
    const lanternSpots: { x: number; y: number; z: number }[] = []
    for (let i = 20; i < t.count; i += 34) {
      const s = t.at(i)
      if (nearGate(s.p.x, s.p.z, 46)) continue
      for (let k = 0; k <= 8; k += 1) {
        const u = k / 8
        const off = (u - 0.5) * (t.width + 13)
        lanternSpots.push({
          x: s.p.x + s.n.x * off,
          y: 9.5 - Math.sin(u * Math.PI) * 1.7,
          z: s.p.z + s.n.z * off,
        })
      }
    }
    const lanterns = new THREE.InstancedMesh(
      this.own(new THREE.SphereGeometry(0.55, 10, 8)),
      this.own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 })),
      lanternSpots.length,
    )
    const lanternPalette = [0xe03a2f, 0xffb03a, 0xff5a8a, 0xffd23a, 0x3aa86a]
    lanternSpots.forEach((p, i) => {
      m.compose(new THREE.Vector3(p.x, p.y, p.z), q.identity(), new THREE.Vector3(1, 0.82, 1))
      lanterns.setMatrixAt(i, m)
      lanterns.setColorAt(i, colour.setHex(lanternPalette[i % lanternPalette.length]))
    })
    this.scene.add(lanterns)
    this.registerDecor([{ mesh: lanterns, per: 1 }], { drawDist: 340, shadowDist: 0, castShadow: false })

    // Bamboo: clustered culms with node rings and drooping lanceolate leaf
    // sprays — not a cone on a stick (that read as pine). One instanced mesh
    // for culms, one for all leaf sprays.
    const clusterCount = quality === 'low' ? 26 : 48
    const culmsPer = 7
    const culmTotal = clusterCount * culmsPer
    const bambooTex = canvasTex(32, 128, (c) => {
      const g = c.createLinearGradient(0, 0, 32, 0)
      g.addColorStop(0, '#3e7a34'); g.addColorStop(0.45, '#7ab85e'); g.addColorStop(1, '#356b2c')
      c.fillStyle = g; c.fillRect(0, 0, 32, 128)
      c.fillStyle = 'rgba(240,245,210,0.85)'
      for (let y = 0; y < 128; y += 32) c.fillRect(0, y, 32, 4)
      c.fillStyle = 'rgba(30,60,25,0.5)'
      for (let y = 4; y < 128; y += 32) c.fillRect(0, y, 32, 2)
    })
    bambooTex.wrapS = bambooTex.wrapT = THREE.RepeatWrapping
    bambooTex.repeat.set(1, 5)
    const culms = new THREE.InstancedMesh(
      this.own(new THREE.CylinderGeometry(0.07, 0.12, 1, 6)),
      this.own(new THREE.MeshStandardMaterial({ map: bambooTex, roughness: 0.8 })),
      culmTotal,
    )
    // Leaf spray: tapered plane, bent down toward the tip, origin at the base.
    const sprayGeo = ((): THREE.BufferGeometry => {
      const seg = 5
      const pos: number[] = []
      const idx: number[] = []
      for (let i = 0; i <= seg; i += 1) {
        const u = i / seg
        const wdt = 0.34 * Math.sin(Math.PI * Math.min(1, u * 1.15)) + 0.015
        pos.push(u * 2.3, -u * u * 0.85, -wdt, u * 2.3, -u * u * 0.85 + 0.07, 0, u * 2.3, -u * u * 0.85, wdt)
        if (i < seg) {
          const a = i * 3
          idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5)
        }
      }
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3))
      g.setIndex(idx)
      g.computeVertexNormals()
      return this.own(g)
    })()
    const spraysPer = 5
    const sprays = new THREE.InstancedMesh(
      sprayGeo,
      this.own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, side: THREE.DoubleSide, flatShading: true })),
      culmTotal * spraysPer,
    )
    let ci = 0
    for (let cIdx = 0; cIdx < clusterCount; cIdx += 1) {
      const spot = this.roadside(rng, 7, 30)
      const fits = this.decorRadius(spot.x, spot.z, 2.2) >= 2.2 && !nearGate(spot.x, spot.z, 42)
      for (let k = 0; k < culmsPer; k += 1) {
        const a = rng() * Math.PI * 2
        const r = rng() * 1.5
        const x = spot.x + Math.cos(a) * r
        const z = spot.z + Math.sin(a) * r
        const h = fits ? 7 + rng() * 4.5 : 0.001
        const leanX = (rng() - 0.5) * 0.16
        const leanZ = (rng() - 0.5) * 0.16
        e.set(leanX, rng() * 6, leanZ); q.setFromEuler(e)
        m.compose(new THREE.Vector3(x, h / 2 - 0.3, z), q, new THREE.Vector3(1, h, 1))
        culms.setMatrixAt(ci, m)
        for (let sp = 0; sp < spraysPer; sp += 1) {
          const u = 0.45 + (sp / spraysPer) * 0.55
          const yaw = rng() * Math.PI * 2
          const droop = 0.25 + rng() * 0.55
          e.set(0, yaw, -droop, 'YZX'); q.setFromEuler(e)
          const k2 = fits ? 0.8 + rng() * 0.55 : 0.001
          m.compose(
            new THREE.Vector3(x + leanZ * h * u, h * u - 0.3, z - leanX * h * u),
            q, new THREE.Vector3(k2, k2, k2),
          )
          const si = ci * spraysPer + sp
          sprays.setMatrixAt(si, m)
          sprays.setColorAt(si, colour.setHex([0x4c9440, 0x5da84e, 0x6ab85a, 0x3e7a3a][Math.floor(rng() * 4)]))
        }
        ci += 1
      }
    }
    culms.castShadow = sprays.castShadow = quality === 'high'
    this.scene.add(culms, sprays)
    this.registerDecor([{ mesh: culms, per: culmsPer }, { mesh: sprays, per: culmsPer * spraysPer }], { drawDist: 300, shadowDist: 80, castShadow: quality === 'high' })

    const flagSpots: { x: number; z: number; turn: number }[] = []
    for (let i = 8; i < t.count; i += 18) {
      const s = t.at(i)
      for (const side of [-1, 1]) {
        const x = s.p.x + s.n.x * side * (half + 6.2)
        const z = s.p.z + s.n.z * side * (half + 6.2)
        if (!nearGate(x, z, 34)) flagSpots.push({ x, z, turn: Math.atan2(s.t.x, s.t.z) })
      }
    }
    const poles = new THREE.InstancedMesh(
      this.own(new THREE.CylinderGeometry(0.07, 0.07, 7, 5)),
      this.own(new THREE.MeshStandardMaterial({ color: 0xe8e2d4, roughness: 0.6 })),
      flagSpots.length,
    )
    const flags = new THREE.InstancedMesh(
      this.own(new THREE.PlaneGeometry(2.4, 1.6)),
      this.own(new THREE.MeshStandardMaterial({ color: 0xd92b20, roughness: 0.75, side: THREE.DoubleSide })),
      flagSpots.length,
    )
    flagSpots.forEach((p, i) => {
      m.compose(new THREE.Vector3(p.x, 3.5, p.z), q.identity(), new THREE.Vector3(1, 1, 1))
      poles.setMatrixAt(i, m)
      e.set(0, p.turn, 0); q.setFromEuler(e)
      m.compose(new THREE.Vector3(p.x, 6.1, p.z), q, new THREE.Vector3(1, 1, 1))
      flags.setMatrixAt(i, m)
    })
    this.scene.add(poles, flags)
    this.registerDecor([{ mesh: poles, per: 1 }, { mesh: flags, per: 1 }], { drawDist: 320, shadowDist: 0, castShadow: false })

    // Lotus pond in the middle of the loop, Tháp Rùa on its island (model below).
    const pond = new THREE.Mesh(
      this.own(new THREE.CircleGeometry(88, 40)),
      this.own(new THREE.MeshStandardMaterial({ color: 0x2e7a72, roughness: 0.18, metalness: 0.25 })),
    )
    pond.rotation.x = -Math.PI / 2
    pond.position.set(0, -0.15, 0)
    pond.receiveShadow = true
    this.scene.add(pond)
    const lotusCount = quality === 'low' ? 90 : 180
    const pads = new THREE.InstancedMesh(
      this.own(new THREE.CircleGeometry(1.1, 8)),
      this.own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, side: THREE.DoubleSide })),
      lotusCount,
    )
    const blooms = new THREE.InstancedMesh(
      this.own(new THREE.ConeGeometry(0.42, 0.9, 7)),
      this.own(new THREE.MeshStandardMaterial({ color: 0xff8ab5, roughness: 0.7, flatShading: true })),
      lotusCount,
    )
    for (let i = 0; i < lotusCount; i += 1) {
      const a = rng() * Math.PI * 2
      const r = 18 + rng() * 64
      const x = Math.cos(a) * r
      const z = Math.sin(a) * r * 0.82
      e.set(-Math.PI / 2, 0, rng() * 6); q.setFromEuler(e)
      const k = 0.7 + rng() * 1.1
      m.compose(new THREE.Vector3(x, 0.02, z), q, new THREE.Vector3(k, k, k))
      pads.setMatrixAt(i, m)
      pads.setColorAt(i, colour.setHex([0x3e8a4a, 0x4c9a52, 0x357a42][Math.floor(rng() * 3)]))
      const bloom = rng() < 0.45
      m.compose(new THREE.Vector3(x, bloom ? 0.55 : -2, z), q.identity(), new THREE.Vector3(1, 1, 1))
      blooms.setMatrixAt(i, m)
    }
    this.scene.add(pads, blooms)

    // Landmark models, lazy: gates astride the road, towers beside it.
    interface Landmark { file: string; x: number; z: number; turn: number; width: number; height: number; depth: number }
    const landmarks: Landmark[] = gates.map((g, gi) => {
      const s = t.at(gateIdx[gi])
      return { file: g.file, x: s.p.x, z: s.p.z, turn: Math.atan2(s.t.x, s.t.z), width: g.width, height: g.height, depth: g.depth }
    })
    landmarks.push(
      { file: 'thap-rua', x: 0, z: 0, turn: 0.6, width: 17, height: 28, depth: 15 },
      { file: 'nha-tho-duc-ba', x: 238, z: 92, turn: -2.2, width: 34, height: 44, depth: 43 },
      { file: 'thap-phuoc-duyen', x: -238, z: 92, turn: 2.2, width: 16, height: 36, depth: 15 },
      { file: 'ponagar', x: -238, z: -92, turn: 0.9, width: 20, height: 34, depth: 24 },
    )
    const loader = new GLTFLoader()
    loader.setMeshoptDecoder(MeshoptDecoder)
    for (const lm of landmarks) {
      loader.loadAsync(`${import.meta.env.BASE_URL}speed/props/heritage/${lm.file}.glb`).then((gltf) => {
        if (this.disposed || generation !== this.generation) return
        const box = new THREE.Box3().setFromObject(gltf.scene)
        const size = box.getSize(new THREE.Vector3())
        const centre = box.getCenter(new THREE.Vector3())
        const wrap = new THREE.Group()
        gltf.scene.position.set(-centre.x, -box.min.y, -centre.z)
        gltf.scene.scale.set(lm.width / size.x, lm.height / size.y, lm.depth / size.z)
        // Scale about the ground centre: shift the inner scene by the scaled offsets.
        gltf.scene.position.multiply(gltf.scene.scale)
        gltf.scene.traverse((o) => {
          const mesh = o as THREE.Mesh
          if (mesh.isMesh) {
            mesh.castShadow = quality !== 'low'
            mesh.receiveShadow = true
            this.own(mesh.geometry)
            const mat = mesh.material as THREE.Material
            this.own(mat)
          }
        })
        wrap.add(gltf.scene)
        wrap.position.set(lm.x, -0.25, lm.z)
        wrap.rotation.y = lm.turn
        this.scene.add(wrap)
      }).catch(() => { /* a missing landmark leaves its plaza empty, never a crash */ })
    }
  }

  /**
   * Phố Cổ: a daylight old-quarter street. Tube houses crowd both pavements
   * (facades ~6.6 m past the road edge, so the street canyon is narrow even
   * though the collision barrier face is the usual 4.94 m past the edge),
   * with painted Vietnamese shop signs, blade signs, balconies, awnings and
   * AC boxes; market stalls, parked motorbikes and Bob-built cyclos fill the
   * pavement behind a continuous brick planter line that stands exactly on
   * the barrier face, so what you see is what stops the car. Bàng trees,
   * power poles with sagging wires, lantern strings and street-name boards
   * at the square corners finish it. Everything instanced except the cyclo
   * GLB clones; every decor footprint stays behind the planter.
   */
  private buildOldQuarter(quality: Quality): void {
    const t = this.track
    const half = t.width / 2
    const rng = makeRng(20261231)
    const generation = this.generation
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const e = new THREE.Euler()
    const colour = new THREE.Color()
    const box = this.own(new THREE.BoxGeometry(1, 1, 1))

    // Pavements from the kerb to the facades, warm concrete slabs.
    const paveTex = this.own(noiseTexture('#9a8a72', ['#8a7a62', '#aa9a80', '#7d6e58'], 3600))
    paveTex.repeat.set(2, 60)
    const paveMat = this.own(new THREE.MeshStandardMaterial({ map: paveTex, roughness: 0.92, side: THREE.DoubleSide }))
    for (const side of [-1, 1]) {
      const pts = Array.from({ length: t.count }, (_, i) => {
        const s = t.at(i)
        const a = s.p.clone().addScaledVector(s.n, side * (half + 1.55)).setY(0.045)
        const b = s.p.clone().addScaledVector(s.n, side * (half + 8.4)).setY(0.045)
        return side < 0 ? { l: b, r: a } : { l: a, r: b }
      })
      const pave = new THREE.Mesh(this.own(ribbon(pts, () => new THREE.Color(0xffffff))), paveMat)
      pave.receiveShadow = true
      this.scene.add(pave)
    }
    // The planter barrier: a brick band with a hedge top, its road face on the
    // collision face (half + 4.94). Stalls, bikes and cyclos stand behind it.
    const brickMat = this.own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }))
    const hedgeMat = this.own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }))
    for (const side of [-1, 1]) {
      const band = (offIn: number, offOut: number, yIn: number, yOut: number, mat: THREE.Material, col: (i: number) => THREE.Color) => {
        const pts = Array.from({ length: t.count }, (_, i) => {
          const s = t.at(i)
          const a = s.p.clone().addScaledVector(s.n, side * offIn).setY(yIn)
          const b = s.p.clone().addScaledVector(s.n, side * offOut).setY(yOut)
          return side < 0 ? { l: b, r: a } : { l: a, r: b }
        })
        const mesh = new THREE.Mesh(this.own(ribbon(pts, col)), mat)
        mesh.receiveShadow = true
        this.scene.add(mesh)
      }
      const brickCol = (i: number) => new THREE.Color(Math.floor(i / 3) % 2 ? 0xa85438 : 0x9a4a34)
      band(half + 4.94, half + 4.94, 0.02, 0.52, brickMat, brickCol) // road face
      band(half + 4.94, half + 5.42, 0.52, 0.52, brickMat, () => new THREE.Color(0xc9b18c)) // cap
      band(half + 5.42, half + 5.42, 0.52, 0.02, brickMat, brickCol) // pavement face
      band(half + 4.98, half + 5.38, 0.52, 0.8, hedgeMat, (i) => new THREE.Color(i % 2 ? 0x4c7a3a : 0x5d8a44))
      band(half + 5.38, half + 5.38, 0.8, 0.52, hedgeMat, () => new THREE.Color(0x446e34))
    }

    // Flower dots along the hedge so the barrier line reads planted, not painted.
    const flowerSpots: { x: number; z: number }[] = []
    for (let i = 2; i < t.count; i += 3) {
      const s = t.at(i)
      for (const side of [-1, 1]) {
        flowerSpots.push({ x: s.p.x + s.n.x * side * (half + 5.18), z: s.p.z + s.n.z * side * (half + 5.18) })
      }
    }
    const flowers = new THREE.InstancedMesh(
      this.own(new THREE.IcosahedronGeometry(0.13, 0)),
      this.own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, flatShading: true })),
      flowerSpots.length,
    )
    flowerSpots.forEach((spot, k) => {
      m.compose(new THREE.Vector3(spot.x, 0.84, spot.z), q.identity(), new THREE.Vector3(1, 0.8, 1))
      flowers.setMatrixAt(k, m)
      flowers.setColorAt(k, colour.setHex([0xe84a6a, 0xffd23a, 0xff8fb8, 0xf7ead0][k % 4]))
    })
    this.scene.add(flowers)

    // ---- tube houses, front row + a taller back row for depth ----
    interface House { x: number; z: number; turn: number; w: number; h: number; d: number; toward: number; nx: number; nz: number; tx: number; tz: number; front: boolean; variant: number; roofStyle: number; seed: number }
    const houses: House[] = []
    const rows = quality === 'low'
      ? [{ step: 3, front: true }, { step: 6, front: false }]
      : quality === 'medium'
        ? [{ step: 2, front: true }, { step: 5, front: false }]
        : [{ step: 2, front: true }, { step: 4, front: false }]
    for (const row of rows) {
      for (let i = 0; i < t.count; i += row.step) {
        const s = t.at(i)
        for (const side of [-1, 1]) {
          if (row.front && rng() < 0.03) continue // an alley mouth now and then
          const w = row.front ? 5.1 + rng() * 3.4 : 8 + rng() * 7
          const d = row.front ? 8.5 + rng() * 4 : 11 + rng() * 6
          // Discrete floor counts break the old continuous roofline: a
          // two-storey shophouse can sit beside a five-storey tube house.
          const floors = row.front ? 2 + Math.floor(Math.pow(rng(), 1.25) * 4) : 4 + Math.floor(rng() * 5)
          const h = row.front ? 3.9 + floors * 3.05 + rng() * 0.55 : 5 + floors * 3.05 + rng() * 0.8
          const facade = row.front ? half + 6.55 + rng() * 1.7 : half + 20 + rng() * 9
          const off = facade + d / 2
          const x = s.p.x + s.n.x * side * off
          const z = s.p.z + s.n.z * side * off
          // Never crowd another leg of the street: corners stay open so the
          // square turn and its crosswalk read on approach.
          if (!this.clearOfTrack(x, z, half + (row.front ? 8.6 : 15))) continue
          houses.push({
            x, z, turn: Math.atan2(s.t.x, s.t.z), w, h, d,
            toward: -side, nx: s.n.x, nz: s.n.z, tx: s.t.x, tz: s.t.z, front: row.front, variant: Math.floor(rng() * 4), roofStyle: rng() < 0.34 ? 1 : rng() < 0.72 ? 0 : 2, seed: rng(),
          })
        }
      }
    }
    const canvasTex = (w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture => {
      const cv = document.createElement('canvas')
      cv.width = w
      cv.height = h
      const ctx = cv.getContext('2d')
      if (ctx) draw(ctx)
      const tex = this.own(new THREE.CanvasTexture(cv))
      tex.colorSpace = THREE.SRGBColorSpace
      tex.anisotropy = 4
      return tex
    }
    // Four plaster families (window rhythm, shopfront, weathering) so the
    // street does not read as one texture stamped down both pavements.
    // Near-white bases let the instance colour carry each house's paint.
    const makePlaster = (variant: number): THREE.CanvasTexture => {
      const tex = canvasTex(128, 256, (c) => {
        c.fillStyle = ['#f6ecd6', '#f1e7d2', '#eef0e2', '#f7e9dc'][variant]
        c.fillRect(0, 0, 128, 256)
        for (let i = 0; i < 900; i += 1) {
          c.fillStyle = `rgba(120,92,50,${0.025 + rng() * 0.075})`
          c.fillRect(rng() * 128, rng() * 256, 2 + rng() * 4, 2 + rng() * 3)
        }
        // Rain streaks and patched plaster, heavier on the older variants.
        for (let i = 0; i < 5 + variant * 3; i += 1) {
          const x = rng() * 124
          c.fillStyle = `rgba(92,72,44,${0.05 + rng() * 0.09})`
          c.fillRect(x, rng() * 90, 2 + rng() * 3, 45 + rng() * 110)
        }
        for (let i = 0; i < variant + 1; i += 1) {
          c.fillStyle = 'rgba(255,252,240,0.35)'
          c.fillRect(rng() * 96, 20 + rng() * 150, 18 + rng() * 22, 12 + rng() * 20)
        }
        c.fillStyle = 'rgba(100,75,45,0.32)'
        for (const y of [58, 116, 174]) c.fillRect(0, y + (variant % 2) * 3, 128, 4)
        const cols = variant === 1 ? [18, 76] : variant === 3 ? [44] : [12, 50, 88]
        const ww = variant === 1 ? 34 : variant === 3 ? 40 : 24
        for (const wy of [14, 72, 130]) {
          for (const wx of cols) {
            c.fillStyle = '#fbf4e0'
            c.fillRect(wx - 3, wy - 3, ww + 6, 40)
            c.fillStyle = ['#2e4a5e', '#24383e', '#38566a', '#2c4438'][variant]
            c.fillRect(wx, wy, ww, 34)
            c.fillStyle = 'rgba(255,255,255,0.38)'
            c.fillRect(wx + 3, wy + 3, 6, 28)
            c.fillStyle = 'rgba(20,30,40,0.55)'
            c.fillRect(wx + ww / 2 - 1, wy, 2, 34)
            if (variant === 2) { c.fillStyle = 'rgba(70,52,30,0.5)'; c.fillRect(wx - 3, wy + 36, ww + 6, 3) }
          }
        }
        c.fillStyle = ['#4a3826', '#33413a', '#51362a', '#3c3648'][variant]
        c.fillRect(0, 196, 128, 60)
        c.fillStyle = ['#7a5c3a', '#5d7466', '#96604a', '#6a6284'][variant]
        for (let x = 6; x < 128; x += variant === 1 ? 32 : 24) c.fillRect(x, 204, variant === 1 ? 22 : 16, 44)
        c.fillStyle = 'rgba(255,240,200,0.25)'
        c.fillRect(0, 196, 128, 6)
      })
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping
      return tex
    }
    const plasters = [0, 1, 2, 3].map(makePlaster)
    const plaster = plasters[0]
    const tiles = canvasTex(128, 128, (c) => {
      c.fillStyle = '#f2eadc'
      c.fillRect(0, 0, 128, 128)
      for (let x = 0; x < 128; x += 16) {
        const g = c.createLinearGradient(x, 0, x + 16, 0)
        g.addColorStop(0, 'rgba(0,0,0,0.42)')
        g.addColorStop(0.5, 'rgba(255,255,255,0.2)')
        g.addColorStop(1, 'rgba(0,0,0,0.42)')
        c.fillStyle = g
        c.fillRect(x, 0, 16, 128)
      }
      c.fillStyle = 'rgba(0,0,0,0.3)'
      for (let y = 0; y < 128; y += 32) c.fillRect(0, y, 128, 3)
    })
    tiles.wrapS = tiles.wrapT = THREE.RepeatWrapping
    tiles.repeat.set(3, 2)
    // Gabled roof prism, ridge front-to-back, gable facing the street.
    const roofGeo = ((): THREE.BufferGeometry => {
      const A = [-0.5, 0, -0.5], B = [0.5, 0, -0.5], C = [0, 1, -0.5]
      const D = [-0.5, 0, 0.5], E = [0.5, 0, 0.5], F = [0, 1, 0.5]
      const tris = [A, C, F, A, F, D, B, E, F, B, F, C, A, B, C, D, F, E, A, D, E, A, E, B]
      const pos = new Float32Array(tris.flat())
      const uv = new Float32Array(tris.length * 2)
      tris.forEach((v, i) => { uv[i * 2] = v[2] + 0.5; uv[i * 2 + 1] = v[1] })
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
      g.computeVertexNormals()
      return this.own(g)
    })()
    const roofs = new THREE.InstancedMesh(roofGeo, this.own(new THREE.MeshStandardMaterial({ map: tiles, roughness: 0.95 })), houses.length)
    const eaves = new THREE.InstancedMesh(box, this.own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 })), houses.length)
    // Wider, quieter paint range: ochre still leads, but mint, dusty blue,
    // rose and grey shophouses now break the yellow wall.
    const wallPalette = [0xecc987, 0xe2b95e, 0xf6ead2, 0xd99a5a, 0xe6d7b8, 0xd97a58, 0x9fc49a, 0x8fb8c2, 0xe0a898, 0xcfc4ae, 0xb89a72, 0xf2dfae, 0xa8b89a, 0xd8b878]
    const roofPalette = [0xc95f3e, 0xa85438, 0x8a8a7a, 0xd97a4a, 0x9a6a4a, 0x6e7a72, 0xb86a4e]
    const eavePalette = [0x6e4a34, 0x54604e, 0x7a5a3a, 0x8a6a52]
    const front = (h: House, out: number, along: number): [number, number] => [
      h.x + h.nx * h.toward * out + h.tx * along,
      h.z + h.nz * h.toward * out + h.tz * along,
    ]
    houses.forEach((h, i) => {
      e.set(0, h.turn, 0)
      q.setFromEuler(e)
      if (h.roofStyle === 1) {
        // Flat roof with a parapet lip (the eave slab): no tile prism.
        m.compose(new THREE.Vector3(h.x, -8, h.z), q, new THREE.Vector3(0.01, 0.01, 0.01))
        roofs.setMatrixAt(i, m)
        m.compose(new THREE.Vector3(h.x, h.h - 0.32, h.z), q, new THREE.Vector3(h.d + 0.55, 0.62, h.w + 0.55))
        eaves.setMatrixAt(i, m)
      } else if (h.roofStyle === 2) {
        // Set-back roof terrace: smaller, lower prism behind the facade.
        const [rx, rz] = front(h, -1.15, 0)
        m.compose(new THREE.Vector3(rx, h.h - 0.42, rz), q, new THREE.Vector3(h.d * 0.72, 1.35 + h.seed * 0.5, h.w * 0.82))
        roofs.setMatrixAt(i, m)
        m.compose(new THREE.Vector3(h.x, h.h - 0.55, h.z), q, new THREE.Vector3(h.d + 0.8, 0.22, h.w + 0.8))
        eaves.setMatrixAt(i, m)
      } else {
        m.compose(new THREE.Vector3(h.x, h.h - 0.45, h.z), q, new THREE.Vector3(h.d + 1.4, 1.8 + h.seed * 1.15, h.w + 1.2))
        roofs.setMatrixAt(i, m)
        m.compose(new THREE.Vector3(h.x, h.h - 0.55, h.z), q, new THREE.Vector3(h.d + 1.0, 0.22, h.w + 1.0))
        eaves.setMatrixAt(i, m)
      }
      roofs.setColorAt(i, colour.setHex(roofPalette[Math.floor(rng() * roofPalette.length)]))
      eaves.setColorAt(i, colour.setHex(eavePalette[Math.floor(rng() * eavePalette.length)]))
    })
    roofs.castShadow = quality !== 'low'
    this.scene.add(roofs, eaves)
    this.registerDecor(
      [{ mesh: roofs, per: 1 }, { mesh: eaves, per: 1 }],
      { drawDist: 560, shadowDist: 140, castShadow: quality !== 'low' },
    )
    // One instanced mesh per plaster family.
    plasters.forEach((tex, variant) => {
      const mine = houses.filter((h) => h.variant === variant)
      if (!mine.length) return
      const bodies = new THREE.InstancedMesh(box, this.own(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92 })), mine.length)
      mine.forEach((h, i) => {
        e.set(0, h.turn, 0)
        q.setFromEuler(e)
        m.compose(new THREE.Vector3(h.x, h.h / 2 - 0.3, h.z), q, new THREE.Vector3(h.d, h.h, h.w))
        bodies.setMatrixAt(i, m)
        bodies.setColorAt(i, colour.setHex(wallPalette[Math.floor(rng() * wallPalette.length)]))
      })
      bodies.receiveShadow = true
      this.scene.add(bodies)
      this.registerDecor([{ mesh: bodies, per: 1 }], { drawDist: 560, shadowDist: 140, castShadow: quality !== 'low' })
    })
    const frontHouses = houses.filter((h) => h.front)

    // Painted shop signs flat on the facade + blade signs over the pavement.
    const signWords: [string, string][] = [
      ['PHỞ BÒ', '#c22e22'], ['CÀ PHÊ', '#14532d'], ['BÁNH MÌ', '#b45309'], ['TẠP HÓA', '#1e5a6a'],
      ['TRÀ ĐÁ', '#1f4a5a'], ['CƠM TẤM', '#8a3a1e'], ['SỬA XE', '#333a44'], ['BÚN CHẢ', '#4a5a1e'],
      ['SINH TỐ', '#9d2460'], ['HỦ TIẾU', '#5b21b6'], ['CHÈ NGỌT', '#0f7a5c'], ['HOA TƯƠI', '#c94a7a'],
    ]
    const signTex = (word: string, bg: string): THREE.CanvasTexture => canvasTex(512, 128, (c) => {
      c.fillStyle = bg
      c.fillRect(0, 0, 512, 128)
      c.strokeStyle = '#ffd23a'
      c.lineWidth = 7
      c.strokeRect(9, 9, 494, 110)
      c.fillStyle = '#fff7dd'
      c.textAlign = 'center'
      c.font = `900 ${word.length > 7 ? 56 : 66}px system-ui, sans-serif`
      c.fillText(word, 256, 88)
    })
    signWords.forEach(([word, bg], wi) => {
      const mine = frontHouses.filter((h) => Math.abs(Math.round(h.x * 0.37 + h.z * 0.73)) % signWords.length === wi)
      if (!mine.length) return
      const mesh = new THREE.InstancedMesh(
        this.own(new THREE.BoxGeometry(0.18, 1, 1)),
        this.own(new THREE.MeshStandardMaterial({ map: signTex(word, bg), roughness: 0.65 })),
        mine.length,
      )
      mine.forEach((h, i) => {
        const [sx, sz] = front(h, h.d / 2 + 0.16, 0)
        e.set(0, h.turn, 0)
        q.setFromEuler(e)
        m.compose(new THREE.Vector3(sx, 4.05, sz), q, new THREE.Vector3(1, 1.35, h.w * 0.86))
        mesh.setMatrixAt(i, m)
      })
      this.scene.add(mesh)
      this.registerDecor([{ mesh, per: 1 }], { drawDist: 440, shadowDist: 0, castShadow: false })
      // Blade signs: a subset, perpendicular, readable down the street.
      const blades = mine.filter((_, i) => i % 3 === 0)
      const bladeMesh = new THREE.InstancedMesh(
        this.own(new THREE.BoxGeometry(1, 1, 0.14)),
        this.own(new THREE.MeshStandardMaterial({ map: signTex(word, bg), roughness: 0.65 })),
        Math.max(1, blades.length),
      )
      blades.forEach((h, i) => {
        const [sx, sz] = front(h, h.d / 2 + 0.95, h.w * 0.36)
        e.set(0, h.turn, 0)
        q.setFromEuler(e)
        m.compose(new THREE.Vector3(sx, 4.75, sz), q, new THREE.Vector3(1.85, 0.92, 1))
        bladeMesh.setMatrixAt(i, m)
      })
      this.scene.add(bladeMesh)
      this.registerDecor([{ mesh: bladeMesh, per: 1 }], { drawDist: 440, shadowDist: 0, castShadow: false })
    })

    // Facade detail on the front row: windows, shutters, balconies with
    // plants, cornices, AC boxes, shop glass, doors, awnings, pots.
    const FLOORS = 3
    const detailMeshes: { mesh: THREE.InstancedMesh; per: number }[] = []
    const detail = (geo: THREE.BufferGeometry, mat: THREE.Material, per: number): THREE.InstancedMesh => {
      const mesh = new THREE.InstancedMesh(this.own(geo), this.own(mat), Math.max(1, frontHouses.length * per))
      this.scene.add(mesh)
      detailMeshes.push({ mesh, per })
      return mesh
    }
    const frames = detail(new THREE.BoxGeometry(0.12, 1.78, 1.42), new THREE.MeshStandardMaterial({ color: 0xf7f1de, roughness: 0.8 }), FLOORS * 2)
    const windows = detail(new THREE.BoxGeometry(0.14, 1.55, 1.18), new THREE.MeshStandardMaterial({ color: 0x2e4a5e, roughness: 0.3, metalness: 0.25 }), FLOORS * 2)
    const shutters = detail(new THREE.BoxGeometry(0.1, 1.6, 0.42), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 }), FLOORS * 4)
    const balconies = detail(new THREE.BoxGeometry(1.5, 0.2, 1), new THREE.MeshStandardMaterial({ color: 0xe8dcc4, roughness: 0.9 }), FLOORS)
    const railings = detail(new THREE.BoxGeometry(0.07, 0.8, 1), new THREE.MeshStandardMaterial({ color: 0x3a4a42, roughness: 0.6, metalness: 0.4 }), FLOORS)
    const plants = detail(new THREE.IcosahedronGeometry(0.42, 1), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true }), FLOORS * 2)
    const cornices = detail(new THREE.BoxGeometry(0.22, 0.24, 1), new THREE.MeshStandardMaterial({ color: 0xf7f1de, roughness: 0.85 }), FLOORS)
    const acs = detail(new THREE.BoxGeometry(0.55, 0.62, 0.85), new THREE.MeshStandardMaterial({ color: 0xd8dde2, roughness: 0.7 }), FLOORS)
    const shopGlass = detail(new THREE.BoxGeometry(0.12, 2.5, 1), new THREE.MeshStandardMaterial({ color: 0x35586a, roughness: 0.25, metalness: 0.3 }), 1)
    const doors = detail(new THREE.BoxGeometry(0.14, 2.7, 1.35), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }), 1)
    const awnings = detail(new THREE.BoxGeometry(1.5, 0.12, 1), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, side: THREE.DoubleSide }), 1)
    const pots = detail(new THREE.CylinderGeometry(0.34, 0.26, 0.55, 8), new THREE.MeshStandardMaterial({ color: 0xa85438, roughness: 0.9 }), 2)
    const signPalette = [0xd93a2e, 0x1f7a5c, 0xe89a1e, 0x2a5a9c, 0xc94a7a, 0x7a3a9c]
    const put = (mesh: THREE.InstancedMesh, idx: number, h: House, out: number, along: number, y: number, sx: number, sy: number, sz: number, tilt = 0): void => {
      const [px, pz] = front(h, out, along)
      e.set(0, h.turn, tilt * h.toward, 'YZX')
      q.setFromEuler(e)
      m.compose(new THREE.Vector3(px, y, pz), q, new THREE.Vector3(sx, sy, sz))
      mesh.setMatrixAt(idx, m)
    }
    frontHouses.forEach((h, hi) => {
      const shutterCol = signPalette[Math.floor(rng() * signPalette.length)]
      for (let floor = 0; floor < FLOORS; floor += 1) {
        const y = 6.1 + floor * 3.1
        const live = y < h.h - 0.7
        const yy = live ? y : -6
        for (let col = 0; col < 2; col += 1) {
          const along = (col ? 1 : -1) * h.w * 0.24
          const wi = hi * FLOORS * 2 + floor * 2 + col
          put(frames, wi, h, h.d / 2 + 0.05, along, yy, 1, 1, 1)
          put(windows, wi, h, h.d / 2 + 0.09, along, yy, 1, 1, 1)
          for (const sd of [-1, 1]) {
            const si = hi * FLOORS * 4 + floor * 4 + col * 2 + (sd + 1) / 2
            put(shutters, si, h, h.d / 2 + 0.07, along + sd * 0.86, yy, 1, 1, 1)
            shutters.setColorAt(si, colour.setHex(shutterCol))
          }
        }
        const bi = hi * FLOORS + floor
        const hasBalcony = live && (h.seed * 7 + floor * 0.37) % 1 < 0.78
        const balconyW = h.w * (0.55 + ((h.seed * 13 + floor) % 1) * 0.38)
        put(balconies, bi, h, h.d / 2 + 0.72, 0, hasBalcony ? y - 1.05 : -6, 1, 1, balconyW)
        put(railings, bi, h, h.d / 2 + 1.42, 0, hasBalcony ? y - 0.55 : -6, 1, 1, balconyW)
        put(cornices, bi, h, h.d / 2 + 0.08, 0, live ? y + 1.3 : -6, 1, 1, h.w * 0.97)
        put(acs, bi, h, h.d / 2 + 0.3, h.w * 0.4, live && rng() < 0.75 ? y - 0.4 : -6, 1, 1, 1)
        for (let pi = 0; pi < 2; pi += 1) {
          const idx = hi * FLOORS * 2 + floor * 2 + pi
          put(plants, idx, h, h.d / 2 + 1.05, (pi ? 1 : -1) * h.w * 0.34, hasBalcony && rng() < 0.8 ? y - 0.55 : -6, 1, 0.85, 1)
          plants.setColorAt(idx, colour.setHex([0x4c9440, 0x5da84e, 0xe86a9a, 0x3e7a3a][Math.floor(rng() * 4)]))
        }
      }
      put(shopGlass, hi, h, h.d / 2 + 0.07, -h.w * 0.14, 1.55, 1, 1, h.w * 0.52)
      put(doors, hi, h, h.d / 2 + 0.08, h.w * 0.32, 1.35, 1, 1, 1)
      doors.setColorAt(hi, colour.setHex([0x7a3a26, 0x1f5c46, 0x2a4a7a, 0x8a2e2e][Math.floor(rng() * 4)]))
      // Awning stays behind the planter face and above any vehicle.
      put(awnings, hi, h, h.d / 2 + 0.68, -h.w * 0.05, h.seed < 0.82 ? 3.3 : -6, 1, 1, h.w * (0.62 + h.seed * 0.3), 0.35)
      awnings.setColorAt(hi, colour.setHex(signPalette[Math.floor(rng() * signPalette.length)]))
      for (let pi = 0; pi < 2; pi += 1) {
        put(pots, hi * 2 + pi, h, h.d / 2 + 0.55, (pi ? 1 : -1) * h.w * 0.42, 0.28, 1, 1, 1)
      }
    })
    for (const d of detailMeshes) {
      this.registerDecor([{ mesh: d.mesh, per: d.per }], { drawDist: 420, shadowDist: 0, castShadow: false })
    }

    // Square corners: crosswalks on the approach + blue street-name boards
    // and chevrons on the outside, found from curvature peaks so they follow
    // the authored outline wherever it bends.
    const corners: number[] = []
    for (let i = 0; i < t.count; i += 1) {
      const c = Math.abs(t.at(i).curve)
      if (c < 0.03) continue
      if (corners.length && Math.min(Math.abs(i - corners[corners.length - 1]), t.count - Math.abs(i - corners[corners.length - 1])) < 24) {
        if (c > Math.abs(t.at(corners[corners.length - 1]).curve)) corners[corners.length - 1] = i
        continue
      }
      corners.push(i)
    }
    const stripeMat = this.own(new THREE.MeshStandardMaterial({ color: 0xf7f3e8, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }))
    const streetNames = ['PHỐ HÀNG HOA', 'PHỐ HÀNG CHÈ', 'PHỐ HÀNG VẢI', 'PHỐ HÀNG GỐM', 'PHỐ HÀNG MÂY', 'PHỐ HÀNG TRE']
    corners.forEach((ci, k) => {
      // Zebra stripes across the road, ~16 m before the corner apex.
      const at = t.at(ci, -6)
      const stripes = new THREE.InstancedMesh(box, stripeMat, 7)
      for (let j = 0; j < 7; j += 1) {
        const off = (j - 3) * (t.width / 7.5)
        e.set(0, Math.atan2(at.t.x, at.t.z), 0)
        q.setFromEuler(e)
        m.compose(
          new THREE.Vector3(at.p.x + at.n.x * off, 0.075, at.p.z + at.n.z * off),
          q,
          new THREE.Vector3(t.width / 11, 0.03, 2.6),
        )
        stripes.setMatrixAt(j, m)
      }
      stripes.receiveShadow = true
      this.scene.add(stripes)
      // Street board + chevron on the outside of the bend, behind the planter.
      const s = t.at(ci)
      const outside = s.curve > 0 ? 1 : -1
      const bx = s.p.x + s.n.x * outside * (half + 6.1)
      const bz = s.p.z + s.n.z * outside * (half + 6.1)
      if (!this.clearOfTrack(bx, bz, half + 5.2)) return
      const boardTex = canvasTex(512, 96, (c) => {
        c.fillStyle = '#1e4a7a'
        c.fillRect(0, 0, 512, 96)
        c.strokeStyle = '#f7ead0'
        c.lineWidth = 5
        c.strokeRect(7, 7, 498, 82)
        c.fillStyle = '#ffffff'
        c.textAlign = 'center'
        c.font = '900 46px system-ui, sans-serif'
        c.fillText(streetNames[k % streetNames.length], 256, 64)
      })
      const board = new THREE.Mesh(
        this.own(new THREE.PlaneGeometry(4.6, 0.86)),
        this.own(new THREE.MeshStandardMaterial({ map: boardTex, roughness: 0.6, side: THREE.DoubleSide })),
      )
      board.position.set(bx, 3.1, bz)
      board.rotation.y = Math.atan2(-s.t.x, -s.t.z)
      this.scene.add(board)
      const pole = new THREE.Mesh(
        this.own(new THREE.CylinderGeometry(0.07, 0.09, 3.1, 7)),
        this.own(new THREE.MeshStandardMaterial({ color: 0x3a4a42, roughness: 0.6, metalness: 0.4 })),
      )
      pole.position.set(bx, 1.55, bz)
      this.scene.add(pole)
    })

    // Market stalls behind the planter: counter, striped canopy, crates,
    // stools and coloured goods. Alternating sides, never on a corner apex.
    interface Stall { x: number; z: number; rot: number }
    const stalls: Stall[] = []
    const stallStep = quality === 'low' ? 13 : quality === 'medium' ? 10 : 8
    for (let i = 5; i < t.count; i += stallStep) {
      if (Math.abs(t.at(i).curve) > 0.02) continue
      const s = t.at(i)
      const side = Math.floor(i / stallStep) % 2 ? -1 : 1
      if (rng() < 0.22) continue
      const off = half + 6.05
      const x = s.p.x + s.n.x * side * off
      const z = s.p.z + s.n.z * side * off
      if (!this.clearOfTrack(x, z, half + 5.0)) continue
      stalls.push({ x, z, rot: Math.atan2(-s.n.x * side, -s.n.z * side) })
    }
    const stripeTex = (a: string, b: string): THREE.CanvasTexture => {
      const tex = canvasTex(128, 128, (c) => {
        for (let x = 0; x < 128; x += 16) {
          c.fillStyle = (x / 16) % 2 ? a : b
          c.fillRect(x, 0, 16, 128)
        }
      })
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping
      return tex
    }
    const canopyMats = [
      this.own(new THREE.MeshStandardMaterial({ map: stripeTex('#c0392b', '#f2e3c2'), roughness: 0.9 })),
      this.own(new THREE.MeshStandardMaterial({ map: stripeTex('#177e70', '#f2e3c2'), roughness: 0.9 })),
      this.own(new THREE.MeshStandardMaterial({ map: stripeTex('#e89a1e', '#f7ead0'), roughness: 0.9 })),
    ]
    const counters = new THREE.InstancedMesh(box, this.own(new THREE.MeshStandardMaterial({ color: 0x7a5c3a, roughness: 0.9 })), Math.max(1, stalls.length))
    const stallPosts = new THREE.InstancedMesh(this.own(new THREE.CylinderGeometry(0.05, 0.05, 2.75, 6)), this.own(new THREE.MeshStandardMaterial({ color: 0x4a4038, roughness: 0.8 })), Math.max(1, stalls.length * 4))
    const crates = new THREE.InstancedMesh(box, this.own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 })), Math.max(1, stalls.length * 3))
    const goods = new THREE.InstancedMesh(this.own(new THREE.IcosahedronGeometry(0.3, 1)), this.own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, flatShading: true })), Math.max(1, stalls.length * 4))
    const stools = new THREE.InstancedMesh(this.own(new THREE.CylinderGeometry(0.19, 0.16, 0.42, 8)), this.own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 })), Math.max(1, stalls.length * 3))
    const crateColours = [0xc8862e, 0x7a9a3a, 0xa83a2c, 0xd8b878, 0x5a7a8a]
    const goodsColours = [0xe86a3a, 0x7ab85e, 0xffd23a, 0xe84a6a, 0x9a6ac9]
    stalls.forEach((stall, k) => {
      const fx = Math.sin(stall.rot)
      const fz = Math.cos(stall.rot)
      const rx = Math.cos(stall.rot)
      const rz = -Math.sin(stall.rot)
      e.set(0, stall.rot, 0)
      q.setFromEuler(e)
      m.compose(new THREE.Vector3(stall.x, 0.52, stall.z), q, new THREE.Vector3(2.6, 1.04, 1.55))
      counters.setMatrixAt(k, m)
      for (let j = 0; j < 4; j += 1) {
        const px = stall.x + rx * (j % 2 ? 1.25 : -1.25) + fx * (j < 2 ? 0.85 : -0.85)
        const pz = stall.z + rz * (j % 2 ? 1.25 : -1.25) + fz * (j < 2 ? 0.85 : -0.85)
        m.compose(new THREE.Vector3(px, 1.37, pz), q.identity(), new THREE.Vector3(1, 1, 1))
        stallPosts.setMatrixAt(k * 4 + j, m)
      }
      for (let j = 0; j < 3; j += 1) {
        const px = stall.x + rx * (1.55 + rng() * 0.3) + fx * (rng() - 0.5) * 0.8
        const pz = stall.z + rz * (1.55 + rng() * 0.3) + fz * (rng() - 0.5) * 0.8
        e.set(0, stall.rot + rng() * 0.7, 0)
        q.setFromEuler(e)
        const cs = 0.46 + rng() * 0.26
        m.compose(new THREE.Vector3(px, cs / 2, pz), q, new THREE.Vector3(cs, cs, cs))
        crates.setMatrixAt(k * 3 + j, m)
        crates.setColorAt(k * 3 + j, colour.setHex(crateColours[Math.floor(rng() * crateColours.length)]))
        const sx = stall.x + rx * (j - 1) * 0.85 + fx * 1.05
        const sz = stall.z + rz * (j - 1) * 0.85 + fz * 1.05
        m.compose(new THREE.Vector3(sx, 0.21, sz), q.identity(), new THREE.Vector3(1, 1, 1))
        stools.setMatrixAt(k * 3 + j, m)
        stools.setColorAt(k * 3 + j, colour.setHex([0x2a7ac9, 0xc23a2a, 0x2a9a5c][j % 3]))
      }
      for (let j = 0; j < 4; j += 1) {
        const px = stall.x + rx * (j - 1.5) * 0.58 + fx * 0.25
        const pz = stall.z + rz * (j - 1.5) * 0.58 + fz * 0.25
        m.compose(new THREE.Vector3(px, 1.3, pz), q.identity(), new THREE.Vector3(1.25, 0.9, 1.25))
        goods.setMatrixAt(k * 4 + j, m)
        goods.setColorAt(k * 4 + j, colour.setHex(goodsColours[(k + j) % goodsColours.length]))
      }
    })
    counters.castShadow = quality !== 'low'
    this.scene.add(counters, stallPosts, crates, goods, stools)
    canopyMats.forEach((mat, matIndex) => {
      const group = stalls.filter((_, k) => k % canopyMats.length === matIndex)
      if (!group.length) return
      const canopies = new THREE.InstancedMesh(box, mat, group.length)
      group.forEach((stall, k) => {
        e.set(0.15, stall.rot, 0, 'YXZ')
        q.setFromEuler(e)
        m.compose(new THREE.Vector3(stall.x, 2.85, stall.z), q, new THREE.Vector3(3.0, 0.11, 2.3))
        canopies.setMatrixAt(k, m)
      })
      canopies.castShadow = quality !== 'low'
      this.scene.add(canopies)
    })

    // Parked motorbikes in clusters along the pavement, behind the planter.
    interface Bike { x: number; z: number; rot: number; colour: number }
    const bikes: Bike[] = []
    const bikeTarget = quality === 'low' ? 44 : quality === 'medium' ? 80 : 120
    const bikeColours = [0xc23a2a, 0x2a6ac2, 0xf2ede2, 0xe8b23a, 0x1e9a8a, 0xd84a7a, 0x3a3a40, 0x7ac23a]
    for (let n = 0; n < bikeTarget * 4 && bikes.length < bikeTarget; n += 1) {
      const i = Math.floor(rng() * t.count)
      if (Math.abs(t.at(i).curve) > 0.024) continue
      const s = t.at(i)
      const side = rng() < 0.5 ? -1 : 1
      const off = half + 5.78 + rng() * 0.35
      const x = s.p.x + s.n.x * side * off
      const z = s.p.z + s.n.z * side * off
      if (!this.clearOfTrack(x, z, half + 5.05)) continue
      bikes.push({
        x, z,
        rot: Math.atan2(s.t.x, s.t.z) + (rng() < 0.45 ? Math.PI / 2 : 0) + (rng() - 0.5) * 0.45,
        colour: bikeColours[Math.floor(rng() * bikeColours.length)],
      })
    }
    const bikePart = (geo: THREE.BufferGeometry, mat: THREE.Material, local: [number, number, number], scale: [number, number, number], perBike = 1, tiltX = 0): THREE.InstancedMesh => {
      const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, bikes.length * perBike))
      const bikeM = new THREE.Matrix4()
      const partM = new THREE.Matrix4()
      bikes.forEach((bike, k) => {
        e.set(0, bike.rot, 0.06)
        q.setFromEuler(e)
        bikeM.compose(new THREE.Vector3(bike.x, 0.05, bike.z), q, new THREE.Vector3(1.18, 1.18, 1.18))
        for (let j = 0; j < perBike; j += 1) {
          const zOff = perBike === 2 ? (j === 0 ? 0.62 : -0.62) : local[2]
          e.set(tiltX, 0, 0)
          q.setFromEuler(e)
          partM.compose(new THREE.Vector3(local[0], local[1], zOff), q, new THREE.Vector3(scale[0], scale[1], scale[2]))
          mesh.setMatrixAt(k * perBike + j, bikeM.clone().multiply(partM))
        }
      })
      this.scene.add(mesh)
      return mesh
    }
    const wheelGeo = this.own(new THREE.CylinderGeometry(0.31, 0.31, 0.09, 12))
    wheelGeo.rotateZ(Math.PI / 2)
    bikePart(wheelGeo, this.own(new THREE.MeshStandardMaterial({ color: 0x1a1a1e, roughness: 0.9 })), [0, 0.31, 0], [1, 1, 1], 2)
    const bikeBodies = bikePart(box, this.own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0.25 })), [0, 0.58, -0.05], [0.42, 0.5, 1.2])
    bikes.forEach((bike, k) => bikeBodies.setColorAt(k, colour.setHex(bike.colour)))
    bikePart(box, this.own(new THREE.MeshStandardMaterial({ color: 0x24201c, roughness: 0.85 })), [0, 0.9, -0.32], [0.36, 0.14, 0.66])
    bikePart(box, this.own(new THREE.MeshStandardMaterial({ color: 0xd8d2c6, roughness: 0.5 })), [0, 0.76, 0.52], [0.46, 0.74, 0.1], 1, -0.28)
    bikePart(box, this.own(new THREE.MeshStandardMaterial({ color: 0x3a3a40, roughness: 0.5, metalness: 0.5 })), [0, 1.1, 0.44], [0.58, 0.06, 0.06])

    // Bàng trees on the pavement: trunk behind the planter, canopy shading
    // the street edge well above the cars.
    interface Tree { x: number; z: number; k: number; lean: number }
    const trees: Tree[] = []
    const treeStep = quality === 'low' ? 26 : 18
    for (let i = 9; i < t.count; i += treeStep) {
      if (Math.abs(t.at(i).curve) > 0.02) continue
      const s = t.at(i)
      const side = Math.floor(i / treeStep) % 2 ? -1 : 1
      const off = half + 6.05
      const x = s.p.x + s.n.x * side * off
      const z = s.p.z + s.n.z * side * off
      if (!this.clearOfTrack(x, z, half + 5.3)) continue
      trees.push({ x, z, k: 0.85 + rng() * 0.4, lean: (rng() - 0.5) * 0.12 })
    }
    // Bàng read: a short trunk splitting into tiered, near-horizontal
    // branches, each tier carrying many small leaf clusters instead of the
    // old two flattened blobs. All instanced: trunks, branches, clusters.
    const CLUSTERS = quality === 'low' ? 10 : 16
    const BRANCHES = 5
    const trunkGeo = this.own(new THREE.CylinderGeometry(0.16, 0.42, 4.6, 8))
    const trunks = new THREE.InstancedMesh(trunkGeo, this.own(new THREE.MeshStandardMaterial({ color: 0x5a4632, roughness: 0.95 })), Math.max(1, trees.length))
    const branchGeo = this.own(new THREE.CylinderGeometry(0.05, 0.13, 1, 6))
    branchGeo.translate(0, 0.5, 0)
    const branches = new THREE.InstancedMesh(branchGeo, this.own(new THREE.MeshStandardMaterial({ color: 0x4e3c2a, roughness: 0.95 })), Math.max(1, trees.length * BRANCHES))
    const canopies = new THREE.InstancedMesh(
      this.own(new THREE.IcosahedronGeometry(0.85, 1)),
      this.own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true })),
      Math.max(1, trees.length * CLUSTERS),
    )
    trunks.castShadow = branches.castShadow = canopies.castShadow = quality !== 'low'
    const leafPalette = [0x3e7a3a, 0x4c8a44, 0x356b34, 0x5d9a4e, 0x7aa84e, 0x9ab85a, 0xb87a3e]
    const up = new THREE.Vector3(0, 1, 0)
    trees.forEach((tree, k) => {
      e.set(tree.lean, rng() * 6.28, tree.lean)
      q.setFromEuler(e)
      m.compose(new THREE.Vector3(tree.x, 2.3 * tree.k, tree.z), q, new THREE.Vector3(tree.k, tree.k, tree.k))
      trunks.setMatrixAt(k, m)
      // Branch tiers at rising heights, reaching out like bàng limbs.
      for (let b = 0; b < BRANCHES; b += 1) {
        const ang = (b / BRANCHES) * Math.PI * 2 + rng() * 0.9
        const tier = b % 3
        const reach = (2.6 - tier * 0.5) * tree.k
        const dir = new THREE.Vector3(Math.cos(ang), 0.34 + tier * 0.22, Math.sin(ang)).normalize()
        const bq = new THREE.Quaternion().setFromUnitVectors(up, dir)
        m.compose(
          new THREE.Vector3(tree.x, (4.15 + tier * 0.85) * tree.k, tree.z),
          bq,
          new THREE.Vector3(tree.k, reach * 1.55, tree.k),
        )
        branches.setMatrixAt(k * BRANCHES + b, m)
      }
      // Leaf clusters sprinkled over three umbrella tiers, denser at the rim.
      for (let cix = 0; cix < CLUSTERS; cix += 1) {
        const tier = cix % 3
        const ang = rng() * Math.PI * 2
        const rad = (0.3 + Math.pow(rng(), 0.6) * 0.95) * (3.15 - tier * 0.62) * tree.k
        const cx = tree.x + Math.cos(ang) * rad
        const cz = tree.z + Math.sin(ang) * rad
        const cy = (5.15 + tier * 0.95 + (rng() - 0.5) * 0.5) * tree.k
        e.set(rng() * 0.6, rng() * 6.28, rng() * 0.6)
        q.setFromEuler(e)
        const cs = tree.k * (0.95 + rng() * 0.65)
        m.compose(new THREE.Vector3(cx, cy, cz), q, new THREE.Vector3(cs * 1.25, cs * 0.52, cs * 1.25))
        canopies.setMatrixAt(k * CLUSTERS + cix, m)
        // Mostly greens, the odd sun-yellowed or russet cluster.
        const pick = rng() < 0.82 ? Math.floor(rng() * 5) : 5 + Math.floor(rng() * 2)
        canopies.setColorAt(k * CLUSTERS + cix, colour.setHex(leafPalette[pick]))
      }
    })
    this.scene.add(trunks, branches, canopies)

    // Power poles + sagging wires, and lantern strings across the street.
    const wirePts: number[] = []
    const sagWire = (a: [number, number, number], b: [number, number, number], sag: number): void => {
      let prev = a
      for (let k = 1; k <= 6; k += 1) {
        const f = k / 6
        const p: [number, number, number] = [
          a[0] + (b[0] - a[0]) * f,
          a[1] + (b[1] - a[1]) * f - sag * 4 * f * (1 - f),
          a[2] + (b[2] - a[2]) * f,
        ]
        wirePts.push(prev[0], prev[1], prev[2], p[0], p[1], p[2])
        prev = p
      }
    }
    interface Pole { x: number; z: number; nx: number; nz: number }
    const poles: Pole[] = []
    for (let i = 6; i < t.count; i += 12) {
      const s = t.at(i)
      const side = Math.floor(i / 12) % 2 ? -1 : 1
      const off = half + 6.25
      const x = s.p.x + s.n.x * side * off
      const z = s.p.z + s.n.z * side * off
      if (!this.clearOfTrack(x, z, half + 5.4)) continue
      poles.push({ x, z, nx: s.n.x, nz: s.n.z })
    }
    const poleMat = this.own(new THREE.MeshStandardMaterial({ color: 0x4a4038, roughness: 0.8 }))
    const poleMesh = new THREE.InstancedMesh(this.own(new THREE.CylinderGeometry(0.15, 0.21, 9.4, 7)), poleMat, Math.max(1, poles.length))
    const crossarms = new THREE.InstancedMesh(box, poleMat, Math.max(1, poles.length))
    poles.forEach((pole, k) => {
      m.compose(new THREE.Vector3(pole.x, 4.7, pole.z), q.identity(), new THREE.Vector3(1, 1, 1))
      poleMesh.setMatrixAt(k, m)
      e.set(0, Math.atan2(-pole.nz, pole.nx), 0)
      q.setFromEuler(e)
      m.compose(new THREE.Vector3(pole.x, 8.9, pole.z), q, new THREE.Vector3(2.1, 0.14, 0.14))
      crossarms.setMatrixAt(k, m)
    })
    poleMesh.castShadow = quality !== 'low'
    this.scene.add(poleMesh, crossarms)
    for (let k = 0; k + 1 < poles.length; k += 1) {
      const a = poles[k]
      const b = poles[k + 1]
      if (Math.hypot(b.x - a.x, b.z - a.z) > 80) continue
      for (const [off, y] of [[-0.8, 8.9], [0, 9.25], [0.8, 8.9]] as const) {
        sagWire([a.x + a.nx * off, y, a.z + a.nz * off], [b.x + b.nx * off, y, b.z + b.nz * off], 0.8)
      }
    }
    // Lantern strings: paper lanterns in daylight colours, high over the road.
    const lanternSpots: { x: number; y: number; z: number; colour: number }[] = []
    const lanternColours = [0xe84a3a, 0xffb23a, 0xffd23a, 0x3ec6b8, 0xff8fb8]
    for (let i = 14; i < t.count; i += quality === 'low' ? 26 : 18) {
      if (Math.abs(t.at(i).curve) > 0.018) continue
      const s = t.at(i)
      const per = quality === 'low' ? 9 : 13
      const ax = s.p.x - s.n.x * (half + 6.4)
      const az = s.p.z - s.n.z * (half + 6.4)
      const bx = s.p.x + s.n.x * (half + 6.4)
      const bz = s.p.z + s.n.z * (half + 6.4)
      let prev: [number, number, number] | null = null
      for (let k = 0; k <= per; k += 1) {
        const f = k / per
        const x = ax + (bx - ax) * f
        const z = az + (bz - az) * f
        const y = 8.6 - 1.5 * 4 * f * (1 - f)
        if (prev) wirePts.push(prev[0], prev[1] + 0.3, prev[2], x, y + 0.3, z)
        prev = [x, y, z]
        if (k > 0 && k < per) lanternSpots.push({ x, y, z, colour: lanternColours[(k + i) % lanternColours.length] })
      }
    }
    const lanterns = new THREE.InstancedMesh(
      this.own(new THREE.SphereGeometry(0.34, 12, 10)),
      this.own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 })),
      Math.max(1, lanternSpots.length),
    )
    lanternSpots.forEach((spot, k) => {
      m.compose(new THREE.Vector3(spot.x, spot.y, spot.z), q.identity(), new THREE.Vector3(0.92, 1.05, 0.92))
      lanterns.setMatrixAt(k, m)
      lanterns.setColorAt(k, colour.setHex(spot.colour))
    })
    this.scene.add(lanterns)
    if (wirePts.length) {
      const wireGeo = this.own(new THREE.BufferGeometry())
      wireGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(wirePts), 3))
      const wires = new THREE.LineSegments(
        wireGeo,
        this.own(new THREE.LineBasicMaterial({ color: 0x241c14, transparent: true, opacity: 0.5 })),
      )
      wires.frustumCulled = false
      this.scene.add(wires)
    }

    // Far skyline: low-rise blocks in warm haze behind the back row.
    const skyCount = quality === 'low' ? 36 : 56
    const skyline = new THREE.InstancedMesh(box, this.own(new THREE.MeshStandardMaterial({ map: plaster, color: 0xcbb894, roughness: 0.95 })), skyCount)
    for (let k = 0; k < skyCount; k += 1) {
      const a = (k / skyCount) * Math.PI * 2 + rng() * 0.08
      const r = 460 + rng() * 170
      const h = 22 + rng() * (rng() < 0.16 ? 55 : 26)
      const w = 28 + rng() * 30
      e.set(0, -a + Math.PI / 2, 0)
      q.setFromEuler(e)
      m.compose(new THREE.Vector3(Math.cos(a) * r, h / 2 - 4, Math.sin(a) * r), q, new THREE.Vector3(w, h, w * 0.8))
      skyline.setMatrixAt(k, m)
    }
    this.scene.add(skyline)

    // The Bob-built cyclos, parked behind the planter along both pavements.
    // One GLB download, cloned; a missing file leaves the pavement empty.
    const cycloSpots: { x: number; z: number; rot: number }[] = []
    const cycloStep = quality === 'low' ? 52 : 36
    for (let i = 10; i < t.count; i += cycloStep) {
      if (Math.abs(t.at(i).curve) > 0.02) continue
      const s = t.at(i)
      const side = Math.floor(i / cycloStep) % 2 ? 1 : -1
      const off = half + 6.05
      const x = s.p.x + s.n.x * side * off
      const z = s.p.z + s.n.z * side * off
      if (!this.clearOfTrack(x, z, half + 5.1)) continue
      cycloSpots.push({ x, z, rot: Math.atan2(s.t.x, s.t.z) + (rng() - 0.5) * 0.35 })
    }
    const loader = new GLTFLoader()
    loader.setMeshoptDecoder(MeshoptDecoder)
    loader.loadAsync(`${import.meta.env.BASE_URL}speed/props/phoco/cyclo.glb`).then((gltf) => {
      if (this.disposed || generation !== this.generation) return
      // Bob authors Z-up with forward +Y; glTF is Y-up, so the model arrives
      // standing on the ground with its length along Z. Centre it on its
      // footprint, then clone it to each parking spot.
      const bounds = new THREE.Box3().setFromObject(gltf.scene)
      const centre = bounds.getCenter(new THREE.Vector3())
      gltf.scene.position.set(-centre.x, -bounds.min.y, -centre.z)
      gltf.scene.traverse((o) => {
        const mesh = o as THREE.Mesh
        if (mesh.isMesh) {
          mesh.castShadow = quality !== 'low'
          mesh.receiveShadow = true
          this.own(mesh.geometry)
          this.own(mesh.material as THREE.Material)
        }
      })
      for (const spot of cycloSpots) {
        const wrap = new THREE.Group()
        wrap.add(gltf.scene.clone(true))
        wrap.position.set(spot.x, 0.05, spot.z)
        wrap.rotation.y = spot.rot
        wrap.scale.setScalar(1.12)
        this.scene.add(wrap)
      }
    }).catch(() => { /* a missing cyclo leaves its parking spot empty, never a crash */ })
  }

  private buildScenery(quality: Quality): void {
    const t = this.track
    const rng = makeRng(77)
    const m = new THREE.Matrix4()
    if (t.def.theme === 'neon') {
      this.buildCity(quality)
    } else if (t.def.theme === 'saigon') {
      this.buildSaigon(quality)
      if (tetDecorOn()) this.buildTetDecor(quality)
    } else if (t.def.theme === 'desert') {
      this.buildDesert(quality)
    } else if (t.def.theme === 'snow') {
      this.buildSnow(quality)
    } else if (t.def.theme === 'heritage') {
      this.buildHeritage(quality)
    } else if (t.def.theme === 'phoco') {
      this.buildOldQuarter(quality)
    } else {
      const trunkGeo = this.own(new THREE.CylinderGeometry(0.28, 0.55, 3.6, 7))
      const leafGeo = this.own(new THREE.IcosahedronGeometry(2.6, 1))
      const trees = quality === 'low' ? 150 : quality === 'medium' ? 320 : 560
      const trunks = new THREE.InstancedMesh(trunkGeo, this.own(new THREE.MeshStandardMaterial({ color: 0x6e4a30, roughness: 0.95 })), trees)
      const sakuraFoliage: FoliageShaderOpts = { flexMin: -1.2, flexMax: 2.6, amplitude: 0.055, translucency: 0.55, alphaMip: true }
      const leaves = new THREE.InstancedMesh(leafGeo, this.foliageMaterial({ color: 0xffffff, roughness: 0.85, flatShading: true }, sakuraFoliage), trees * 2)
      trunks.castShadow = leaves.castShadow = quality !== 'low'
      const m = new THREE.Matrix4()
      const colour = new THREE.Color()
      const palette = [0xff9ec4, 0xffb6d5, 0xff86b6, 0xffa8c8, 0xffc2da, 0x8fd16a]
      for (let i = 0; i < trees; i += 1) {
        let idx = Math.floor(rng() * t.count)
        // Keep the start straight and the grid camera clear of crowns; no trees in the lake or the tunnel.
        if (idx < 16 || idx > t.count - 24 || t.onBridge(idx) || t.inTunnel(idx)) idx = 16 + Math.floor(rng() * (t.count - 40))
        if (t.onBridge(idx) || t.inTunnel(idx)) idx = Math.floor(t.count * 0.45)
        const s = t.at(idx)
        const side = rng() < 0.5 ? -1 : 1
        const d = t.width / 2 + 15 + rng() * 38
        const x = s.p.x + s.n.x * side * d
        const z = s.p.z + s.n.z * side * d
        const gy = this.groundYAt(idx, d)
        const k = 0.65 + rng() * 0.75
        m.compose(new THREE.Vector3(x, gy + 1.1 * k, z), new THREE.Quaternion().setFromEuler(new THREE.Euler((rng() - 0.5) * 0.14, 0, (rng() - 0.5) * 0.14)), new THREE.Vector3(k, k, k))
        trunks.setMatrixAt(i, m)
        const tint = palette[Math.floor(rng() * palette.length)]
        m.compose(new THREE.Vector3(x, gy + 4.6 * k, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rng() * 6, 0)), new THREE.Vector3(k, k * 0.92, k))
        leaves.setMatrixAt(i * 2, m)
        leaves.setColorAt(i * 2, colour.setHex(tint))
        // A smaller, lighter crown blob offset to one side: two layers read far less like a lollipop.
        m.compose(new THREE.Vector3(x + (rng() - 0.5) * 2.6 * k, gy + 5.6 * k, z + (rng() - 0.5) * 2.6 * k), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rng() * 6, 0)), new THREE.Vector3(k * 0.62, k * 0.55, k * 0.62))
        leaves.setMatrixAt(i * 2 + 1, m)
        leaves.setColorAt(i * 2 + 1, colour.setHex(tint).lerp(new THREE.Color(0xffffff), 0.35))
      }
      this.scene.add(trunks, leaves)
      this.registerDecor(
        [
          { mesh: trunks, per: 1 },
          { mesh: leaves, per: 2, foliage: true },
        ],
        { drawDist: 430, shadowDist: 110, castShadow: quality !== 'low', foliage: sakuraFoliage }
      )
      // Bushes, flower patches and grass tufts close to the road: near detail sells speed.
      const scatter = (geo: THREE.BufferGeometry, mat: THREE.Material, count: number, near: number, far: number, scale: [number, number], palette2?: number[], foliage?: FoliageShaderOpts) => {
        const mesh = new THREE.InstancedMesh(geo, mat, count)
        const mm = new THREE.Matrix4()
        const cc = new THREE.Color()
        for (let i = 0; i < count; i += 1) {
          let idx = Math.floor(rng() * t.count)
          if (t.onBridge(idx) || t.inTunnel(idx)) idx = Math.floor(t.count * (0.35 + rng() * 0.3))
          const s2 = t.at(idx)
          const side = rng() < 0.5 ? -1 : 1
          const d = t.width / 2 + near + rng() * far
          const k = scale[0] + rng() * (scale[1] - scale[0])
          mm.compose(new THREE.Vector3(s2.p.x + s2.n.x * side * d, this.groundYAt(idx, d) + k * 0.45, s2.p.z + s2.n.z * side * d), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rng() * 6, 0)), new THREE.Vector3(k, k * (0.7 + rng() * 0.5), k))
          mesh.setMatrixAt(i, mm)
          if (palette2) mesh.setColorAt(i, cc.setHex(palette2[Math.floor(rng() * palette2.length)]))
        }
        mesh.castShadow = quality === 'high'
        this.scene.add(mesh)
        this.registerDecor([{ mesh, per: 1, foliage: !!foliage }], { drawDist: 220, shadowDist: 70, castShadow: quality === 'high', foliage })
      }
      const bushFoliage: FoliageShaderOpts = { flexMin: -0.6, flexMax: 1.15, amplitude: 0.04, translucency: 0.4, alphaMip: true }
      const tuftFoliage: FoliageShaderOpts = { flexMin: -0.75, flexMax: 0.75, amplitude: 0.09, translucency: 0.35, alphaMip: true }
      scatter(this.own(new THREE.IcosahedronGeometry(1.15, 1)), this.foliageMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true }, bushFoliage), quality === 'low' ? 70 : quality === 'medium' ? 190 : 330, 8, 26, [0.7, 1.7], [0x5da84e, 0x74bd5c, 0xffa8c8, 0x4c9440], bushFoliage)
      scatter(this.own(new THREE.ConeGeometry(0.5, 1.1, 6)), this.foliageMaterial({ color: 0xffffff, roughness: 0.9 }, tuftFoliage), quality === 'low' ? 90 : quality === 'medium' ? 260 : 480, 7.5, 20, [0.6, 1.3], [0xff8fb8, 0xffffff, 0xffd23a, 0xc9a0ff], tuftFoliage)
      scatter(this.own(new THREE.ConeGeometry(0.42, 1.5, 5)), this.foliageMaterial({ color: 0xffffff, roughness: 1 }, tuftFoliage), quality === 'low' ? 120 : quality === 'medium' ? 380 : 700, 6.8, 30, [0.7, 1.5], [0x69b455, 0x7cc464, 0x579c46], tuftFoliage)
      // Rocks along the banks and the tunnel mountain.
      scatter(this.own(new THREE.DodecahedronGeometry(0.9, 0)), this.own(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true })), quality === 'low' ? 26 : quality === 'medium' ? 60 : 110, 7.5, 34, [0.5, 1.9], [0x8d8a80, 0x7a766c, 0x9c978a, 0x6e6a60])
      // A wooden fence running with the road: near foreground that streaks past at speed.
      if (quality !== 'low') {
        const postGeo = this.own(new THREE.BoxGeometry(0.16, 1.15, 0.16))
        const wood = this.own(new THREE.MeshStandardMaterial({ color: 0x8a6742, roughness: 0.9, side: THREE.DoubleSide }))
        const spots: { x: number; y: number; z: number }[] = []
        for (let i = 0; i < t.count; i += 3) {
          if (t.onBridge(i) || t.inTunnel(i)) continue
          const s = t.at(i)
          for (const side of [-1, 1]) {
            const off = t.width / 2 + 6.9
            spots.push({ x: s.p.x + s.n.x * side * off, y: this.groundYAt(i, off), z: s.p.z + s.n.z * side * off })
          }
        }
        const posts = new THREE.InstancedMesh(postGeo, wood, spots.length)
        const mm = new THREE.Matrix4()
        spots.forEach((sp, k) => {
          mm.compose(new THREE.Vector3(sp.x, sp.y + 0.55, sp.z), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1))
          posts.setMatrixAt(k, mm)
        })
        posts.castShadow = quality === 'high'
        this.scene.add(posts)
        for (const side of [-1, 1]) {
          for (const railY of [0.62, 1.02]) {
            const pts = Array.from({ length: t.count }, (_, i) => {
              const s = t.at(i)
              const off = t.width / 2 + 6.9
              const drop = t.onBridge(i) || t.inTunnel(i) ? -60 : 0
              const base = s.p.clone().addScaledVector(s.n, side * off).setY(this.groundYAt(i, off) + railY + drop)
              return { l: base, r: base.clone().add(new THREE.Vector3(0, 0.13, 0)) }
            })
            const rail = new THREE.Mesh(this.own(ribbon(pts, () => new THREE.Color(0xffffff))), wood)
            this.scene.add(rail)
          }
        }
      }
    }
    // Lamp posts along the road, alternating sides. (The city has proper street lights instead.)
    if (!isNight(t.def.theme) && t.def.theme !== 'phoco') {
    const poles = Math.floor(t.count / 10)
    const poleGeo = this.own(new THREE.CylinderGeometry(0.16, 0.2, 7, 6))
    const headGeo = this.own(new THREE.BoxGeometry(1.6, 0.25, 0.6))
    const poleMesh = new THREE.InstancedMesh(poleGeo, this.own(new THREE.MeshStandardMaterial({ color: 0xe6eaf2 })), poles)
    const headMesh = new THREE.InstancedMesh(headGeo, this.own(new THREE.MeshBasicMaterial({ color: 0xffe9a8 })), poles)
    for (let i = 0; i < poles; i += 1) {
      const idx = i * 10 + 3
      const s = t.at(idx)
      const side = i % 2 ? -1 : 1
      const off = t.width / 2 + 7.5
      const x = s.p.x + s.n.x * side * off
      const z = s.p.z + s.n.z * side * off
      // No lamp posts standing in the lake or inside the tunnel (it has its own lamps).
      const gy = t.onBridge(idx) || t.inTunnel(idx) ? -50 : this.groundYAt(idx, off)
      m.compose(new THREE.Vector3(x, gy + 3.5, z), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1))
      poleMesh.setMatrixAt(i, m)
      m.compose(new THREE.Vector3(x - s.n.x * side * 0.6, gy + 7.1, z - s.n.z * side * 0.6), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.atan2(s.t.x, s.t.z), 0)), new THREE.Vector3(1, 1, 1))
      headMesh.setMatrixAt(i, m)
    }
    this.scene.add(poleMesh, headMesh)
    }
    // Far hills ring the horizon: two instanced layers, the far one taller, paler and snow-capped.
    const hillGeo = this.own(new THREE.ConeGeometry(1, 1, 7))
    const layers: { count: number; dist: number; h: [number, number]; colour: number }[] = [
      { count: 22, dist: 640, h: [90, 170], colour: this.theme.hill },
      { count: 18, dist: 820, h: [170, 300], colour: t.def.theme === 'sakura' ? 0x7fb2d9 : 0x241a4d },
    ]
    for (const layer of t.def.theme === 'sakura' ? layers : []) {
      const hills = new THREE.InstancedMesh(hillGeo, this.own(new THREE.MeshStandardMaterial({ color: layer.colour, flatShading: true, roughness: 1 })), layer.count)
      const caps = new THREE.InstancedMesh(hillGeo, this.own(new THREE.MeshStandardMaterial({ color: 0xffffff, flatShading: true, roughness: 0.9 })), layer.count)
      const mm = new THREE.Matrix4()
      for (let i = 0; i < layer.count; i += 1) {
        const a = (i / layer.count) * Math.PI * 2 + rng() * 0.25
        const h = layer.h[0] + rng() * (layer.h[1] - layer.h[0])
        const r = h * (0.85 + rng() * 0.5)
        const x = Math.cos(a) * layer.dist
        const z = Math.sin(a) * layer.dist
        mm.compose(new THREE.Vector3(x, h / 2 - 6, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rng() * 3, 0)), new THREE.Vector3(r, h, r))
        hills.setMatrixAt(i, mm)
        mm.compose(new THREE.Vector3(x, h - 6 - h * 0.14, z), new THREE.Quaternion(), new THREE.Vector3(r * 0.3, h * 0.28, r * 0.3))
        caps.setMatrixAt(i, mm)
      }
      this.scene.add(hills)
      if (t.def.theme === 'sakura') this.scene.add(caps)
    }
  }

  private buildParticles(): SpeedWorld['particles'] {
    const count = 220
    const pos = new Float32Array(count * 3)
    const vel = new Float32Array(count * 3)
    const life = new Float32Array(count)
    const col = new Float32Array(count * 3)
    const geometry = this.own(new THREE.BufferGeometry())
    geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geometry.setAttribute('color', new THREE.BufferAttribute(col, 3))
    // A soft round dot, so a spark is a glowing speck and not a square.
    const dot = document.createElement('canvas')
    dot.width = 32
    dot.height = 32
    const dctx = dot.getContext('2d')
    if (dctx) {
      const grad = dctx.createRadialGradient(16, 16, 0, 16, 16, 16)
      grad.addColorStop(0, 'rgba(255,255,255,1)')
      grad.addColorStop(0.4, 'rgba(255,255,255,0.6)')
      grad.addColorStop(1, 'rgba(255,255,255,0)')
      dctx.fillStyle = grad
      dctx.fillRect(0, 0, 32, 32)
    }
    const dotTexture = this.own(new THREE.CanvasTexture(dot))
    const material = this.own(new THREE.PointsMaterial({ size: 0.55, map: dotTexture, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }))
    const points = new THREE.Points(geometry, material)
    points.frustumCulled = false
    this.scene.add(points)
    for (let i = 0; i < count; i += 1) pos[i * 3 + 1] = -100
    return { pos, vel, life, col, points, next: 0 }
  }

  private spark(x: number, y: number, z: number, vx: number, vy: number, vz: number, colour: number, life: number): void {
    const p = this.particles
    const i = p.next
    p.next = (p.next + 1) % p.life.length
    p.pos.set([x, y, z], i * 3)
    p.vel.set([vx, vy, vz], i * 3)
    p.life[i] = life
    const c = new THREE.Color(colour)
    p.col.set([c.r, c.g, c.b], i * 3)
  }

  /** Forgets the cars (a new race has new ones). */
  reset(): void {
    for (const v of this.views.values()) {
      v.disposeView()
      this.scene.remove(v.group)
    }
    this.views.clear()
    this.camY = null
    this.camEyeY = null
    this.camEyeVy = 0
    this.camGrade = 0
    this.camLean = 0
    this.tunnelGlow = 0
  }

  /**
   * Manual dynamic-resolution override from outside. The auto controller
   * adopts the value and holds off for a few seconds instead of fighting it;
   * new callers should prefer onAutoQuality + setAutoQualityEnabled.
   */
  setPixelScale(scale: number): void {
    this.autoHoldUntil = performance.now() + 5000
    this.autoTrial = null
    this.applyPixelScale(scale)
  }

  /** The controller's own scale step (also used by restoreAutoQuality). */
  private applyPixelScale(scale: number): void {
    const next = Math.max(0.5, Math.min(1, scale))
    if (Math.abs(next - this.pixelScale) < 0.005) return
    this.pixelScale = next
    this.renderer.setPixelRatio(this.basePixelRatio * next)
    this.composer?.setPixelRatio(this.basePixelRatio * next)
    this.resize()
  }

  resize(): void {
    const canvas = this.renderer.domElement
    const w = canvas.clientWidth || canvas.parentElement?.clientWidth || 640
    const h = canvas.clientHeight || canvas.parentElement?.clientHeight || 360
    this.renderer.setSize(w, h, false)
    if (this.composer) this.composer.setSize(w, h)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }

  private shadow: THREE.CanvasTexture | null = null
  /** The dark soft patch under a car: black in the middle, nothing at the edge. */
  private shadowTexture(): THREE.CanvasTexture {
    if (!this.shadow) {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 128
      const ctx = canvas.getContext('2d')!
      const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 64)
      g.addColorStop(0, 'rgba(0,0,0,0.62)')
      g.addColorStop(0.55, 'rgba(0,0,0,0.42)')
      g.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, 128, 128)
      this.shadow = new THREE.CanvasTexture(canvas)
    }
    return this.shadow
  }

  private view(racer: Racer): CarView {
    let v = this.views.get(racer.id)
    // The real model landed (or failed for real) since this placeholder was
    // built, or the full-size garage model arrived over the race-size one:
    // swap just this car, in place, no grid rebuild.
    if (v && v.bodyId === racer.body) {
      const upgrade = this.orbit && racer.isPlayer && v.lod === 'race' && hasModel(racer.body, 'garage')
      const settled = v.placeholder && modelState(racer.body, 'race').status !== 'loading' && modelState(racer.body, 'race').status !== 'idle'
      if (upgrade || settled) {
        v.disposeView()
        this.scene.remove(v.group)
        this.views.delete(racer.id)
        v = undefined
      }
    }
    if (!v) {
      const lod: Lod = racer.isPlayer && this.orbit && hasModel(racer.body, 'garage') ? 'garage' : 'race'
      const studio = this.orbit && racer.isPlayer
      // In the studio the glass goes a touch clearer than on the road — but
      // never near-invisible: at 0.12 the windscreen and rear glass vanished
      // from high angles and the cabin read as an open hole with the seats
      // exposed (user report, Kiriko and Mizuchi). A floor of 0.36 keeps the
      // tint and reflection readable at every orbit angle.
      const glassLook = racer.glass && studio ? { ...racer.glass, opacity: Math.min(0.72, Math.max(0.36, racer.glass.opacity * 0.85)) } : racer.glass
      const made = hasModel(racer.body, lod) ? buildModelCar(racer.body, lod, racer.dressed ? { paint: racer.color, rims: racer.stripe, livery: racer.livery, finish: racer.finish, glass: glassLook } : undefined, studio ? 0.8 : this.theme.lamps, studio ? this.studio.env : this.env, studio ? 1.15 : this.theme.envScale) : null
      const built = made ?? { ...buildCar(racer.color, racer.isPlayer, racer.body, racer.stripe), wheelR: 0.5, cabin: null, setSteer: null, halfWidth: 1.05, height: 1.5, kind: 'car' as VehicleKind, setTrailer: null, model: null }
      // No model yet and the load has not failed: this is a placeholder, not
      // a car. In the studio it is invisible (the screen shows a loading
      // silhouette over the empty pedestal); on the road it is a faint ghost
      // so a rival still reads as "a vehicle is here" while its GLB streams.
      const placeholder = !made && modelState(racer.body, 'race').status !== 'failed'
      if (placeholder) {
        const seen = new Set<THREE.Material>()
        built.group.traverse((o) => {
          const mesh = o as THREE.Mesh
          if (!mesh.isMesh) return
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
          for (const m of mats) {
            if (seen.has(m)) continue
            seen.add(m)
            const std = m as THREE.MeshStandardMaterial
            if ('color' in std) std.color.set(0x8fb8d8)
            std.transparent = true
            std.opacity = studio ? 0 : 0.14
            std.depthWrite = false
          }
        })
        if (studio) built.group.visible = false
      }
      const glass: THREE.Object3D[] = []
      const interior: THREE.Object3D[] = []
      const shellMats: THREE.Material[] = []
      const shellMeshes: THREE.Object3D[] = []
      built.body.traverse((o) => {
        // Clay detail (bus pillars/lamps, cabrio frame/tonneau) steps aside in
        // the cockpit too: no windscreen frame in the driver's view.
        if (o.name === 'Interior' || o.name === 'clay-detail' || (o.name === 'Steering_Wheel' && built.kind !== 'formula')) interior.push(o)
        const mesh = o as THREE.Mesh
        if (!mesh.isMesh) return
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        if (mats.some((m) => /^Glass/.test(m.name))) glass.push(o)
        // Exterior shell: everything that is not the grafted interior, the
        // glass (hidden separately) or a wheel. Collected before the
        // detailed cockpit is added, so its materials never clip.
        let onWheel = false
        for (let q: THREE.Object3D | null = mesh; q; q = q.parent) if (/^Wheel_/.test(q.name)) onWheel = true
        // Open vehicles keep their whole shell in cockpit view: there is no
        // roof to clip, and the tank/nose ahead is the point of the view.
        if (built.kind !== 'moto' && built.kind !== 'formula' && !onWheel && o.name !== 'Interior' && o.name !== 'Steering_Wheel') {
          for (const m of mats) if (!/^Glass/.test(m.name) && !shellMats.includes(m)) shellMats.push(m)
          // Tall bodies (the Vinfets SUVs) too: their bonnet sits at eye
          // height, so the clip plane leaves a wall of shell across the
          // windscreen (VF9 cockpit screenshot, 2026-12-25). The dash and
          // wheel stay; the shell steps aside like a heavy cab's.
          if (built.kind === 'heavy' || built.height > 1.55) shellMeshes.push(o)
        }
      })
      const shellClip = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0)
      const shellClipZ = built.cabin ? (built.kind === 'heavy' ? built.half + 0.15 : cockpitLayout(built.cabin, built.halfWidth).dashZ + 0.38) : 0.85
      const blob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.shadowTexture(), transparent: true, depthWrite: false }))
      blob.rotation.x = -Math.PI / 2
      blob.scale.set(built.halfWidth * 2 + 0.6, built.half * 2 + 0.7, 1)
      if (this.quality !== 'low') built.group.traverse((o) => { const mesh = o as THREE.Mesh; const mat = mesh.material as THREE.Material | undefined; if (mesh.isMesh && mesh !== blob && mat && !mat.transparent && !(mat as THREE.MeshBasicMaterial).isMeshBasicMaterial) mesh.castShadow = true })
      blob.position.y = 0.03
      built.group.add(blob)
      if (racer.isPlayer) {
        // A little arrow over your own car, so you can find it in the pack.
        const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.85, 4), new THREE.MeshBasicMaterial({ color: 0xffd23a, transparent: true, opacity: 0.92 }))
        arrow.rotation.x = Math.PI
        arrow.position.y = built.height + 1.75
        arrow.name = 'arrow'
        built.group.add(arrow)
      }
      const bubble = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: 0x8fe8ff, transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending }))
      bubble.scale.set(built.halfWidth + 0.55, built.height / 2 + 0.55, built.half + 0.55)
      bubble.position.y = built.height / 2
      bubble.visible = false
      built.group.add(bubble)
      // No driver or pet in any vehicle (owner's request, 2026-12-23):
      // every car, bike and truck runs empty.
      // The detailed cockpit: only the player's car, fitted to its measured
      // cabin (a synthetic one for the plain fallback car). Shown in the
      // cockpit camera and the garage; the grafted interior hides meanwhile.
      const cockpit = racer.isPlayer && !placeholder
        ? buildCockpit(built.cabin ?? { wheel: { x: 0.42, y: 1.12, z: 0.18 }, wheelRadius: 0.19, glassTop: 1.5, cushionY: 0.82 }, { halfWidth: built.halfWidth, quality: this.quality, paint: racer.color })
        : null
      if (cockpit) {
        cockpit.group.visible = false
        built.body.add(cockpit.group)
      }
      const model = built.model
      const fallbackPaint = model ? null : ((built as { paintMat?: THREE.MeshPhysicalMaterial }).paintMat ?? null)
      const fallbackStripe = model ? null : ((built as { stripeMat?: THREE.MeshStandardMaterial }).stripeMat ?? null)
      const disposeView = (): void => {
        cockpit?.dispose()
        // The flame/glow/beam/halo/blob/bubble/arrow are this view's alone.
        for (const extra of [built.flame, built.glow, built.beam, built.tailGlow, blob, bubble]) {
          extra.traverse((o) => {
            const mesh = o as THREE.Mesh
            if (!mesh.isMesh && !(o as THREE.Sprite).isSprite) return
            ;(mesh as THREE.Mesh).geometry?.dispose()
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
            for (const m of mats) m?.dispose()
          })
        }
        built.lampHalo.traverse((o) => {
          const sprite = o as THREE.Sprite
          if (sprite.isSprite) sprite.material.dispose()
        })
        const arrow = built.group.getObjectByName('arrow') as THREE.Mesh | undefined
        if (arrow) {
          arrow.geometry.dispose()
          ;(arrow.material as THREE.Material).dispose()
        }
        if (model) {
          // Cloned materials + decals; cached geometry/textures stay.
          model.dispose()
        } else {
          // The plain fallback car built every mesh it wears.
          const seen = new Set<THREE.Material>()
          const skip = new Set<THREE.Object3D>([cockpit?.group].filter(Boolean) as THREE.Object3D[])
          const inSkipped = (o: THREE.Object3D): boolean => {
            for (let q: THREE.Object3D | null = o; q; q = q.parent) if (skip.has(q)) return true
            return false
          }
          built.body.traverse((o) => {
            const mesh = o as THREE.Mesh
            if (!mesh.isMesh || inSkipped(o)) return
            mesh.geometry.dispose()
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
            for (const m of mats) if (!seen.has(m)) { seen.add(m); m.dispose() }
          })
          built.group.traverse((o) => {
            const mesh = o as THREE.Mesh
            if (!mesh.isMesh || inSkipped(o)) return
            // Wheels hang off the group, not the body.
            let inBody = false
            for (let q: THREE.Object3D | null = o; q; q = q.parent) if (q === built.body) inBody = true
            if (inBody) return
            mesh.geometry.dispose()
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
            for (const m of mats) if (!seen.has(m)) { seen.add(m); m.dispose() }
          })
        }
      }
      v = { ...built, blob, bubble, spin: 0, prevVf: 0, flameK: 0, settleK: 0, yK: null, yVel: 0, pitchK: 0, steerK: 0, glass, interior, cockpit, shellMats, shellClip, shellClipZ, shellMeshes, shellClipped: false, trailerK: 0, prevHeading: null, model, placeholder, bodyId: racer.body, lod, fallbackPaint, fallbackStripe, disposeView }
      this.scene.add(built.group)
      this.views.set(racer.id, v)
    }
    return v
  }

  /** Puts every car where the race says, follows the player with the camera and draws a frame. */
  render(race: Race, dt: number, ghost: { x: number; z: number; heading: number } | null = null, interp: PoseInterp | null = null): void {
    this.time += dt
    this.stepAutoQuality(performance.now(), dt)
    this.weatherUniforms.uWindTime.value = this.time
    this.syncGhost(ghost)
    // Where each car is drawn: between the last two simulation steps (see PoseInterp).
    // A car that teleported (respawn, reset, a remote snap) is drawn where it is, never
    // smeared across the gap.
    const poseOf = (r: Racer): RenderPose => {
      const c = r.car
      const prev = interp?.prev.get(r.id)
      if (!interp || !prev || interp.alpha >= 1) return { x: c.x, z: c.z, heading: c.heading }
      let dh = c.heading - prev.heading
      while (dh > Math.PI) dh -= Math.PI * 2
      while (dh < -Math.PI) dh += Math.PI * 2
      if (Math.hypot(c.x - prev.x, c.z - prev.z) > 6 || Math.abs(dh) > 1.2) return { x: c.x, z: c.z, heading: c.heading }
      const a = Math.max(0, interp.alpha)
      return { x: prev.x + (c.x - prev.x) * a, z: prev.z + (c.z - prev.z) * a, heading: prev.heading + dh * a }
    }
    const poses = new Map<number, RenderPose>()
    for (const r of race.racers) {
      const pose = poseOf(r)
      poses.set(r.id, pose)
      this.syncCar(r, dt, pose)
    }
    if (!this.orbit) this.syncItems(race, dt)
    const playerPose = poses.get(race.player.id)!
    const groundY = this.track.heightAt(playerPose.x, playerPose.z, race.player.index)
    if (this.orbit) this.orbitCamera(race.player.car, dt, groundY, this.views.get(race.player.id))
    else {
      // The road height ~21 m ahead, read continuously: the per-sample height it replaced
      // stepped every 3 m and nodded the camera ~15 times a second on a grade.
      const lookY = this.track.heightAtIndex(this.track.fractionalIndex(playerPose.x, playerPose.z, race.player.index) + 7)
      this.followCamera(race.player.car, dt, groundY, lookY, this.views.get(race.player.id), playerPose, race.player.index)
    }
    // Into the tunnel the daylight dims and the warm lamp takes over; out again it reverses.
    if (this.track.def.tunnel && !this.orbit) {
      const u = race.player.index / this.track.count
      const [a, b] = this.track.def.tunnel
      const fade = 0.014
      const target = Math.max(0, Math.min(1, Math.min((u - (a - fade)) / fade, (b + fade - u) / fade)))
      this.tunnelGlow += (target - this.tunnelGlow) * Math.min(1, dt * 3.5)
      const g = this.tunnelGlow
      if (this.hemiLight) this.hemiLight.intensity = this.theme.hemi[2] * (1 - 0.55 * g)
      if (this.sunLight) this.sunLight.intensity = this.theme.sun[1] * (1 - 0.62 * g)
      this.renderer.toneMappingExposure = this.theme.exposure * this.exposureScale * (1 - 0.14 * g)
      if (this.scene.fog) (this.scene.fog as THREE.Fog).color.setHex(this.theme.fog).lerp(new THREE.Color(0x35302a), g * 0.85)
      if (this.tunnelLight) {
        const pc = race.player.car
        this.tunnelLight.position.set(pc.x, groundY + 6.5, pc.z)
        this.tunnelLight.intensity = g * 380
      }
    }
    if (this.waterTex) this.waterTex.offset.y = (this.time * 0.015) % 1
    if (this.orbit) this.studio.group.position.set(race.player.car.x, groundY, race.player.car.z)
    this.stepParticles(dt)
    this.stepSmoke(dt)
    this.stepSpray(dt)
    if (!this.orbit && this.track.def.theme === 'neon') this.stepRain(dt, race.player.car, groundY)
    if (this.sunLight && !this.orbit) {
      const pc = race.player.car
      const at = this.theme.sunDir
      this.sunLight.position.set(pc.x + at[0], groundY + at[1], pc.z + at[2])
      this.sunLight.target.position.set(pc.x, groundY, pc.z)
    }
    if (this.clouds) this.clouds.rotation.y = this.time * 0.004
    // A few neon signs buzz and stutter; the rooftop beacons breathe.
    for (const f of this.flicker) {
      const buzz = Math.sin(this.time * f.rate + f.phase) + Math.sin(this.time * f.rate * 2.7 + f.phase * 3)
      f.mat.opacity = f.base * (buzz > 1.55 ? 0.35 : 0.88 + 0.12 * Math.sin(this.time * 23 + f.phase))
    }
    if (this.beaconMat) this.beaconMat.opacity = 0.55 + 0.45 * Math.sin(this.time * 2.2)
    if (this.petals && dt > 0) {
      const pc = race.player.car
      const pos = this.petals.pos
      for (let i = 0; i < pos.length; i += 3) {
        const wind = this.theme.wind
        pos[i] += Math.sin(this.time * 1.7 + i) * dt * 2.2 - dt * wind.direction[0] * wind.strength * 3.2
        pos[i + 1] -= dt * (1.6 + (i % 5) * 0.22)
        pos[i + 2] += Math.cos(this.time * 1.3 + i) * dt * 2 - dt * wind.direction[1] * wind.strength * 3.2
        if (pos[i + 1] < groundY + 0.2 || pos[i + 1] > groundY + 32) pos[i + 1] = groundY + 24
        if (pos[i] - pc.x > 70) pos[i] -= 140
        if (pos[i] - pc.x < -70) pos[i] += 140
        if (pos[i + 2] - pc.z > 70) pos[i + 2] -= 140
        if (pos[i + 2] - pc.z < -70) pos[i + 2] += 140
      }
      this.petals.points.geometry.attributes.position.needsUpdate = true
    }
    if (this.grade) {
      const pc = race.player.car
      const target = this.reducedMotion ? 0 : pc.boostTime > 0 || pc.nitroOn ? 1 : Math.max(0, (speedOf(pc) - 46) / 30) * 0.45
      const u = this.grade.uniforms.uBoost
      u.value += (target - u.value) * (1 - Math.exp(-dt * 3.5))
    }
    if (!this.orbit) this.updateDecor(this.camera.position.x, this.camera.position.z)
    if (this.composer && !this.orbit) this.composer.render()
    else this.renderer.render(this.scene, this.camera)
    if (import.meta.env.DEV) (window as unknown as { __speedInfo?: unknown }).__speedInfo = { ...this.renderer.info.render }
  }

  private syncCar(r: Racer, dt: number, pose: RenderPose): void {
    const v = this.view(r)
    const c = r.car
    const s = this.track.at(r.index)
    const groundY = this.track.heightAt(pose.x, pose.z, r.index)
    v.settleK += (c.settle - v.settleK) * (1 - Math.exp(-dt * 10))
    // The body rides the road on a stiff spring fed the road's vertical speed: it tracks
    // hills exactly but absorbs the centimetre steps the height read can still make where
    // the nearest-sample hint changes on a graded corner, and the lateral shove of a wall
    // clamp. A teleport (respawn, garage) snaps instead of gliding through the scenery.
    const gradeAlong = this.track.gradeAt(pose.x, pose.z, r.index) * (Math.sin(pose.heading) * s.t.x + Math.cos(pose.heading) * s.t.z)
    const roadVy = this.track.gradeAt(pose.x, pose.z, r.index) * (c.vx * s.t.x + c.vz * s.t.z)
    if (v.yK === null || Math.abs(v.yK - groundY) > 1.5) {
      v.yK = groundY
      v.yVel = roadVy
    } else {
      const spring = { y: v.yK, vy: v.yVel }
      stepSpring(spring, groundY, roadVy, 22, dt)
      v.yK = spring.y
      v.yVel = spring.vy
    }
    v.group.position.set(pose.x, v.yK + 0.02 - v.settleK * 0.07, pose.z)
    // A rival that has come right up to the camera would hide your own car: let it fade out of view until it is past.
    // Rivals too near the lens are hidden (they would block the view); in the garage only your own car shows.
    const marker = v.group.getObjectByName('arrow')
    // In the car (cockpit/hood) the arrow over your own roof would hang in the
    // windscreen; the glass steps aside in the cockpit so it never veils the road.
    const inCar = r.isPlayer && !this.orbit ? Math.max(this.modeWeight('cockpit'), this.modeWeight('hood')) : 0
    if (marker) { marker.visible = !this.orbit && inCar < 0.45; marker.position.y = v.height + 1.75 + (this.reducedMotion ? 0 : Math.sin(this.time * 3.2) * 0.09) }
    // From the cockpit your own lamp halos would hang in the windscreen; the pool
    // on the road ahead stays, the blobs at the lamps go.
    v.lampHalo.visible = !(r.isPlayer && inCar > 0.45)
    if (r.isPlayer) {
      // Both in-car cameras sit inside the shell: the hood eye of a heavy
      // vehicle is inside the tractor cab (half-length minus 0.55 m), so
      // hiding the shell only for the cockpit left the hood view staring at
      // the cab's black interior 0.27 m from the lens (user screenshot,
      // 2026-12-23, Daichi black screen). Glass and shell step
      // aside for either in-car camera; only the detailed dash is
      // cockpit-only.
      const cockpit = !this.orbit && Math.max(this.modeWeight('cockpit'), this.modeWeight('hood')) > 0.45
      for (const g of v.glass) g.visible = !cockpit
      // Clip the exterior shell behind the dash: roof, doors and pillars go,
      // the low bonnet ahead of the windscreen stays. Without this the green
      // shell cut diagonally across the first cockpit screenshot.
      if (cockpit !== v.shellClipped) {
        v.shellClipped = cockpit
        for (const m of v.shellMats) {
          m.clippingPlanes = cockpit ? [v.shellClip] : null
          m.needsUpdate = true
        }
        // A heavy cab's shell is all around the eye (container, upper deck):
        // clipping one plane cannot clear it, so it steps aside entirely and
        // the detailed cab interior is what the camera sees.
        for (const o of v.shellMeshes) o.visible = !cockpit
      }
      // Detailed interior takes over from the grafted one as the camera
      // swoops into the seat. Not in the garage: there the full garage model
      // already has its own interior, and overlaying the cockpit build put
      // black boxes through the windscreen and door cards outside the body
      // (harness screenshot, 2026-12-22).
      const detail = !this.orbit && this.modeWeight('cockpit') > 0.04
      if (v.cockpit) v.cockpit.group.visible = detail
      // The grafted interior (and its steering wheel) also steps aside in
      // the hood view, where the shell is already gone: a floating wheel
      // over the road is the same bug in miniature.
      for (const o of v.interior) o.visible = !detail && !cockpit
      if (detail && v.cockpit) {
        v.cockpit.update({
          // Same number the HUD shows (speedOf), never the forward component:
          // the cluster once read 78 while the HUD read 176.
          speedKmh: speedOf(c) * 3.6,
          steer: v.steerK,
          boost: c.boostTime > 0 || c.nitroOn,
          nitro: c.nitro,
          theme: this.track.def.theme,
          time: this.time,
          aspect: this.camera.aspect,
          cockpitView: !this.orbit && this.modeWeight('cockpit') > 0.04,
        })
      }
    }
    // A rival beside the cockpit is racing you, not hiding your car: only a car
    // practically on the lens fades there, where the chase camera needs 6.5 m.
    // The floor is the rival's own half-length: a heavy rival's shell reaches
    // ~4.4 m from its centre, and a cockpit eye inside that shell saw a black
    // screen (user screenshot, 2026-12-23) because the old flat 4.1 m
    // reduction let the shell swallow the camera before the fade kicked in.
    const inCarW = this.orbit ? 0 : Math.max(this.modeWeight('cockpit'), this.modeWeight('hood'))
    const fadeDist = Math.max(3.2, v.half + 3.4) * (1 - inCarW) + (v.half + 0.6) * inCarW
    v.group.visible = this.orbit ? r.isPlayer : r.isPlayer || Math.hypot(pose.x - this.camera.position.x, pose.z - this.camera.position.z) > fadeDist
    // The body leans out of a turn and nods under power.
    const speed = speedOf(c)
    const vf = forwardSpeed(c)
    v.group.rotation.order = 'YXZ'
    v.group.rotation.y = pose.heading
    // The nose follows the hill: pitch by the continuous grade along the car's own
    // heading, lightly damped. The per-sample grade used before pitched the body (and
    // the dash with it) in one step every 3 m — the cockpit rattle the driver reported.
    const pitchTarget = -Math.atan(gradeAlong)
    if (Math.abs(pitchTarget - v.pitchK) > 0.25) v.pitchK = pitchTarget
    else v.pitchK += (pitchTarget - v.pitchK) * (1 - Math.exp(-dt * 16))
    v.group.rotation.x = v.pitchK
    // A spun-out car turns on the spot (the body only: the path it takes is still the car's).
    v.body.rotation.y = c.stun > 0 ? c.spin : v.body.rotation.y * Math.max(0, 1 - dt * 12)
    v.bubble.visible = c.shield > 0
    if (c.shield > 0) { const pulse = 1 + Math.sin(this.time * 6) * 0.04 + (c.shield < 2 && Math.floor(this.time * 8) % 2 ? -0.08 : 0); v.bubble.scale.set((v.halfWidth + 0.55) * pulse, (v.height / 2 + 0.55) * pulse, (v.half + 0.55) * pulse) }
    // A motorcycle leans into the turn with its rider; a heavy vehicle rolls
    // the other way, slowly. Cars keep their small body roll.
    const leanAmount = v.kind === 'moto' ? 0.52 : v.kind === 'heavy' ? -0.035 : v.kind === 'formula' ? 0.025 : 0.05
    const lean = (c.drifting ? c.driftDir * leanAmount * (0.7 + 0.5 * c.driftQuality) : c.steer * leanAmount) * Math.min(1, speed / (v.kind === 'moto' ? 22 : 30))
    v.body.rotation.z += (lean - v.body.rotation.z) * (1 - Math.exp(-dt * (v.kind === 'moto' ? 7 : 6)))
    // Trailer articulation follows the yaw rate: the box lags the cab into a
    // turn and straightens on the exit, clamped well short of a jackknife.
    if (v.setTrailer) {
      let yawRate = 0
      if (v.prevHeading !== null && dt > 0) {
        let dh = pose.heading - v.prevHeading
        while (dh > Math.PI) dh -= Math.PI * 2
        while (dh < -Math.PI) dh += Math.PI * 2
        yawRate = dh / dt
      }
      v.prevHeading = pose.heading
      // Physics owns the articulation now (car.trailerAngle, jackknife-clamped);
      // the visual just follows it so collision and picture agree.
      void yawRate
      const target = Math.max(-0.65, Math.min(0.65, c.trailerAngle))
      v.trailerK += (target - v.trailerK) * (1 - Math.exp(-dt * 14))
      v.setTrailer(v.trailerK)
    }
    v.body.rotation.x += ((c.boostTime > 0 || c.nitroOn ? -0.03 : 0.0) - v.body.rotation.x) * (1 - Math.exp(-dt * 5))
    if (r.isPlayer) {
      // The shell clipping plane rides the car: normal along its nose, through
      // the dash, so the bonnet survives and everything behind it is cut.
      v.group.updateMatrixWorld(true)
      const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(v.body.getWorldQuaternion(new THREE.Quaternion()))
      const point = v.body.localToWorld(new THREE.Vector3(0, 0, v.shellClipZ))
      v.shellClip.setFromNormalAndCoplanarPoint(normal, point)
    }
    v.spin += (vf / v.wheelR) * dt
    for (const w of v.wheels) w.rotation.x = v.spin
    for (const w of v.front) w.rotation.y = -c.steer * (v.kind === 'moto' ? 0.34 : v.kind === 'heavy' ? 0.3 : 0.4)
    // The steering wheel follows the steer, damped.
    if (dt > 0) {
      v.steerK += (c.steer - v.steerK) * (1 - Math.exp(-dt * 10))
      if (v.setSteer) v.setSteer(v.steerK)
    }
    // Flame and underglow on boost.
    const boosting = c.boostTime > 0 || c.nitroOn
    v.flameK += ((boosting ? 1 : 0) - v.flameK) * (1 - Math.exp(-dt * 9))
    v.flame.visible = v.flameK > 0.03
    if (v.flame.visible) {
      v.flame.scale.set(v.flameK, v.flameK * (0.7 + Math.sin(this.time * 55) * 0.25 + (c.double ? 0.6 : 0)), v.flameK)
      ;(v.flame.material as THREE.MeshBasicMaterial).color.setHex(c.double ? 0xff9a3a : 0x5fd0ff)
    }
    // Night lamps: headlight pool ahead, tail halo behind, brake flare from the deceleration.
    // Both night tracks get them; only Arc City's wet road throws spray (below).
    const night = isNight(this.track.def.theme) && !this.orbit
    const braking = dt > 0 && vf > 6 && (v.prevVf - vf) / dt > 7 ? 1 : 0
    if (dt > 0) v.prevVf = vf
    const beamMat = v.beam.material as THREE.MeshBasicMaterial
    beamMat.opacity += ((night ? (this.quality === 'low' ? 0.17 : 0.23) : 0) - beamMat.opacity) * Math.min(1, dt * 8)
    const haloMat = (v.lampHalo.children[0] as THREE.Sprite).material as THREE.SpriteMaterial
    haloMat.opacity += ((night ? 0.4 : 0) - haloMat.opacity) * Math.min(1, dt * 8)
    const tailMat = v.tailGlow.material as THREE.MeshBasicMaterial
    tailMat.opacity += ((night ? 0.18 + braking * 0.4 : braking * 0.35) - tailMat.opacity) * Math.min(1, dt * 14)
    if (v.setLampGlow) v.setLampGlow(this.orbit ? 0.8 : this.theme.lamps, braking)
    const glowMat = v.glow.material as THREE.MeshBasicMaterial
    const under = r.underglow && r.underglow !== 'none' ? r.underglow : null
    glowMat.opacity += ((c.drifting ? 0.12 + c.tier * 0.03 : under ? (this.orbit ? 0.42 : night ? 0.23 : 0.14) : this.orbit ? 0 : this.theme.under) - glowMat.opacity) * Math.min(1, dt * 8)
    // Tier colours cross-fade instead of snapping on the frame the tier ticks up.
    glowMat.color.lerp(new THREE.Color(c.drifting || c.tier > 0 ? TIER_COLOURS[c.tier] : (under ?? '#19e3ff')), 1 - Math.exp(-dt * 6))
    if (v.placeholder) {
      // A car that has not arrived yet throws no light, flame or shield.
      v.flame.visible = false
      v.bubble.visible = false
      beamMat.opacity = 0
      haloMat.opacity = 0
      tailMat.opacity = 0
      glowMat.opacity = 0
    }
    // Sparks from the back wheels in a drift, in the colour of the tier reached; flame sparks when boosting.
    if (c.drifting && speed > 8) {
      const fx = Math.sin(pose.heading)
      const fz = Math.cos(pose.heading)
      for (const side of [-1, 1]) {
        const rx = -Math.cos(pose.heading)
        const rz = Math.sin(pose.heading)
        const bx = pose.x - fx * 1.6 + rx * side * 1.05
        const bz = pose.z - fz * 1.6 + rz * side * 1.05
        if (this.quality !== 'low' && Math.floor(this.time * (26 + c.tier * 14)) % 2 === 0) this.puff(bx, groundY + 0.5, bz, -fx * 2 + rx * side * 1.5, 1.1, -fz * 2 + rz * side * 1.5)
        this.spark(bx, groundY + 0.35, bz, -fx * 4 + rx * side * 3 + (Math.sin(this.time * 91 + side) * 2), 2.4 + Math.abs(Math.sin(this.time * 63)) * 2, -fz * 4 + rz * side * 3, TIER_COLOURS[c.tier], 0.45)
      }
    }
    if (boosting && Math.floor(this.time * 40) % 2 === 0) {
      const fx = Math.sin(pose.heading)
      const fz = Math.cos(pose.heading)
      this.spark(pose.x - fx * 2.6, groundY + 0.8, pose.z - fz * 2.6, -fx * 12, 0.5, -fz * 12, c.double ? 0xff9a3a : 0x8fe0ff, 0.3)
    }
    // On the wet Neon road the tyres throw up spray: a rooster tail at speed, more in a drift.
    // Sài Gòn's road is dry, so no spray there.
    if (this.track.def.theme === 'neon' && !this.orbit && speed > 13 && !c.offRoad) {
      const fx = Math.sin(pose.heading)
      const fz = Math.cos(pose.heading)
      const rx = -Math.cos(pose.heading)
      const rz = Math.sin(pose.heading)
      const rate = c.drifting ? 3 : speed > 34 ? 2 : 1
      for (let n = 0; n < rate; n += 1) {
        for (const side of [-1, 1]) {
          const wob = Math.sin(this.time * 47 + n * 3 + side * 2)
          this.sprayPuff(
            pose.x - fx * 1.7 + rx * side * 1.05 + wob * 0.35,
            groundY + 0.16,
            pose.z - fz * 1.7 + rz * side * 1.05,
            -fx * (2.5 + speed * 0.09) + rx * side * (1.8 + (c.drifting ? 2.6 : 0)) + wob * 1.4,
            0.55 + speed * 0.016 + Math.abs(wob) * 0.4,
            -fz * (2.5 + speed * 0.09) + rz * side * (1.8 + (c.drifting ? 2.6 : 0))
          )
        }
      }
    }
  }

  private ghostCar: THREE.Group | null = null

  /** The best run so far, as a see-through car. */
  private syncGhost(pose: { x: number; z: number; heading: number } | null): void {
    if (!pose) {
      if (this.ghostCar) this.ghostCar.visible = false
      return
    }
    if (!this.ghostCar) {
      const built = buildCar('#bfe6ff', false)
      built.group.traverse((o) => {
        const mesh = o as THREE.Mesh
        if (!mesh.isMesh) return
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        for (const m of mats) {
          m.transparent = true
          m.opacity = Math.min(m.opacity, 0.38)
          m.depthWrite = false
        }
      })
      built.flame.visible = false
      built.glow.visible = false
      this.ghostCar = built.group
      this.scene.add(built.group)
    }
    this.ghostCar.visible = true
    this.ghostCar.position.set(pose.x, this.track.heightAtPoint(pose.x, pose.z) + 0.02, pose.z)
    this.ghostCar.rotation.y = pose.heading
  }

  /** Forgets the ghost car (a new race with another best run). */
  clearGhost(): void {
    if (!this.ghostCar) return
    this.scene.remove(this.ghostCar)
    const seen = new Set<THREE.Material>()
    this.ghostCar.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh && !(o as THREE.Sprite).isSprite) return
      ;(mesh as THREE.Mesh).geometry?.dispose()
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      for (const m of mats) if (m && !seen.has(m)) { seen.add(m); m.dispose() }
    })
    this.ghostCar = null
  }

  /** Boxes, bombs, slicks and rockets. */
  private syncItems(race: Race, dt: number): void {
    const items = race.items
    if (!items) {
      if (this.itemsRef) this.clearItems()
      return
    }
    if (this.itemsRef !== items) {
      this.clearItems()
      this.itemsRef = items
      const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1.6, 1.6, 1.6), new THREE.MeshStandardMaterial({ color: 0xffd23a, emissive: 0xffa800, emissiveIntensity: 0.7, roughness: 0.3 }), items.boxes.length)
      mesh.frustumCulled = false
      this.boxMesh = mesh
      this.scene.add(mesh)
    }
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const e = new THREE.Euler()
    items.boxes.forEach((b, i) => {
      const scale = b.cooldown > 0 ? 0.0001 : 1 + Math.sin(this.time * 4 + i) * 0.08
      e.set(0.4, this.time * 1.8 + i, 0.3)
      q.setFromEuler(e)
      // Low enough to read as something the car drives through, not under: centre ~1.15 m.
      m.compose(new THREE.Vector3(b.x, this.track.at(b.index).p.y + 1.15 + Math.sin(this.time * 3 + i) * 0.15, b.z), q, new THREE.Vector3(scale, scale, scale))
      this.boxMesh!.setMatrixAt(i, m)
    })
    this.boxMesh!.instanceMatrix.needsUpdate = true
    // Hazards.
    while (this.hazardPool.length < items.hazards.length) {
      const g = new THREE.Group()
      const bomb = new THREE.Mesh(new THREE.SphereGeometry(0.55, 14, 12), new THREE.MeshStandardMaterial({ color: 0x23262f, roughness: 0.4 }))
      bomb.position.y = 0.55
      bomb.name = 'bomb'
      const fuse = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff5a3d }))
      fuse.position.set(0, 1.9, 0)
      bomb.add(fuse)
      const slick = new THREE.Mesh(new THREE.CircleGeometry(3, 18), new THREE.MeshBasicMaterial({ color: 0x2a1d3a, transparent: true, opacity: 0.9 }))
      slick.rotation.x = -Math.PI / 2
      slick.position.y = 0.07
      slick.name = 'slick'
      g.add(bomb, slick)
      this.scene.add(g)
      this.hazardPool.push(g)
    }
    this.hazardPool.forEach((g, i) => {
      const h = items.hazards[i]
      g.visible = !!h
      if (!h) return
      g.position.set(h.x, this.track.heightAtPoint(h.x, h.z), h.z)
      g.getObjectByName('bomb')!.visible = h.kind === 'bomb'
      g.getObjectByName('slick')!.visible = h.kind === 'slick'
      if (h.kind === 'bomb') g.getObjectByName('bomb')!.scale.setScalar(1 + Math.sin(this.time * 12) * 0.06)
    })
    // Rockets.
    while (this.missilePool.length < items.missiles.length) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.45, 2.2, 8), new THREE.MeshStandardMaterial({ color: 0xf5e6c8, emissive: 0xff7a45, emissiveIntensity: 0.6 }))
      this.scene.add(cone)
      this.missilePool.push(cone)
    }
    this.missilePool.forEach((cone, i) => {
      const mi = items.missiles[i]
      cone.visible = !!mi
      if (!mi) return
      const my = this.track.heightAtPoint(mi.x, mi.z) + 1.3
      cone.position.set(mi.x, my, mi.z)
      cone.rotation.set(Math.PI / 2, 0, 0)
      cone.rotation.order = 'YXZ'
      cone.rotation.y = mi.heading
      this.spark(mi.x - Math.sin(mi.heading) * 1.4, my, mi.z - Math.cos(mi.heading) * 1.4, 0, 0.5, 0, 0xffa23a, 0.35)
    })
    void dt
  }

  private clearItems(): void {
    if (this.boxMesh) {
      this.scene.remove(this.boxMesh)
      this.boxMesh.dispose()
      this.boxMesh.geometry.dispose()
      ;(this.boxMesh.material as THREE.Material).dispose()
    }
    this.boxMesh = null
    for (const g of [...this.hazardPool, ...this.missilePool]) {
      this.scene.remove(g)
      g.traverse((o) => {
        const mesh = o as THREE.Mesh
        if (!mesh.isMesh) return
        mesh.geometry.dispose()
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        for (const m of mats) m.dispose()
      })
    }
    this.hazardPool = []
    this.missilePool = []
    this.itemsRef = null
  }

  /** What the paint and the glass reflect on the road, and the garage's own studio. */
  env: THREE.Texture | null = null
  readonly studio: Studio

  /** In the garage the world is put away: the car stands in a dark studio and the camera is where you have dragged it.
      The Speed home uses the same studio as a showcase: the car turns slowly and sits clear of the menu. */
  orbit = false
  orbitFrame: 'garage' | 'home' = 'garage'
  readonly garageCam = new GarageCamera()
  private away: { object: THREE.Object3D; was: boolean }[] = []
  private kept: { background: THREE.Scene['background']; fog: THREE.Scene['fog']; exposure: number; lights: [THREE.Light, number][] } | null = null

  setOrbit(on: boolean, body: string, frame: 'garage' | 'home' = 'garage', spin = 0): void {
    this.orbitFrame = frame
    this.garageCam.spin = on ? spin : 0
    if (on === this.orbit) {
      if (on) this.showGarageCar(body)
      return
    }
    this.orbit = on
    if (on) {
      this.enterStudio()
      this.garageCam.reset()
      // The home showcase starts front-three-quarter, then the turntable turns.
      if (frame === 'home') { this.garageCam.azimuth = 0.52; this.garageCam.elevation = 0.17 }
      this.garageCam.attach(this.renderer.domElement)
      this.showGarageCar(body)
    } else {
      this.garageCam.detach()
      this.leaveStudio()
      this.reset()
    }
  }

  /** Starts the showcase car's models coming (race size first, then full
   *  size). The view swaps itself in place as each lands — see view(). */
  showGarageCar(body: string): void {
    void loadGarageCar(body)
  }

  /**
   * Repaints the player's existing view in place — paint, finish, rims,
   * glass and livery — so dragging the colour picker does not rebuild six
   * cars (and re-clone every material) per input event. False when there is
   * no player view yet; the caller then rebuilds as before.
   */
  recolourPlayer(look: { paint: string; rims: string; finish?: PaintFinish; glass?: { colour: string; opacity: number }; livery?: Livery }, playerId: number): boolean {
    const v = this.views.get(playerId)
    if (!v) return false
    if (v.model) {
      for (const m of v.model.paintMats) {
        m.color.set(look.paint)
        const physical = m as THREE.MeshPhysicalMaterial
        if ('clearcoat' in physical) {
          const f = look.finish
          physical.metalness = f?.metalness ?? 0.3
          physical.roughness = f?.roughness ?? 0.34
          physical.clearcoat = f?.clearcoat ?? 1
          physical.clearcoatRoughness = f?.clearcoatRoughness ?? 0.09
          physical.iridescence = f?.iridescence ?? 0
          if (physical.iridescence) physical.iridescenceIOR = 1.6
          physical.sheen = f?.sheen ?? 0
          if (physical.sheen) physical.sheenColor.set('#ffffff')
        }
      }
      for (const m of v.model.rimMats) m.color.set(look.rims)
      for (const m of v.model.glassMats) {
        const dark = m.name === 'Glass_Dark'
        // Closed Vinfets wear the opaque privacy film (see car-model):
        // repainting in place must not lift it, or the empty cabin shows.
        if (VIET_CLOSED_IDS.has(v.model.body)) {
          m.color.set(look.glass?.colour ?? (dark ? 0x1e3044 : 0x2e465e)).multiplyScalar(look.glass ? 0.5 : 1)
          m.opacity = 1
          if (m.transparent) {
            m.transparent = false
            m.depthWrite = true
            m.needsUpdate = true
          }
          continue
        }
        if (v.model.body === 'vf9cabrio') {
          // Lone windscreen stays light under the smoked default.
          m.color.set(look.glass && look.glass.opacity >= 0.8 ? look.glass.colour : 0x8fb4c9).multiplyScalar(0.78)
          m.opacity = look.glass && look.glass.opacity >= 0.8 ? 0.66 : look.glass ? 0.42 : 0.28
          continue
        }
        m.color.set(look.glass?.colour ?? (dark ? 0x40586e : 0x7e9db4))
        const base = look.glass ? Math.min(0.88, look.glass.opacity + (dark ? 0.14 : 0)) : dark ? 0.7 : 0.56
        m.opacity = this.orbit && look.glass ? Math.min(0.72, Math.max(0.36, base * 0.85)) : base
      }
      if (look.livery) {
        const pieces: THREE.Object3D[] = []
        v.model.decalRoot.traverse((o) => {
          if (o.name === 'livery') pieces.push(o)
        })
        for (const piece of pieces) {
          const mesh = piece as THREE.Mesh
          mesh.geometry.dispose()
          const mat = mesh.material as THREE.MeshStandardMaterial
          mat.map?.dispose()
          mat.dispose()
          piece.parent?.remove(piece)
        }
        addLivery(v.model.decalRoot, v.model.paintMeshes, look.livery, { ...v.model.dims, kind: v.model.kind, body: v.model.body }, this.orbit ? this.studio.env : this.env, this.orbit ? 1.15 : this.theme.envScale, v.model.liveryParentFor)
      }
    } else {
      v.fallbackPaint?.color.set(look.paint)
      v.fallbackStripe?.color.set(look.rims)
    }
    return true
  }

  private enterStudio(): void {
    const keep = new Set<THREE.Object3D>([this.studio.group])
    for (const v of this.views.values()) keep.add(v.group)
    this.away = []
    const lights: [THREE.Light, number][] = []
    for (const child of this.scene.children) {
      if ((child as THREE.Light).isLight) {
        lights.push([child as THREE.Light, (child as THREE.Light).intensity])
        // Sakura's daylight is brighter now; scale harder so the garage keeps its old light.
        const day = !isNight(this.track.def.theme)
        ;(child as THREE.Light).intensity *= (child as THREE.HemisphereLight).isHemisphereLight ? (day ? 0.19 : 0.35) : day ? 0.5 : 0.55
        continue
      }
      if (keep.has(child)) continue
      this.away.push({ object: child, was: child.visible })
      child.visible = false
    }
    this.kept = { background: this.scene.background, fog: this.scene.fog, exposure: this.renderer.toneMappingExposure, lights }
    this.scene.background = new THREE.Color(0x05070d)
    this.scene.fog = null
    this.renderer.toneMappingExposure = 1.0
    this.studio.group.visible = true
  }

  private leaveStudio(): void {
    for (const { object, was } of this.away) object.visible = was
    this.away = []
    if (this.kept) {
      this.scene.background = this.kept.background
      this.scene.fog = this.kept.fog
      this.renderer.toneMappingExposure = this.kept.exposure
      for (const [light, intensity] of this.kept.lights) light.intensity = intensity
    }
    this.kept = null
    this.studio.group.visible = false
    this.camera.clearViewOffset()
    // A weather variant picked in the garage lands now that the world is back.
    this.decorForce = true
    this.applyWeather()
  }

  private orbitCamera(c: CarState, dt: number, groundY: number, view: CarView | undefined): void {
    const cam = this.garageCam
    cam.step(dt)
    // A long lens, like a photograph of a car; a tall narrow screen gets a wider one, so the car still fills it, and the camera
    // stands as far back as the car needs to fit whatever shape the screen is.
    const aspect = this.camera.aspect
    const fov = Math.min(54, Math.max(36, 36 + (1.2 - aspect) * 40))
    const fit = Math.max((view?.half ?? 2.5) < 1.6 ? 4.7 : 6.6, (view?.half ?? 2.5) * 2.9, (view?.height ?? 1.5) * 3.2)
    const need = fit / (2 * Math.tan((fov * Math.PI) / 360) * Math.min(1.8, aspect))
    const home = this.orbitFrame === 'home'
    const dist = Math.min(30, Math.max(6.6, need)) * cam.zoom * (home ? (aspect > 1.05 ? 0.94 : 0.82) : 1)
    const a = c.heading + cam.azimuth
    const flat = Math.cos(cam.elevation)
    this.camera.position.set(c.x + Math.sin(a) * flat * dist, groundY + 0.5 + Math.sin(cam.elevation) * dist, c.z + Math.cos(a) * flat * dist)
    this.camera.lookAt(c.x, groundY + Math.max(home ? 0.32 : 0.1, (view?.height ?? 1.5) * 0.32), c.z)
    this.camera.fov += (fov - this.camera.fov) * Math.min(1, dt * 6)
    const w = this.renderer.domElement.clientWidth || 1
    const h = this.renderer.domElement.clientHeight || 1
    if (home && aspect > 1.05) {
      // The menu owns the left of the screen: the car stands right of centre, clear of it.
      this.camera.setViewOffset(w, h, -w * 0.17, h * 0.015, w, h)
    } else if (home) {
      // A phone: title above, menu below, the car in the lit space between.
      this.camera.setViewOffset(w, h, 0, h * 0.07, w, h)
    } else {
      // The sheet of choices covers the bottom of the screen: the picture is lifted so the car stands in what is left.
      this.camera.setViewOffset(w, h, 0, h * 0.11, w, h)
    }
    if (this.camera.near !== 0.5) this.camera.near = 0.5
    this.camera.updateProjectionMatrix()
    this.camReady = false
  }

  /** The race camera in use. */
  get cameraMode(): CameraMode {
    return this.camMode
  }

  /**
   * Chooses a race camera. The change is a swoop, never a cut: both poses are
   * computed from the car every frame and blended over ~0.65 s, so the camera
   * travels from behind the car into the seat (or back out) while the race
   * runs. `instant` is for restoring the saved choice before the first frame.
   */
  setCameraMode(mode: CameraMode, instant = false): void {
    if (mode === this.camMode && this.camBlend >= 1) return
    this.camPrevMode = instant ? mode : this.camMode
    this.camMode = mode
    if (instant || !this.camLastCar) {
      this.camBlend = 1
      this.camFrom = null
      return
    }
    const car = this.camLastCar
    const cos = Math.cos(car.heading)
    const sin = Math.sin(car.heading)
    const local = (x: number, y: number, z: number) => {
      const dx = x - car.x
      const dz = z - car.z
      return { x: dx * cos - dz * sin, y: y - car.groundY, z: dx * sin + dz * cos }
    }
    const pos = local(this.camera.position.x, this.camera.position.y, this.camera.position.z)
    const look = local(this.camLastLook.x, this.camLastLook.y, this.camLastLook.z)
    this.camFrom = {
      x: pos.x, y: pos.y, z: pos.z, lx: look.x, ly: look.y, lz: look.z,
      fov: this.camera.fov, roll: this.camLastRoll, near: this.camera.near,
    }
    this.camBlend = 0
  }

  /** The next camera in the cycle (C key, on-screen button, gamepad). */
  cycleCamera(): CameraMode {
    const next = CAMERA_MODES[(CAMERA_MODES.indexOf(this.camMode) + 1) % CAMERA_MODES.length]
    this.setCameraMode(next)
    return next
  }

  /** How much of `mode` the current blend is showing, 0..1. */
  private modeWeight(mode: CameraMode): number {
    if (this.camBlend >= 1) return this.camMode === mode ? 1 : 0
    const t = this.camBlend * this.camBlend * (3 - 2 * this.camBlend)
    return (this.camMode === mode ? t : 0) + (this.camPrevMode === mode ? 1 - t : 0)
  }

  private followCamera(c: CarState, dt: number, groundY: number, lookY: number, view: CarView | undefined, pose: RenderPose, index: number): void {
    const speed = speedOf(c)
    const speed01 = Math.min(1, speed / 62)
    if (!this.camReady) {
      this.camHeading = pose.heading
      this.camVelHeading = pose.heading
      this.camFov = 62
      this.camLookHeading = pose.heading
      this.camDrift = 0
      this.camBoost = 0
      this.camBack = 8.5
      this.camInto = 0
      this.camRoll = 0
      this.camGrade = 0
      this.camLean = 0
      this.camEyeY = null
      this.camPrevMode = this.camMode
      this.camBlend = 1
      this.camFrom = null
      this.camReady = true
    }
    if (this.camBlend < 1) this.camBlend = Math.min(1, this.camBlend + dt / 0.65)
    // Blend into the drift framing over ~0.35 s: the follow rate, look offset, roll and
    // dolly all ease together, so a drift reads as the camera sliding round, not a cut.
    this.camDrift += ((c.drifting ? 1 : 0) - this.camDrift) * (1 - Math.exp(-dt * 3.4))
    // The chase camera aims between where the nose points and where the car is
    // actually travelling: in a drift the velocity heading takes over half the
    // aim, so the road being slid along stays centred instead of leaving the
    // frame sideways. The blend is damped on its own clock and the deviation
    // from the nose is capped, so a spin or a reverse never whips the lens.
    const velHeading = speed > 3 ? Math.atan2(c.vx, c.vz) : pose.heading
    let velDiff = velHeading - pose.heading
    while (velDiff > Math.PI) velDiff -= Math.PI * 2
    while (velDiff < -Math.PI) velDiff += Math.PI * 2
    const velWeight = Math.min(1, speed / 25) * (0.12 + 0.43 * this.camDrift) * (Math.abs(velDiff) > 1.2 ? 0.25 : 1)
    const aimHeading = pose.heading + Math.max(-0.65, Math.min(0.65, velDiff * velWeight))
    let aimDiff = aimHeading - this.camVelHeading
    while (aimDiff > Math.PI) aimDiff -= Math.PI * 2
    while (aimDiff < -Math.PI) aimDiff += Math.PI * 2
    this.camVelHeading += aimDiff * (1 - Math.exp(-dt * (6 - 1.8 * this.camDrift)))
    // The camera still lags that aim, so a drift swings it round the car.
    let diff = this.camVelHeading - this.camHeading
    while (diff > Math.PI) diff -= Math.PI * 2
    while (diff < -Math.PI) diff += Math.PI * 2
    const follow = 5 + (2.6 - 5) * this.camDrift
    this.camHeading += diff * (1 - Math.exp(-dt * follow))
    const boosting = c.boostTime > 0 || c.nitroOn
    this.camBoost += ((boosting ? 1 : 0) - this.camBoost) * (1 - Math.exp(-dt * 3))
    const sizeBack = Math.max(0, (view?.half ?? 2.5) - 2.5) * 1.15 + Math.max(0, (view?.height ?? 1.5) - 1.5) * 0.8
    const backTarget = 8.5 + sizeBack + speed01 * 2.4 + this.camBoost * 1.7
    this.camBack += (backTarget - this.camBack) * (1 - Math.exp(-dt * 2.8))
    // The camera rides the hill smoothly instead of stepping with each sample.
    if (this.camY === null || Math.abs(this.camY - groundY) > 25) this.camY = groundY
    this.camY += (groundY - this.camY) * (1 - Math.exp(-dt * 4.5))
    this.shake = Math.max(this.shake * Math.exp(-dt * 6), c.bump * 0.9, this.camBoost * 0.18)
    // Look further up the road and a little into the turn, the way the reference games do:
    // the car sits low in frame and the corner opens up ahead of it.
    const intoTarget = ((c.steer * 1.5) * (1 - this.camDrift) + c.driftDir * 2.6 * this.camDrift) * Math.min(1, speed / 30)
    this.camInto += (intoTarget - this.camInto) * (1 - Math.exp(-dt * 4))
    const rollTarget = ((c.steer * 0.012) * (1 - this.camDrift) + c.driftDir * 0.035 * this.camDrift) * Math.min(1, speed / 34)
    this.camRoll += (rollTarget - this.camRoll) * (1 - Math.exp(-dt * 4))
    // In-car look heading: between the nose and where the car is actually going,
    // so in a drift the lens looks into the corner, at the apex, not at the wall.
    // Damped like everything else here — it turns, it never snaps.
    const lookTarget = pose.heading - c.slipAngle * 0.5 * this.camDrift - c.steer * 0.04
    let lookDiff = lookTarget - this.camLookHeading
    while (lookDiff > Math.PI) lookDiff -= Math.PI * 2
    while (lookDiff < -Math.PI) lookDiff += Math.PI * 2
    this.camLookHeading += lookDiff * (1 - Math.exp(-dt * 5.5))
    // The hill under the car, damped: the in-car lens pitches with a share of it, so the
    // dash stays put in frame on a climb instead of rearing against a level horizon.
    const s = this.track.at(index)
    const gradeAlong = this.track.gradeAt(pose.x, pose.z, index) * (Math.sin(pose.heading) * s.t.x + Math.cos(pose.heading) * s.t.z)
    this.camGrade += (gradeAlong - this.camGrade) * (1 - Math.exp(-dt * 2.8))
    // The lens leans a little into the turn and the drift, eased, never a hinge.
    const leanTarget = -c.steer * 0.04 - c.driftDir * 0.035 * this.camDrift
    this.camLean += (leanTarget - this.camLean) * (1 - Math.exp(-dt * 8))

    interface Pose { x: number; y: number; z: number; lx: number; ly: number; lz: number; fov: number; roll: number; near: number }
    // Car-local eye. Cockpit: the seat eye position from cabin.ts
    // (~0.58 m behind the wheel, aspect-adapted). Hood: over the nose.
    const cabin = view?.cabin
    const eyeFor = (mode: CameraMode): { x: number; y: number; z: number; fov: number; pitch: number } =>
      mode === 'hood'
        ? { x: 0, y: Math.max(0.72, (view?.height ?? 1.5) * 0.72), z: (view?.half ?? 2.3) - 0.55, fov: 64, pitch: 0.02 }
        : (cabin ? cockpitCamera(cabin, this.camera.aspect) : null) ?? { x: 0.2, y: 1.42, z: -0.9, fov: 62, pitch: 0.04 }
    // The eye spring (see camEyeY): fed the body's own vertical speed, so climbs are
    // tracked with no lag and only the shake is filtered. It follows the cockpit eye
    // even from the chase camera, so swooping into the seat starts from the right height.
    {
      const eye = eyeFor(this.camMode === 'hood' ? 'hood' : 'cockpit')
      const target = (view?.yK ?? groundY) + eye.y - (view?.settleK ?? 0) * 0.06
      if (this.camEyeY === null || Math.abs(target - this.camEyeY) > 2.5) {
        this.camEyeY = target
        this.camEyeVy = view?.yVel ?? 0
      } else {
        const spring = { y: this.camEyeY, vy: this.camEyeVy }
        stepSpring(spring, target, view?.yVel ?? 0, 16, dt)
        this.camEyeY = spring.y
        this.camEyeVy = spring.vy
      }
    }
    // A whisper of shake on boost and a road tremor; almost none for players who asked
    // for reduced motion. In the car both are cut right down — at centimetres from the
    // dash the old tremor read as the whole cockpit rattling, which is what the driver
    // reported. The chase camera keeps its shake; it is metres away and reads as speed.
    const jitter = this.shake * (this.reducedMotion ? 0.04 : 0.28)
    const tremor = this.reducedMotion ? 0 : speed01 * 0.012 + (c.offRoad ? 0.03 : 0) * Math.min(1, speed / 25)
    // Chase FOV stretches with speed and again on nitro, damped on its own
    // clock: it opens a touch faster than it closes, so boost kicks and the
    // settle after it never pumps. Cockpit/hood lenses are untouched below.
    const chaseFovTarget = this.reducedMotion ? 59 + speed01 * 5 + this.camBoost * 3 : 59 + speed01 * 15 + this.camBoost * 9
    this.camFov += (chaseFovTarget - this.camFov) * (1 - Math.exp(-dt * (chaseFovTarget > this.camFov ? 3.4 : 1.9)))
    const chaseFov = this.camFov
    const poseFor = (mode: CameraMode): Pose => {
      if (mode === 'cockpit' || mode === 'hood') {
        // Local (x, z) turns into the world by the car's heading, the same rotation the
        // body gets. Height comes from the eye spring, not rigidly from the road.
        const eye = eyeFor(mode)
        const cos = Math.cos(pose.heading)
        const sin = Math.sin(pose.heading)
        const ex = eye.x + (mode === 'cockpit' ? this.camLean : 0)
        const px = pose.x + ex * cos + eye.z * sin
        const pz = pose.z - ex * sin + eye.z * cos
        const py = this.camEyeY!
        const lh = mode === 'cockpit' ? this.camLookHeading : pose.heading + (this.camLookHeading - pose.heading) * 0.5
        // The cockpit lens barely stretches with speed: the old +8° at speed
        // shrank the dash/wheel composition the layout was measured for.
        const fov = this.reducedMotion
          ? eye.fov + speed01 * 2
          : eye.fov + speed01 * 3 + (boosting ? 2 : 0)
        // Pitch from the layout, plus a damped share of the hill so crests and tunnel
        // mouths stay in frame and the dash does not climb the windscreen; a whisper of
        // squat on boost, matching the body's nod.
        const pitch = eye.pitch + Math.atan(this.camGrade) * (mode === 'cockpit' ? 0.6 : 0.72) - this.camBoost * 0.012
        const shakeK = mode === 'cockpit' ? 0.12 : 0.18
        const tremorK = tremor * 0.35
        return {
          x: px + Math.sin(this.time * 83) * (jitter * shakeK + tremorK),
          y: py + Math.cos(this.time * 71) * (jitter * shakeK + tremorK * 0.7),
          z: pz + Math.cos(this.time * 77) * (jitter * shakeK + tremorK),
          lx: px + Math.sin(lh) * 30,
          ly: py + Math.tan(pitch) * 30,
          lz: pz + Math.cos(lh) * 30,
          fov,
          roll: this.camRoll * 0.6,
          near: 0.05,
        }
      }
      const near = mode === 'near'
      const back = near ? this.camBack * 0.62 : this.camBack
      const up = (near ? 2.35 - speed01 * 0.4 : 3.35 - speed01 * 0.65) + Math.max(0, (view?.height ?? 1.5) - 1.5) * 0.75
      let camHeight = this.camY! + up + 0.6
      if (this.tunnelGlow > 0.4) camHeight = Math.min(camHeight, groundY + 7.4)
      const into = this.camInto * (near ? 0.7 : 1)
      const ahead = (near ? 13 : 11) + speed01 * 6
      return {
        x: pose.x - Math.sin(this.camHeading) * back + Math.sin(this.time * 83) * jitter,
        y: camHeight + Math.cos(this.time * 71) * jitter,
        z: pose.z - Math.cos(this.camHeading) * back + Math.cos(this.time * 77) * jitter,
        lx: pose.x + Math.sin(this.camHeading) * ahead + Math.cos(this.camHeading) * into,
        ly: groundY * 0.55 + lookY * 0.45 + Math.max(1.15, (view?.height ?? 1.5) * 0.62),
        lz: pose.z + Math.cos(this.camHeading) * ahead - Math.sin(this.camHeading) * into,
        fov: chaseFov + (near ? 2 : 0),
        roll: this.camRoll,
        near: 0.5,
      }
    }
    const to = poseFor(this.camMode)
    // The swoop starts from the captured pose, re-placed on the car as it is
    // now, so the camera travels with the car while it changes seats.
    let from = to
    if (this.camBlend < 1 && this.camFrom) {
      const f = this.camFrom
      const cos = Math.cos(pose.heading)
      const sin = Math.sin(pose.heading)
      const world = (x: number, y: number, z: number) => ({
        x: pose.x + x * cos + z * sin,
        y: groundY + y,
        z: pose.z - x * sin + z * cos,
      })
      const pos = world(f.x, f.y, f.z)
      const look = world(f.lx, f.ly, f.lz)
      from = { x: pos.x, y: pos.y, z: pos.z, lx: look.x, ly: look.y, lz: look.z, fov: f.fov, roll: f.roll, near: f.near }
    }
    const t = this.camBlend * this.camBlend * (3 - 2 * this.camBlend)
    const mix = (a: number, b: number): number => a + (b - a) * t
    // A gentle arc over the roofline when the swoop enters or leaves the car,
    // so the lens does not clip straight through the bodywork.
    const arc = (this.camMode === 'cockpit' || this.camMode === 'hood' || this.camPrevMode === 'cockpit' || this.camPrevMode === 'hood') && this.camBlend < 1
      ? Math.sin(Math.PI * t) * 0.55
      : 0
    this.camera.position.set(mix(from.x, to.x), mix(from.y, to.y) + arc, mix(from.z, to.z))
    // Street-canyon guard: in a tight city corner the chase camera swings wide
    // enough to pass through the houses (Sài Gòn) or the tunnel wall (Sakura).
    // Keep the lens within a corridor around the centre line; the clamp is a
    // continuous function of the derived pose, so it slides instead of popping.
    if (this.camMode === 'far' || this.camMode === 'near') {
      const limit = this.track.width / 2 + (isNight(this.track.def.theme) ? 4.2 : 6.5)
      const proj = this.track.project(this.camera.position.x, this.camera.position.z, index)
      if (Math.abs(proj.lateral) > limit) {
        const sample = this.track.at(proj.index)
        const excess = proj.lateral - Math.sign(proj.lateral) * limit
        this.camera.position.x -= sample.n.x * excess
        this.camera.position.z -= sample.n.z * excess
        // Riding closer to the car in the corner: lift a little so the roofline stays in frame.
        this.camera.position.y += Math.min(1.1, Math.abs(excess) * 0.22)
      }
    }
    const lookX = mix(from.lx, to.lx)
    const lookY2 = mix(from.ly, to.ly)
    const lookZ = mix(from.lz, to.lz)
    this.camera.lookAt(lookX, lookY2, lookZ)
    this.camLastLook = { x: lookX, y: lookY2, z: lookZ }
    this.camLastRoll = mix(from.roll, to.roll)
    this.camera.rotation.z += this.camLastRoll
    this.camLastCar = { x: pose.x, z: pose.z, heading: pose.heading, groundY }
    // The lens stretches with speed and stretches again on nitro; the stretch
    // itself is damped, and a camera change blends the two lenses together.
    const targetFov = mix(from.fov, to.fov)
    this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-dt * 3.2))
    const near = mix(from.near, to.near)
    if (Math.abs(near - this.camera.near) > 0.005) this.camera.near = near
    this.camera.updateProjectionMatrix()
  }
  private stepSmoke(dt: number): void {
    const p = this.smoke
    for (let i = 0; i < p.life.length; i += 1) {
      if (p.life[i] <= 0) { p.pos[i * 3 + 1] = -100; p.fade[i] = 0; continue }
      p.life[i] -= dt
      p.fade[i] = Math.max(0, p.life[i] / 0.9)
      p.pos[i * 3] += p.vel[i * 3] * dt
      p.pos[i * 3 + 1] += p.vel[i * 3 + 1] * dt
      p.pos[i * 3 + 2] += p.vel[i * 3 + 2] * dt
    }
    p.points.geometry.attributes.position.needsUpdate = true
    p.points.geometry.attributes.aFade.needsUpdate = true
    const mat = p.points.material as THREE.ShaderMaterial
    mat.uniforms.uScale.value = this.renderer.domElement.height * 0.5
  }

  private stepSpray(dt: number): void {
    const p = this.spray
    for (let i = 0; i < p.life.length; i += 1) {
      if (p.life[i] <= 0) { p.pos[i * 3 + 1] = -100; continue }
      p.life[i] -= dt
      const drag = Math.max(0, 1 - 2.6 * dt)
      p.vel[i * 3] *= drag
      p.vel[i * 3 + 2] *= drag
      p.vel[i * 3 + 1] -= 9 * dt
      p.pos[i * 3] += p.vel[i * 3] * dt
      p.pos[i * 3 + 1] += p.vel[i * 3 + 1] * dt
      p.pos[i * 3 + 2] += p.vel[i * 3 + 2] * dt
    }
    p.points.geometry.attributes.position.needsUpdate = true
  }

  private stepParticles(dt: number): void {
    const p = this.particles
    for (let i = 0; i < p.life.length; i += 1) {
      if (p.life[i] <= 0) {
        p.pos[i * 3 + 1] = -100
        continue
      }
      p.life[i] -= dt
      p.vel[i * 3 + 1] -= 9 * dt
      p.pos[i * 3] += p.vel[i * 3] * dt
      p.pos[i * 3 + 1] += p.vel[i * 3 + 1] * dt
      p.pos[i * 3 + 2] += p.vel[i * 3 + 2] * dt
    }
    p.points.geometry.attributes.position.needsUpdate = true
    p.points.geometry.attributes.color.needsUpdate = true
  }

  dispose(): void {
    this.disposed = true
    this.generation += 1
    this.garageCam.detach()
    this.orbit = false
    this.reset()
    this.clearItems()
    this.clearGhost()
    this.scene.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose() })
    // The studio: its own disposables + env, plus the Reflector's material
    // and render target, which Studio.dispose does not reach.
    this.studio.group.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      for (const m of mats) {
        const uniforms = (m as THREE.ShaderMaterial).uniforms
        const target = uniforms?.tDiffuse?.value as { dispose?: () => void } | undefined
        if (target && typeof target.dispose === 'function') target.dispose()
        m.dispose()
      }
      mesh.geometry.dispose()
    })
    this.studio.dispose()
    if (this.env) {
      this.env.dispose()
      this.env = null
    }
    for (const item of this.owned) item.dispose()
    this.owned.length = 0
    this.shadow?.dispose()
    this.shadow = null
    this.disposeComposer()
    this.scene.clear()
    this.renderer.dispose()
  }
}
