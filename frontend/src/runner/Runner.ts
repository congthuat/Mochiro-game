// Mochiro — the runner runtime: renderer, endless world, run flow, scoring.
import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'

import { Emitter, clamp, clamp01, damp, formatScore, makeRng, randRange } from './utils'
import { RushAudio } from './audio'
import { RushInput, type RushAction } from './input'
import { RunnerAvatar } from './player'
import { ModelAvatar, preloadModel } from './model'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { translate } from '../lib/i18n'
import {
  BIOMES,
  ZONE_COUNT,
  legAt,
  roundAt,
  setJourney,
  type Leg,
  CHARACTERS,
  CHARACTER_IDS,
  PURSUIT,
  OBSTACLES,
  biomeMix,
  zoneAt,
  difficulty,
  reviveCostFor,
  powerTakesHold,
  rollMissions,
  type CharacterId,
  type DifficultySpec,
  type MissionRoll,
  type PerkId,
} from './config'
import { ObstacleManager, type Obstacle, type ObstacleKind } from './obstacles'
import { CROSSING_PERIOD, HAULER, MOVER_NEAR_MISS, PENDULUM, ROLLER, SLIDER, SNOWBALL, SWEEPER, moverBox, type HitBox, type MoverType } from './movers'
import { themeOf } from './obstacleSkins'
import { PickupManager, type Coin, type PowerUp, type Seal } from './pickups'
import { HERITAGE_SEALS, SEAL_BY_ZONE, collectSeal, sealLane, sealState, sealTier } from './heritageSeals'
import type { GhostData } from '../lib/socialApi'
import { setHaptics } from './haptics'
import { PROTECTED, RIVAL_FLAG, RivalLayer, type RivalInfo, type RivalSample } from './rivals'
import { Scenery } from './scenery'
import { Districts } from './districts'
import districtsUrl from '../assets/models/city-districts.glb?url'
import landscapeUrl from '../assets/models/landscape.glb?url'
import { FlyCoins, ShockRings, SparkSystem, SpeedLines, speedLevel } from './effects'
import { Track } from './track'
import { ZoneDressing } from './zones'
import type { Expression } from './expression'
import { LooksLayer, type LooksEquip } from './looks'
import { COSTUME_BY_ID, type CostumeSpec } from './costumes'
import { piecesOf, type SlotId } from './accessory-pieces'
import { Tunnel } from './tunnel'
import { Weather, WEATHER_KINDS, type WeatherKind } from './weather'
import { Crossing } from './crossing'
import { updateSurface } from './surface'
import { buildCoinTexture, loadArcBrand, loadArcMark, type ArcMark } from './arc'
import {
  BODY,
  CAMERA,
  LANES,
  PALETTE,
  PHYSICS,
  POWERS,
  POWER_BY_KIND,
  QUALITY_PRESETS,
  RUN,
  gapTimeAt,
  raceClock,
  guessDeviceQuality,
  resolveQuality,
  speedAt,
  tierFor,
  type QualityPreset,
} from './config'
import type {
  ArcBrand,
  HudState,
  Phase,
  RunEventKind,
  PickupEvent,
  PowerKind,
  ProgressState,
  ResolvedQuality,
  RunSummary,
  Settings,
  ToastMsg,
} from './types'

const MAX_DT = 0.05
/**
 * A live race runs on the wall clock: a device that cannot hold 20 fps takes several
 * steps per frame instead of falling into slow motion (which would also let it outlast
 * the others on time). A longer stall than this (a hidden tab) is time lost; the referee
 * takes a racer who falls far behind the clock out of the race.
 */
const RACE_CATCH_UP = 0.5
/** Minimum seconds between two shields being offered on the road. */
const SHIELD_GAP = 30

/** Scratch colours for the zone blend — reused every frame instead of allocated. */
const BIOME_A = new THREE.Color()
const BIOME_B = new THREE.Color()
const BIOME_OUT = new THREE.Color()
const WHITE_MIST = new THREE.Color(0xffffff)
const SKY_TOP = new THREE.Color()
const SKY_MID = new THREE.Color()
const SKY_HORIZON = new THREE.Color()
const SKY_CLOUD = new THREE.Color()

/**
 * The GPU's name, for the auto-quality guess. Firefox already reports the real name
 * through RENDERER (and warns that the debug extension is deprecated), so the
 * extension is only asked for when RENDERER is the generic browser string.
 */
function gpuName(renderer: THREE.WebGLRenderer): string {
  try {
    const gl = renderer.getContext()
    const plain = String(gl.getParameter(gl.RENDERER) ?? '')
    if (plain && !/^(webkit webgl|mozilla|webgl)$/i.test(plain.trim())) return plain
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    return info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL) ?? plain) : plain
  } catch {
    return ''
  }
}

function blendColor(from: string, to: string, t: number, into: THREE.Color): THREE.Color {
  return into.copy(BIOME_OUT.copy(BIOME_A.set(from)).lerp(BIOME_B.set(to), t))
}

interface RunState {
  elapsed: number
  speed: number
  topSpeed: number
  distance: number
  score: number
  coins: number
  combo: number
  bestCombo: number
  multiplier: number
  shield: number
  /** When the runner last crashed (or started): Ezgi's Bounce Back counts from here. */
  cleanSince: number
  magnetUntil: number
  boostUntil: number
  invulnUntil: number
  doubleUntil: number
  ghostUntil: number
  invertUntil: number
  fogUntil: number
  heavyUntil: number
  lane: number
  laneX: number
  laneVelocity: number
  y: number
  vy: number
  onGround: boolean
  sliding: boolean
  /** Height at the start of the current step — see checkObstacles. */
  previousY: number
  slideUntil: number
  slidePending: boolean
  coyote: number
  jumpBuffer: number
  spawnCursor: number
  lineCounter: number
  /** Last pattern spawned, so the same set piece never plays twice in a row. */
  lastPattern: PatternKind | null
  /** Position inside the current rhythm phrase (see PHRASE). */
  beat: number
  powerTimer: number
  /** When the last shield was put on the road — shields have their own cooldown. */
  lastShieldAt: number
  tierIndex: number
  hits: number
  jumps: number
  slides: number
  powers: number
  nearMisses: number
  /** Coins picked off the road, which is what the coin mission counts. */
  pickedCoins: number
  missionCoins: number
  missions: Array<{ id: MissionRoll['id']; target: number; reward: number; progress: number; done: boolean }>
  heat: number
  busted: boolean
  revived: boolean
  /** Extra room the next pattern must leave, so oncoming traffic never drives through it. */
  reserve: number
  /** Every contact with a hazard, shield or not — Rush Hour pays only for a clean pass. */
  contacts: number
  /** The road event in progress (see updateEvents), and its timeline in run seconds. */
  eventKind: RunEventKind | null
  eventSpawnUntil: number
  eventArriveAt: number
  eventEndAt: number
  nextEventAt: number
  eventIndex: number
  eventContacts: number
  eventCoins: number
  /** Lane the last gold river ran in, so the next one makes you move. */
  riverLane: number
  /** Force the next pattern to be a breather (after an event). */
  breatherNext: boolean
  /** Seconds spent up on the skyway this convoy, and whether it has been called out. */
  roofTime: number
  roofToasted: boolean
}

/** A live race on this device. */
interface RaceRun {
  seed: number
  /** The metre the next pattern starts at. */
  nextSpawnAt: number
  /** Race clock of the last shield laid on the road (shields are rationed by the road). */
  lastShieldClock: number
  /** The racer the camera follows once this runner is out. */
  target: string | null
  /** Obstacles already reported by the fair-play check. */
  checked: Set<string>
  strikes: number
  /**
   * performance.now() of the start. The road is built and drawn during the countdown
   * (the first frames of a new road are the slowest), and the runner waits at the line.
   * 0 once the race is under way.
   */
  goAt: number
}

interface LineTracker {
  total: number
  collected: number
}

type PatternKind =
  | 'single'
  | 'jumpLine'
  | 'double'
  | 'gate'
  | 'slalom'
  | 'gauntlet'
  | 'tunnel'
  | 'traffic'
  | 'rampCar'
  | 'slideGate'
  | 'breather'
  | 'oncoming'
  | 'rushTraffic'
  | 'merge'
  | 'skyway'
  | 'laserGrid'
  | 'goldRiver'
  // Moving obstacles (runner/movers.ts): one per pattern, always a lane it never enters.
  | 'roller'
  | 'snowball'
  | 'slider'
  | 'crossing'
  | 'pendulum'
  | 'rockfall'
  | 'sweeper'
  | 'hauler'
  /** Rockslide event only: two rocks a beat apart in two lanes. */
  | 'rockfall2'

/** Gold for a close call past a moving obstacle ("Suýt nữa!"). */
const MOVER_CLOSE_GOLD = 3

/** A zone's movers together weigh this many times one mover pattern's pool weight. */
const MOVER_SHARE = 1.5
const MOVER_PATTERNS = new Set<PatternKind>(['roller', 'snowball', 'slider', 'crossing', 'pendulum', 'rockfall', 'sweeper', 'hauler', 'rockfall2'])

/**
 * Pattern pools by stage of the run. The early pool teaches one verb at a time; later
 * pools add the set pieces that ask for two verbs in a row. Weights are relative.
 */
const PATTERN_POOLS: Array<{ until: number; weights: Array<[PatternKind, number]> }> = [
  { until: 0.12, weights: [['single', 55], ['jumpLine', 30], ['gate', 15]] },
  {
    until: 0.3,
    weights: [['single', 18], ['jumpLine', 16], ['double', 22], ['gate', 11], ['slalom', 11], ['traffic', 12], ['merge', 8], ['skyway', 8], ['oncoming', 6]],
  },
  {
    until: 0.6,
    weights: [
      ['single', 6], ['jumpLine', 8], ['double', 14], ['gate', 6], ['slalom', 12], ['gauntlet', 10], ['traffic', 11], ['rampCar', 9],
      ['slideGate', 9], ['oncoming', 10], ['merge', 9], ['skyway', 9], ['laserGrid', 12],
      ['roller', 7], ['snowball', 7], ['slider', 7], ['crossing', 7], ['pendulum', 7], ['rockfall', 7], ['sweeper', 7], ['hauler', 7],
    ],
  },
  {
    until: Infinity,
    weights: [
      ['single', 3], ['jumpLine', 4], ['double', 11], ['gate', 4], ['slalom', 12], ['gauntlet', 12], ['traffic', 11], ['rampCar', 8],
      ['slideGate', 7], ['tunnel', 11], ['rushTraffic', 10], ['oncoming', 11], ['merge', 9], ['skyway', 8], ['laserGrid', 13],
      ['roller', 8], ['snowball', 8], ['slider', 8], ['crossing', 8], ['pendulum', 8], ['rockfall', 8], ['sweeper', 8], ['hauler', 8],
    ],
  },
]

/**
 * Each stretch of the trip leans on its own set pieces: downtown is the reference mix,
 * the suburbs are commuter traffic, the farm roads and the desert are open and fast
 * (ramps, jumps), the forest and the snowfields weave, the tunnel is a traffic jam under
 * the mountain, the harbour builds skyways and merges, and the neon night is the only
 * place the laser fences stand. Multipliers on the pool weights — difficulty is set by
 * the pool, not by the zone. A kind listed in ZONE_ONLY appears nowhere else.
 */
const ZONE_FLAVOR: Record<string, Partial<Record<PatternKind, number>>> = {
  city: {},
  suburb: { oncoming: 2.2, rushTraffic: 2, merge: 1.3 },
  plains: { rampCar: 1.6, jumpLine: 1.4, single: 1.3 },
  forest: { slalom: 1.5, gauntlet: 1.3, slideGate: 1.2 },
  tunnel: { traffic: 1.6, oncoming: 1.5, tunnel: 1.4, skyway: 0.5 },
  snow: { slalom: 1.6, jumpLine: 1.3, rushTraffic: 0.6 },
  desert: { rampCar: 1.7, oncoming: 1.3, double: 1.2 },
  river: { slalom: 1.3, rampCar: 1.3 },
  volcano: { gauntlet: 1.4, jumpLine: 1.4, slideGate: 1.2 },
  beach: { single: 1.3, jumpLine: 1.3, rampCar: 1.2 },
  seabridge: { traffic: 1.4, oncoming: 1.3, merge: 1.2 },
  port: { skyway: 2.2, merge: 1.6, rampCar: 1.4 },
  neon: { laserGrid: 2.2, oncoming: 1.3, gauntlet: 1.2 },
  halong: { slalom: 1.3, single: 1.2, rampCar: 1.2 },
  blossom: { slalom: 1.4, jumpLine: 1.2 },
  waterfall: { gauntlet: 1.3, slideGate: 1.3, jumpLine: 1.2 },
  savanna: { rampCar: 1.6, jumpLine: 1.4, oncoming: 1.2 },
  temple: { slideGate: 1.5, gauntlet: 1.3, slalom: 1.2 },
  floatmarket: { slalom: 1.4, merge: 1.3, single: 1.2 },
  windcoast: { single: 1.3, rampCar: 1.3, oncoming: 1.2 },
  future: { skyway: 1.6, merge: 1.4, oncoming: 1.3 },
  haunted: { slideGate: 1.4, gauntlet: 1.4, slalom: 1.2 },
  icecave: { traffic: 1.5, slalom: 1.3, tunnel: 1.3, skyway: 0.5 },
  icelake: { slalom: 1.6, jumpLine: 1.3, rushTraffic: 0.6 },
  farm: { rampCar: 1.5, single: 1.4, jumpLine: 1.2 },
  redcanyon: { rampCar: 1.6, gauntlet: 1.3, double: 1.2 },
  oasis: { rampCar: 1.4, oncoming: 1.3, double: 1.2 },
  jungle: { slalom: 1.6, slideGate: 1.3, gauntlet: 1.2 },
  terraces: { slalom: 1.3, slideGate: 1.3, single: 1.2 },
  highway: { traffic: 1.5, rushTraffic: 1.6, merge: 1.4 },
  dawn: { single: 1.3, merge: 1.2, rampCar: 1.2 },
}
/**
 * Set pieces that belong to some zones only. Every zone has at least one moving
 * obstacle of its own: harbour barrels, farm bales and tractors, the level crossing on
 * the country roads, swinging logs in the woods and lanterns in the east, rockfalls in
 * the canyons and the ice cave, snowballs on the snowfields, sliding barriers in town.
 */
const ZONE_ONLY: Partial<Record<PatternKind, string[]>> = {
  laserGrid: ['neon'],
  roller: ['beach', 'seabridge', 'port', 'windcoast', 'plains', 'farm', 'dawn', 'haunted'],
  snowball: ['snow', 'icelake'],
  slider: ['city', 'suburb', 'tunnel', 'future', 'highway'],
  crossing: ['city', 'suburb', 'plains', 'farm', 'dawn'],
  pendulum: ['forest', 'river', 'waterfall', 'jungle', 'blossom', 'temple', 'terraces', 'halong', 'floatmarket', 'haunted'],
  rockfall: ['desert', 'redcanyon', 'oasis', 'savanna', 'volcano', 'icecave'],
  sweeper: ['neon'],
  hauler: ['plains', 'farm', 'dawn', 'floatmarket'],
  rockfall2: [],
}

/** What the Rockslide event drops on the road. */
const ROCKSLIDE_POOL: Array<[PatternKind, number]> = [['rockfall2', 10], ['rockfall', 6]]

/** The traffic set Rush Hour draws from. */
const RUSH_HOUR_POOL: Array<[PatternKind, number]> = [['oncoming', 10], ['rushTraffic', 10], ['merge', 8], ['traffic', 6]]

/**
 * Road events. The first comes round once a run has found its feet, then one a minute
 * or so; they alternate so a long run gets both.
 */
const EVENT = {
  firstAt: 38,
  gapMin: 50,
  gapMax: 65,
  goldRushSeconds: 7,
  rushHourSeconds: 11,
  /** Rush Hour survived without a single contact pays this (points × difficulty, Gold). */
  rushPoints: 2500,
  rushGold: 25,
}
/** Points a second for running the skyway roofs (× multiplier × difficulty). */
const SKYWAY_POINTS = 120

/**
 * Rhythm: a run breathes in phrases. Most beats are normal; one beat in each phrase is a
 * burst (the next gap is shorter) and the phrase closes on a breather — a free coin run
 * with extra room — so tension builds and releases instead of staying flat.
 */
const PHRASE = 7
const BURST_BEAT = 5
const BURST_GAP = 0.8
const BREATHER_GAP = 1.3

/** Mike's always-on coin pull, in metres (a lane is 2.3 m wide). */
const PASSIVE_COIN_REACH = 1.9

export class Runner {
  readonly events = new Emitter<{
    phase: Phase
    hud: HudState
    toast: ToastMsg
    progress: ProgressState
    damage: { shield: boolean; hits: number }
    result: RunSummary
    power: PowerKind
    brand: ArcBrand
    pauseKey: undefined,
    pickup: PickupEvent
    action: RushAction
    raceOut: { distance: number; elapsed: number; busted: boolean; score: number }
    raceStrike: { id: string; at: number; kind: string }
  }>()

  /** Shop upgrade levels (0–5) per helpful power; each level stretches it by `upgradeStep`. */
  private upgrades: Partial<Record<PowerKind, number>> = {}
  private upgradeStep = 0.1

  private container: HTMLElement
  private settings: Settings
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private frozen = false
  private camera: THREE.PerspectiveCamera
  private composer: EffectComposer | null = null
  private bloom: UnrealBloomPass | null = null
  private renderPass: RenderPass | null = null
  private outputPass: OutputPass | null = null

  private track: Track
  private zones: ZoneDressing
  private scenery: Scenery | null = null
  private tunnel!: Tunnel
  private iceCave!: Tunnel
  private weather!: Weather
  private weatherAmounts = Object.fromEntries(WEATHER_KINDS.map((kind) => [kind, 0])) as Record<WeatherKind, number>
  private mistColor = new THREE.Color()
  private skyOverride: number[] | null = null
  private crossing!: Crossing
  private districts: Districts
  private obstacles: ObstacleManager
  private pickups: PickupManager | null = null
  private sparks: SparkSystem
  private speedLines: SpeedLines
  private avatar: RunnerAvatar | ModelAvatar
  private character: CharacterId
  private input: RushInput
  private audio = new RushAudio()

  private brand: ArcBrand | null = null
  private quality: ResolvedQuality = 'medium'
  private preset: QualityPreset = QUALITY_PRESETS.medium

  private phase: Phase = 'boot'
  private rafId: number | null = null
  private lastTime = 0
  private clockTime = 0
  private hudTimer = 0
  private frameTimes: number[] = []
  private fps = 60
  private frameMs = 16.7
  private p95Ms = 16.7
  private perfTick = 0
  /** Full quality switch queued while playing; only pixel ratio moves mid-run. */
  private pendingQuality: ResolvedQuality | null = null
  private lowFpsTime = 0
  private highFpsTime = 0
  private adaptiveCooldown = 0
  private shake = 0
  private cameraShakeOffset = new THREE.Vector3()
  private cameraPos = new THREE.Vector3()
  private cameraLook = new THREE.Vector3()
  /** Where the camera is actually aiming — eased, so lane changes never whip the view. */
  private lookNow = new THREE.Vector3(0, 1.25, 0)
  /** Run-start sweep from wherever the menu/game-over camera was to the chase cam. */
  private intro = { t: 1, duration: 1, angle: 0, radius: 0, height: 0, look: new THREE.Vector3() }
  private menuOrbit = 0
  private rng: () => number = makeRng(Math.floor(Math.random() * 0xffffffff))
  private toastId = 1
  private disposed = false
  private gameOverAt = 0
  private bestScore = 0
  private spawnFrozen = false
  private portrait = false
  private lensShift = 0
  private coinShowcase: THREE.Mesh | null = null
  private powerShowcase: THREE.Group | null = null
  private rings: ShockRings | null = null
  private flyCoins: FlyCoins | null = null
  private hitStop = 0
  private camKick = 0
  private pickupId = 1
  private hudAnchor = new THREE.Vector3()
  private camFwd = new THREE.Vector3()
  private camRight = new THREE.Vector3()
  private camUp = new THREE.Vector3()
  private studio = false
  private stashedComposer: EffectComposer | null = null

  private run: RunState = this.freshRun()
  private lineTrackers = new Map<number, LineTracker>()
  /** Hazards that passed within a hair this run; paid as close calls once they clear. */
  private grazed = new Set<Obstacle>()
  private moverHit: HitBox = { x: 0, width: 0, bottom: 0, top: 0, depth: 0, platform: 0 }
  private target = new THREE.Vector3()
  /**
   * A live race. Its road comes from the shared seed and is laid out by distance (the
   * race clock), never by this device's stopwatch, so every racer meets the same thing
   * at the same metre whatever their frame rate or power-ups.
   */
  private race: RaceRun | null = null
  private rivals: RivalLayer | null = null
  // ---- ghost: this run is recorded; an earlier run is replayed beside you ----
  private ghostRec: number[] = []
  private ghostPending: GhostData | null = null
  private ghostPlay: { name: string; samples: number[]; next: number; ended: boolean } | null = null
  /** The speed a pattern is laid out for: the runner's own, or a race's plain ramp. */
  private spawnSpeed = RUN.startSpeed
  /** DEV: every obstacle a race laid out, as [kind, lane, metre]. */
  private raceLog: Array<[string, number, number]> = []
  private godMode = false
  /** Bộ ấn Di Sản: legs whose lantern already went out this run (`cycle:zone`), and zones already hinted. */
  private sealSpawned = new Set<string>()
  private sealHinted = new Set<string>()

  constructor(container: HTMLElement, settings: Settings, bestScore = 0) {
    this.container = container
    this.settings = settings
    this.bestScore = bestScore
    this.rng = makeRng(Math.floor(Math.random() * 0xffffffff))

    // Auto starts from a device guess (it used to start at High everywhere and make
    // phones crawl until the frame-rate watchdog caught up); the watchdog still adapts.
    this.autoTier = guessDeviceQuality()
    this.quality = settings.quality === 'auto' ? this.autoTier : resolveQuality(settings.quality, 60)
    this.preset = QUALITY_PRESETS[this.quality]

    this.renderer = new THREE.WebGLRenderer({
      antialias: this.preset.antialias,
      powerPreference: 'high-performance',
      alpha: false,
    })
    // Refine the guess with the GPU name now that there is a context to ask.
    this.autoTier = guessDeviceQuality(gpuName(this.renderer))
    if (settings.quality === 'auto' && this.autoTier !== this.quality) {
      this.quality = this.autoTier
      this.preset = QUALITY_PRESETS[this.quality]
    }
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.preset.pixelRatio))
    this.renderer.setSize(container.clientWidth || 1280, container.clientHeight || 720, false)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.NeutralToneMapping
    this.renderer.toneMappingExposure = BIOMES[0].exposure
    this.renderer.shadowMap.enabled = this.preset.shadows
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.renderer.domElement.style.display = 'block'
    this.renderer.domElement.style.width = '100%'
    this.renderer.domElement.style.height = '100%'
    container.appendChild(this.renderer.domElement)

    this.camera = new THREE.PerspectiveCamera(
      CAMERA.fov,
      (container.clientWidth || 1280) / (container.clientHeight || 720),
      0.1,
      900
    )
    this.camera.position.set(0, RUN.camHeight, RUN.camDistance)

    this.scene.fog = new THREE.Fog(new THREE.Color(PALETTE.fog).getHex(), this.preset.fogNear, this.preset.fogFar)
    this.scene.background = new THREE.Color(PALETTE.skyMid)

    this.character = settings.character ?? 'kai'
    this.avatar = new RunnerAvatar(CHARACTERS[this.character])
    this.setupLights()
    this.buildComposer()

    setJourney(Math.floor(Math.random() * 0xffffffff))
    this.track = new Track(this.preset, 20261110)
    this.scene.add(this.track.group)
    this.zones = new ZoneDressing(this.preset, 20261122)
    this.scene.add(this.zones.group)
    this.districts = new Districts(this.preset, districtsUrl, landscapeUrl)
    this.districts.onReady = () => this.scenery?.setTownVisible(false)
    this.scene.add(this.districts.group)
    this.tunnel = new Tunnel(this.preset)
    this.scene.add(this.tunnel.group)
    this.iceCave = new Tunnel(this.preset, 'icecave', 7171)
    this.scene.add(this.iceCave.group)
    this.weather = new Weather(this.preset)
    this.scene.add(this.weather.group)
    this.crossing = new Crossing(this.preset)
    this.scene.add(this.crossing.group)
    this.obstacles = new ObstacleManager(this.preset)
    // Obstacles dress for the zone that owns the road where they stand, so the look
    // changes with the scenery — never on something already in front of the runner.
    this.obstacles.setZoneSource((z) => zoneAt(this.run.distance - z))
    this.scene.add(this.obstacles.group)
    this.sparks = new SparkSystem(this.preset.particles)
    this.scene.add(this.sparks.points)
    this.rings = new ShockRings(12)
    this.scene.add(this.rings.group)
    this.looks = new LooksLayer()
    this.scene.add(this.looks.group)
    this.speedLines = new SpeedLines(this.preset.speedLines)
    this.scene.add(this.speedLines.mesh)
    this.scene.add(this.avatar.root)
    this.avatar.root.position.set(LANES[1], 0, 0)

    this.input = new RushInput(container)
    // Escape / P are forwarded to the shell, which owns panel + pause state.
    this.input.onPause(() => this.events.emit('pauseKey', undefined))
    // The first-run coach listens for the moves it asks for.
    this.input.onAction((action) => this.events.emit('action', action))

    window.addEventListener('resize', this.onResize)
    document.addEventListener('visibilitychange', this.onVisibility)
  }

  /**
   * Hidden tab: the shell pauses the run, and the audio clock is suspended so no
   * stray note or effect plays in the background. Back in view the context comes
   * back; the music itself only restarts when the run is resumed.
   */
  private onVisibility = (): void => {
    if (document.hidden) {
      this.audio.pauseMusic()
      this.audio.suspend()
      this.frameTimes.length = 0
      return
    }
    this.lastTime = performance.now()
    void this.audio.unlock().then(() => {
      if (!this.disposed && this.phase === 'playing' && !document.hidden) this.audio.resumeMusic()
    })
  }

  // ------------------------------------------------------------------ setup --
  private sunLight!: THREE.DirectionalLight

  private hemiLight!: THREE.HemisphereLight

  private fillLight!: THREE.DirectionalLight

  /** The zone the run is currently in, for the HUD chip and the snapshot. */
  private biomeNow = BIOMES[0].name

  /**
   * Every run is its own journey: a random first zone and a shuffled order. The menu
   * shows where the next run will set off; once a run has used the journey, the next
   * start (or a return to the menu) rolls a fresh one. A revive keeps it.
   */
  private journeyUsed = false

  /** The journey bar's ticks for the round on screen, cached per round. */
  private ticksFor = -1
  /** Shop looks (trail, pet) drawn behind and beside the runner. */
  private looks: LooksLayer | null = null
  /** Boosts to take into the next run (set by the page just before it starts). */
  private pendingBoosts: string[] = []
  /** A revive token is in the loadout: the one revive of this run costs no Gold. */
  private freeRevive = false
  private journeyTicks: number[] = []


  /** The project mark, set once the artwork has loaded. */
  private arcMark: ArcMark | null = null

  /** Difficulty for the run in progress — see DIFFICULTIES in config.ts. */
  private diff: DifficultySpec = difficulty('normal')

  /** Missions are rolled at the start of a run; `run.missions` holds the progress. */
  private missionRolls: MissionRoll[] = []

  private envDispose: (() => void) | null = null
  /** Prefiltered room lighting; built on first need and kept across quality changes. */
  private envTexture: THREE.Texture | null = null
  /** What "Auto" resolves to before the frame-rate watchdog has a say. */
  private autoTier: ResolvedQuality = 'medium'
  /** The minted coin face; owned here, shared by the pickups and the fly-to-HUD coins. */
  private coinTexture: THREE.Texture | null = null

  private setupLights(): void {
    // Bright midday rig: warm sun + sky/ground bounce.
    const hemi = new THREE.HemisphereLight(0xbfe6ff, 0x9fd08a, 0.45)
    this.scene.add(hemi)
    this.hemiLight = hemi

    // Image-based lighting so PBR assets (the rigged character, glTF materials)
    // pick up ambient colour instead of reading flat and dark in the sun.
    this.scene.environmentIntensity = 0.3
    this.applyEnvironment()

    const sun = new THREE.DirectionalLight(0xfff3d6, 1.0)
    sun.position.set(14, 26, 12)
    sun.castShadow = this.preset.shadows
    sun.shadow.mapSize.set(1024, 1024)
    sun.shadow.camera.near = 1
    sun.shadow.camera.far = 90
    sun.shadow.camera.left = -18
    sun.shadow.camera.right = 18
    sun.shadow.camera.top = 22
    sun.shadow.camera.bottom = -14
    sun.shadow.bias = -0.0012
    sun.shadow.normalBias = 0.03
    this.scene.add(sun)
    this.scene.add(sun.target)
    this.sunLight = sun

    // Cool bounce from the front so faces are never fully shadowed.
    const fill = new THREE.DirectionalLight(0xdcf0ff, 0.38)
    fill.position.set(-10, 8, -14)
    this.scene.add(fill)
    this.fillLight = fill
  }

  /**
   * Turns image-based lighting on or off to match the preset. Before, it was decided
   * once at construction, so a session that started on Low never got it back after
   * moving up to Medium or High. Returns whether the scene changed.
   */
  private applyEnvironment(): boolean {
    const want = this.preset.environment
    if (want && !this.envTexture) {
      const pmrem = new THREE.PMREMGenerator(this.renderer)
      const room = new RoomEnvironment()
      const envTexture = pmrem.fromScene(room, 0.04).texture
      // The room is only a light source for the prefilter; free its meshes now.
      room.dispose()
      pmrem.dispose()
      this.envTexture = envTexture
      this.envDispose = () => envTexture.dispose()
    }
    const next = want ? this.envTexture : null
    if (this.scene.environment === next) return false
    this.scene.environment = next
    return true
  }

  /** Keeps the shadow volume centred on the runner. */
  private updateSun(): void {
    if (this.portrait) return
    const x = this.avatar.root.position.x
    const z = this.avatar.root.position.z
    this.sunLight.position.set(x + 14, 26, z + 12)
    this.sunLight.target.position.set(x, 0, z - 6)
    this.sunLight.target.updateMatrixWorld()
  }

  /** Dev-only: bypass post-processing to check the raw render. */
  debugNoFx(on: boolean): void {
    if (on) {
      this.stashedComposer = this.composer
      this.composer = null
    } else if (this.stashedComposer) {
      this.composer = this.stashedComposer
      this.stashedComposer = null
    }
  }

  /** Dev-only: the patterns the director chose this session, as `seconds:kind`. */
  private patternLog: string[] = []
  debugPatterns(): string[] {
    return this.patternLog.slice(-400)
  }

  /** Dev-only: renderer statistics — proves whether geometry is drawn. */
  /**
   * Dev-only: what the camera sees, as a grid of labels (the first thing a ray from
   * each cell hits) — a semantic snapshot for headless checks.
   */
  debugPick(cols = 24, rows = 12): string[] {
    const raycaster = new THREE.Raycaster()
    raycaster.params.Points = { threshold: 0 }
    this.scene.traverse((object) => {
      if ((object as THREE.InstancedMesh).isInstancedMesh) (object as THREE.InstancedMesh).boundingSphere = null
    })
    const label = (object: THREE.Object3D): string => {
      let node: THREE.Object3D | null = object
      while (node && !node.name) node = node.parent
      if (node) return node.name
      const material = (object as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined
      return `${(object as THREE.Mesh).geometry?.type ?? object.type}#${material?.color?.getHexString?.() ?? ''}`
    }
    const lines: string[] = []
    const ndc = new THREE.Vector2()
    for (let r = 0; r < rows; r++) {
      const cells: string[] = []
      for (let c = 0; c < cols; c++) {
        ndc.set(((c + 0.5) / cols) * 2 - 1, 1 - ((r + 0.5) / rows) * 2)
        raycaster.setFromCamera(ndc, this.camera)
        const hit = raycaster.intersectObjects(this.scene.children, true).find((h) => {
          if (h.object.type === 'Points' || h.object.type === 'Sprite') return false
          for (let node: THREE.Object3D | null = h.object; node; node = node.parent) if (!node.visible) return false
          return true
        })
        cells.push(hit ? `${label(hit.object)}@${Math.round(hit.distance)}` : 'sky')
      }
      lines.push(cells.join(' | '))
    }
    return lines
  }

  debugStats(): Record<string, unknown> {
    const info = this.renderer.info
    return {
      calls: info.render.calls,
      triangles: info.render.triangles,
      points: info.render.points,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      sceneChildren: this.scene.children.length,
      districts: this.districts.debug(),
      avatarInScene: this.scene.children.includes(this.avatar.root),
      avatarParent: this.avatar.root.parent?.type ?? null,
      avatarWorld: this.avatar.root.position.toArray().map((v) => +v.toFixed(2)),
      camera: this.camera.position.toArray().map((v) => +v.toFixed(2)),
      view: { fov: this.camera.fov, aspect: +this.camera.aspect.toFixed(2), pitch: +Math.asin(this.camera.getWorldDirection(new THREE.Vector3()).y).toFixed(3) },
      portrait: this.portrait,
      studio: this.studio,
    }
  }

  /** Dev-only: where the rig's attachment bones actually sit, in world metres. */
  debugBones(): Record<string, unknown> {
    const out: Record<string, unknown> = {}
    const point = new THREE.Vector3()
    this.avatar.root.traverse((object) => {
      const name = object.name.replace(/[[\].:/]/g, '').toLowerCase()
      if (!['chest', 'spine', 'hips', 'head', 'neck', 'handl', 'handsl otl'].includes(name)) return
      object.getWorldPosition(point)
      out[object.name] = [+point.x.toFixed(2), +point.y.toFixed(2), +point.z.toFixed(2)]
    })
    return out
  }

  /** Dev-only: hold the simulation still for pixel-accurate screenshots. */
  debugFreezeFrame(frozen: boolean): void {
    this.frozen = frozen
  }

  /**
   * Dev-only: how much of the head is actually painted over by the carried kit.
   * Renders the same frame three times into an offscreen buffer — everything, then
   * with the head hidden, then with the kit hidden — and intersects the two
   * silhouettes. Deterministic, unlike diffing screenshots.
   */
  debugOverlap(): Record<string, unknown> {
    if (!(this.avatar instanceof ModelAvatar)) return { ok: false }
    const width = 480
    const height = 320
    const target = new THREE.WebGLRenderTarget(width, height)
    const pixel = new Uint8Array(width * height * 4)
    const read = (): Uint8Array => {
      this.renderer.setRenderTarget(target)
      this.renderer.render(this.scene, this.camera)
      this.renderer.readRenderTargetPixels(target, 0, 0, width, height, pixel)
      this.renderer.setRenderTarget(null)
      return pixel.slice()
    }
    const shadows = this.renderer.shadowMap.enabled
    // Shadows would change the whole frame the moment a mesh is hidden.
    this.renderer.shadowMap.enabled = false
    const all = read()
    this.avatar.maskNodes('head', true)
    const noHead = read()
    this.avatar.maskNodes('head', false)
    this.avatar.maskNodes('gear', true)
    this.avatar.maskNodes('weapons', true)
    const noKit = read()
    this.avatar.maskNodes('gear', false)
    this.avatar.maskNodes('weapons', false)
    this.renderer.shadowMap.enabled = shadows
    target.dispose()

    let head = 0
    let kit = 0
    let both = 0
    let minX = width
    let minY = height
    let maxX = 0
    let maxY = 0
    for (let i = 0; i < width * height; i += 1) {
      const p = i * 4
      const dHead = Math.abs(all[p] - noHead[p]) + Math.abs(all[p + 1] - noHead[p + 1]) + Math.abs(all[p + 2] - noHead[p + 2])
      const dKit = Math.abs(all[p] - noKit[p]) + Math.abs(all[p + 1] - noKit[p + 1]) + Math.abs(all[p + 2] - noKit[p + 2])
      const isHead = dHead > 30
      const isKit = dKit > 30
      if (isHead) {
        head += 1
        const x = i % width
        const y = Math.floor(i / width)
        minX = Math.min(minX, x)
        maxX = Math.max(maxX, x)
        minY = Math.min(minY, y)
        maxY = Math.max(maxY, y)
      }
      if (isKit) kit += 1
      if (isHead && isKit) both += 1
    }
    return {
      ok: true,
      headPixels: head,
      kitPixels: kit,
      covered: both,
      ratio: head ? +(both / head).toFixed(3) : 0,
      headBox: head ? [minX, minY, maxX, maxY] : null,
      viewport: [width, height],
    }
  }

  /** Dev-only: hide a class of nodes for silhouette measurement. */
  debugMask(part: string, hidden: boolean): string[] {
    return this.avatar instanceof ModelAvatar ? this.avatar.maskNodes(part, hidden) : []
  }

  /**
   * Dev-only: how much of the head is hidden behind the carried kit, as seen from
   * the gameplay camera. Anything above zero means kit is drawn over the face or
   * the back of the head.
   */
  debugCarry(): Record<string, unknown> {
    const probe = this.avatar instanceof ModelAvatar ? this.avatar.carryProbe() : null
    if (!probe) return { ok: false, gear: [] }
    const camera = this.camera
    camera.updateMatrixWorld()
    // The head *mesh* box also covers the hood's drape and the collar, which would
    // flag kit that legitimately sits on the shoulders. Measure against the head
    // bone instead, with the radius taken from the skull above it.
    const headSize = probe.head.getSize(new THREE.Vector3())
    const headTop = probe.head.max.y
    const headCentre = probe.headBone.clone()
    const headCam = headCentre.clone().applyMatrix4(camera.matrixWorldInverse)
    const headRadius = Math.max(0.16, (headTop - headCentre.y) * 0.62)
    const floor = headCentre.y - 0.12
    const size = this.renderer.getSize(new THREE.Vector2())
    const toScreen = (point: THREE.Vector3): [number, number] => {
      const ndc = point.clone().project(camera)
      return [Math.round(((ndc.x + 1) / 2) * size.x), Math.round(((1 - ndc.y) / 2) * size.y)]
    }
    const gear = probe.gear.map((item) => {
      let cover = 0
      let nearest = -Infinity
      const corners = boxSamples(item.box)
      for (const point of corners) {
        const cam = point.clone().applyMatrix4(camera.matrixWorldInverse)
        nearest = Math.max(nearest, cam.z)
        // Camera space looks down -z, so a larger z is nearer to the viewer.
        if (cam.z <= headCam.z) continue
        if (point.y < floor) continue
        const gap = Math.hypot(cam.x - headCam.x, cam.y - headCam.y)
        if (gap < headRadius) cover = Math.max(cover, 1 - gap / headRadius)
      }
      const size = item.box.getSize(new THREE.Vector3())
      return {
        name: item.name,
        cover: +cover.toFixed(2),
        nearer: +(nearest - headCam.z).toFixed(2),
        size: +Math.max(size.x, size.y, size.z).toFixed(2),
        px: toScreen(item.box.getCenter(new THREE.Vector3())),
      }
    })
    return {
      ok: true,
      head: [
        +headCentre.x.toFixed(2),
        +headCentre.y.toFixed(2),
        +headCentre.z.toFixed(2),
      ],
      headTop: +headTop.toFixed(2),
      headPx: toScreen(headCentre),
      viewport: [size.x, size.y],
      headRadius: +headRadius.toFixed(2),
      headSize: [+headSize.x.toFixed(2), +headSize.y.toFixed(2), +headSize.z.toFixed(2)],
      headDepth: +headCam.z.toFixed(2),
      gear,
      worst: +Math.max(0, ...gear.map((g) => g.cover)).toFixed(2),
    }
  }

  /** Dev-only: set the shield count directly (perk-proof crash tests). */
  debugSetShield(count: number): void {
    this.run.shield = Math.max(0, Math.min(RUN.maxShields, count))
    this.avatar.setShieldLevel(this.run.shield)
  }

  /** Dev-only: which weapon meshes on the rig are switched on. */
  debugWeapons(): Record<string, boolean> {
    const out: Record<string, boolean> = {}
    this.avatar.root.traverse((object) => {
      if (!/knife|sword|crossbow|dagger|axe|staff|wand|shield|^gear:/i.test(object.name)) return
      out[object.name] = object.visible
    })
    return out
  }

  /** Dev-only: world bounds of any gear parented to the rig (bow, quiver). */
  debugGear(): Record<string, unknown>[] {
    const found: Record<string, unknown>[] = []
    const box = new THREE.Box3()
    this.avatar.root.traverse((object) => {
      if (!object.name.startsWith('gear:')) return
      box.setFromObject(object)
      const size = new THREE.Vector3()
      const centre = new THREE.Vector3()
      box.getSize(size)
      box.getCenter(centre)
      const quat = new THREE.Quaternion()
      object.getWorldQuaternion(quat)
      const euler = new THREE.Euler().setFromQuaternion(quat, 'XYZ')
      const parentQuat = new THREE.Quaternion()
      object.parent?.getWorldQuaternion(parentQuat)
      const parentEuler = new THREE.Euler().setFromQuaternion(parentQuat, 'XYZ')
      const degrees = (e: THREE.Euler) => [e.x, e.y, e.z].map((v) => Math.round((v * 180) / Math.PI))
      found.push({
        name: object.name,
        size: [+size.x.toFixed(2), +size.y.toFixed(2), +size.z.toFixed(2)],
        centre: [+centre.x.toFixed(2), +centre.y.toFixed(2), +centre.z.toFixed(2)],
        localEuler: degrees(object.rotation),
        worldEuler: degrees(euler),
        holderEuler: degrees(parentEuler),
      })
    })
    return found
  }

  /** Dev-only: dump every part of the avatar rig with world positions. */
  debugParts(): Record<string, unknown> {
    const parts: Record<string, unknown>[] = []
    const box = new THREE.Box3()
    const size = new THREE.Vector3()
    this.avatar.root.traverse((object) => {
      const mesh = object as THREE.Mesh
      if (!mesh.isMesh) return
      box.setFromObject(mesh)
      box.getSize(size)
      const world = new THREE.Vector3()
      mesh.getWorldPosition(world)
      parts.push({
        geo: (mesh.geometry as THREE.BufferGeometry)?.type,
        visible: mesh.visible,
        world: world.toArray().map((v) => +v.toFixed(2)),
        size: [size.x, size.y, size.z].map((v) => +v.toFixed(2)),
        colour: (mesh.material as THREE.MeshStandardMaterial)?.color?.getHexString?.() ?? '?',
      })
    })
    return { count: parts.length, parts: parts.slice(0, 40) }
  }

  /** Dev-only: isolate the runner model on a plain backdrop for inspection. */
  debugStudio(on: boolean): void {
    this.studio = on
    if (this.scenery) this.scenery.group.visible = !on
    this.track.group.visible = !on
    this.zones.group.visible = !on
    this.districts.group.visible = !on
    this.tunnel.group.visible = !on
    this.iceCave.group.visible = !on
    this.weather.group.visible = !on
    this.crossing.group.visible = !on
    this.obstacles.group.visible = !on
    if (this.pickups) this.pickups.group.visible = !on
    this.speedLines.mesh.visible = !on && this.preset.speedLines > 0
    this.sparks.points.visible = !on
    this.scene.background = new THREE.Color(on ? 0xeef4fb : PALETTE.skyMid)
    this.debugPortrait(on)
  }

  /** Dev-only: where is the avatar on screen right now? */
  debugProbe(): Record<string, unknown> {
    const box = new THREE.Box3().setFromObject(this.avatar.root)
    const size = new THREE.Vector3()
    box.getSize(size)
    const corners: THREE.Vector3[] = []
    for (const x of [box.min.x, box.max.x]) {
      for (const y of [box.min.y, box.max.y]) {
        for (const z of [box.min.z, box.max.z]) corners.push(new THREE.Vector3(x, y, z))
      }
    }
    let x0 = Infinity
    let y0 = Infinity
    let x1 = -Infinity
    let y1 = -Infinity
    for (const corner of corners) {
      const projected = corner.clone().project(this.camera)
      const sx = (projected.x * 0.5 + 0.5) * this.container.clientWidth
      const sy = (-projected.y * 0.5 + 0.5) * this.container.clientHeight
      x0 = Math.min(x0, sx)
      y0 = Math.min(y0, sy)
      x1 = Math.max(x1, sx)
      y1 = Math.max(y1, sy)
    }
    return {
      box: { x0: Math.round(x0), y0: Math.round(y0), x1: Math.round(x1), y1: Math.round(y1) },
      size: { x: +size.x.toFixed(2), y: +size.y.toFixed(2), z: +size.z.toFixed(2) },
      rootY: +this.avatar.root.position.y.toFixed(2),
      visible: this.avatar.root.visible,
      camera: this.camera.position.toArray().map((v) => +v.toFixed(2)),
      viewport: [this.container.clientWidth, this.container.clientHeight],
    }
  }

  /** Dev-only: park the camera in front of the runner to inspect the model. */
  debugPortrait(on: boolean): void {
    this.portrait = on
    if (!on) return
    this.avatar.root.position.set(0, 0, 0)
    this.avatar.root.rotation.set(0, 0, 0)
    this.camera.fov = 40
    this.camera.updateProjectionMatrix()
    // The runner travels down -z, so the inspection camera stands in front of it.
    this.camera.position.set(1.55, 1.32, -2.95)
    this.camera.lookAt(0, 0.9, 0)
    // Light the model from the inspection camera's side.
    this.sunLight.position.set(3.4, 6.2, -9)
    this.sunLight.target.position.set(0, 0.9, 0)
    this.sunLight.target.updateMatrixWorld()
  }

  /** Dev-only: park the camera on the street so the town can be inspected. */
  debugStreet(on: boolean): void {
    if (!on) {
      this.debugPortrait(false)
      return
    }
    this.portrait = true
    this.camera.fov = 48
    this.camera.updateProjectionMatrix()
    this.camera.position.set(-1.6, 3.6, 7.5)
    this.camera.lookAt(14, 3.4, -14)
    this.sunLight.position.set(-8, 12, 14)
    this.sunLight.target.position.set(14, 3, -14)
    this.sunLight.target.updateMatrixWorld()
  }

  /** Dev-only: toggle the runner's hair. */
  debugHair(on: boolean): void {
    this.avatar.debugHair(on)
  }

  /** Dev-only: re-point a rigged model to verify which way it faces. */
  debugFacing(radians: number): void {
    if (this.avatar instanceof ModelAvatar) this.avatar.debugFacing(radians)
  }

  /** The costume each hero wears (hero id to costume id); the one on stage is dressed at once. */
  setCostumes(worn: Partial<Record<CharacterId, string | null>>, slots: Partial<Record<CharacterId, Partial<Record<SlotId, string>>>> = {}): void {
    this.worn = worn
    this.wornSlots = slots
    if (this.avatar instanceof ModelAvatar) {
      this.avatar.setCostume(this.costumeFor(this.character))
      this.avatar.setPieces(piecesOf(slots[this.character]))
    }
  }

  private worn: Partial<Record<CharacterId, string | null>> = {}
  private wornSlots: Partial<Record<CharacterId, Partial<Record<SlotId, string>>>> = {}

  private costumeFor(id: CharacterId): CostumeSpec | null {
    const costume = this.worn[id]
    return costume ? COSTUME_BY_ID[costume] ?? null : null
  }

  /** Swap the runner model (menu character picker). */
  setCharacter(id: CharacterId): void {
    if (id === this.character) return
    this.character = id
    this.swapAvatar(new RunnerAvatar(CHARACTERS[id]))
    void this.loadCharacterModel()
  }

  /** Replaces the current runner, keeping its place in the world. */
  private swapAvatar(next: RunnerAvatar | ModelAvatar): void {
    const position = this.avatar.root.position.clone()
    const rotation = this.avatar.root.rotation.clone()
    const visible = this.avatar.root.visible
    this.scene.remove(this.avatar.root)
    this.avatar.dispose()
    this.avatar = next
    next.root.position.copy(position)
    next.root.rotation.copy(rotation)
    next.root.visible = visible
    this.scene.add(next.root)
  }

  /** Loads the rigged character; silently keeps the procedural rig on failure. */
  private async loadCharacterModel(): Promise<void> {
    const spec = CHARACTERS[this.character]
    if (!spec.model) return
    const model = new ModelAvatar({
      url: spec.model,
      height: spec.modelHeight,
      facing: spec.modelFacing,
      recolor: spec.recolor,
      gear: spec.gear,
      hideNodes: spec.hideNodes,
      persona: spec.persona,
      sleeve: spec.persona ? spec.outfit : undefined,
      costume: this.costumeFor(spec.id),
      pieces: piecesOf(this.wornSlots[spec.id]),
    })
    const ok = await model.ready
    if (this.disposed || !ok) {
      model.dispose()
      return
    }
    if (this.character !== spec.id) {
      model.dispose()
      return
    }
    this.swapAvatar(model)
  }

  /**
   * EffectComposer.dispose() frees only its own two render targets; each pass owns
   * more (bloom keeps a mip chain of targets and four shader materials), so those
   * have to go first or every quality change leaked them on the GPU.
   */
  private disposeComposer(): void {
    this.renderPass?.dispose()
    this.bloom?.dispose()
    this.outputPass?.dispose()
    this.composer?.dispose()
    // debugNoFx parks the composer here; its passes are the ones disposed above.
    this.stashedComposer?.dispose()
    this.stashedComposer = null
    this.composer = null
    this.bloom = null
    this.renderPass = null
    this.outputPass = null
  }

  private buildComposer(): void {
    this.disposeComposer()
    this.composer = null
    this.bloom = null
    this.renderPass = null
    this.outputPass = null
    if (!this.preset.bloom) return
    const size = new THREE.Vector2()
    this.renderer.getSize(size)
    const composer = new EffectComposer(this.renderer)
    const renderPass = new RenderPass(this.scene, this.camera)
    const bloom = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, size.x), Math.max(1, size.y)),
      this.preset.bloomStrength,
      0.6,
      1.15
    )
    const output = new OutputPass()
    composer.addPass(renderPass)
    composer.addPass(bloom)
    composer.addPass(output)
    this.composer = composer
    this.renderPass = renderPass
    this.bloom = bloom
    this.outputPass = output
  }

  async boot(): Promise<void> {
    this.emitProgress(0.12, translate('load.network'))
    const brand = await loadArcBrand()
    if (this.disposed) return
    this.brand = brand
    this.events.emit('brand', brand)

    this.emitProgress(0.45, translate('load.coins'))
    const mark = await loadArcMark(brand)
    if (this.disposed) return
    this.arcMark = mark
    const coinTexture = await buildCoinTexture(brand, mark)
    if (this.disposed) {
      coinTexture.dispose()
      return
    }
    this.coinTexture = coinTexture

    this.emitProgress(0.7, translate('load.skyline'))
    this.pickups = new PickupManager(this.preset, coinTexture)
    this.scene.add(this.pickups.group)
    this.flyCoins = new FlyCoins(this.pickups.faceTexture, 30)
    this.scene.add(this.flyCoins.group)
    this.scenery = new Scenery(this.preset, brand, mark, 90210)
    this.scene.add(this.scenery.group)
    // The city pack is small; give it a moment so the menu opens on the real streets.
    // If it is slow or fails, the procedural town stands in until (unless) it arrives.
    await Promise.race([this.districts.whenReady, new Promise((resolve) => setTimeout(resolve, 3500))])
    if (this.disposed) return
    if (this.districts.ready) this.scenery.setTownVisible(false)

    this.emitProgress(0.86, translate('load.runner'))
    await this.loadCharacterModel()
    if (this.disposed) return

    this.emitProgress(0.95, translate('load.engines'))
    this.audio.setVolumes(this.settings.master, this.settings.music, this.settings.sfx)

    this.setPhase('menu')
    // Warm the other hero's rig in the background so the picker is instant.
    const other = CHARACTERS[CHARACTER_IDS.find((id) => id !== this.character) ?? 'kai']
    if (other.model) void preloadModel(other.model)
    this.emitHud(true)
    this.lastTime = performance.now()
    this.loop()
  }

  // ----------------------------------------------------------------- perks --
  /** Multiplier for the active hero's perk, or `fallback` for a different perk. */
  private perkScale(id: PerkId, fallback = 1): number {
    // A race is the same for everyone: no hero perks.
    if (this.race) return fallback
    const perk = CHARACTERS[this.character]?.perk
    return perk && perk.id === id ? perk.value : fallback
  }

  private get laneScale(): number {
    return this.perkScale('quickLane')
  }

  /** What the player has equipped from the shop (a trail and a pet). */
  setLooks(equip: LooksEquip): void {
    this.looks?.set(equip)
  }

  /**
   * Boosts from the shop to start the next run with. They never apply in a race, and the page has
   * already asked the server to take them out of the inventory.
   */
  setBoosts(ids: string[]): void {
    this.pendingBoosts = ids.slice(0, 2)
  }

  /** Puts the boosts on the run that just began. Shield, magnet, double, ghost and Overdrive are the usual power-ups, started at once. */
  private applyBoosts(): void {
    const ids = this.pendingBoosts
    this.pendingBoosts = []
    this.freeRevive = false
    if (this.race) return
    const at = { x: 0, y: 0, z: 0 }
    for (const id of ids) {
      if (id === 'head') this.applyPower('boost', at)
      else if (id === 'magnet' || id === 'shield' || id === 'double' || id === 'ghost') this.applyPower(id, at)
      else if (id === 'revive') this.freeRevive = true
    }
    if (this.run.shield > 0) this.avatar.setShieldLevel(1)
  }

  /** Applies the levels bought in the shop; takes effect from the next pickup. */
  setUpgrades(levels: Partial<Record<PowerKind, number>>, step = 0.1): void {
    this.upgrades = { ...levels }
    this.upgradeStep = step
  }

  private upgradeScale(kind: PowerKind): number {
    if (this.race) return 1
    const level = Math.max(0, Math.min(5, Math.floor(this.upgrades[kind] ?? 0)))
    return 1 + level * this.upgradeStep
  }

  private get powerScale(): number {
    return this.perkScale('longPower')
  }

  /** Magnet reach, widened by the archer's perk. */
  private get magnetReach(): number {
    return RUN.magnetRadius * this.perkScale('wideMagnet')
  }

  /**
   * Mike's coin sense: with no magnet running he still draws in coins within a short
   * reach — less than a lane (2.3 m), so it forgives a near miss on a coin rather than
   * emptying the neighbouring lanes.
   */
  private get passiveReach(): number {
    return this.perkScale('wideMagnet', 0) > 0 ? PASSIVE_COIN_REACH : 0
  }

  /** Lecter's close calls score double — the assassin lives on the narrow gap. */
  private get closeCallScale(): number {
    return this.perkScale('quickLane') > 1 ? 2 : 1
  }

  /** Jeremy's perk: every Gold coin picked up counts for more than one. */
  private get goldPerCoin(): number {
    return this.perkScale('goldRush')
  }

  /** The duelist's rush: Overdrive is the one power they make their own. */
  private get boostScale(): number {
    return this.perkScale('longBoost')
  }

  // ------------------------------------------------------------------ flow --
  /** Draws a new journey and clears the scenery laid out for the old one. */
  private rollJourney(seed = Math.floor(Math.random() * 0xffffffff), first: string | null = null): void {
    setJourney(seed, first)
    this.journeyUsed = false
    this.ticksFor = -1
    this.districts.reset()
    this.zones.reset()
  }

  /** Where the run is on its journey: the zone on screen, its round, and the bar's ticks. */
  private journeyHud(distance: number): { zoneIndex: number; lap: number; lapProgress: number; ticks: number[] } {
    let leg: Leg = legAt(distance)
    const round = roundAt(distance)
    // The zone on screen is the one that owns the view — past the middle of a blend,
    // that is the zone coming up.
    const next = round[leg.index + 1] ?? legAt(leg.end + 1)
    if (next !== leg && distance >= next.start - next.blend / 2) leg = next
    const first = round[0]
    const last = round[round.length - 1]
    const roundStart = first.cycle === 0 ? 0 : first.start - first.blend
    const span = Math.max(1, last.end - roundStart)
    if (this.ticksFor !== first.cycle) {
      this.ticksFor = first.cycle
      this.journeyTicks = round.slice(1).map((other) => clamp01((other.start - other.blend / 2 - roundStart) / span))
    }
    return {
      zoneIndex: (leg.cycle === first.cycle ? leg.index : 0) + 1,
      lap: first.cycle,
      lapProgress: clamp01((distance - roundStart) / span),
      ticks: this.journeyTicks,
    }
  }

  startRun(): void {
    this.endRaceState()
    if (this.journeyUsed) this.rollJourney()
    this.journeyUsed = true
    this.beginRun()
  }

  /**
   * Starts this device's run of a live race. Everyone in the match calls this with the
   * same seed when the countdown begins and runs off at `goAt`: same zones, same
   * obstacles, same pickups, no perks, no bought power-ups, no revive, no road events.
   */
  startRace(seed: number, rivals: RivalInfo[], goAt = 0): void {
    this.endRaceState()
    const s = seed >>> 0
    this.race = { seed: s, nextSpawnAt: RUN.spawnAhead + 18, lastShieldClock: -Infinity, target: null, checked: new Set(), strikes: 0, goAt }
    this.rollJourney(s, null)
    this.journeyUsed = true
    // freshRun() draws the first pickup timer from the rng, so seed it first.
    this.rng = makeRng((s ^ 0x9e3779b9) >>> 0)
    this.raceLog = []
    this.obstacles.minCap = 44
    this.rivals = new RivalLayer(this.scene, this.quality)
    for (const info of rivals) this.rivals.add(info)
    this.beginRun()
  }

  private ghostHud(): { name: string; delta: number } | null {
    const play = this.ghostPlay
    if (!play || play.ended) return null
    const pose = this.rivals?.pose('ghost')
    return pose ? { name: play.name, delta: Math.round(pose.d - this.run.distance) } : null
  }

  /** The ghost to race in the next solo run (null for none). Ignored in live races. */
  setGhost(data: GhostData | null): void {
    this.ghostPending = data
  }

  /** The run just played, as flat [distance, lane, height] triples, or null if it was too short. */
  takeGhost(): number[] | null {
    return this.ghostRec.length >= 12 ? this.ghostRec.slice() : null
  }

  private startGhost(): void {
    this.ghostRec = []
    this.ghostPlay = null
    if (this.race) return
    // A ghost's layer is the live-race layer with one see-through racer in it.
    this.rivals?.dispose()
    this.rivals = null
    const data = this.ghostPending
    if (!data || data.samples.length < 12) return
    const layer = new RivalLayer(this.scene, this.quality)
    const hero = (data.hero && data.hero in CHARACTERS ? data.hero : 'kai') as CharacterId
    layer.add({ id: 'ghost', name: data.name, character: hero })
    layer.setLook('ghost', 0.42)
    this.rivals = layer
    this.ghostPlay = { name: data.name, samples: data.samples, next: 0, ended: false }
  }

  /** Records this run every quarter second and feeds the ghost its next samples. */
  private tickGhost(run: RunState): void {
    const rec = this.ghostRec
    while (rec.length < 7200 && run.elapsed >= (rec.length / 3) * 0.25) {
      rec.push(Math.round(run.distance * 10) / 10, Math.round(run.laneX * 10) / 10, Math.round(run.y * 10) / 10)
    }
    const play = this.ghostPlay
    if (!play || !this.rivals) return
    const now = performance.now() / 1000
    // The layer plays a beat late (0.14 s); feeding that much early keeps the ghost on time.
    while (play.next * 3 < play.samples.length && run.elapsed + 0.14 >= play.next * 0.25) {
      const i = play.next * 3
      this.rivals.push('ghost', { t: now, d: play.samples[i], x: play.samples[i + 1], y: play.samples[i + 2], sl: false, f: 0 })
      play.next += 1
    }
    if (!play.ended && play.next * 3 >= play.samples.length) {
      play.ended = true
      this.rivals.setOut('ghost', true)
    }
  }

  /** True while this device is in a race (running or spectating). */
  get racing(): boolean {
    return this.race !== null
  }

  /** A position report from another racer. */
  raceSample(id: string, sample: RivalSample): void {
    if (!this.rivals) return
    this.rivals.push(id, sample)
    if (this.phase === 'spectate' && this.race?.target === id) this.crossCheck(id, sample)
  }

  /** Another racer is out (or back, if the referee says so). */
  raceOut(id: string, out = true): void {
    this.rivals?.setOut(id, out)
  }

  /** Who the camera follows once this runner is out. */
  setSpectateTarget(id: string | null): void {
    if (this.race) this.race.target = id
  }

  /** What this device sends the others, ten times a second. */
  raceState(): { d: number; x: number; y: number; sl: boolean; f: number; out: boolean } | null {
    if (!this.race) return null
    const run = this.run
    let f = 0
    if (run.shield > 0) f |= RIVAL_FLAG.shield
    if (run.boostUntil > run.elapsed) f |= RIVAL_FLAG.boost
    if (run.ghostUntil > run.elapsed) f |= RIVAL_FLAG.ghost
    if (run.invulnUntil > run.elapsed) f |= RIVAL_FLAG.invuln
    return {
      d: Math.round(run.distance * 100) / 100,
      x: Math.round(run.laneX * 100) / 100,
      y: Math.round(run.y * 100) / 100,
      sl: run.sliding,
      f,
      out: this.phase !== 'playing',
    }
  }

  /** The referee says this runner is out (lost connection too long): stop where they are. */
  raceEliminate(): void {
    if (this.race && this.phase === 'playing') this.eliminate(false)
  }

  /** Leaves the race view entirely (back to the menu). */
  leaveRace(): void {
    this.quitToMenu()
  }

  private endRaceState(): void {
    this.race = null
    this.ghostPlay = null
    this.rivals?.dispose()
    this.rivals = null
    this.obstacles.minCap = 0
    this.avatar.root.visible = true
  }

  private beginRun(): void {
    const race = this.race
    this.run = this.freshRun()
    this.startGhost()
    this.diff = difficulty(race ? 'normal' : this.settings.difficulty)
    this.missionRolls = race ? [] : rollMissions(() => Math.random())
    this.run.missions = this.missionRolls.map((roll) => ({
      id: roll.id,
      target: roll.target,
      reward: roll.reward,
      progress: 0,
      done: false,
    }))
    // Sam's perk: the knight walks in with a shield already up.
    this.run.shield = this.perkScale('shieldStart', 0)
    if (this.run.shield > 0) this.avatar.setShieldLevel(this.run.shield)
    this.applyBoosts()
    this.lineTrackers.clear()
    this.grazed.clear()
    this.sealSpawned.clear()
    this.sealHinted.clear()
    sealState() // roll the weekly set over if the week turned while the menu sat open
    if (!race) this.rng = makeRng(Math.floor(Math.random() * 0xffffffff))
    this.obstacles.reset()
    this.pickups?.reset()
    this.zones.reset()
    this.avatar.root.visible = true
    this.avatar.root.position.set(LANES[1], 0, 0)
    this.avatar.root.rotation.set(0, 0, 0)
    this.avatar.setShieldLevel(0)
    this.shake = 0
    void this.audio.unlock().then(() => {
      this.audio.setVolumes(this.settings.master, this.settings.music, this.settings.sfx)
      this.audio.setIntensity(0)
      this.audio.startMusic()
      if (!this.holding()) this.audio.play('start')
    })
    this.beginIntro()
    if (!this.holding()) this.toast(translate('runner.toast.go'), 'good')
    this.setPhase('playing')
    this.emitHud(true)
  }

  /**
   * The camera swings round the runner from its menu orbit into the chase position
   * instead of teleporting there. Interpolated around the runner (angle, radius,
   * height) so a camera parked in front of them circles past rather than flying
   * through their body.
   */
  private beginIntro(): void {
    const pos = this.camera.position
    const angle = Math.atan2(pos.x, pos.z)
    const radius = Math.hypot(pos.x, pos.z)
    const turn = Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle)))
    this.intro.angle = angle
    this.intro.radius = radius
    this.intro.height = pos.y
    this.intro.look.copy(this.lookNow)
    this.intro.duration = 0.75 + (turn / Math.PI) * 0.55
    this.intro.t = this.portrait ? 1 : 0
  }

  pause(): void {
    // A race runs on for everyone; there is no stopping the clock.
    if (this.phase !== 'playing' || this.race) return
    this.setPhase('paused')
    this.audio.setIntensity(0)
    // The music used to play on under the pause menu.
    this.audio.pauseMusic()
  }

  resume(): void {
    if (this.phase !== 'paused') return
    this.setPhase('playing')
    this.lastTime = performance.now()
    void this.audio.unlock().then(() => {
      if (!this.disposed && this.phase === 'playing') this.audio.resumeMusic()
    })
  }

  restartRun(): void {
    this.startRun()
  }

  quitToMenu(): void {
    this.endRaceState()
    if (this.journeyUsed) this.rollJourney()
    this.obstacles.reset()
    this.pickups?.reset()
    this.avatar.root.visible = true
    this.avatar.root.rotation.set(0, 0, 0)
    this.setPhase('menu')
    this.audio.setIntensity(0)
    this.audio.stopMusic()
    this.emitHud(true)
  }

  applySettings(settings: Settings): void {
    this.settings = settings
    setHaptics(settings.haptics !== false)
    this.setCharacter(settings.character ?? 'kai')
    this.audio.setVolumes(settings.master, settings.music, settings.sfx)
    this.setQuality(resolveQuality(settings.quality, settings.quality === 'auto' ? this.fps : 60))
  }

  setBestScore(value: number): void {
    this.bestScore = value
    this.emitHud(true)
  }

  /** Direct action trigger from the on-screen touch buttons. */
  pressAction(action: RushAction): void {
    this.input.press(action)
  }

  /** Plays a UI blip (buttons call this so audio unlocks on first interaction). */
  uiSound(kind: 'click' | 'hover'): void {
    void this.audio.unlock().then(() => this.audio.play(kind === 'click' ? 'uiClick' : 'uiHover'))
  }

  dispose(): void {
    this.disposed = true
    if (this.rafId !== null) cancelAnimationFrame(this.rafId)
    this.envDispose?.()
    window.removeEventListener('resize', this.onResize)
    this.input.dispose()
    this.audio.dispose()
    this.track.dispose()
    this.zones.dispose()
    this.districts.dispose()
    this.tunnel.dispose()
    this.iceCave.dispose()
    this.weather.dispose()
    this.crossing.dispose()
    this.scenery?.dispose()
    this.obstacles.dispose()
    this.pickups?.dispose()
    this.sparks.dispose()
    this.rings?.dispose()
    this.looks?.dispose()
    this.flyCoins?.dispose()
    this.speedLines.dispose()
    this.avatar.dispose()
    this.coinTexture?.dispose()
    this.coinTexture = null
    this.composer?.dispose()
    this.renderer.dispose()
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement)
    }
    this.events.clear()
  }

  // ------------------------------------------------------------------ loop --
  private loop = (): void => {
    if (this.disposed) return
    this.rafId = requestAnimationFrame(this.loop)
    const now = performance.now()
    const rawDt = (now - this.lastTime) / 1000
    this.lastTime = now
    let dt = Number.isFinite(rawDt) && rawDt > 0 ? rawDt : 1 / 60
    let raceDt = this.race ? Math.min(RACE_CATCH_UP, dt) : 0
    dt = Math.min(MAX_DT, dt)
    this.clockTime += Math.max(dt, raceDt)

    // FPS is measured on the raw frame time, never the clamped simulation dt:
    // a 10 fps device must read 10, not the 20 the clamp would invent.
    this.measureFps(rawDt)

    // Dev-only: hold the frame still so screenshot diffs measure silhouettes and
    // not motion.
    if (this.frozen) {
      this.render()
      return
    }

    if (this.phase === 'playing' && this.holding()) this.updateHold(dt)
    else if (this.phase === 'playing' && this.race && this.race.goAt > 0) {
      // The off: run from goAt itself, not from this frame.
      raceDt = Math.min(RACE_CATCH_UP, (now - this.race.goAt) / 1000)
      this.race.goAt = 0
      this.toast(translate('runner.toast.go'), 'good')
      this.audio.play('start')
      for (let left = raceDt; left > 1e-6 && this.phase === 'playing'; left -= MAX_DT) this.updatePlaying(Math.min(MAX_DT, left))
    } else if (this.phase === 'playing' && raceDt > MAX_DT) {
      for (let left = raceDt; left > 1e-6 && this.phase === 'playing'; left -= MAX_DT) this.updatePlaying(Math.min(MAX_DT, left))
    } else if (this.phase === 'playing') this.updatePlaying(dt)
    else if (this.phase === 'menu') this.updateMenu(dt)
    else if (this.phase === 'gameover') this.updateCrash(dt)
    else if (this.phase === 'spectate') this.updateSpectate(dt)

    this.render()
  }

  /**
   * The current frame as a JPEG data URL (for the share card). The drawing buffer is not
   * preserved between frames, so render and read in the same task.
   */
  /** DEV only: crashes never end the run (long automated race checks). */
  debugGod(on: boolean): void {
    if (import.meta.env.DEV) this.godMode = on
  }

  /** DEV only: what the race has laid out so far, as [kind, lane, metre]. */
  debugRaceLog(): Array<[string, number, number]> {
    return import.meta.env.DEV ? this.raceLog.slice() : []
  }

  /**
   * DEV only: runs a whole race off-screen with a given frame time (optionally jittered)
   * and a boost every `boostEvery` seconds, and returns what was laid out. Two calls with
   * the same seed must agree on every obstacle, whatever the frame times and boosts.
   */
  debugRaceSim(seed: number, opts: { dt?: number; jitter?: number; seconds?: number; boostEvery?: number } = {}): {
    log: Array<[string, number, number]>
    distance: number
    elapsed: number
  } {
    if (!import.meta.env.DEV) return { log: [], distance: 0, elapsed: 0 }
    const dt0 = opts.dt ?? 1 / 60
    const jitter = opts.jitter ?? 0
    const seconds = opts.seconds ?? 120
    const boostEvery = opts.boostEvery ?? 0
    this.startRace(seed, [])
    this.godMode = true
    let nextBoost = boostEvery
    let wobble = 1
    while (this.run.elapsed < seconds && this.phase === 'playing') {
      wobble = (wobble * 16807) % 2147483647
      const dt = Math.min(MAX_DT, dt0 * (1 + jitter * ((wobble / 2147483647) * 2 - 1)))
      if (boostEvery > 0 && this.run.elapsed >= nextBoost) {
        nextBoost += boostEvery
        this.run.boostUntil = this.run.elapsed + RUN.boostTime
      }
      this.clockTime += dt
      this.updatePlaying(dt)
    }
    this.godMode = false
    const result = { log: this.raceLog.slice(), distance: this.run.distance, elapsed: this.run.elapsed }
    this.quitToMenu()
    return result
  }

  /** DEV only: end the current run as if the runner crashed (QA of the results screen). */
  debugFinish(): void {
    if (!import.meta.env.DEV) return
    if (this.phase === 'playing') this.finishRun()
  }

  snapshot(): string | null {
    try {
      this.render()
      return this.renderer.domElement.toDataURL('image/jpeg', 0.88)
    } catch {
      return null
    }
  }

  private render(): void {
    if (this.composer) this.composer.render()
    else this.renderer.render(this.scene, this.camera)
  }

  private measureFps(rawDt: number): void {
    // A hidden tab or a long stall is not a frame: it would poison the window.
    if (!Number.isFinite(rawDt) || rawDt <= 0.001 || rawDt >= 0.5 || document.hidden) {
      this.frameTimes.length = 0
      this.lowFpsTime = 0
      this.highFpsTime = 0
      return
    }
    this.frameTimes.push(rawDt)
    if (this.frameTimes.length > 180) this.frameTimes.shift()
    if (this.frameTimes.length < 20) return
    // Median + p95 like Mochi Speed: mean of 1/dt flatters uneven frame times.
    if (++this.perfTick % 15 === 0 || this.frameTimes.length === 20) {
      const sorted = [...this.frameTimes].sort((a, b) => a - b)
      const median = sorted[Math.floor(sorted.length / 2)]
      const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]
      this.fps = 1 / Math.max(0.001, median)
      this.frameMs = Math.round(median * 1000 * 10) / 10
      this.p95Ms = Math.round(p95 * 1000 * 10) / 10
    }
    if (this.settings.quality !== 'auto' || this.adaptiveCooldown > 0) {
      this.adaptiveCooldown = Math.max(0, this.adaptiveCooldown - rawDt)
      return
    }
    if (this.fps < 40) {
      this.lowFpsTime += rawDt
      this.highFpsTime = 0
    } else if (this.fps > 57) {
      this.highFpsTime += rawDt
      this.lowFpsTime = 0
    } else {
      this.lowFpsTime = Math.max(0, this.lowFpsTime - rawDt * 0.5)
      this.highFpsTime = Math.max(0, this.highFpsTime - rawDt * 0.5)
    }
    const current = this.pendingQuality ?? this.quality
    if (this.lowFpsTime > 2.5 && current !== 'low') {
      this.requestQuality(current === 'high' ? 'medium' : 'low')
      this.lowFpsTime = 0
      this.adaptiveCooldown = 6
      this.toast(translate('runner.toast.quality'), 'warn')
    } else if (this.highFpsTime > 6 && current !== 'high' && this.phase !== 'playing') {
      // Never raise quality mid-run: the rebuild hitch would land in gameplay.
      this.requestQuality(current === 'low' ? 'medium' : 'high')
      this.highFpsTime = 0
      this.adaptiveCooldown = 8
    }
  }

  /**
   * Adaptive quality: mid-run only the pixel ratio moves (cheap, no recompile);
   * the heavy preset switch waits for menu/game-over. Manual settings apply now.
   */
  private requestQuality(quality: ResolvedQuality): void {
    if (quality === this.quality) {
      this.pendingQuality = null
      return
    }
    if (this.phase === 'playing') {
      this.pendingQuality = quality
      const preset = QUALITY_PRESETS[quality]
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, preset.pixelRatio))
      this.onResize()
      return
    }
    this.setQuality(quality)
  }

  private setQuality(quality: ResolvedQuality): void {
    this.pendingQuality = null
    if (quality === this.quality) return
    const shadowsWere = this.preset.shadows
    this.quality = quality
    this.preset = QUALITY_PRESETS[quality]
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.preset.pixelRatio))
    this.scene.fog = new THREE.Fog(new THREE.Color(PALETTE.fog).getHex(), this.preset.fogNear, this.preset.fogFar)
    this.buildComposer()
    this.applyEnvironment()
    this.track.setQuality(this.preset)
    this.zones.setQuality(this.preset)
    this.districts.setQuality(this.preset)
    this.tunnel.setQuality(this.preset)
    this.iceCave.setQuality(this.preset)
    this.weather.setQuality(this.preset)
    this.crossing.setQuality(this.preset)
    this.scenery?.setQuality(this.preset)
    this.obstacles.setQuality(this.preset)
    this.pickups?.setQuality(this.preset)
    this.sparks.setSize(quality === 'high' ? 0.36 : 0.3)
    this.renderer.shadowMap.enabled = this.preset.shadows
    this.sunLight.castShadow = this.preset.shadows
    // Toggling shadow maps requires materials to recompile; nothing else does.
    if (shadowsWere !== this.preset.shadows) {
      this.scene.traverse((object) => {
        const material = (object as THREE.Mesh).material
        if (Array.isArray(material)) material.forEach((item) => (item.needsUpdate = true))
        else if (material) material.needsUpdate = true
      })
    }
    this.speedLines.mesh.visible = this.preset.speedLines > 0
    this.onResize()
  }

  private onResize = (): void => {
    const width = this.container.clientWidth || 1280
    const height = this.container.clientHeight || 720
    this.camera.aspect = width / height
    this.lensShift = -1
    this.setLensShift(0)
    this.renderer.setSize(width, height, false)
    this.composer?.setSize(width, height)
    this.bloom?.setSize(width, height)
  }

  // ------------------------------------------------------------------ menu --
  private updateMenu(dt: number): void {
    this.setLensShift(0)
    this.menuOrbit += dt * 0.16
    // Back to noon: quitting from the night zone must not leave the menu in the dark.
    this.applyBiome(0)
    this.run.speed = 9
    this.track.update(dt, 9, this.clockTime, 0)
    this.zones.update(dt, 9, 0, this.track.archPhase)
    this.districts.update(dt, 9, 0)
    this.scenery?.update(dt, 9, this.clockTime, 0)
    this.pickups?.update(dt, 9, this.clockTime, false, this.target)
    this.sparks.update(dt, 9 * dt)
    this.updatePickupFx(dt, 9 * dt)
    this.speedLines.update(dt, 9, 0)

    this.avatar.root.position.set(LANES[1], 0, 0)
    this.avatar.update(dt, {
      speed01: 0.25,
      onGround: true,
      sliding: false,
      boosting: false,
      laneVelocity: 0,
      time: this.clockTime,
      mode: 'menu',
    })

    const radius = 7.4
    const angle = this.menuOrbit
    this.camera.position.set(Math.sin(angle) * radius, 3.4 + Math.sin(angle * 0.6) * 0.7, Math.cos(angle) * radius + 1.4)
    this.lookNow.set(0, 1.25, 0)
    this.camera.lookAt(this.lookNow)
    this.camera.fov = CAMERA.fov
    this.camera.updateProjectionMatrix()
    this.audio.setIntensity(0)
  }

  // --------------------------------------------------------------- gameplay --
  /** At the start line of a race, before the off. */
  private holding(): boolean {
    return this.race !== null && performance.now() < this.race.goAt
  }

  private updateHold(dt: number): void {
    const run = this.run
    // Nothing moves before the off; taps during the countdown are dropped, not saved up.
    for (const action of ['left', 'right', 'jump', 'slide'] as const) while (this.input.consume(action, Infinity));
    run.speed = 0
    // Lay out the first stretch now (the race road is placed by distance, not time), so
    // its obstacles are drawn — and their shaders built — before the off, not after it.
    this.spawnIfNeeded(0)
    this.track.update(dt, 0, this.clockTime, 0)
    this.zones.update(dt, 0, 0, this.track.archPhase)
    this.districts.update(dt, 0, 0)
    this.scenery?.update(dt, 0, this.clockTime, 0)
    this.obstacles.update(dt, 0)
    this.pickups?.update(dt, 0, this.clockTime, false, this.target)
    this.updateAvatar(dt, false)
    this.updateCamera(dt, false)
    this.rivals?.lineUp(dt, this.clockTime)
  }

  private updatePlaying(dt: number): void {
    const run = this.run
    run.elapsed += dt

    // Speed ramp (boost adds a multiplier on top).
    const boosting = run.boostUntil > run.elapsed
    const baseSpeed = speedAt(run.elapsed) * this.diff.speed
    run.speed = baseSpeed * (boosting ? RUN.boostSpeedMult : 1)
    run.topSpeed = Math.max(run.topSpeed, run.speed)
    // Hit-stop: a power-up freezes the world for a beat so the impact lands,
    // while the FX and camera keep running at full speed.
    const realDt = dt
    if (this.hitStop > 0) {
      this.hitStop = Math.max(0, this.hitStop - realDt)
      dt *= 0.12
    }

    run.distance += run.speed * dt
    run.score += run.speed * dt * RUN.distancePoints * run.multiplier * this.diff.score

    this.audio.setIntensity(speedLevel(baseSpeed))

    // Tier call-outs.
    const tier = tierFor(baseSpeed)
    const tierIndex = tier.at
    if (tierIndex > run.tierIndex) {
      run.tierIndex = tierIndex
      this.toast(translate('runner.toast.tier', undefined, { tier: translate(tier.key), speed: Math.round(baseSpeed * 3.6) }), 'info')
    }

    // The collision sweep needs the height the runner had when the step began. At
    // full speed one frame covers more ground than a small obstacle is deep, so an
    // obstacle can cross the runner between two frames, and it has to be judged by
    // the height they had during that crossing rather than the one they have a step
    // further down the road.
    run.previousY = run.y
    this.applyBiome(run.distance)
    this.updatePursuit(dt)
    this.updateMissions()
    if (!this.race) this.updateEvents()
    this.applyInput(dt, boosting)
    this.updatePhysics(dt)
    this.spawnIfNeeded(dt)

    const dz = run.speed * dt
    this.target.set(run.laneX, run.y, 0)
    this.track.update(dt, run.speed, this.clockTime, run.distance)
    this.zones.update(dt, run.speed, run.distance, this.track.archPhase)
    this.districts.update(dt, run.speed, run.distance)
    this.scenery?.update(dt, run.speed, this.clockTime, run.distance)
    this.obstacles.update(dt, run.speed)
    this.updateTraffic()
    this.updateMoverFx()
    if (this.pickups) {
      this.pickups.magnetRadius = this.magnetReach
      this.pickups.passiveReach = this.passiveReach
    }
    this.pickups?.update(dt, run.speed, this.clockTime, run.magnetUntil > run.elapsed, this.target)
    this.sparks.update(realDt, dz)
    this.updatePickupFx(realDt, dz)
    this.looks?.update(realDt, dz, this.avatar.root.position)
    // Streaks follow the *actual* speed, so overdrive pushes them to full tilt.
    this.speedLines.update(dt, run.speed, speedLevel(run.speed), run.boostUntil > run.elapsed ? 1 : 0)

    this.updateSeals()
    this.checkCoins(dz)
    this.checkPowers()
    this.checkSeals(dz)
    this.checkObstacles(dz)
    this.updateSkyway(dt)

    if (run.ghostUntil > run.elapsed) {
      this.sparks.burst(this.avatar.root.position.x, run.y + 0.85, 0.2, {
        count: 2,
        color: new THREE.Color('#6ef0d4').getHex(),
        speed: 1.1,
        life: 0.42,
        gravity: 0,
        rise: 0.7,
      })
    }
    if (boosting) {
      this.sparks.burst(
        this.avatar.root.position.x,
        run.y + 0.7,
        this.avatar.root.position.z + 0.4,
        { count: 3, color: new THREE.Color(PALETTE.boost).getHex(), speed: 3, life: 0.35, gravity: 0, rise: 1.2 }
      )
    }

    this.updateAvatar(dt, boosting)
    this.updateCamera(dt, boosting)
    this.tickGhost(run)
    this.rivals?.update(realDt, run.distance, run.laneX, this.clockTime)

    this.avatar.setShieldLevel(run.shield > 0 ? 1 : 0)

    this.hudTimer += dt
    if (this.hudTimer > 0.08) {
      this.hudTimer = 0
      this.emitHud(false)
    }
  }

  /** Drives the shockwave rings and the coins that fly into the HUD counter. */
  private updatePickupFx(dt: number, dz: number): void {
    this.rings?.update(dt, dz, this.camera)
    if (!this.flyCoins) return
    // Bank into the bottom-left corner of the viewport, where the counter sits.
    this.camera.getWorldDirection(this.camFwd)
    this.camRight.set(1, 0, 0).applyQuaternion(this.camera.quaternion)
    this.camUp.set(0, 1, 0).applyQuaternion(this.camera.quaternion)
    this.hudAnchor
      .copy(this.camera.position)
      .addScaledVector(this.camFwd, 1.6)
      .addScaledVector(this.camRight, -0.86)
      .addScaledVector(this.camUp, -0.62)
    this.flyCoins.update(dt, dz, this.camera, this.hudAnchor)
  }

  private applyInput(dt: number, boosting: boolean): void {
    const run = this.run
    // Lane changes keep a long buffer: a dropped frame must never eat a dodge.
    // Jammed controls mirror the steering — the hazard is legible, not random.
    const mirrored = run.invertUntil > run.elapsed
    if (this.input.consume('left', 1200)) this.shiftLane(mirrored ? 1 : -1)
    if (this.input.consume('right', 1200)) this.shiftLane(mirrored ? -1 : 1)

    if (this.input.consume('jump', 900)) run.jumpBuffer = PHYSICS.jumpBuffer
    if (this.input.consume('slide', 1000)) {
      if (run.onGround) this.startSlide()
      else {
        // Dive: fast-fall now, slide on touchdown.
        run.vy = Math.min(run.vy, -6)
        run.slidePending = true
      }
    }

    run.jumpBuffer = Math.max(0, run.jumpBuffer - dt)
    run.coyote = Math.max(0, run.coyote - dt)

    if (run.jumpBuffer > 0 && (run.onGround || run.coyote > 0) && !run.sliding) {
      run.vy = PHYSICS.jumpVelocity * (run.heavyUntil > run.elapsed ? 0.6 : 1)
      run.jumps += 1
      run.onGround = false
      run.coyote = 0
      run.jumpBuffer = 0
      this.audio.play('jump')
      this.sparks.burst(run.laneX, 0.08, 0, {
        count: 8,
        color: new THREE.Color(PALETTE.rail).getHex(),
        speed: 4,
        life: 0.35,
        gravity: 10,
        rise: 1.4,
      })
    }

    void boosting
  }

  private shiftLane(direction: number): void {
    const run = this.run
    const next = clamp(run.lane + direction, 0, LANES.length - 1)
    if (next === run.lane) {
      this.sparks.burst(run.laneX + direction * 0.5, 0.2, 0, {
        count: 5,
        color: new THREE.Color(PALETTE.danger).getHex(),
        speed: 2.5,
        life: 0.3,
        gravity: 8,
      })
      return
    }
    run.lane = next
    this.audio.play('land', 0)
  }

  private startSlide(): void {
    const run = this.run
    const wasSliding = run.sliding
    run.sliding = true
    run.slides += 1
    run.slideUntil = run.elapsed + PHYSICS.slideTime + (wasSliding ? PHYSICS.slideGrace : 0)
    if (wasSliding) return
    this.audio.play('slide')
    this.sparks.burst(run.laneX, 0.12, 0.3, {
      count: 10,
      color: 0x9fd8ff,
      speed: 5,
      life: 0.4,
      gravity: 6,
      spread: 1.4,
    })
  }

  /** Highest walkable surface under the runner: car roofs and ramp decks. */
  private groundHeight(): number {
    const run = this.run
    let best = 0
    for (const obstacle of this.obstacles.pool) {
      if (!obstacle.active || obstacle.smashing) continue
      const top = obstacle.spec.platformTop
      if (!top) continue
      if (Math.abs(obstacle.z) > obstacle.spec.depth / 2 + 0.5) continue
      if (Math.abs(obstacle.mesh.position.x - run.laneX) > obstacle.spec.width / 2 + BODY.halfWidth * 0.5) continue
      if (top > best) best = top
    }
    return best
  }

  private updatePhysics(dt: number): void {
    const run = this.run
    const ground = this.groundHeight()
    if (!run.onGround) {
      const before = run.y
      run.vy -= PHYSICS.gravity * dt
      run.y += run.vy * dt
      // Only a roof the runner comes down onto from above is a floor. One that slid in
      // underneath a runner already below its top edge used to pop them straight up onto
      // it — a visible snap, and a free pass through the car's side. That case falls on
      // to the road and the collision check decides.
      const floor = ground > 0 && before < ground - 0.22 ? 0 : ground
      if (run.y <= floor && run.vy <= 0) {
        run.y = floor
        if (run.vy < -8) {
          this.audio.play('land')
          this.sparks.burst(run.laneX, floor + 0.05, 0, {
            count: 12,
            color: 0xbcd8ff,
            speed: 4.5,
            life: 0.42,
            gravity: 12,
            spread: 1.6,
          })
          this.shake = Math.min(1, this.shake + Math.abs(run.vy) * 0.02)
        }
        run.vy = 0
        run.onGround = true
        if (run.slidePending) {
          run.slidePending = false
          this.startSlide()
        }
      }
    } else if (ground > run.y + 0.12) {
      // A roof rose up under the runner: that is a body hit, not a step up, so
      // leave the height alone and let the obstacle sweep decide.
    } else if (ground < run.y - 0.06) {
      // Ran off the back of a car — drop.
      run.onGround = false
      run.vy = 0
    } else {
      run.y = ground
      run.coyote = PHYSICS.coyoteTime
    }

    if (run.sliding && run.elapsed >= run.slideUntil) run.sliding = false

    // Smooth lane interpolation with a slight overshoot for weight.
    const targetX = LANES[run.lane]
    const previous = run.laneX
    run.laneX = damp(run.laneX, targetX, RUN.laneSwitchRate * this.laneScale, dt)
    run.laneVelocity = (run.laneX - previous) / Math.max(dt, 0.0001)
  }

  private updateAvatar(dt: number, boosting: boolean): void {
    const run = this.run
    if (!this.portrait) this.avatar.root.position.set(run.laneX, run.y, 0)
    this.avatar.update(dt, {
      speed01: speedLevel(run.speed),
      onGround: run.onGround,
      sliding: run.sliding,
      boosting,
      laneVelocity: run.laneVelocity,
      time: this.clockTime,
      mode: 'playing',
    })
  }

  /**
   * Slide the frame up without tilting the camera. On a tall phone the bottom third
   * of the screen was empty asphalt behind the runner; shifting the lens drops the
   * runner toward the thumb zone and spends that height on road ahead instead, with
   * no change in perspective. `k` is a fraction of screen height.
   */
  private setLensShift(k: number): void {
    if (Math.abs(k - this.lensShift) < 0.002) return
    this.lensShift = k
    const width = this.container.clientWidth || 1280
    const height = this.container.clientHeight || 720
    if (k <= 0) this.camera.clearViewOffset()
    else this.camera.setViewOffset(width, height, 0, -k * height, width, height)
    this.camera.updateProjectionMatrix()
  }

  /** 0 on landscape and square screens, 1 on a phone held upright. */
  private tallScreen(): number {
    return clamp01((1.05 - this.camera.aspect) / 0.55)
  }

  private updateCamera(dt: number, boosting: boolean): void {
    this.updateSun()
    if (this.portrait) {
      this.setLensShift(0)
      return
    }
    const run = this.run
    // Tall phone screens. FOV is vertical, so a portrait screen at the landscape FOV
    // sees barely one lane either side of the runner — a car in the next lane is
    // invisible until it is on top of you. Widen the vertical FOV there (the
    // horizontal one stays ~40°, so nothing looks fish-eyed) and raise the camera
    // so the side lanes stay in shot and the extra height shows road, not sky.
    const tall = this.tallScreen()
    this.setLensShift(tall * 0.12)
    const baseFov = CAMERA.fov + tall * 14
    // Reduced motion keeps the lens still: no widening on a boost, no kick on an impact.
    const targetFov = this.settings.reduceMotion ? CAMERA.fov : baseFov + (boosting ? CAMERA.boostFov - CAMERA.fov : 0) + this.camKick
    this.camKick = Math.max(0, this.camKick - dt * 11)
    this.camera.fov = damp(this.camera.fov, targetFov, CAMERA.fovRate, dt)
    this.camera.updateProjectionMatrix()

    this.cameraPos.set(run.laneX * 0.42, RUN.camHeight + tall * 2.1 + run.y * 0.3, RUN.camDistance - tall * 0.1)
    this.cameraLook.set(run.laneX * 0.22, 1.35 - tall * 0.95 + run.y * 0.42, -8 + tall)

    if (this.intro.t < 1) {
      const intro = this.intro
      intro.t = Math.min(1, intro.t + dt / intro.duration)
      const k = 1 - Math.pow(1 - intro.t, 3)
      const targetAngle = Math.atan2(this.cameraPos.x, this.cameraPos.z)
      let turn = targetAngle - intro.angle
      turn = Math.atan2(Math.sin(turn), Math.cos(turn))
      const angle = intro.angle + turn * k
      const radius = intro.radius + (Math.hypot(this.cameraPos.x, this.cameraPos.z) - intro.radius) * k
      // A small crane lift mid-swing so the move reads as deliberate, not a slide.
      const lift = Math.sin(intro.t * Math.PI) * 0.6
      this.camera.position.set(
        Math.sin(angle) * radius,
        intro.height + (this.cameraPos.y - intro.height) * k + lift,
        Math.cos(angle) * radius
      )
      this.lookNow.lerpVectors(intro.look, this.cameraLook, k)
    } else {
      this.camera.position.lerp(this.cameraPos, 1 - Math.exp(-9 * dt))
      this.lookNow.lerp(this.cameraLook, 1 - Math.exp(-14 * dt))
    }
    this.camera.lookAt(this.lookNow)

    // Impact shake.
    if (this.shake > 0.001) {
      const amp = this.settings.shake && !this.settings.reduceMotion ? this.shake * 0.32 : 0
      this.cameraShakeOffset.set(
        (Math.random() - 0.5) * amp,
        (Math.random() - 0.5) * amp,
        (Math.random() - 0.5) * amp * 0.6
      )
      this.camera.position.add(this.cameraShakeOffset)
      this.camera.rotation.z += (Math.random() - 0.5) * amp * 0.25
      this.shake = Math.max(0, this.shake - dt * CAMERA.shakeDecay)
    }
  }

  // --------------------------------------------------------------- spawning --
  private spawnIfNeeded(dt: number): void {
    const run = this.run
    if (this.spawnFrozen) return
    if (this.race) {
      this.spawnRace()
      return
    }
    this.spawnSpeed = run.speed
    run.spawnCursor -= run.speed * dt
    if (run.spawnCursor > 0) return
    const difficulty = clamp01((run.elapsed - 5) / 130)
    // The zone the pattern will be met in, not the one the runner is standing in.
    const zone = zoneAt(run.distance + RUN.spawnAhead)
    const event = run.eventKind && run.elapsed < run.eventSpawnUntil ? run.eventKind : null
    let pattern: PatternKind
    let rhythm = 1
    if (this.forcedPattern) {
      pattern = this.forcedPattern
      this.forcedPattern = null
    } else if (event === 'goldRush') {
      pattern = 'goldRiver'
      rhythm = 0.3
    } else if (event === 'rushHour') {
      const pool = RUSH_HOUR_POOL.filter(([kind]) => kind !== 'rushTraffic' || difficulty >= 0.3)
      pattern = this.drawPattern(pool)
      rhythm = 0.9
    } else if (event === 'rockslide') {
      pattern = this.drawPattern(ROCKSLIDE_POOL)
      rhythm = 0.85
    } else {
      const beat = run.beat
      run.beat = (run.beat + 1) % PHRASE
      // The first phrase plays straight; breathers start once there is something to rest from.
      const breather = run.breatherNext || (beat === PHRASE - 1 && difficulty >= 0.12)
      run.breatherNext = false
      pattern = breather ? 'breather' : this.pickPattern(difficulty, zone)
      rhythm = breather ? BREATHER_GAP : beat === BURST_BEAT && difficulty >= 0.3 ? BURST_GAP : 1
      // A moving obstacle is new to read: early on, give the next stretch to rest in.
      if (MOVER_PATTERNS.has(pattern)) {
        if (difficulty < 0.6) run.breatherNext = true
        if (rhythm < 1) rhythm = 1
      }
    }
    run.lastPattern = pattern
    if (import.meta.env.DEV) this.patternLog.push(`${Math.round(run.elapsed)}s:${pattern}${event ? '!' : ''}@${zone}`)
    run.reserve = 0
    const length = this.spawnPattern(pattern, -RUN.spawnAhead, difficulty)
    run.spawnCursor = Math.max(length + run.speed * gapTimeAt(run.elapsed) * this.diff.gaps * rhythm, run.reserve)

    // A gold rush is a reward lap: nothing on the road but Gold.
    if (event === 'goldRush') return
    run.powerTimer -= 1
    if (run.powerTimer <= 0) {
      run.powerTimer = Math.round(randRange(this.rng, 5, 9))
      const kind = this.pickPowerKind()
      this.pickups?.spawnPower(kind, Math.floor(this.rng() * LANES.length), -RUN.spawnAhead - length - 6)
    }
  }

  /** Weighted draw from the pickup catalogue; hazards wait for a warm-up. */
  private pickPowerKind(): PowerKind {
    const run = this.run
    // A shield is a free mistake, so it is rationed: never while one is already up,
    // and never within SHIELD_GAP seconds of the last one offered. Before this a
    // shield came round so often that crashing stopped costing anything.
    const shieldOk = run.shield === 0 && run.elapsed - run.lastShieldAt >= SHIELD_GAP
    const pool = POWERS.filter(
      (spec) => (run.elapsed >= 22 || !spec.harmful) && (spec.kind !== 'shield' || shieldOk)
    )
    const total = pool.reduce((sum, spec) => sum + spec.weight, 0)
    let roll = this.rng() * total
    for (const spec of pool) {
      roll -= spec.weight
      if (roll <= 0) {
        if (spec.kind === 'shield') run.lastShieldAt = run.elapsed
        return spec.kind
      }
    }
    return 'magnet'
  }

  /**
   * A race's road. Each pattern has an exact metre (`nextSpawnAt`) and the difficulty,
   * gaps and pickups are read off the race clock at that metre, so the road depends on
   * nothing but the seed. A frame that lands past the metre lays the pattern out as if
   * it had landed on it and shifts it into place; a long jump (spectating) lays out
   * every pattern it skipped, in order, so the rng stays in step.
   */
  private spawnRace(): void {
    const run = this.run
    const race = this.race
    if (!race) return
    let guard = 0
    while (run.distance + RUN.spawnAhead >= race.nextSpawnAt && guard++ < 48) {
      const at = race.nextSpawnAt
      const startAt = at - RUN.spawnAhead
      const clock = raceClock(startAt, this.diff.speed)
      const speed = speedAt(clock) * this.diff.speed
      const difficulty = clamp01((clock - 5) / 130)
      const zone = zoneAt(at)
      const beat = run.beat
      run.beat = (run.beat + 1) % PHRASE
      const breather = run.breatherNext || (beat === PHRASE - 1 && difficulty >= 0.12)
      run.breatherNext = false
      const pattern: PatternKind = this.forcedPattern ?? (breather ? 'breather' : this.pickPattern(difficulty, zone))
      this.forcedPattern = null
      let rhythm = breather ? BREATHER_GAP : beat === BURST_BEAT && difficulty >= 0.3 ? BURST_GAP : 1
      if (MOVER_PATTERNS.has(pattern)) {
        if (difficulty < 0.6) run.breatherNext = true
        if (rhythm < 1) rhythm = 1
      }
      run.lastPattern = pattern
      if (import.meta.env.DEV) this.patternLog.push(`${Math.round(clock)}s:${pattern}@${zone}`)
      const shift = run.distance - startAt
      this.obstacles.zShift = shift
      if (this.pickups) this.pickups.zShift = shift
      this.spawnSpeed = speed
      run.reserve = 0
      const before = import.meta.env.DEV ? new Set(this.obstacles.pool.filter((item) => item.active)) : null
      const length = this.spawnPattern(pattern, -RUN.spawnAhead, difficulty)
      if (before) {
        for (const item of this.obstacles.pool) {
          if (!item.active || before.has(item)) continue
          this.raceLog.push([item.mover ? `mover.${item.mover.type}` : item.kind, item.lane, Math.round((run.distance - item.z) * 100) / 100])
        }
      }
      race.nextSpawnAt = at + Math.max(length + speed * gapTimeAt(clock) * this.diff.gaps * rhythm, run.reserve)
      run.powerTimer -= 1
      if (run.powerTimer <= 0) {
        run.powerTimer = Math.round(randRange(this.rng, 5, 9))
        const kind = this.pickRacePower(clock)
        const lane = Math.floor(this.rng() * LANES.length)
        this.pickups?.spawnPower(kind, lane, -RUN.spawnAhead - length - 6)
        if (import.meta.env.DEV) this.raceLog.push([`power.${kind}`, lane, Math.round((startAt + RUN.spawnAhead + length + 6) * 100) / 100])
      }
      this.obstacles.zShift = 0
      if (this.pickups) this.pickups.zShift = 0
    }
  }

  /** The race's pickup draw: the same catalogue, rationed by the road rather than the runner. */
  private pickRacePower(clock: number): PowerKind {
    const race = this.race
    const shieldOk = !race || clock - race.lastShieldClock >= SHIELD_GAP
    const pool = POWERS.filter((spec) => (clock >= 22 || !spec.harmful) && (spec.kind !== 'shield' || shieldOk))
    const total = pool.reduce((sum, spec) => sum + spec.weight, 0)
    let roll = this.rng() * total
    for (const spec of pool) {
      roll -= spec.weight
      if (roll <= 0) {
        if (spec.kind === 'shield' && race) race.lastShieldClock = clock
        return spec.kind
      }
    }
    return 'magnet'
  }

  private pickPattern(difficulty: number, zone = 'city'): PatternKind {
    const pool = (PATTERN_POOLS.find((entry) => difficulty < entry.until) ?? PATTERN_POOLS[PATTERN_POOLS.length - 1]).weights
    const flavor = ZONE_FLAVOR[zone] ?? {}
    const allowed = pool.filter(([kind]) => !ZONE_ONLY[kind] || ZONE_ONLY[kind]?.includes(zone))
    // Every zone meets movers about as often, however many kinds it has: the share is
    // split between them rather than stacked (a farm would otherwise get three times
    // the movers of a forest).
    const movers = allowed.filter(([kind]) => MOVER_PATTERNS.has(kind)).length
    const share = movers ? MOVER_SHARE / movers : 0
    const weighted = allowed
      // One moving obstacle at a time: never two mover set pieces back to back.
      .filter(([kind]) => !(MOVER_PATTERNS.has(kind) && this.run.lastPattern && MOVER_PATTERNS.has(this.run.lastPattern)))
      .map(([kind, weight]): [PatternKind, number] => [kind, weight * (flavor[kind] ?? 1) * (MOVER_PATTERNS.has(kind) ? share : 1)])
    return this.drawPattern(weighted)
  }

  /** Weighted draw that never repeats the last set piece: repetition makes a runner feel small. */
  private drawPattern(pool: Array<[PatternKind, number]>): PatternKind {
    const options = pool.filter(([kind]) => kind !== this.run.lastPattern)
    const total = options.reduce((sum, [, weight]) => sum + weight, 0)
    let roll = this.rng() * total
    for (const [kind, weight] of options) {
      roll -= weight
      if (roll <= 0) return kind
    }
    return options[options.length - 1][0]
  }

  /** Spawns one pattern at `z` (negative, ahead of the player) and returns its length. */
  private spawnPattern(kind: PatternKind, z: number, difficulty: number): number {
    const lanes = [0, 1, 2]
    const free = () => lanes[Math.floor(this.rng() * lanes.length)]
    const spawn = (type: ObstacleKind, lane: number, at: number) => this.obstacles.spawn(type, lane, at)
    const line = (lane: number, at: number, count: number, style: 'flat' | 'arc' | 'wave' | 'roof' | 'sky') => {
      if (count <= 0) return
      const id = this.run.lineCounter++
      this.trackLine(id, count, this.pickups?.spawnLine(lane, at, count, style, id) ?? 0)
    }
    // Oncoming traffic is timed to a slot: it reaches the runner exactly when a parked
    // obstacle spawned at `slot` would, so the pattern reads like any other. It starts
    // further up the road and drives at them; while it is still behind the spawn line
    // the next pattern is held back (run.reserve) so it never drives through one.
    const oncoming = (type: ObstacleKind, lane: number, slot: number) => {
      const s = Math.max(8, this.spawnSpeed)
      const reach = -slot
      // Never start further than ~280 m out (deep in the fog on every tier).
      const v = Math.min(9 + 7 * difficulty, s * (280 / reach) - s)
      const at = slot * ((s + v) / s)
      const vehicle = spawn(type, lane, at)
      if (!vehicle) return null
      this.obstacles.makeOncoming(vehicle, v)
      const clear = reach - (RUN.spawnAhead * s) / (s + v) + OBSTACLES[type].depth + 4
      this.run.reserve = Math.max(this.run.reserve, clear)
      return vehicle
    }

    // Movers. Ones that roll at the runner are timed to their slot like oncoming traffic;
    // the hauler drives away, so the next pattern waits until it can never catch it up.
    const pair = (): { lanes: number[]; open: number } => (this.rng() < 0.5 ? { lanes: [0, 1], open: 2 } : { lanes: [1, 2], open: 0 })
    const phase = (period: number) => this.rng() * period
    const rolling = (type: MoverType, lane: number, slot: number, v: number) => {
      const s = Math.max(8, this.spawnSpeed)
      const reach = -slot
      const speed = Math.min(v, s * (280 / reach) - s)
      const at = slot * ((s + speed) / s)
      const item = this.obstacles.spawnMover(type, [lane], at, { vz: speed })
      if (!item) return null
      const clear = reach - (RUN.spawnAhead * s) / (s + speed) + item.spec.depth + 4
      this.run.reserve = Math.max(this.run.reserve, clear)
      return item
    }

    switch (kind) {
      case 'roller': {
        // Barrels off the quay, bales off a trailer, pumpkins hopping down the lane: jump
        // it or step aside. Later a hurdle shares the slot in a second lane.
        const order = [...lanes].sort(() => this.rng() - 0.5)
        const [lane, second, open] = order
        rolling('roller', lane, z, ROLLER.speed)
        line(lane, z + 2.2, 5, 'arc')
        if (difficulty > 0.45) spawn('low', second, z)
        line(open, z + 1.5, 4, 'flat')
        return 8
      }
      case 'snowball': {
        // Starts the size of a football and arrives taller than you can jump: read it
        // early and change lane. The coins sit in the lane it is rolling down.
        const order = [...lanes].sort(() => this.rng() - 0.5)
        const [lane, second, open] = order
        rolling('snowball', lane, z, SNOWBALL.speed)
        line(lane, z + 26, 5, 'flat')
        if (difficulty > 0.5) spawn('low', second, z)
        line(open, z + 1.5, 4, 'flat')
        return 8
      }
      case 'slider': {
        // A barrier gliding between two lanes on a fixed beat: hop it, time it, or take
        // the lane it never reaches.
        const { lanes: span, open } = pair()
        this.obstacles.spawnMover('slider', span, z, { phase: phase(SLIDER.period) })
        line(span[Math.floor(this.rng() * 2)], z + 2.2, 5, 'arc')
        line(open, z + 1.5, 4, 'flat')
        return 7
      }
      case 'crossing': {
        // A level crossing over two lanes: bell and lamps, then the boom comes down.
        // Run under while it is up, slide under while it is down, or take the far lane.
        const side: 1 | -1 = this.rng() < 0.5 ? 1 : -1
        const span = side > 0 ? [1, 2] : [0, 1]
        const open = side > 0 ? 0 : 2
        this.obstacles.spawnMover('crossing', span, z, { side, phase: phase(CROSSING_PERIOD) })
        line(span[Math.floor(this.rng() * 2)], z + 2.4, 4, 'flat')
        line(open, z - 3, 3, 'flat')
        return 8
      }
      case 'pendulum': {
        // A log (a lantern, a caged pumpkin) swinging across two lanes. Slide under it,
        // or run through the lane it has just left.
        const { lanes: span, open } = pair()
        this.obstacles.spawnMover('pendulum', span, z, { phase: phase(PENDULUM.period) })
        line(span[Math.floor(this.rng() * 2)], z + 2.2, 4, 'flat')
        line(open, z - 3, 3, 'flat')
        return 8
      }
      case 'rockfall': {
        // A warning ring on the road; a second before you get there a rock lands on it.
        const order = [...lanes].sort(() => this.rng() - 0.5)
        const [lane, second, open] = order
        this.obstacles.spawnMover('rockfall', [lane], z)
        if (difficulty > 0.5) spawn('low', second, z)
        line(open, z + 2, 5, 'flat')
        return 7
      }
      case 'rockfall2': {
        // Rockslide: two rocks a beat apart in two lanes; the third is the way through.
        const order = [...lanes].sort(() => this.rng() - 0.5)
        const [first, second, open] = order
        const step = Math.max(12, this.spawnSpeed * 0.7)
        this.obstacles.spawnMover('rockfall', [first], z)
        this.obstacles.spawnMover('rockfall', [second], z - step)
        line(open, z + 2, 4 + Math.floor(step / 2.45), 'flat')
        return step + 7
      }
      case 'sweeper': {
        // A laser riding up and down its posts: jump it low, slide it mid, run it high.
        const order = [...lanes].sort(() => this.rng() - 0.5)
        const [lane, second, open] = order
        this.obstacles.spawnMover('sweeper', [lane], z, { phase: phase(SWEEPER.period) })
        line(lane, z + 2.2, 3, 'flat')
        spawn(difficulty > 0.5 ? 'tall' : 'laserLow', second, z)
        line(open, z + 1.5, 4, 'flat')
        return 7
      }
      case 'hauler': {
        // A slow tractor (a market cart) driving away from you: overtake it, or jump on
        // the load and ride the roof for the coins over it.
        const order = [...lanes].sort(() => this.rng() - 0.5)
        const [lane, , open] = order
        const s = Math.max(8, this.spawnSpeed)
        const u = HAULER.speed
        const D = HAULER.depth
        if (!this.obstacles.spawnMover('hauler', [lane], z, { vz: -u })) return 6
        // Coins where the runner will be while up on the roof (the hauler keeps moving).
        const rear = (z + D / 2) * (s / (s - u))
        const front = (z - D / 2) * (s / (s - u))
        const count = Math.max(2, Math.floor((rear - front - 2.4) / 2.45) + 1)
        line(lane, rear - 1.2, count, 'sky')
        line(open, z + 1.5, 4, 'flat')
        this.run.reserve = Math.max(this.run.reserve, D / 2 + 6 + (u * (RUN.spawnAhead + D / 2)) / (s - u))
        return z - front + 4
      }
      case 'single': {
        const lane = free()
        const type: ObstacleKind = this.rng() < 0.62 ? 'low' : 'tall'
        spawn(type, lane, z)
        const safe = lanes.filter((item) => item !== lane)
        const coinLane = safe[Math.floor(this.rng() * safe.length)]
        line(coinLane, z + 1.5, 5, 'flat')
        return 6
      }
      case 'jumpLine': {
        const lane = free()
        spawn('low', lane, z)
        line(lane, z + 2.2, 6, 'arc')
        return 8
      }
      case 'double': {
        const shuffled = [...lanes].sort(() => this.rng() - 0.5)
        const [a, b] = shuffled
        spawn(this.rng() < 0.6 ? 'low' : 'tall', a, z)
        spawn(this.rng() < 0.5 ? 'tall' : 'low', b, z)
        line(shuffled[2], z + 1.4, 5, 'flat')
        return 6
      }
      case 'gate': {
        spawn('tunnel', 1, z)
        line(free(), z + 2.6, 4, 'flat')
        return 6
      }
      case 'slalom': {
        const order = [...lanes].sort(() => this.rng() - 0.5)
        // Spacing follows speed (about 0.3 s per step) so the weave stays possible at the top end.
        const span = Math.max(13, this.spawnSpeed * 0.9)
        order.forEach((lane, index) => {
          const at = z - index * (span / 3)
          spawn(index === 1 ? 'low' : 'tall', lane, at)
          line(order[(index + 2) % 3], at + 2.4, 3, 'flat')
        })
        return span + 6
      }
      case 'gauntlet': {
        spawn('tunnel', 1, z)
        const lane = free()
        // Slide, then jump: the hurdle sits far enough behind the lintel to stand up first.
        const after = Math.max(7, this.spawnSpeed * 0.32)
        spawn('low', lane, z - after)
        const safe = lanes.filter((item) => item !== lane)
        line(safe[0], z + 2.5, 3, 'flat')
        line(lane, z - after + 2.5, 4, 'arc')
        return after + 6
      }
      case 'tunnel': {
        spawn('tunnel', 1, z)
        spawn('low', free(), z - 5.5)
        spawn('low', free(), z - 5.5)
        line(1, z + 2.4, 5, 'flat')
        return 12
      }
      case 'traffic': {
        // Two lanes blocked by traffic: hop the car, swerve the bus.
        const order = [...lanes].sort(() => this.rng() - 0.5)
        const [first, second, clear] = order
        spawn(this.rng() < 0.5 ? 'car' : 'bus', first, z)
        spawn(this.rng() < 0.5 ? 'bus' : 'car', second, z - (this.rng() < 0.5 ? 0 : 2.5))
        line(clear, z + 1.6, 5, 'flat')
        return 9
      }
      case 'rampCar': {
        // The signature set piece: hit the ramp, land on the roof, keep running.
        const lane = free()
        spawn('ramp', lane, z)
        spawn('car', lane, z - 6.6)
        line(lane, z - 3.4, 5, 'roof')
        return 12
      }
      case 'slideGate': {
        // Tunnel mouth: slide under the lintel, collect the line inside.
        spawn('tunnel', 1, z)
        line(1, z + 1.8, 4, 'flat')
        if (this.rng() < 0.5) spawn('car', free(), z - 7)
        return 11
      }
      case 'oncoming': {
        // A car (later a bus) driving straight at you, headlights on, horn when it is close.
        const lane = free()
        const type: ObstacleKind = difficulty >= 0.5 && this.rng() < 0.35 ? 'bus' : 'car'
        oncoming(type, lane, z)
        const others = lanes.filter((item) => item !== lane)
        const pick = Math.floor(this.rng() * 2)
        // From mid-run a hurdle shares the slot, so the dodge has a second verb.
        if (difficulty > 0.3 && this.rng() < 0.6) spawn('low', others[pick], z)
        line(others[1 - pick], z + 1.5, 6, 'flat')
        return 8
      }
      case 'rushTraffic': {
        // Two oncoming vehicles a beat apart plus a parked car: thread the gap.
        const order = [...lanes].sort(() => this.rng() - 0.5)
        const [a, b, c] = order
        const step = Math.max(9, this.spawnSpeed * 0.55)
        oncoming(difficulty >= 0.5 && this.rng() < 0.3 ? 'bus' : 'car', a, z)
        oncoming('car', b, z - step)
        spawn('car', c, z - step)
        // Lane A is open again by the second slot — the reward for reading it.
        line(a, z - step + 2.5, 4, 'flat')
        return step + 8
      }
      case 'merge': {
        // A car signals and changes lane in front of you; the lane it leaves is the prize.
        const from = free()
        const to = from === 1 ? (this.rng() < 0.5 ? 0 : 2) : 1
        const other = lanes.find((item) => item !== from && item !== to) ?? 0
        const car = spawn('car', from, z)
        const s = this.spawnSpeed
        if (car) this.obstacles.makeMerge(car, to, -Math.max(60, s * 2.1), -Math.max(30, s * 1.05))
        if (difficulty > 0.35) spawn('low', other, z)
        line(from, z - 3.5, 5, 'flat')
        return 10
      }
      case 'skyway': {
        // The high road: a ramp up onto a convoy of box trucks, a coin line and a points
        // trickle along the roofs. Below, one lane of hurdles and one open lane.
        const s = this.spawnSpeed
        const trucks = s < 22 ? 2 : s < 38 ? 3 : 4
        const pitch = OBSTACLES.truck.depth + 0.6
        const gapR = Math.max(2.4, s * 0.2)
        const firstCentre = z - OBSTACLES.ramp.depth / 2 - gapR - OBSTACLES.truck.depth / 2
        const backEnd = firstCentre - (trucks - 1) * pitch - OBSTACLES.truck.depth / 2
        const step = Math.max(10, s * 0.9)
        const hurdles = Math.max(1, Math.floor((z - 4 - (backEnd + 2)) / step) + 1)
        if (!this.race && this.obstacles.available() < 1 + trucks + hurdles + 1) return this.spawnPattern('rampCar', z, difficulty)
        const order = [...lanes].sort(() => this.rng() - 0.5)
        const [high, ground, open] = order
        spawn('ramp', high, z)
        for (let i = 0; i < trucks; i++) spawn('truck', high, firstCentre - i * pitch)
        const roofLength = z - OBSTACLES.ramp.depth / 2 - gapR - backEnd
        line(high, firstCentre + OBSTACLES.truck.depth / 2 - 3, Math.min(16, Math.floor(roofLength / 2.45) - 2), 'sky')
        for (let i = 0, at = z - 4; i < hurdles; i++, at -= step) {
          spawn('low', ground, at)
          if (i === 0) line(ground, at + 2.2, 5, 'arc')
        }
        if (difficulty > 0.5) spawn('tall', open, z - 2)
        return z - backEnd + 4
      }
      case 'laserGrid': {
        // Neon district: three lanes, three verbs — jump the pink, duck the cyan, never the wall.
        const row = (at: number): number => {
          const kinds: ObstacleKind[] = ['laserLow', 'laserHigh', 'tall']
          kinds.sort(() => this.rng() - 0.5)
          kinds.forEach((type, lane) => spawn(type, lane, at))
          return kinds.indexOf('laserLow')
        }
        const lowLane = row(z)
        line(lowLane, z + 2.2, 5, 'arc')
        if (difficulty < 0.45) return 6
        const gap = Math.max(14, this.spawnSpeed * 0.6)
        row(z - gap)
        return gap + 6
      }
      case 'goldRiver': {
        // Gold Rush: rivers of coins that switch lanes, nothing to hit.
        const options = lanes.filter((item) => item !== this.run.riverLane)
        const lane = options[Math.floor(this.rng() * options.length)]
        this.run.riverLane = lane
        line(lane, z, 8, this.rng() < 0.5 ? 'wave' : 'arc')
        return 8 * 2.45 + 2
      }
      case 'breather': {
        // A free stretch: two weaving coin runs and nothing to hit.
        const first = free()
        const second = lanes.filter((item) => item !== first)[Math.floor(this.rng() * 2)]
        line(first, z, 7, 'wave')
        line(second, z - 12, 7, 'wave')
        return 22
      }
      default:
        return 6
    }
    void difficulty
  }

  // ------------------------------------------------------------- collisions --
  private checkCoins(dz: number): void {
    const pickups = this.pickups
    if (!pickups) return
    const run = this.run
    const centerY = run.y + (run.sliding ? 0.5 : 0.85)
    const sweep = Math.min(2.2, dz * 0.5)
    for (const coin of pickups.coins) {
      if (!coin.active) continue
      if (Math.abs(coin.z) > 1.05 + sweep) continue
      if (Math.abs(coin.x - run.laneX) > 1.0) continue
      if (Math.abs(coin.y - centerY) > 1.25) continue
      this.collectCoin(coin)
    }
  }

  private collectCoin(coin: Coin): void {
    const run = this.run
    this.pickups?.take(coin)
    run.coins += this.goldPerCoin
    run.pickedCoins += 1
    run.combo += 1
    run.bestCombo = Math.max(run.bestCombo, run.combo)
    const multiplier = Math.min(RUN.maxMultiplier, 1 + Math.floor(run.combo / RUN.comboStep))
    const previousMultiplier = run.multiplier
    const doubled = run.doubleUntil > run.elapsed
    const gained = RUN.coinValue * run.multiplier * (doubled ? 2 : 1) * this.diff.score
    run.score += gained
    run.multiplier = multiplier

    // Pickup juice: the coin bursts, a ring punches out, sparks scale with the
    // streak and a ghost coin is banked into the HUD counter.
    const heat = Math.min(1, run.combo / 26)
    this.audio.play('coin', Math.min(14, run.combo % 15))
    this.sparks.burst(coin.x, coin.y, coin.z, {
      count: 7 + Math.round(heat * 9),
      color: new THREE.Color(PALETTE.coinGlow).getHex(),
      speed: 3.4 + heat * 2.6,
      life: 0.42,
      gravity: 4,
      rise: 0.8,
    })
    this.rings?.burst(coin.x, coin.y, coin.z, {
      color: new THREE.Color(PALETTE.coinGlow).getHex(),
      radius: 0.8 + heat * 0.55,
      life: 0.34 + heat * 0.08,
    })
    this.flyCoins?.pop(coin.x, coin.y, coin.z, 0.46 + heat * 0.14)
    this.camKick = Math.min(1.1, this.camKick + 0.32)
    this.events.emit('pickup', {
      id: this.pickupId++,
      kind: 'coin',
      amount: gained,
      combo: run.combo,
      multiplier,
      warded: false,
      multiplierUp: multiplier > previousMultiplier,
      power: null,
      harmful: false,
    })

    const tracker = this.lineTrackers.get(coin.line)
    if (tracker) {
      tracker.collected += 1
      if (tracker.collected >= tracker.total) {
        const bonus = RUN.perfectLineBonus * run.multiplier * this.diff.score
        run.score += bonus
        this.lineTrackers.delete(coin.line)
        this.toast(translate('runner.toast.perfectLine', undefined, { n: formatScore(Math.round(bonus)) }), 'good')
        this.audio.play('power')
      }
    }
  }

  private checkPowers(): void {
    const pickups = this.pickups
    if (!pickups) return
    const run = this.run
    for (const power of pickups.powers) {
      if (!power.active) continue
      if (Math.abs(power.z) > 1.35) continue
      if (Math.abs(power.x - run.laneX) > 1.2) continue
      if (Math.abs(power.y - (run.y + 0.9)) > 1.5) continue
      run.powers += 1
      this.takePower(power)
    }
  }

  /**
   * Bộ ấn Di Sản scheduling: each heritage zone floats its lantern mid-leg, once
   * per leg per run, in a lane fixed for the week. Miss it and it is gone for
   * that leg — but the weekly set accumulates across runs, so the next run (or
   * the next lap) offers it again in the same lane. Live races get no seals:
   * the road there is shared and identical for everyone.
   */
  private updateSeals(): void {
    if (this.race || !this.pickups) return
    const state = sealState()
    if (state.got.length >= HERITAGE_SEALS.length) return
    const distance = this.run.distance
    // Entering a seal zone empty-handed: say so once, or nobody would know to look.
    if (SEAL_BY_ZONE.has(this.biomeNow) && !state.got.includes(this.biomeNow) && !this.sealHinted.has(this.biomeNow)) {
      this.sealHinted.add(this.biomeNow)
      this.toast(translate('seal.hint', undefined, { zone: translate(`biome.${this.biomeNow}`) }), 'info')
    }
    // The current leg and the ones just ahead (a seal 85 m out can sit in the next leg).
    let leg = legAt(distance)
    for (let guard = 0; guard < 4 && leg.start < distance + 120; guard += 1) {
      const def = SEAL_BY_ZONE.get(leg.zone.name)
      const key = `${leg.cycle}:${leg.zone.name}`
      if (def && !state.got.includes(def.zone) && !this.sealSpawned.has(key)) {
        const target = leg.start + (leg.end - leg.start) * 0.45
        const ahead = target - distance
        if (ahead <= 85 && ahead > 25) {
          this.sealSpawned.add(key)
          this.pickups.spawnSeal(def.zone, def.colour, sealLane(state.week, def.zone), -ahead)
        }
      }
      leg = legAt(leg.end + 1)
    }
  }

  private checkSeals(dz: number): void {
    const pickups = this.pickups
    if (!pickups || this.race) return
    const run = this.run
    const sweep = Math.min(2.2, dz * 0.5)
    for (const seal of pickups.seals) {
      if (!seal.active) continue
      if (Math.abs(seal.z) > 1.2 + sweep) continue
      if (Math.abs(seal.x - run.laneX) > 1.25) continue
      if (Math.abs(seal.y - (run.y + 0.9)) > 1.6) continue
      this.collectSealPickup(seal)
    }
  }

  private collectSealPickup(seal: Seal): void {
    this.pickups?.takeSeal(seal)
    const result = collectSeal(seal.zone)
    const colour = SEAL_BY_ZONE.get(seal.zone)?.colour ?? '#ffb02e'
    this.audio.play('power')
    this.face('wow', 0.9)
    this.sparks.burst(seal.x, seal.y, seal.z, {
      count: 26,
      color: new THREE.Color(colour).getHex(),
      speed: 6.5,
      life: 0.7,
      gravity: 2.5,
      rise: 2,
    })
    this.rings?.burst(seal.x, seal.y, seal.z, {
      color: new THREE.Color(colour).getHex(),
      radius: 2.6,
      life: 0.55,
      spin: 1.4,
    })
    this.camKick = Math.min(3, this.camKick + 1.6)
    if (result.completedWeek) {
      this.toast(
        translate('seal.complete', undefined, { frame: translate(`seal.frame.${sealTier(result.state.lifetime)}`) }),
        'good'
      )
    } else if (result.added) {
      this.toast(
        translate('seal.got', undefined, {
          zone: translate(`biome.${seal.zone}`),
          n: result.state.got.length,
          total: HERITAGE_SEALS.length,
        }),
        'good'
      )
    }
    this.emitHud(true)
  }

  private takePower(power: PowerUp): void {
    const run = this.run
    const spec = POWER_BY_KIND[power.kind]
    // Teddyz's perk. The hazard is still collected and still flashes, it just never
    // takes hold — and because the ward is decided here, before the effect, nothing
    // can leak in through a branch added to `applyPower` later.
    const warded = !powerTakesHold(CHARACTERS[this.character]?.perk, spec.harmful)
    this.pickups?.takePower(power)
    this.audio.play(warded ? 'shield' : 'power')
    this.events.emit('power', power.kind)
    const colour = warded
      ? PALETTE.shield
      : power.kind === 'shield' ? PALETTE.shield : power.kind === 'magnet' ? PALETTE.magnet : PALETTE.boost
    // Power-ups get the full treatment: a beat of hit-stop, two shockwaves, a
    // spark fountain and a camera punch, so they never feel like a big coin.
    this.hitStop = 0.09
    this.camKick = 3.4
    this.shake = Math.max(this.shake, 0.5)
    this.sparks.burst(power.x, power.y, power.z, {
      count: 22,
      color: new THREE.Color(colour).getHex(),
      speed: 7,
      life: 0.68,
      gravity: 3,
      rise: 1.8,
    })
    this.rings?.burst(power.x, power.y, power.z, {
      color: new THREE.Color(colour).getHex(),
      radius: 2.7,
      life: 0.55,
      spin: 1.6,
    })
    this.rings?.burst(power.x, power.y, power.z, { color: 0xffffff, radius: 1.4, life: 0.34, spin: -2.2 })
    this.events.emit('pickup', {
      id: this.pickupId++,
      kind: 'power',
      amount: 0,
      combo: run.combo,
      multiplier: run.multiplier,
      multiplierUp: false,
      power: power.kind,
      harmful: spec.harmful && !warded,
      warded,
    })
    this.applyPower(power.kind, power, warded)
  }

  /**
   * The effect of a power-up, and the only place one is ever applied. `warded` means
   * the hero shrugged it off: the pickup still lands and still answers back, but the
   * hazard never touches the run.
   */
  /** The runner's face reacts to what happens: hurt, joy, wow, grit. A hero with no painted face ignores it. */
  private face(expression: Expression, seconds: number): void {
    const avatar = this.avatar as { setExpression?: (expression: Expression, seconds?: number) => void }
    avatar.setExpression?.(expression, seconds)
  }

  private applyPower(kind: PowerKind, at: { x: number; y: number; z: number }, warded = false): void {
    const run = this.run
    const spec = POWER_BY_KIND[kind]
    if (!warded) this.face(kind === 'boost' ? 'grit' : spec.harmful ? 'hurt' : 'wow', kind === 'boost' ? 2.2 : 0.9)
    if (warded) {
      this.rings?.burst(at.x, at.y, at.z, {
        color: new THREE.Color(PALETTE.shield).getHex(),
        radius: 3.4,
        life: 0.62,
        spin: -3.4,
      })
      this.toast(translate('runner.toast.ward'), 'power')
      return
    }
    // Bobbilee's perk stretches everything helpful; the hazards stay as nasty.
    // Bobbilee stretches every reward; Tim stretches only Overdrive, and further.
    const duration = spec.harmful
      ? spec.duration
      : spec.duration * this.powerScale * (kind === 'boost' ? this.boostScale : 1) * this.upgradeScale(kind)
    if (kind === 'shield') {
      run.shield = Math.min(RUN.maxShields, run.shield + 1)
      this.toast(translate('runner.toast.shield'), 'power')
    } else if (kind === 'magnet') {
      const magnetTime = RUN.magnetTime * this.powerScale * this.upgradeScale('magnet')
      run.magnetUntil = run.elapsed + magnetTime
      this.audio.play('boost')
      this.toast(translate('runner.toast.magnet', undefined, { s: magnetTime.toFixed(0) }), 'power')
    } else if (kind === 'double') {
      run.doubleUntil = run.elapsed + duration
      this.toast(translate('runner.toast.double', undefined, { s: duration.toFixed(0) }), 'power')
    } else if (kind === 'ghost') {
      run.ghostUntil = run.elapsed + duration
      this.toast(translate('runner.toast.ghost', undefined, { s: duration.toFixed(0) }), 'power')
    } else if (kind === 'invert') {
      run.invertUntil = run.elapsed + duration
      this.audio.play('hit')
      this.shake = Math.min(1.2, this.shake + 0.5)
      this.toast(translate('runner.toast.invert', undefined, { s: spec.duration }), 'warn')
    } else if (kind === 'fog') {
      run.fogUntil = run.elapsed + duration
      this.toast(translate('runner.toast.fog', undefined, { s: spec.duration }), 'warn')
    } else if (kind === 'heavy') {
      run.heavyUntil = run.elapsed + duration
      this.toast(translate('runner.toast.heavy'), 'warn')
    } else {
      run.boostUntil = run.elapsed + duration
      run.invulnUntil = Math.max(run.invulnUntil, run.boostUntil)
      this.audio.play('boost')
      this.shake = Math.min(1, this.shake + 0.4)
      this.toast(translate('runner.toast.boost'), 'power')
    }
  }

  /**
   * Blends the sky, the fog and the two lights between the zones the run is between.
   * A zone is a palette, not new geometry, so the whole world changes mood for the
   * cost of five colours and two intensities.
   */
  private applyBiome(distance: number): void {
    const { from, to, t } = biomeMix(distance)
    const background = this.scene.background
    const sky = blendColor(from.sky, to.sky, t, BIOME_OUT)
    if (background instanceof THREE.Color) background.copy(sky)
    else this.scene.background = sky.clone()
    const mist = (from.mist ?? 0) + ((to.mist ?? 0) - (from.mist ?? 0)) * t
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.copy(blendColor(from.fog, to.fog, t, BIOME_OUT))
      // Misty zones close the fog in a little; the far edge barely moves, so the
      // obstacles ahead stay as readable as anywhere else.
      this.scene.fog.near = this.preset.fogNear * (1 - 0.4 * mist)
      this.scene.fog.far = this.preset.fogFar * (1 - 0.12 * mist)
    }
    this.hemiLight.color.copy(blendColor(from.skyBounce, to.skyBounce, t, BIOME_OUT))
    this.hemiLight.groundColor.copy(blendColor(from.groundBounce, to.groundBounce, t, BIOME_OUT))
    this.hemiLight.intensity = from.hemiIntensity + (to.hemiIntensity - from.hemiIntensity) * t
    this.sunLight.color.copy(blendColor(from.sun, to.sun, t, BIOME_OUT))
    this.sunLight.intensity = from.sunIntensity + (to.sunIntensity - from.sunIntensity) * t
    // The fill light is the cool bounce; it follows the sky so nothing reads warm at
    // dusk. It never goes dark enough to lose the runner's face.
    this.fillLight.intensity = from.fillIntensity + (to.fillIntensity - from.fillIntensity) * t
    this.renderer.toneMappingExposure = from.exposure + (to.exposure - from.exposure) * t
    this.scenery?.setSky(
      blendColor(from.skyTop, to.skyTop, t, SKY_TOP),
      blendColor(from.sky, to.sky, t, SKY_MID),
      blendColor(from.fog, to.fog, t, SKY_HORIZON),
      blendColor(from.cloudTint, to.cloudTint, t, SKY_CLOUD),
      from.stars + (to.stars - from.stars) * t
    )
    this.districts.setNight(from.stars + (to.stars - from.stars) * t)
    this.biomeNow = t < 0.5 ? from.name : to.name

    // Out of town: the ground's colour, the mountains or dunes on the horizon, the
    // weather, and the tunnel through the range.
    // Water: the lakes and the sea are painted on the ground; a bridge crossing in view
    // brings up the deep water, the banks and the bridge itself.
    const crossingInView = updateSurface(distance, this.clockTime, this.preset.fogFar + 40)
    this.crossing.update(distance, this.clockTime, crossingInView)
    const mix = (a = 0, b = 0) => a + (b - a) * t
    this.scenery?.setHorizon(mix(from.peaks, to.peaks), mix(from.dunes, to.dunes), mix(from.sea, to.sea), mix(from.volcano, to.volcano))
    const amounts = this.weatherAmounts
    for (const kind of WEATHER_KINDS) {
      amounts[kind] = (from.weather === kind ? 1 - t : 0) + (to.weather === kind ? t : 0)
    }
    amounts.embers = amounts.ash
    const fireworks = (from.weather === 'fireworks' ? 1 - t : 0) + (to.weather === 'fireworks' ? t : 0)
    const fx = this.skyOverride
    if (fx) this.scenery?.setSkyEffects(fx[0], fx[1], fx[2], fx[3], fx[4])
    else this.scenery?.setSkyEffects(mix(from.aurora, to.aurora), mix(from.glow, to.glow), mist, mix(from.rainbow, to.rainbow), fireworks)
    const height = this.renderer.domElement.height || 720
    this.mistColor.copy(blendColor(from.fog, to.fog, t, BIOME_OUT)).lerp(WHITE_MIST, 0.35)
    this.weather.update(this.clockTime, distance, amounts, height / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2)), mist, this.mistColor)
    this.tunnel.update(distance)
    this.iceCave.update(distance)
  }

  private checkObstacles(dz: number): void {
    void dz
    const run = this.run
    const height = run.sliding ? BODY.slideHeight : BODY.standHeight
    const boosting = run.boostUntil > run.elapsed
    const box = this.moverHit
    for (const obstacle of this.obstacles.pool) {
      if (!obstacle.active || obstacle.smashing) continue
      const spec = obstacle.spec
      const mover = obstacle.mover
      // Movers are tested against the box of the pose they are drawn in this frame.
      const live = mover ? moverBox(mover, run.laneX, BODY.halfWidth, box) : false
      const nearMiss = mover ? MOVER_NEAR_MISS : BODY.nearMiss
      // Two ways to be in contact: beside the runner right now, or swept past them
      // during this frame. The window used to be widened instead — `depth/2 + 0.55 +
      // min(2.4, dz/2)` — which at full speed reached 2.75 m up the road, so the
      // height test was applied while the obstacle was still metres away and judged
      // a jump by where the runner had been a step earlier. That is what let a
      // runner pass through an obstacle their body was still inside.
      const reach = spec.depth / 2 + 0.55
      // Moving traffic covers more than the world scroll in a step, so each obstacle
      // carries the z it started the step at.
      const previousZ = obstacle.prevZ
      const alongside = Math.abs(obstacle.z) <= reach
      // Traffic comes down the road towards +z. `swept` is a hazard that jumped the
      // whole contact window in one frame (a long frame at full speed); `leaving` is
      // the frame it clears the runner. The old test looked for -z travel, so neither
      // ever fired and no close call was ever awarded.
      const swept = previousZ < -reach && obstacle.z > reach
      const leaving = previousZ <= reach && obstacle.z > reach
      if (!alongside && !swept) {
        if (leaving && this.grazed.delete(obstacle)) this.awardNearMiss(obstacle)
        continue
      }
      // A rock still up in the air (or a boom tilted clear of this lane): nothing to hit.
      if (mover && !live) continue
      const y = swept ? run.previousY : run.y
      const hitX = mover ? box.x : obstacle.mesh.position.x
      const hitWidth = mover ? box.width : spec.width
      // Surface-to-surface air on the lateral axis. Negative means the two boxes
      // overlap; the forgiveness band is what stops a graze counting as a hit.
      const lateralGap = Math.abs(hitX - run.laneX) - (hitWidth / 2 + BODY.halfWidth)
      if (lateralGap > -BODY.forgiveness) {
        // Out of reach — but a hazard that swept past with almost nothing between the
        // boxes is a close call, and it is worth points. A clean pass in the next lane
        // leaves about 0.9 m, so only a deliberate graze earns this.
        if (lateralGap < nearMiss) this.graze(obstacle, swept)
        continue
      }
      // Ramps never hit: they kick the runner skyward instead.
      if (spec.launch) {
        if (run.onGround && !run.sliding && run.vy <= 0.01) {
          run.vy = spec.launch
          run.onGround = false
          run.jumpBuffer = 0
          run.score += spec.points * run.multiplier * this.diff.score
          this.audio.play('boost')
          this.sparks.burst(obstacle.mesh.position.x, 0.35, obstacle.z, {
            count: 14,
            color: new THREE.Color(0xffd45e).getHex(),
            speed: 6,
            life: 0.45,
            gravity: 6,
            rise: 2.2,
          })
          this.rings?.burst(obstacle.mesh.position.x, 0.5, obstacle.z, {
            color: new THREE.Color(0xffd45e).getHex(),
            radius: 1.6,
            life: 0.36,
            spin: 2,
          })
          this.camKick = Math.min(3, this.camKick + 1.6)
        }
        continue
      }
      const bottom = mover ? box.bottom : spec.bottom
      const top = mover ? box.top : spec.bottom + spec.height
      if (y + height <= bottom + BODY.forgiveness) {
        if (bottom - (y + height) < nearMiss) this.graze(obstacle, swept)
        continue
      }
      // Roofs (cars, the skyway trucks) are landings: feet within a hand of the top while
      // coming down is a landing, not a crash into the bodywork.
      if (spec.platformTop && !swept && y >= top - 0.3 && !run.sliding) {
        run.y = top
        if (run.vy <= 0) {
          run.vy = 0
          run.onGround = true
          run.coyote = PHYSICS.coyoteTime
        }
        continue
      }
      // No forgiveness on this edge. A runner whose feet are still below the top of
      // a solid obstacle is inside it, and a wall with no `platformTop` cannot be
      // stood on, so there is no landing to forgive — forgiving it is exactly what
      // let a runner pass through a low wall while barely off the ground.
      if (y >= top) {
        // A jump that barely clears: the satisfying one.
        if (y - top < nearMiss) this.graze(obstacle, swept)
        continue
      }
      // Inside the hazard's box from here on: whatever happens, it was no close call.
      this.grazed.delete(obstacle)
      // Phase shift: traffic passes straight through the runner.
      if (run.ghostUntil > run.elapsed) {
        this.sparks.burst(run.laneX, run.y + 0.8, 0, {
          count: 8,
          color: new THREE.Color('#6ef0d4').getHex(),
          speed: 4,
          life: 0.35,
          gravity: 0,
          rise: 0.4,
        })
        continue
      }
      if (boosting) {
        this.obstacles.smash(obstacle)
        run.score += spec.points * run.multiplier * this.diff.score
        this.audio.play('smash')
        this.sparks.burst(obstacle.mesh.position.x, obstacle.mesh.position.y, obstacle.z, {
          count: 14,
          color: new THREE.Color(PALETTE.danger).getHex(),
          speed: 7,
          life: 0.55,
          gravity: 12,
          spread: 1.3,
        })
        this.shake = Math.min(1, this.shake + 0.25)
        continue
      }
      this.hit(obstacle)
      break
    }
  }

  private hit(obstacle: Obstacle): void {
    const run = this.run
    if (run.invulnUntil > run.elapsed) return
    if (import.meta.env.DEV && this.godMode) return
    run.contacts += 1
    this.shake = Math.min(1.4, this.shake + 0.9)
    // Every contact adds danger, shield or not: a ward absorbs the impact, not the
    // attention. This is what makes the meter a rule rather than a decoration — and it
    // is the line the feature check is written around.
    run.heat = Math.min(PURSUIT.bustedAt, run.heat + PURSUIT.crashHeat)
    // Any crash restarts Ezgi's Bounce Back clock.
    run.cleanSince = run.elapsed

    if (run.shield > 0) {
      run.shield -= 1
      run.invulnUntil = run.elapsed + RUN.hitInvuln
      run.combo = Math.floor(run.combo * 0.5)
      run.multiplier = Math.min(RUN.maxMultiplier, 1 + Math.floor(run.combo / RUN.comboStep))
      this.audio.play('shield')
      this.sparks.burst(run.laneX, run.y + 0.9, 0, {
        count: 22,
        color: new THREE.Color(PALETTE.shield).getHex(),
        speed: 7,
        life: 0.6,
        gravity: 4,
      })
      this.obstacles.smash(obstacle)
      this.toast(translate('runner.toast.absorbed'), 'warn')
      this.events.emit('damage', { shield: true, hits: run.hits })
      return
    }

    run.hits += 1
    this.face('hurt', 1.6)
    this.audio.play('hit')
    this.audio.stopMusic()
    this.sparks.burst(run.laneX, run.y + 0.9, 0, {
      count: 34,
      color: new THREE.Color(PALETTE.dangerAlt).getHex(),
      speed: 9,
      life: 0.8,
      gravity: 10,
    })
    this.obstacles.smash(obstacle)
    this.events.emit('damage', { shield: false, hits: run.hits })
    this.finishRun()
  }

  /**
   * A close pass is only a close call once the hazard has cleared the runner without
   * touching: mark it while it is alongside, pay it out on the frame it leaves.
   */
  private graze(obstacle: Obstacle, swept: boolean): void {
    if (swept) this.awardNearMiss(obstacle)
    else this.grazed.add(obstacle)
  }

  /** A hazard swept past with almost no air between the boxes. */
  private awardNearMiss(obstacle: Obstacle): void {
    const run = this.run
    run.nearMisses += 1
    this.face('joy', 0.8)
    run.score += RUN.nearMissBonus * this.closeCallScale * run.multiplier * this.diff.score
    if (obstacle.mover) {
      // Cutting it fine past something that moves pays Gold, not just points.
      run.coins += MOVER_CLOSE_GOLD
      this.toast(translate('runner.toast.closeMover', undefined, { n: MOVER_CLOSE_GOLD }), 'good')
    } else {
      this.toast(translate(this.closeCallScale > 1 ? 'runner.toast.close2' : 'runner.toast.close'), 'good')
    }
    this.audio.play('coin')
    this.sparks.burst(obstacle.mesh.position.x, run.y + 0.9, obstacle.z, {
      count: 10,
      color: new THREE.Color(PALETTE.coinGlow).getHex(),
      speed: 7,
      life: 0.4,
      gravity: 0,
      rise: 0.7,
    })
    this.camKick = Math.min(3, this.camKick + 0.7)
  }

  /**
   * The danger meter.
   *
   * A crash adds heat and clean running sheds it, so one mistake is survivable and two
   * in quick succession are not: the run is decided by how cleanly you drive rather
   * than by a single bad frame. There is no car on screen any more, so this is the
   * whole of the system — the bar jumping is the only feedback a crash gets, which is
   * why the meter is drawn the moment any heat exists at all.
   */
  private updatePursuit(dt: number): void {
    const run = this.run
    run.heat = clamp01(run.heat - PURSUIT.coolPerSecond * dt)
    if (run.heat >= PURSUIT.bustedAt) this.bust()
    this.updateBounceBack()
  }

  /**
   * Ezgi's perk: after a stretch without a crash she bounces back with a fresh shield.
   * Only ever one, and only when she has none, so it rewards clean running without
   * stacking past what a pickup gives.
   */
  private updateBounceBack(): void {
    const run = this.run
    const wait = this.perkScale('bounceBack', 0)
    if (wait <= 0) return
    if (run.shield > 0) {
      run.cleanSince = Math.max(run.cleanSince, run.elapsed - wait)
      return
    }
    if (run.elapsed - run.cleanSince < wait) return
    run.shield = 1
    run.cleanSince = run.elapsed
    this.avatar.setShieldLevel(1)
    this.audio.play('shield')
    this.toast(translate('runner.toast.bounce'), 'power')
  }

  /** Heat reaches its ceiling: the run is over. */
  private bust(): void {
    if (import.meta.env.DEV && this.godMode) {
      this.run.heat = 0
      return
    }
    this.run.busted = true
    this.run.heat = PURSUIT.bustedAt
    this.camKick = Math.min(4, this.camKick + 3)
    this.avatar.setShieldLevel(0)
    this.finishRun(true)
  }

  /**
   * Ticks the three missions and banks each reward the moment it completes.
   *
   * Progress is read straight off the run's own counters, so a mission can never
   * disagree with what the HUD is showing. The coin mission counts coins *picked off
   * the road* rather than the purse, or completing a mission would progress it.
   */
  private updateMissions(): void {
    const run = this.run
    for (const mission of run.missions) {
      if (mission.done) continue
      let progress = 0
      switch (mission.id) {
        case 'distance': progress = Math.floor(run.distance); break
        case 'coins': progress = run.pickedCoins; break
        case 'combo': progress = run.bestCombo; break
        case 'powers': progress = run.powers; break
        case 'slides': progress = run.slides; break
        case 'jumps': progress = run.jumps; break
        case 'nearMiss': progress = run.nearMisses; break
        default: progress = 0
      }
      mission.progress = Math.min(mission.target, progress)
      if (progress >= mission.target) {
        mission.done = true
        run.coins += mission.reward
        run.missionCoins += mission.reward
        this.toast(translate('runner.toast.mission'), 'good')
        this.audio.play('coin')
      }
    }
  }

  /**
   * Spends coins to carry on. The meter is cleared, the runner is briefly
   * untouchable, and the score is kept — the one thing coins buy, which is what makes
   * them worth collecting at all.
   */
  revive(): boolean {
    const run = this.run
    const cost = this.freeRevive ? 0 : reviveCostFor(this.diff, run.coins)
    if (this.race || this.phase !== 'gameover' || run.revived || run.coins < cost) return false
    run.coins -= cost
    run.revived = true
    run.busted = false
    run.heat = 0
    run.cleanSince = run.elapsed
    run.invulnUntil = run.elapsed + 2.6
    run.y = 0
    run.vy = 0
    run.onGround = true
    run.sliding = false
    run.slideUntil = 0
    this.gameOverAt = 0
    this.hitStop = 0
    this.camKick = 0
    this.avatar.root.visible = true
    void this.audio.unlock().then(() => {
      this.audio.play('start')
      this.audio.startMusic()
    })
    this.toast(translate('runner.toast.go'), 'good')
    this.setPhase('playing')
    this.emitHud(true)
    return true
  }

  private finishRun(busted = false): void {
    // The meter can fill in the same frame a hazard lands. Whichever gets there first
    // owns the result screen.
    if (this.phase === 'gameover') return
    if (this.race) {
      this.eliminate(busted)
      return
    }
    const run = this.run
    run.busted = busted
    const record = run.score > this.bestScore
    if (record) this.bestScore = run.score
    const summary: RunSummary = {
      score: Math.floor(run.score),
      coins: run.coins,
      distance: Math.floor(run.distance),
      topSpeed: run.topSpeed,
      bestCombo: run.bestCombo,
      duration: run.elapsed,
      shieldHits: run.shield,
      record,
      nearMisses: run.nearMisses,
      missions: run.missions.map((m) => ({ ...m })),
      missionCoins: run.missionCoins,
      busted,
      difficulty: this.diff.id,
      revived: run.revived,
      reviveCost: this.freeRevive ? 0 : reviveCostFor(this.diff, run.coins),
    }
    this.gameOverAt = this.clockTime
    this.audio.play('gameover')
    this.setPhase('gameover')
    this.emitHud(true)
    this.events.emit('result', summary)
  }

  /** Out of the race: the crash plays, then the camera goes to whoever is leading. */
  private eliminate(busted: boolean): void {
    if (this.phase === 'spectate') return
    const run = this.run
    run.busted = busted
    this.gameOverAt = this.clockTime
    this.audio.play('gameover')
    this.audio.stopMusic()
    this.setPhase('spectate')
    this.emitHud(true)
    this.events.emit('raceOut', { distance: run.distance, elapsed: run.elapsed, busted, score: Math.floor(run.score) })
  }

  /**
   * Spectating: the world is driven by the followed racer's distance instead of this
   * runner's, the road is laid out exactly as theirs is, and their character runs at
   * the camera's focus. While watching, the followed racer's reports are checked against
   * the obstacles they are passing (see crossCheck).
   */
  private updateSpectate(dt: number): void {
    const race = this.race
    const rivals = this.rivals
    const run = this.run
    const pose = race?.target && rivals ? rivals.pose(race.target) : null
    if (!race || !rivals || !pose || this.clockTime - this.gameOverAt < 1.5) {
      this.updateCrash(dt)
      rivals?.update(dt, run.distance, null, this.clockTime)
      return
    }
    run.elapsed += dt
    if (this.avatar.root.visible) {
      this.avatar.root.visible = false
      this.avatar.setShieldLevel(0)
      // Ease the camera into the chase view from wherever the crash left it.
      this.beginIntro()
    }
    // Follow with the racer's own speed plus a pull on the gap, so the view neither lags
    // nor overshoots; a big gap (just switched to a racer far ahead) closes quickly.
    const before = run.distance
    let gap = pose.d - before
    if (gap > 420) {
      run.distance = pose.d - 420
      gap = 420
    }
    const step = Math.max(0, pose.speed * dt + gap * (1 - Math.exp(-(gap > 40 ? 2.2 : 5) * dt)))
    run.distance = Math.max(run.distance, run.distance + Math.min(step, Math.max(0, gap) + pose.speed * dt))
    const moved = run.distance - before
    const speed = dt > 0 ? moved / dt : 0
    run.speed = speed
    run.laneX = pose.x
    run.y = pose.y
    run.sliding = pose.sliding
    this.target.set(run.laneX, run.y, 0)
    this.avatar.root.position.set(run.laneX, run.y, 0)
    this.applyBiome(run.distance)
    this.spawnRace()
    this.track.update(dt, speed, this.clockTime, run.distance)
    this.zones.update(dt, speed, run.distance, this.track.archPhase)
    this.districts.update(dt, speed, run.distance)
    this.scenery?.update(dt, speed, this.clockTime, run.distance)
    this.obstacles.update(dt, speed)
    this.obstacles.drainMoverEvents()
    this.pickups?.update(dt, speed, this.clockTime, false, this.target)
    this.sparks.update(dt, moved)
    this.updatePickupFx(dt, moved)
    this.speedLines.update(dt, Math.min(speed, 60), speedLevel(Math.min(speed, 60)), pose.flags & RIVAL_FLAG.boost ? 1 : 0)
    this.updateCamera(dt, Boolean(pose.flags & RIVAL_FLAG.boost))
    rivals.update(dt, run.distance, null, this.clockTime)
    this.hudTimer += dt
    if (this.hudTimer > 0.08) {
      this.hudTimer = 0
      this.emitHud(false)
    }
  }

  /**
   * Fair-play check while spectating. Each raw report from the followed racer is the
   * pose their own game had on that frame; if it sits deep inside a solid, standing
   * obstacle of this (identical) road, with nothing protecting them, their game did not
   * crash them where it should have. Moving obstacles and thin ones are skipped, and the
   * box is shrunk well inside the real one, so an honest close call never counts.
   */
  private crossCheck(id: string, sample: RivalSample): void {
    const race = this.race
    if (!race || sample.f & PROTECTED) return
    const run = this.run
    const height = sample.sl ? BODY.slideHeight : BODY.standHeight
    for (const obstacle of this.obstacles.pool) {
      if (!obstacle.active || obstacle.smashing || obstacle.mover || obstacle.vz !== 0 || obstacle.shift) continue
      const spec = obstacle.spec
      if (spec.launch || obstacle.kind === 'tunnel' || spec.depth < 0.9) continue
      const at = run.distance - obstacle.z
      if (Math.abs(at - sample.d) > spec.depth / 2 - 0.35) continue
      if (Math.abs(obstacle.mesh.position.x - sample.x) > spec.width / 2 - 0.25) continue
      const bottom = spec.bottom
      const top = spec.bottom + spec.height
      if (sample.y + height <= bottom + 0.45 || sample.y >= top - 0.45) continue
      const key = `${obstacle.kind}@${Math.round(at)}`
      if (race.checked.has(key)) continue
      race.checked.add(key)
      race.strikes += 1
      this.events.emit('raceStrike', { id, at: Math.round(at), kind: obstacle.kind })
    }
  }

  private updateCrash(dt: number): void {
    // Keep the world drifting while the result screen settles.
    const run = this.run
    const slow = clamp(1 - (this.clockTime - this.gameOverAt) * 1.6, 0.05, 1)
    const dz = run.speed * slow * dt
    this.applyBiome(run.distance)
    this.track.update(dt, run.speed * slow, this.clockTime, run.distance)
    this.zones.update(dt, run.speed * slow, run.distance, this.track.archPhase)
    this.districts.update(dt, run.speed * slow, run.distance)
    this.scenery?.update(dt, run.speed * slow, this.clockTime, run.distance)
    this.obstacles.update(dt, run.speed * slow)
    this.pickups?.update(dt, run.speed * slow, this.clockTime, false, this.target)
    this.sparks.update(dt, dz)
    this.speedLines.update(dt, run.speed * slow, 0)
    this.avatar.root.position.y = Math.max(0, this.avatar.root.position.y)
    if (!this.avatar.hasDeathAnimation) this.avatar.root.rotation.x = damp(this.avatar.root.rotation.x, -0.9, 3, dt)
    this.avatar.root.position.z = damp(this.avatar.root.position.z, 1.6, 3, dt)
    this.avatar.update(dt, {
      speed01: 0,
      onGround: true,
      sliding: false,
      boosting: false,
      laneVelocity: 0,
      time: this.clockTime,
      mode: 'gameover',
    })
    this.camera.position.z = damp(this.camera.position.z, RUN.camDistance + 2.4, 2, dt)
    this.camera.position.y = damp(this.camera.position.y, RUN.camHeight + 0.8, 2, dt)
    this.lookNow.set(this.avatar.root.position.x, 1.1, 0)
    this.camera.lookAt(this.lookNow)
    this.camera.fov = damp(this.camera.fov, CAMERA.fov + 4 + this.tallScreen() * 14, 2, dt)
    this.camera.updateProjectionMatrix()
  }

  // ------------------------------------------------------------------ misc --
  private freshRun(): RunState {
    return {
      elapsed: 0,
      speed: RUN.startSpeed,
      topSpeed: RUN.startSpeed,
      distance: 0,
      score: 0,
      coins: 0,
      pickedCoins: 0,
      missionCoins: 0,
      missions: [],
      heat: 0,
      busted: false,
      revived: false,
      jumps: 0,
      slides: 0,
      powers: 0,
      nearMisses: 0,
      combo: 0,
      bestCombo: 0,
      multiplier: 1,
      shield: 0,
      cleanSince: 0,
      magnetUntil: 0,
      boostUntil: 0,
      invulnUntil: 0,
      doubleUntil: 0,
      ghostUntil: 0,
      invertUntil: 0,
      fogUntil: 0,
      heavyUntil: 0,
      lane: 1,
      laneX: LANES[1],
      laneVelocity: 0,
      y: 0,
      vy: 0,
      onGround: true,
      sliding: false,
      previousY: 0,
      slideUntil: 0,
      slidePending: false,
      coyote: PHYSICS.coyoteTime,
      jumpBuffer: 0,
      spawnCursor: 18,
      lineCounter: 1,
      lastPattern: null,
      beat: 0,
      powerTimer: Math.round(randRange(this.rng, 4, 8)),
      lastShieldAt: -Infinity,
      tierIndex: 0,
      hits: 0,
      reserve: 0,
      contacts: 0,
      eventKind: null,
      eventSpawnUntil: 0,
      eventArriveAt: 0,
      eventEndAt: 0,
      nextEventAt: EVENT.firstAt,
      eventIndex: 0,
      eventContacts: 0,
      eventCoins: 0,
      riverLane: 1,
      breatherNext: false,
      roofTime: 0,
      roofToasted: false,
    }
  }

  // ----------------------------------------------------------------- events --
  /**
   * Road events: Gold Rush (a few seconds of nothing but coin rivers) and Rush Hour
   * (traffic only — get through without a scratch for a bonus). The HUD calls one out
   * while it is still on its way down the road, then counts it down once it arrives.
   */
  private updateEvents(): void {
    const run = this.run
    if (!run.eventKind) {
      if (run.elapsed >= run.nextEventAt) this.startEvent(run.eventIndex % 2 === 0 ? 'goldRush' : this.hazardEvent())
      return
    }
    // Until the event reaches the runner, what happens on the road is not part of it.
    if (run.elapsed < run.eventArriveAt) {
      run.eventContacts = run.contacts
      run.eventCoins = run.pickedCoins
    }
    if (run.elapsed >= run.eventEndAt) this.endEvent()
  }

  /** The canyons get a Rockslide where everywhere else gets Rush Hour. */
  private hazardEvent(): RunEventKind {
    return themeOf(zoneAt(this.run.distance + RUN.spawnAhead)) === 'desert' ? 'rockslide' : 'rushHour'
  }

  private startEvent(kind: RunEventKind): void {
    const run = this.run
    const lead = RUN.spawnAhead / Math.max(8, run.speed)
    run.eventKind = kind
    run.eventSpawnUntil = run.elapsed + (kind === 'goldRush' ? EVENT.goldRushSeconds : EVENT.rushHourSeconds)
    // The pattern already on its way plays out first; the event arrives with the next one.
    run.eventArriveAt = run.elapsed + lead + Math.max(0, run.spawnCursor) / Math.max(8, run.speed)
    run.eventEndAt = run.eventSpawnUntil + lead + 0.6
    run.eventContacts = run.contacts
    run.eventCoins = run.pickedCoins
    this.toast(translate(`event.${kind}.start`), kind === 'goldRush' ? 'good' : 'warn')
    this.audio.play(kind === 'goldRush' ? 'fanfare' : 'alarm')
  }

  private endEvent(): void {
    const run = this.run
    const kind = run.eventKind
    run.eventKind = null
    run.eventIndex += 1
    run.nextEventAt = run.elapsed + randRange(this.rng, EVENT.gapMin, EVENT.gapMax)
    run.breatherNext = true
    if (kind === 'goldRush') {
      const picked = run.pickedCoins - run.eventCoins
      this.toast(translate('event.goldRush.end', undefined, { n: picked }), 'good')
      return
    }
    if (run.contacts === run.eventContacts) {
      const points = Math.round(EVENT.rushPoints * this.diff.score)
      run.score += points
      run.coins += EVENT.rushGold
      this.toast(translate(`event.${kind === 'rockslide' ? 'rockslide' : 'rushHour'}.clear`, undefined, { points: formatScore(points), gold: EVENT.rushGold }), 'good')
      this.audio.play('power')
      this.rings?.burst(run.laneX, run.y + 1, 0, { color: new THREE.Color(PALETTE.coinGlow).getHex(), radius: 2.4, life: 0.5, spin: 2 })
    } else {
      this.toast(translate(`event.${kind === 'rockslide' ? 'rockslide' : 'rushHour'}.over`), 'info')
    }
  }

  private eventHud(): HudState['event'] {
    const run = this.run
    if (!run.eventKind || this.phase !== 'playing') return null
    const incoming = run.elapsed < run.eventArriveAt
    const span = Math.max(0.1, run.eventEndAt - run.eventArriveAt)
    return {
      kind: run.eventKind,
      phase: incoming ? 'incoming' : 'active',
      progress: incoming ? 0 : clamp01((run.elapsed - run.eventArriveAt) / span),
      seconds: Math.max(0, Math.ceil(incoming ? run.eventArriveAt - run.elapsed : run.eventEndAt - run.elapsed)),
    }
  }

  /** Rocks landing kick up dust and shake the camera; level crossings ring their bell. */
  private updateMoverFx(): void {
    for (const event of this.obstacles.drainMoverEvents()) {
      if (event.kind === 'bell') {
        this.audio.play('bell')
        continue
      }
      const near = clamp01(1 - -event.z / 60)
      this.sparks.burst(event.x, 0.25, event.z, {
        count: 16,
        color: 0xc9a27a,
        speed: 5,
        life: 0.55,
        gravity: 9,
        rise: 1.6,
        spread: 1.2,
      })
      this.rings?.burst(event.x, 0.2, event.z, { color: 0xe8c9a0, radius: 1.8, life: 0.4 })
      if (near > 0) {
        this.audio.play('rumble')
        this.shake = Math.min(1, this.shake + 0.22 * near)
      }
    }
  }

  /** Oncoming traffic sounds its horn once, about a second and a half out. */
  private updateTraffic(): void {
    const run = this.run
    for (const obstacle of this.obstacles.pool) {
      if (!obstacle.active || obstacle.smashing || obstacle.vz <= 0 || obstacle.honked || obstacle.mover) continue
      if (obstacle.z < -(run.speed + obstacle.vz) * 1.5) continue
      obstacle.honked = true
      // Only worth a horn if it is in, or next to, the runner's lane.
      if (Math.abs(obstacle.mesh.position.x - run.laneX) < 3.6) this.audio.play('horn')
    }
  }

  /** Points trickle while running the truck roofs; called out once per convoy. */
  private updateSkyway(dt: number): void {
    const run = this.run
    const onRoof = run.onGround && run.y > 1.4
    if (onRoof) {
      run.roofTime += dt
      run.score += SKYWAY_POINTS * run.multiplier * this.diff.score * dt
      if (run.roofTime > 1 && !run.roofToasted) {
        run.roofToasted = true
        this.toast(translate('runner.toast.skyway'), 'good')
      }
    } else if (run.onGround && run.y < 0.5) {
      run.roofTime = 0
      run.roofToasted = false
    }
  }

  private setPhase(phase: Phase): void {
    if (this.phase === phase) return
    this.phase = phase
    if (phase !== 'playing' && this.pendingQuality) this.setQuality(this.pendingQuality)
    if (this.looks) this.looks.group.visible = phase === 'playing'
    this.input.setEnabled(phase === 'playing')
    this.events.emit('phase', phase)
  }

  private emitProgress(pct: number, label: string): void {
    this.events.emit('progress', { pct, label })
  }

  private toast(text: string, kind: ToastMsg['kind']): void {
    this.events.emit('toast', { id: this.toastId++, text, kind })
  }

  private emitHud(force: boolean): void {
    const run = this.run
    const baseSpeed = this.phase === 'menu' ? 0 : speedAt(run.elapsed)
    const tier = tierFor(baseSpeed)
    const journey = this.journeyHud(run.distance)
    const hud: HudState = {
      score: Math.floor(run.score),
      best: Math.floor(this.bestScore),
      coins: run.coins,
      distance: Math.floor(run.distance),
      speed: run.speed,
      topSpeed: run.topSpeed,
      multiplier: run.multiplier,
      combo: run.combo,
      bestCombo: run.bestCombo,
      shield: run.shield > 0,
      magnet: Math.max(0, run.magnetUntil - run.elapsed),
      boost: Math.max(0, run.boostUntil - run.elapsed),
      shieldHits: run.shield,
      double: Math.max(0, run.doubleUntil - run.elapsed),
      ghost: Math.max(0, run.ghostUntil - run.elapsed),
      invert: Math.max(0, run.invertUntil - run.elapsed),
      fog: Math.max(0, run.fogUntil - run.elapsed),
      heavy: Math.max(0, run.heavyUntil - run.elapsed),
      fps: Math.round(this.fps),
      frameMs: this.frameMs,
      p95Ms: this.p95Ms,
      tierName: tier.name,
      tierKey: tier.key,
      ghostRace: this.ghostHud(),
      biome: this.biomeNow,
      zoneIndex: journey.zoneIndex,
      zoneTotal: ZONE_COUNT,
      lap: journey.lap,
      lapProgress: journey.lapProgress,
      journeyTicks: journey.ticks,
      heat: this.run.heat,
      canRevive: !this.race && !this.run.revived && (this.freeRevive || this.run.coins >= reviveCostFor(this.diff, this.run.coins)),
      reviveCost: this.freeRevive ? 0 : reviveCostFor(this.diff, this.run.coins),
      missions: this.run.missions,
      event: this.eventHud(),
      seals: (() => {
        const state = sealState()
        return {
          got: [...state.got],
          total: HERITAGE_SEALS.length,
          lifetime: state.lifetime,
          tier: sealTier(state.lifetime),
        }
      })(),
    }
    void force
    this.events.emit('hud', hud)
  }

  // --------------------------------------------------------------- QA hooks --
  /** QA: how much pickup juice is alive right now. */
  debugJuice(): Record<string, number> {
    return {
      ground: this.groundHeight(),
      rings: this.rings?.activeCount ?? 0,
      flyCoins: this.flyCoins?.activeCount ?? 0,
      hitStop: this.hitStop,
      camKick: this.camKick,
    }
  }

  debugSnapshot(): Record<string, unknown> {
    const run = this.run
    return {
      phase: this.phase,
      score: Math.floor(run.score),
      coins: run.coins,
      distance: Math.floor(run.distance),
      speed: run.speed,
      multiplier: run.multiplier,
      combo: run.combo,
      lane: run.lane,
      laneX: run.laneX,
      y: run.y,
      onGround: run.onGround,
      sliding: run.sliding,
      shield: run.shield,
      boosting: run.boostUntil > run.elapsed,
      magnet: run.magnetUntil > run.elapsed,
      double: Math.max(0, run.doubleUntil - run.elapsed),
      ghost: Math.max(0, run.ghostUntil - run.elapsed),
      invert: Math.max(0, run.invertUntil - run.elapsed),
      fog: Math.max(0, run.fogUntil - run.elapsed),
      heavy: Math.max(0, run.heavyUntil - run.elapsed),
      activePowers: this.pickups?.powers.filter((power) => power.active).length ?? 0,
      animWeight: this.avatar.animWeight,
      animTime: this.avatar.animTime,
      slideBlend: +this.avatar.slideBlend.toFixed(2),
      obstacles: this.obstacles.activeCount,
      activeCoins: this.pickups?.activeCoins ?? 0,
      coinTextureReady: this.pickups?.debugInfo.textureReady ?? false,
      avatarVisible: this.avatar.root.visible,
      avatarY: +this.avatar.root.position.y.toFixed(2),
      character: this.character,
      perk: {
        id: CHARACTERS[this.character]?.perk?.id ?? null,
        value: CHARACTERS[this.character]?.perk?.value ?? 0,
        jumpVelocity: +PHYSICS.jumpVelocity.toFixed(2),
        laneRate: +(RUN.laneSwitchRate * this.laneScale).toFixed(2),
        magnetRadius: +this.magnetReach.toFixed(2),
        passiveReach: this.passiveReach,
        closeCall: this.closeCallScale,
        boostScale: this.boostScale,
        powerScale: this.powerScale,
        shieldAtStart: this.perkScale('shieldStart', 0),
        bounceBackAfter: this.perkScale('bounceBack', 0),
      },
      avatar: this.avatar instanceof ModelAvatar ? 'rigged' : 'procedural',
      anim: this.avatar.animName ?? 'rig',
      fps: Math.round(this.fps),
      frameMs: this.frameMs,
      p95Ms: this.p95Ms,
      quality: this.pendingQuality ?? this.quality,
      biome: this.biomeNow,
      brand: this.brand?.name ?? null,
      logo: Boolean(this.brand?.logo),
      seals: { ...sealState(), active: this.pickups?.seals.filter((seal) => seal.active).map((seal) => seal.zone) ?? [] },
    }
  }

  /** QA helper: float a heritage seal just ahead so the pickup runs end to end. */
  debugSpawnSeal(zone?: string): void {
    if (!import.meta.env.DEV) return
    const state = sealState()
    const def =
      HERITAGE_SEALS.find((seal) => seal.zone === zone) ??
      HERITAGE_SEALS.find((seal) => !state.got.includes(seal.zone)) ??
      HERITAGE_SEALS[0]
    this.pickups?.spawnSeal(def.zone, def.colour, this.run.lane, -14)
  }

  debugGrant(kind: PowerKind): void {
    // Routed through the real rule rather than setting timers by hand, so a check
    // that grants a hazard measures what the game would actually do with it.
    const spec = POWER_BY_KIND[kind]
    this.applyPower(kind, { x: 0, y: 0, z: 0 }, !powerTakesHold(CHARACTERS[this.character]?.perk, spec.harmful))
  }

  /** Dev-only: make the next spawned pattern this one (QA for the set pieces). */
  private forcedPattern: PatternKind | null = null
  debugForcePattern(kind: string): void {
    if (!import.meta.env.DEV) return
    this.forcedPattern = kind as PatternKind
    this.run.spawnCursor = 0
  }

  /**
   * Dev-only: rolls the normal pattern picker `n` times at a fixed difficulty and zone
   * (breathers and the one-mover-at-a-time rule included) and counts the picks. The run
   * state it touches is put back afterwards.
   */
  debugPatternOdds(difficulty: number, zone: string, n = 2000): Record<string, number> {
    if (!import.meta.env.DEV) return {}
    const run = this.run
    const saved = { last: run.lastPattern, beat: run.beat, breather: run.breatherNext }
    const counts: Record<string, number> = {}
    let backToBack = 0
    for (let i = 0; i < n; i++) {
      const beat = run.beat
      run.beat = (run.beat + 1) % PHRASE
      const breather = run.breatherNext || (beat === PHRASE - 1 && difficulty >= 0.12)
      run.breatherNext = false
      const pattern = breather ? 'breather' : this.pickPattern(difficulty, zone)
      if (MOVER_PATTERNS.has(pattern) && difficulty < 0.6) run.breatherNext = true
      if (MOVER_PATTERNS.has(pattern) && run.lastPattern && MOVER_PATTERNS.has(run.lastPattern)) backToBack += 1
      run.lastPattern = pattern
      counts[pattern] = (counts[pattern] ?? 0) + 1
    }
    counts.__backToBack = backToBack
    run.lastPattern = saved.last
    run.beat = saved.beat
    run.breatherNext = saved.breather
    return counts
  }

  /** Dev-only: start a road event now. */
  debugEvent(kind: RunEventKind): void {
    if (!import.meta.env.DEV) return
    if (this.run.eventKind) this.endEvent()
    this.startEvent(kind)
  }

  /** QA helper: put a moving obstacle on the road at an exact z. */
  debugPlaceMover(type: MoverType, lanes: number[], z: number, opts: { side?: 1 | -1; phase?: number; vz?: number } = {}): void {
    if (!import.meta.env.DEV) return
    this.obstacles.spawnMover(type, lanes, z, opts)
  }

  /** QA helper: place an obstacle at an exact z (platform tests need control). */
  debugPlaceObstacle(kind: ObstacleKind, lane: number, z: number): void {
    this.obstacles.spawn(kind, lane, z)
  }

  /** QA helper: fast-forward the run clock so late-game speeds can be reviewed. */
  debugAdvance(seconds: number): void {
    if (!import.meta.env.DEV) return
    this.run.elapsed += seconds
    this.run.tierIndex = tierFor(speedAt(this.run.elapsed)).at
  }

  /** QA helper: jump the odometer, so each zone's sky can be looked at directly. */
  /** QA helper: draw a given journey (optionally opening with `first`'s group) and list its legs. */
  debugJourney(seed?: number, first?: string): Array<{ zone: string; start: number; end: number; blend: number; cycle: number }> {
    if (!import.meta.env.DEV) return []
    if (seed !== undefined) {
      this.rollJourney(seed, first ?? null)
      this.journeyUsed = true
    }
    return roundAt(this.run.distance).map((leg) => ({
      zone: leg.zone.name,
      start: Math.round(leg.start),
      end: Math.round(leg.end),
      blend: Math.round(leg.blend),
      cycle: leg.cycle,
    }))
  }

  /** QA helper: force the sky effects (aurora, glow, mist, rainbow, fireworks), or null to follow the zones. */
  debugSky(fx: number[] | null): void {
    if (!import.meta.env.DEV) return
    this.skyOverride = fx
    if (fx) this.scenery?.setSkyEffects(fx[0], fx[1], fx[2], fx[3], fx[4])
  }

  debugDistance(metres: number): void {
    if (!import.meta.env.DEV) return
    this.run.distance = metres
  }

  /** QA helper: toggle the speed streaks so their look can be isolated. */
  debugSpeedLines(on: boolean): void {
    if (!import.meta.env.DEV) return
    this.speedLines.mesh.visible = on && this.preset.speedLines > 0
  }

  /** QA helper: hold the camera on a pickup glyph (good or hazard). */
  debugPower(kind: PowerKind | null): void {
    if (!import.meta.env.DEV) return
    if (this.powerShowcase) this.powerShowcase.visible = false
    this.powerShowcase = null
    this.portrait = kind !== null
    if (!kind) {
      this.camera.fov = CAMERA.fov
      this.camera.updateProjectionMatrix()
      return
    }
    this.powerShowcase = this.pickups?.showcasePower(kind) ?? null
    this.camera.fov = 30
    this.camera.updateProjectionMatrix()
    this.camera.position.set(0.5, 1.34, -0.55)
    this.camera.lookAt(0, 1.15, -2.6)
  }

  /** QA helper: wipe the road clean (lets a check undo its own spawns). */
  /** QA helper: what is on the road right now. */
  debugObstacles(): Array<{
    kind: string
    model?: string
    depth: number
    x: number
    y: number
    z: number
    vz: number
    mover?: { type: string; look: string; x: number; y: number; angle: number; size: number; drop: number; lamp: boolean; box: HitBox | null }
  }> {
    if (!import.meta.env.DEV) return []
    return this.obstacles.pool
      .filter((o) => o.active)
      .map((o) => ({
        kind: o.spec.kind,
        model: o.car?.name ?? (o.mesh.userData.skin as string | undefined),
        depth: o.spec.depth,
        x: +o.mesh.position.x.toFixed(2),
        y: +o.mesh.position.y.toFixed(2),
        z: +o.z.toFixed(1),
        vz: +o.vz.toFixed(1),
        mover: o.mover
          ? (() => {
              const m = o.mover
              const out: HitBox = { x: 0, width: 0, bottom: 0, top: 0, depth: 0, platform: 0 }
              const live = moverBox(m, this.run.laneX, BODY.halfWidth, out)
              return {
                type: m.type,
                look: m.look,
                x: +m.x.toFixed(3),
                y: +m.y.toFixed(3),
                angle: +m.angle.toFixed(3),
                size: +m.size.toFixed(3),
                drop: +m.drop.toFixed(3),
                lamp: m.lamp,
                box: live ? out : null,
              }
            })()
          : undefined,
      }))
  }

  debugClearObstacles(): void {
    this.obstacles.reset()
  }

  /** QA helper: drop the runner from a height to test landing surfaces. */
  debugDrop(height = 2.6): void {
    this.run.y = height
    this.run.vy = 0
    this.run.onGround = false
  }

  /** QA helper: drop a real power-up just ahead so the pickup runs end to end. */
  debugSpawnPower(kind: PowerKind = 'shield', lane?: number): void {
    this.pickups?.spawnPower(kind, lane ?? this.run.lane, -11)
  }

  /** QA helper: pause the automatic pattern spawner for deterministic tests. */
  /** QA helper: park the camera next to a coin so its artwork can be reviewed. */
  debugCoin(on: boolean): void {
    if (!import.meta.env.DEV) return
    this.portrait = on
    if (!on) {
      if (this.coinShowcase) this.coinShowcase.visible = false
      this.camera.fov = CAMERA.fov
      this.camera.updateProjectionMatrix()
      return
    }
    if (this.coinShowcase) this.coinShowcase.visible = true
    this.coinShowcase ??= this.pickups?.showcase() ?? null
    this.camera.fov = 30
    this.camera.updateProjectionMatrix()
    this.camera.position.set(0.62, 1.38, -0.55)
    this.camera.lookAt(0, 1.05, -2.6)
  }

  /** QA helper: park the camera in front of a trackside billboard. */
  debugBillboard(on: boolean): void {
    if (!import.meta.env.DEV) return
    this.portrait = on
    if (!on) {
      this.camera.fov = CAMERA.fov
      this.camera.updateProjectionMatrix()
      return
    }
    if (!this.scenery?.showcaseBillboard()) return
    this.camera.fov = 40
    this.camera.updateProjectionMatrix()
    this.camera.position.set(0, 3.05, -3.6)
    this.camera.lookAt(0, 3.2, -9.5)
  }

  debugFreezeSpawns(freeze: boolean): void {
    this.spawnFrozen = freeze
  }

  /** QA helper: drop a straight coin line just ahead of the runner. */
  debugSpawnCoins(count = 5, lane?: number): void {
    const line = this.run.lineCounter++
    this.trackLine(line, count, this.pickups?.spawnLine(lane ?? this.run.lane, -14, count, 'flat', line) ?? 0)
  }

  /**
   * Registers a coin line for the perfect-line bonus. The tracker is sized by the
   * coins that actually spawned: when the coin pool (smaller on Low) truncated a
   * line, the old tracker waited for coins that never existed and the bonus could
   * not be earned. Lines missed or left half-collected used to stay in the map for
   * the whole run; anything 40 lines old has long since scrolled past and is pruned.
   */
  private trackLine(id: number, requested: number, spawned: number): void {
    if (spawned >= Math.min(2, requested) && spawned > 0) this.lineTrackers.set(id, { total: spawned, collected: 0 })
    for (const key of this.lineTrackers.keys()) {
      if (key >= id - 40) break
      this.lineTrackers.delete(key)
    }
  }

  /** QA helper: place an obstacle directly in front of the runner. */
  debugSpawnObstacle(kind: ObstacleKind = 'low', lane?: number): void {
    const targetLane = lane ?? this.run.lane
    this.obstacles.spawn(kind, targetLane, -8)
  }
}

/** Corner + edge samples of a box, dense enough to catch a thin limb crossing it. */
function boxSamples(box: THREE.Box3): THREE.Vector3[] {
  const points: THREE.Vector3[] = []
  const min = box.min
  const max = box.max
  const steps = 4
  for (let axis = 0; axis < 3; axis += 1) {
    const a = (axis + 1) % 3
    const b = (axis + 2) % 3
    for (let i = 0; i <= steps; i += 1) {
      for (let j = 0; j <= steps; j += 1) {
        const t = i / steps
        const u = j / steps
        const point = new THREE.Vector3()
        const set = (index: number, value: number) => {
          if (index === 0) point.x = value
          else if (index === 1) point.y = value
          else point.z = value
        }
        set(axis, min.getComponent(axis))
        set(a, min.getComponent(a) + (max.getComponent(a) - min.getComponent(a)) * t)
        set(b, min.getComponent(b) + (max.getComponent(b) - min.getComponent(b)) * u)
        points.push(point)
        const far = point.clone()
        far.setComponent(axis, max.getComponent(axis))
        points.push(far)
      }
    }
  }
  return points
}
