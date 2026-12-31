// Mochi Speed: its own lobby and screens around the race. The race itself runs in
// engine/ and talks to this through one callback, a few times a second. Navigation is
// closed inside Speed — pause and results come back to the Speed home, and the one
// door out to the Mochiro lobby sits on that home screen.
import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, Bomb, CalendarDays, Camera, Check, ChevronRight, CircleHelp, Coins, Download, House, LoaderCircle, Landmark, Lock, LogOut, Medal, Moon, Settings as SettingsIcon, Share2, Car, Droplets, Flag, Gauge, Gift, Pause, Play, Rocket, RotateCcw, Shield, Snowflake, Store, Sparkles, Sunset, Target, Timer, Trophy, Users, Video, Volume2, VolumeX, Wind, X, Zap, type LucideIcon } from 'lucide-react'
import '@fontsource-variable/fredoka'
import { useT, useLang, setLang } from '../../lib/i18n'
import { go } from '../../hub/router'
import { readSession } from '../../lib/auth'
import { cachedEconomy, economyAction, fetchEconomy, getRunnerClientId, loadRunnerName, writeHeaders, type EconomyState } from '../../lib/runnerApi'
import { api } from '../../lib/api'
import { fetchProgress } from '../../lib/progressApi'
import { usePlayer } from '../../player/usePlayer'
import { buyShopItem, fetchShop, type ShopState } from '../../lib/shopApi'
import { fetchSpeedBoard, fetchSpeedGhost, type SpeedBoard } from '../../lib/speedApi'
import { SpeedGame, type CameraMode, type Difficulty, type Hud, type Mode } from './engine/game'
import { loadMuted, loadVolumes } from './engine/audio'
import { THUMB_HASHES } from './engine/model-hashes'
import { track as trackEvent } from '../../lib/analytics'
import type { ItemKind } from './engine/items'
import { measureZero100 } from './engine/car'
import { CAR_CLASSES, styleOf, CAR_DEFS, CAR_DEF_BY_ID, DEFAULT_GARAGE, FINISH_STYLES, GLASS_TINTS, LIVERY_COLOURS, PAINTS, PREMIUM_IDS, PREMIUM_PAINTS, STRIPES, STRIPE_KINDS, UNDERGLOWS, isHex, loadCarLooks, loadGarage, saveCarLook, type BodyId, type CarClass, type Garage, type GarageLook } from './engine/cars'
import type { Quality, WeatherVariant } from './engine/world'
import { OnlineRoom, clearSavedSeat, savedSeat, type Look, type RoomAction, type RoomSnapshot } from './net/online'
import { OnlineLobby } from './ui/OnlineLobby'
import { TouchPad } from './ui/TouchPad'
import { drawSpeedCard } from './ui/shareCard'
import { ShareSheet, type ShareState } from './ui/ShareSheet'
import { tetDecorOn, tetPreview } from './tet'
import './speed.css'

function quality(): Quality {
  try {
    const saved = JSON.parse(localStorage.getItem('arcrush.settings') || '{}') as { quality?: Quality }
    if (saved.quality === 'low' || saved.quality === 'medium' || saved.quality === 'high') return saved.quality
  } catch {
    /* use the default */
  }
  // Desktop web is the main stage: full quality. Phones get the light version — Medium on a
  // capable handset, Low when cores/memory say it would struggle. The player can still change
  // it in settings; this is only the first-run default.
  const phone = /Mobi|Android|iPhone/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && Math.min(window.screen.width, window.screen.height) < 820)
  if (!phone) return 'high'
  const cores = navigator.hardwareConcurrency || 4
  const memory = (navigator as { deviceMemory?: number }).deviceMemory || 4
  return cores <= 4 || memory <= 3 ? 'low' : 'medium'
}

/** Every screen of the Speed lobby. The race itself is the engine's phase, not a screen. */
export type SpeedScreen = 'home' | 'quick' | 'cup' | 'season' | 'garage' | 'board' | 'online' | 'quests' | 'settings' | 'help'

const REDUCE_MOTION_KEY = 'mochiro.speed.reduceMotion'
const loadReduceMotion = (): boolean => {
  try {
    const saved = localStorage.getItem(REDUCE_MOTION_KEY)
    if (saved === '1') return true
    if (saved === '0') return false
  } catch {
    /* fall through to the system choice */
  }
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Saves one field of the shared settings without touching the runner's others. */
const saveSetting = (patch: Record<string, unknown>): void => {
  try {
    const saved = JSON.parse(localStorage.getItem('arcrush.settings') || '{}') as Record<string, unknown>
    localStorage.setItem('arcrush.settings', JSON.stringify({ ...saved, ...patch }))
  } catch {
    /* private mode: the choice holds for this session */
  }
}

const fmt = (seconds: number): string => {
  const s = Math.max(0, seconds)
  const m = Math.floor(s / 60)
  return `${m}:${(s % 60).toFixed(2).padStart(5, '0')}`
}

/** Photo mode zoom, with the extra scale a tilt needs so the rotated frame
 *  still covers every corner of the screen (and of the saved PNG). */
const photoCoverScale = (zoom: number, tiltDeg: number, w: number, h: number): number => {
  const rad = Math.abs((tiltDeg * Math.PI) / 180)
  return zoom * Math.max(Math.cos(rad) + (h / w) * Math.sin(rad), Math.cos(rad) + (w / h) * Math.sin(rad))
}

const ITEM_ICON: Record<ItemKind, LucideIcon> = { bomb: Bomb, slick: Droplets, shield: Shield, gas: Zap, rocket: Rocket }
const MODES: { id: Mode; icon: LucideIcon }[] = [
  { id: 'speed', icon: Gauge },
  { id: 'items', icon: Gift },
  { id: 'trial', icon: Timer },
  { id: 'drift', icon: Wind },
]

/** Rival difficulty, chosen in Quick Race and remembered. The prize table
 *  mirrors backend/lib/speedRewards.js (the server is the authority). */
const DIFFICULTIES_UI: Difficulty[] = ['easy', 'normal', 'hard']
const DIFFICULTY_MULT: Record<Difficulty, number> = { easy: 0.7, normal: 1, hard: 1.4 }
const TRACK_PRIZE_SCALE: Record<string, number> = { saigon: 1.25, desert: 1.45, snow: 1.45, heritage: 1.4, phoco: 1.35 }
const racePrizeUi = (place: number, track: string, difficulty: Difficulty): number =>
  Math.round([450, 300, 210, 120, 60, 30][place - 1] * (TRACK_PRIZE_SCALE[track] ?? 1) * DIFFICULTY_MULT[difficulty])
const loadDifficulty = (): Difficulty => {
  try {
    const saved = localStorage.getItem('mochiro.speed.difficulty')
    return saved === 'easy' || saved === 'hard' ? saved : 'normal'
  } catch {
    return 'normal'
  }
}

const TRACKS_UI: { id: string; icon: LucideIcon }[] = [
  { id: 'sakura', icon: Flag },
  { id: 'neon', icon: Zap },
  { id: 'saigon', icon: Moon },
  { id: 'desert', icon: Sunset },
  { id: 'snow', icon: Snowflake },
  { id: 'heritage', icon: Landmark },
  { id: 'phoco', icon: Store },
]

/** Cups: three races on three tracks, points add up to a medal. Mirrors
 *  backend/lib/speedMeta.js; the cup itself is local pride — each stage is
 *  a normal ticketed race, so Gold/mastery follow the usual rules. */
const CUP_POINTS = [10, 8, 6, 4, 2, 1]
const CUPS: { id: string; tracks: string[] }[] = [
  { id: 'sunset', tracks: ['sakura', 'desert', 'saigon'] },
  { id: 'peak', tracks: ['neon', 'snow', 'sakura'] },
  { id: 'heritage', tracks: ['heritage', 'saigon', 'sakura'] },
  { id: 'oldquarter', tracks: ['phoco', 'heritage', 'saigon'] },
]
const cupMedal = (points: number): 'gold' | 'silver' | 'bronze' | null =>
  points >= 24 ? 'gold' : points >= 18 ? 'silver' : points >= 12 ? 'bronze' : null
interface CupRun { cupId: string; stage: number; points: number; places: number[] }
const CUP_KEY = 'mochiro.speed.cup'
const CUP_BEST_KEY = 'mochiro.speed.cupBest'
const loadCup = (): CupRun | null => {
  try {
    const raw = JSON.parse(localStorage.getItem(CUP_KEY) || 'null') as CupRun | null
    if (raw && CUPS.some((c) => c.id === raw.cupId) && raw.stage >= 0 && raw.stage < 3 && Array.isArray(raw.places)) return raw
  } catch { /* no cup in progress */ }
  return null
}
const loadCupBest = (): Record<string, number> => {
  try {
    const raw = JSON.parse(localStorage.getItem(CUP_BEST_KEY) || '{}') as Record<string, unknown>
    const out: Record<string, number> = {}
    for (const cup of CUPS) if (typeof raw[cup.id] === 'number') out[cup.id] = raw[cup.id] as number
    return out
  } catch { return {} }
}

/** Stage-3 server data, cleaned before it reaches React state. */
interface WeeklyInfo { id: string; track: string; mode: string; kind: string; target: number | null; reward: number; endsAt: number; claimed: boolean }
interface SeasonSpan { index: number; key: string; start: number; end: number }
interface SeasonStanding { rank: number; points: number; online: number; cup: number; weekly: number; races: number; wins: number }
interface SeasonInfo {
  calendar: { previous: SeasonSpan | null; current: SeasonSpan; next: SeasonSpan }
  top: ({ name: string; you: boolean } & SeasonStanding)[]
  mine: SeasonStanding | null
  rewards: { maxRank: number; gold: number; badge: string }[]
  participation: { gold: number; badge: string }
  claimable: { season: string; index: number; rank: number; points: number; gold: number; badge: string } | null
  badges: { season: string; rank: number; points: number; gold: number; badge: string }[]
}
interface TetInfo {
  active: boolean
  preview: boolean
  startsAt: number
  endsAt: number
  tetDayAt: number
  completionGold: number
  completed: boolean
  challenges: { id: string; track: string; modes: string[]; kind: string; target: number | null; reward: number; claimed: boolean }[]
}
interface MasteryInfo { races: number; wins: number; driftPoints: number; level: number; points: number; nextAt: number | null }
const numField = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

const ORDINAL = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th']

/** Flash lines the engine raises as `flash:…` keys, in both languages.
 *  (Kept local: the shared i18n table has no entries for these yet.) */
const FLASH_TEXT: Record<string, { en: string; vi: string }> = {
  backOnRoad: { en: 'BACK ON ROAD', vi: 'VỀ LẠI ĐƯỜNG' },
  blocked: { en: 'BLOCKED!', vi: 'ĐỠ ĐƯỢC RỒI!' },
  slippery: { en: 'SLIPPERY!', vi: 'TRƠN QUÁ!' },
  hit: { en: 'HIT!', vi: 'TRÚNG ĐẠO CỤ!' },
  double: { en: 'DOUBLE BOOST', vi: 'PHUN KÉP!' },
  turbo1: { en: 'MINI TURBO', vi: 'MINI TURBO' },
  turbo2: { en: 'SUPER TURBO', vi: 'SIÊU TURBO' },
  turbo3: { en: 'ULTRA TURBO', vi: 'TURBO CỰC ĐẠI' },
}
const flashText = (key: string, lang: string): string | null => {
  if (!key.startsWith('flash:')) return null
  const [, name, arg] = key.split(':')
  if (name === 'lap') return lang === 'vi' ? `VÒNG ${arg}` : `LAP ${arg}`
  const entry = FLASH_TEXT[name === 'turbo' ? `turbo${arg}` : name]
  return entry ? (lang === 'vi' ? entry.vi : entry.en) : null
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Response shapes off the wire, checked before React state trusts them. */
const cleanShop = (raw: unknown): ShopState | null => {
  if (!isRecord(raw) || !isRecord(raw.catalog) || !isRecord(raw.inventory) || typeof raw.bank !== 'number' || !Number.isFinite(raw.bank)) return null
  return raw as unknown as ShopState
}
const cleanEconomy = (raw: unknown): EconomyState | null => {
  if (!isRecord(raw) || typeof raw.bank !== 'number' || !Number.isFinite(raw.bank) || !Array.isArray(raw.quests) || typeof raw.resetsAt !== 'string') return null
  const quests = raw.quests.filter(
    (q): q is EconomyState['quests'][number] =>
      isRecord(q) && typeof q.id === 'string' && typeof q.progress === 'number' && typeof q.target === 'number' && typeof q.reward === 'number',
  )
  return { ...(raw as unknown as EconomyState), quests }
}
const cleanBoard = (raw: unknown): SpeedBoard | null => {
  if (!isRecord(raw) || !Array.isArray(raw.top)) return null
  const top = raw.top.filter(
    (r): r is SpeedBoard['top'][number] => isRecord(r) && typeof r.rank === 'number' && typeof r.name === 'string' && typeof r.time_ms === 'number',
  )
  const mine = isRecord(raw.mine) && typeof raw.mine.rank === 'number' && typeof raw.mine.time_ms === 'number' ? (raw.mine as SpeedBoard['mine']) : null
  return { top, mine }
}

type ShopStatus = 'loading' | 'ready' | 'failed' | 'guest'

/**
 * The garage as it may actually be raced. Until ownership is known (shop
 * still loading, or it failed), a bought vehicle/finish falls back to the
 * free default — the showcase can show the saved car, a race cannot use
 * what may not be owned. The saved choice itself is never overwritten.
 */
const sanitizeGarage = (garage: Garage, shop: ShopState | null, status: ShopStatus): Garage => {
  // Lạc Hồng was replaced by the VF9: its owners keep the car under the new name.
  const owns = (id: string): boolean => status === 'ready' && ((shop?.inventory?.[id] ?? 0) > 0 || (id === 'car_vf9' && ((shop?.inventory?.car_lachong ?? 0) > 0 || (shop?.inventory?.car_vinbus ?? 0) > 0)))
  const def = CAR_DEF_BY_ID[garage.car]
  const car = def?.shopId && !owns(def.shopId) ? DEFAULT_GARAGE.car : garage.car
  const paint = PREMIUM_IDS.includes(garage.paint) && !owns(garage.paint) ? DEFAULT_GARAGE.paint : garage.paint
  return car === garage.car && paint === garage.paint ? garage : { ...garage, car, paint }
}

/** POST with a deadline; null on any failure. The race-ticket calls use it:
 *  a start that fails must never stop the race, only the Gold claim. */
const postJson = async (path: string, body: Record<string, unknown>, timeoutMs = 6000): Promise<{ ok: boolean; status: number; data: Record<string, unknown> | null }> => {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null
  try {
    const response = await fetch(api(path), { method: 'POST', headers: writeHeaders(), body: JSON.stringify(body), signal: controller?.signal })
    const parsed = (await response.json().catch(() => null)) as unknown
    return { ok: response.ok, status: response.status, data: isRecord(parsed) ? parsed : null }
  } catch {
    return { ok: false, status: 0, data: null }
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/**
 * Race ticket contract:
 *   POST /api/speed/start  { client_id, track, mode, total, car } → { ticket, seed, min_seconds, expires_at }
 *   POST /api/speed/finish { client_id, ticket, track, mode, total, car, runs } → Gold by the replay's place
 *   POST /api/speed/run    { client_id, track, car, hero, time, runs }
 * The seed fixes the rival grid, so the race waits for the ticket before it
 * starts; a failed ticket (or a guest) still races on a local seed, unclaimable.
 */
const requestTicket = async (track: string, mode: string, car: string, difficulty: Difficulty): Promise<{ ticket: string; seed: number } | null> => {
  const total = mode === 'trial' || mode === 'drift' ? 1 : 6
  const { ok, data } = await postJson('speed/start', { client_id: getRunnerClientId(), track, mode, total, car, difficulty }, 4000)
  if (!ok || !data) return null
  const ticket = data.ticket
  const seed = data.seed
  return typeof ticket === 'string' && ticket && typeof seed === 'number' && Number.isFinite(seed) ? { ticket, seed } : null
}

// Online rooms: an invite link carries ?room=CODE before the hash route
// (…/?room=ABC123#/speed), so opening it lands here with the code filled in.
const roomCodeFromUrl = (): string => {
  try {
    const fromSearch = new URLSearchParams(window.location.search).get('room')
    const hashQuery = window.location.hash.split('?')[1]
    const fromHash = hashQuery ? new URLSearchParams(hashQuery).get('room') : null
    return (fromSearch ?? fromHash ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
  } catch {
    return ''
  }
}
const inviteLinkFor = (code: string): string => `${window.location.origin}${window.location.pathname}?room=${code}#/speed`

const BOT_NAMES = ['Kiki', 'Sora', 'Bảo', 'Lina', 'Hugo', 'Mimi']
/** A bot's look, the same on every machine: seeded by the race seed and its slot. */
const botLook = (seed: number, index: number): Look => {
  let state = (seed ^ Math.imul(index + 1, 0x9e3779b9)) >>> 0
  const next = (count: number): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state % count
  }
  return {
    ...DEFAULT_GARAGE,
    car: CAR_DEFS[next(CAR_DEFS.length)].id,
    paint: PAINTS[next(PAINTS.length)],
    stripe: STRIPES[next(STRIPES.length)],
    livery: { stripes: 'none', colour: '#ffffff', number: 0 },
  }
}

const onlineErrorKey = (code: unknown): string =>
  code === 'nocode' || code === 'full' || code === 'started' || code === 'not_ready' ? `speed.online.err.${code}` : 'speed.online.err.network'

export default function SpeedApp({ initialScreen }: { initialScreen?: SpeedScreen | 'pause' } = {}) {
  const t = useT()
  const lang = useLang()
  const player = usePlayer()
  // An invite link (?room=CODE) lands straight in the online room entry; every
  // other way in — hub card, share link, reload — lands on the Speed home.
  const [screen, setScreen] = useState<SpeedScreen>(() =>
    roomCodeFromUrl().length === 6 ? 'online' : initialScreen && initialScreen !== 'pause' ? initialScreen : 'home',
  )
  const [reduceMotion, setReduceMotion] = useState(loadReduceMotion)
  // Playtest meter (FPS / frame time), off unless switched on in Settings.
  const [showFps, setShowFps] = useState(() => {
    try {
      return (JSON.parse(localStorage.getItem('arcrush.settings') || '{}') as { showFps?: boolean }).showFps === true
    } catch {
      return false
    }
  })
  const [qualityState, setQualityState] = useState<Quality>(() => quality())
  const [weather, setWeather] = useState<WeatherVariant>('default')
  const [economy, setEconomy] = useState<EconomyState | null>(() => cachedEconomy(getRunnerClientId()))
  const [economyTried, setEconomyTried] = useState(false)
  const [seasonLevel, setSeasonLevel] = useState<number | null>(null)
  const [claiming, setClaiming] = useState<string | null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const gameRef = useRef<SpeedGame | null>(null)
  const [hud, setHud] = useState<Hud | null>(null)
  // Mute persists across sessions; the button and the M key share one toggle.
  const [muted, setMuted] = useState(() => loadMuted())
  const toggleMuted = () => {
    setMuted((prev) => {
      gameRef.current?.setMuted(!prev)
      return !prev
    })
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'm' || event.repeat) return
      const target = event.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return
      toggleMuted()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // toggleMuted only touches refs and the state setter, so it never goes stale.
  }, [])
  const [mode, setMode] = useState<Mode>(() => {
    try {
      const saved = localStorage.getItem('mochiro.speed.mode')
      return saved === 'items' || saved === 'trial' || saved === 'drift' ? saved : 'speed'
    } catch {
      return 'speed'
    }
  })
  const [trackId, setTrackId] = useState<string>(() => {
    try {
      const saved = localStorage.getItem('mochiro.speed.track')
      return saved && TRACKS_UI.some((tr) => tr.id === saved) ? saved : 'sakura'
    } catch {
      return 'sakura'
    }
  })
  const modeRef = useRef(mode)
  modeRef.current = mode
  const firstTrack = useRef(trackId)
  const [difficulty, setDifficulty] = useState<Difficulty>(loadDifficulty)
  const difficultyRef = useRef(difficulty)
  difficultyRef.current = difficulty
  const pickDifficulty = (next: Difficulty) => {
    setDifficulty(next)
    gameRef.current?.setDifficulty(next)
    try {
      localStorage.setItem('mochiro.speed.difficulty', next)
    } catch {
      /* the choice holds for this session */
    }
  }
  const [volumes, setVolumes] = useState(loadVolumes)
  const applyVolumes = (music: number, sfx: number) => {
    setVolumes({ music, sfx })
    gameRef.current?.setVolumes(music, sfx)
  }
  // Onboarding: offered on the Speed home until the short first race is run
  // or skipped. One lap, gentle rivals, lessons in the race — no wall of text.
  const [onboard, setOnboard] = useState(() => {
    try {
      return localStorage.getItem('mochiro.speed.onboarded') !== '1'
    } catch {
      return false
    }
  })
  const finishOnboard = () => {
    setOnboard(false)
    try {
      localStorage.setItem('mochiro.speed.onboarded', '1')
    } catch {
      /* this session only */
    }
  }
  const [onlineEarned, setOnlineEarned] = useState<{ gold: number; capped: boolean; none: boolean; seasonPoints: number } | null>(null)
  const [weekly, setWeekly] = useState<WeeklyInfo | null>(null)
  const [season, setSeason] = useState<SeasonInfo | null>(null)
  const [tet, setTet] = useState<TetInfo | null>(null)
  const [seasonMsg, setSeasonMsg] = useState<string | null>(null)
  const [claimingSeason, setClaimingSeason] = useState(false)
  const [mastery, setMastery] = useState<Record<string, MasteryInfo>>({})
  const [cup, setCup] = useState<CupRun | null>(loadCup)
  const [cupBest, setCupBest] = useState<Record<string, number>>(loadCupBest)
  const [cupResult, setCupResult] = useState<{ cupId: string; stage: number; points: number; places: number[]; done: boolean } | null>(null)
  const cupRef = useRef(cup)
  cupRef.current = cup
  /** What the current offline race is: a normal claimable race, the
   *  onboarding lap, or a garage test drive (the last two never claim). */
  const raceContextRef = useRef<'normal' | 'onboard' | 'test'>('normal')
  // A guest's saved bought car is already known-unowned at first render, so the
  // label and the showcase start on the same (free) car instead of disagreeing
  // until the sanitize effect runs. Signed-in players wait for the shop.
  const [garage, setGarage] = useState<Garage>(() =>
    readSession() ? loadGarage() : sanitizeGarage(loadGarage(), null, 'guest'),
  )
  const garageOpen = screen === 'garage'
  const carsRef = useRef<HTMLDivElement>(null)
  const [carClass, setCarClass] = useState<'all' | CarClass>('all')
  const [garageTab, setGarageTab] = useState<'paint' | 'livery' | 'wheels' | 'glow'>('paint')
  // Previewing is not choosing: tapping a car only shows it (with its own
  // remembered look). The main car — what Quick Race, online rooms and the
  // Speed home use — changes only through the explicit "Select this car".
  const [previewCar, setPreviewCar] = useState<BodyId | null>(null)
  const [previewLook, setPreviewLook] = useState<GarageLook | null>(null)
  const previewing = previewCar !== null && previewCar !== garage.car
  const shownCar = previewing ? previewCar : garage.car
  const shownLook: Garage = previewing && previewLook ? { car: previewCar, ...previewLook } : garage
  // Photo mode (garage only): the engine exposes no FOV/exposure knob, so the
  // framing is CSS on the canvas — zoom, a slight tilt, brightness — baked
  // into the PNG at save time. Drag orbit stays the studio camera's own: the
  // overlay lets pointer events through to the canvas.
  const [photo, setPhoto] = useState(false)
  const [photoZoom, setPhotoZoom] = useState(1)
  const [photoTilt, setPhotoTilt] = useState(0)
  const [photoExposure, setPhotoExposure] = useState(1)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [photoNote, setPhotoNote] = useState<'saved' | 'failed' | null>(null)
  const photoOn = photo && garageOpen
  useEffect(() => {
    if (!garageOpen) setPhoto(false)
  }, [garageOpen])
  useEffect(() => {
    if (!photoOn) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPhoto(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [photoOn])
  const resetPhoto = () => {
    setPhotoZoom(1)
    setPhotoTilt(0)
    setPhotoExposure(1)
    setPhotoNote(null)
  }
  const savePhoto = () => {
    const src = canvasRef.current
    if (!src || photoBusy) return
    setPhotoBusy(true)
    setPhotoNote(null)
    // The renderer does not preserve its drawing buffer, so the capture must
    // land in the same frame the engine just drew, before the browser
    // composites and clears it. The engine re-queues its own RAF at the top
    // of every frame, so a RAF queued from this click runs right after that
    // frame's render. A fully transparent probe means we still missed it —
    // retry on the next frame rather than saving a blank PNG.
    const attempt = (triesLeft: number) => {
      requestAnimationFrame(() => {
        try {
          const probe = document.createElement('canvas')
          probe.width = 16
          probe.height = 16
          const probeCtx = probe.getContext('2d')
          if (!probeCtx) throw new Error('no 2d context')
          probeCtx.drawImage(src, 0, 0, 16, 16)
          const pixels = probeCtx.getImageData(0, 0, 16, 16).data
          let opaque = false
          for (let i = 3; i < pixels.length; i += 4) {
            if (pixels[i] > 0) {
              opaque = true
              break
            }
          }
          if (!opaque && triesLeft > 0) {
            attempt(triesLeft - 1)
            return
          }
          if (!opaque) throw new Error('blank frame')
          const out = document.createElement('canvas')
          out.width = src.width
          out.height = src.height
          const ctx = out.getContext('2d')
          if (!ctx) throw new Error('no 2d context')
          ctx.fillStyle = '#05070d'
          ctx.fillRect(0, 0, out.width, out.height)
          ctx.translate(out.width / 2, out.height / 2)
          ctx.rotate((photoTilt * Math.PI) / 180)
          const scale = photoCoverScale(photoZoom, photoTilt, out.width, out.height)
          ctx.scale(scale, scale)
          ctx.filter = `brightness(${photoExposure})`
          const filterApplied = photoExposure === 1 || ctx.filter !== 'none'
          ctx.drawImage(src, -out.width / 2, -out.height / 2, out.width, out.height)
          if (!filterApplied) {
            // Older Safari ignores ctx.filter; bake the exposure by hand.
            const image = ctx.getImageData(0, 0, out.width, out.height)
            const data = image.data
            for (let i = 0; i < data.length; i += 4) {
              data[i] = Math.min(255, data[i] * photoExposure)
              data[i + 1] = Math.min(255, data[i + 1] * photoExposure)
              data[i + 2] = Math.min(255, data[i + 2] * photoExposure)
            }
            ctx.putImageData(image, 0, 0)
          }
          out.toBlob((blob) => {
            setPhotoBusy(false)
            if (!blob) {
              setPhotoNote('failed')
              return
            }
            const url = URL.createObjectURL(blob)
            const link = document.createElement('a')
            link.href = url
            link.download = `mochiro-speed-${shownCar}.png`
            link.click()
            window.setTimeout(() => URL.revokeObjectURL(url), 4000)
            setPhotoNote('saved')
          }, 'image/png')
        } catch {
          setPhotoBusy(false)
          setPhotoNote('failed')
        }
      })
    }
    attempt(3)
  }
  // Colour rows name what is picked (or hovered/focused), so a swatch is
  // never just an anonymous circle: "Paint: Sakura Pink".
  const [hoverColour, setHoverColour] = useState<{ row: string; name: string } | null>(null)
  const colourName = (hex: string): string => {
    const key = `speed.colour.${hex.replace('#', '').toLowerCase()}`
    const name = t(key)
    return name === key ? hex.toUpperCase() : name
  }
  const paintName = (paint: string): string => (PREMIUM_PAINTS[paint] ? t(`speed.paint.${paint}`) : colourName(paint))
  const rowLabel = (row: string, label: string, selected: string) => (
    <span className="ar-sp-row-label">
      {label}
      <b>{hoverColour?.row === row ? hoverColour.name : selected}</b>
    </span>
  )
  const hoverProps = (row: string, name: string) => ({
    onMouseEnter: () => setHoverColour({ row, name }),
    onMouseLeave: () => setHoverColour((h) => (h?.row === row ? null : h)),
    onFocus: () => setHoverColour({ row, name }),
    onBlur: () => setHoverColour((h) => (h?.row === row ? null : h)),
  })
  const lookOf = (g: Garage): GarageLook => {
    const { car: _car, ...look } = g
    return look
  }
  /** A car's own look: the saved one, or its factory paint over the main look —
      a preview never inherits the main car's colour. */
  const ownLook = (id: BodyId): GarageLook =>
    loadCarLooks()[id] ?? { ...lookOf(garage), paint: CAR_DEF_BY_ID[id]?.defaultPaint ?? lookOf(garage).paint }
  const changeGarage = (patch: Partial<Garage>) => {
    if (patch.car === undefined && previewing && previewCar && previewLook) {
      // Dressing up a previewed car changes that car's own look only; the
      // main car and its look stay exactly as they were.
      const { car: _car, ...rest } = patch
      const nextLook = { ...previewLook, ...rest }
      setPreviewLook(nextLook)
      saveCarLook(previewCar, nextLook)
      gameRef.current?.previewGarage({ car: previewCar, ...nextLook })
      return
    }
    const next = { ...garage, ...patch }
    setGarage(next)
    if (patch.car === undefined) saveCarLook(next.car, lookOf(next))
    gameRef.current?.setGarage(next)
  }
  const [shop, setShop] = useState<ShopState | null>(null)
  const [shopStatus, setShopStatus] = useState<ShopStatus>(() => (readSession() ? 'loading' : 'guest'))
  const [buying, setBuying] = useState<string | null>(null)
  const [offer, setOffer] = useState<string | null>(null)
  const [offerNote, setOfferNote] = useState<string | null>(null)
  const [earned, setEarned] = useState<{ gold: number; prize: number; capped: boolean; weeklyGold: number; tetGold: number; tetItem: boolean; seasonPoints: number } | 'guest' | 'failed' | null>(null)
  const garageRef = useRef(garage)
  garageRef.current = garage
  const shopStatusRef = useRef(shopStatus)
  shopStatusRef.current = shopStatus
  const screenRef = useRef(screen)
  screenRef.current = screen
  const owned = (id: string): boolean => (shop?.inventory?.[id] ?? 0) > 0 || (id === 'car_vf9' && ((shop?.inventory?.car_lachong ?? 0) > 0 || (shop?.inventory?.car_vinbus ?? 0) > 0))
  const carOwned = (id: BodyId): boolean => {
    const def = CAR_DEF_BY_ID[id]
    return !def?.shopId || owned(def.shopId)
  }
  const carPrice = (id: BodyId): number => {
    const def = CAR_DEF_BY_ID[id]
    return (def?.shopId ? shop?.catalog.vehicles?.[def.shopId]?.gold : undefined) ?? def?.price ?? 0
  }
  useEffect(() => {
    if (!readSession()) {
      setEconomyTried(true)
      setShopStatus('guest')
      return
    }
    const clientId = getRunnerClientId()
    void fetchShop(clientId).then((raw) => {
      const clean = cleanShop(raw)
      if (clean) setShop(clean)
      setShopStatus(clean ? 'ready' : 'failed')
    })
    void fetchEconomy(clientId).then((raw) => {
      const clean = cleanEconomy(raw)
      if (clean) setEconomy(clean)
      setEconomyTried(true)
    })
    void fetchProgress(clientId).then((state) => {
      const level = (state as { season?: { level?: unknown } } | null)?.season?.level
      if (typeof level === 'number' && Number.isFinite(level)) setSeasonLevel(level)
    })
  }, [])
  /** Gold lives in both shop and economy state; refresh both so neither
   *  balance goes stale after a race, a claim or a purchase. */
  const refreshBalances = useCallback(() => {
    if (!readSession()) return
    const clientId = getRunnerClientId()
    void fetchEconomy(clientId).then((raw) => {
      const clean = cleanEconomy(raw)
      if (clean) setEconomy(clean)
    })
    void fetchShop(clientId).then((raw) => {
      const clean = cleanShop(raw)
      if (clean) {
        setShop(clean)
        setShopStatus('ready')
      }
    })
  }, [])
  /** Weekly challenge, online season board and car mastery. Each is a small
   *  GET cleaned field by field; a failure just leaves the card hidden. */
  const refreshMeta = useCallback(() => {
    const clientId = getRunnerClientId()
    const signed = Boolean(readSession())
    void fetch(api(`speed/weekly?client_id=${encodeURIComponent(clientId)}`)).then((r) => (r.ok ? r.json() : null))
      .then((data: unknown) => {
        const d = data as Record<string, unknown>
        if (typeof d?.id === 'string' && typeof d.track === 'string') {
          setWeekly({
            id: d.id, track: d.track, mode: String(d.mode || 'speed'), kind: String(d.kind || 'win'),
            target: typeof d.target === 'number' ? d.target : null,
            reward: numField(d.reward), endsAt: numField(d.ends_at), claimed: d.claimed === true,
          })
        }
      })
      .catch(() => { /* the card stays hidden */ })
    void fetch(api(`speed/season?client_id=${encodeURIComponent(clientId)}`)).then((r) => (r.ok ? r.json() : null))
      .then((data: unknown) => {
        const d = data as Record<string, unknown>
        const cal = isRecord(d?.calendar) ? d.calendar : null
        const span = (v: unknown): SeasonSpan | null =>
          isRecord(v) && typeof v.key === 'string'
            ? { index: numField(v.index), key: v.key, start: numField(v.start), end: numField(v.end) }
            : null
        const current = cal ? span(cal.current) : null
        const next = cal ? span(cal.next) : null
        if (!cal || !current || !next || !Array.isArray(d.top)) return
        const standing = (r: Record<string, unknown>): SeasonStanding => ({
          rank: numField(r.rank), points: numField(r.points), online: numField(r.online),
          cup: numField(r.cup), weekly: numField(r.weekly), races: numField(r.races), wins: numField(r.wins),
        })
        setSeason({
          calendar: { previous: span(cal.previous), current, next },
          top: d.top.filter(isRecord).map((r) => ({ ...standing(r), name: String(r.name || 'Racer').slice(0, 24), you: r.you === true })),
          mine: isRecord(d.mine) ? standing(d.mine) : null,
          rewards: Array.isArray(d.rewards)
            ? d.rewards.filter(isRecord).map((r) => ({ maxRank: numField(r.max_rank), gold: numField(r.gold), badge: String(r.badge || 'racer') }))
            : [],
          participation: isRecord(d.participation)
            ? { gold: numField(d.participation.gold), badge: String(d.participation.badge || 'racer') }
            : { gold: 500, badge: 'racer' },
          claimable: isRecord(d.claimable)
            ? {
                season: String(d.claimable.season || ''), index: numField(d.claimable.index),
                rank: numField(d.claimable.rank), points: numField(d.claimable.points),
                gold: numField(d.claimable.gold), badge: String(d.claimable.badge || 'racer'),
              }
            : null,
          badges: Array.isArray(d.badges)
            ? d.badges.filter(isRecord).map((r) => ({
                season: String(r.season || ''), rank: numField(r.rank), points: numField(r.points),
                gold: numField(r.gold), badge: String(r.badge || 'racer'),
              }))
            : [],
        })
      })
      .catch(() => { /* the board stays hidden */ })
    void fetch(api(`speed/event?client_id=${encodeURIComponent(clientId)}${tetPreview() ? '&preview=1' : ''}`)).then((r) => (r.ok ? r.json() : null))
      .then((data: unknown) => {
        const d = data as Record<string, unknown>
        if (!Array.isArray(d?.challenges)) return
        setTet({
          active: d.active === true,
          preview: d.preview === true,
          startsAt: numField(d.starts_at),
          endsAt: numField(d.ends_at),
          tetDayAt: numField(d.tet_day_at),
          completionGold: numField(d.completion_gold),
          completed: d.completed === true,
          challenges: d.challenges.filter(isRecord).map((c) => ({
            id: String(c.id || ''), track: String(c.track || 'saigon'),
            modes: Array.isArray(c.modes) ? c.modes.filter((x): x is string => typeof x === 'string') : [],
            kind: String(c.kind || 'win'),
            target: typeof c.target === 'number' ? c.target : null,
            reward: numField(c.reward), claimed: c.claimed === true,
          })),
        })
      })
      .catch(() => { /* the event card stays hidden */ })
    if (!signed) return
    void fetch(api(`speed/mastery?client_id=${encodeURIComponent(clientId)}`)).then((r) => (r.ok ? r.json() : null))
      .then((data: unknown) => {
        const d = data as Record<string, unknown>
        if (!Array.isArray(d?.cars)) return
        const out: Record<string, MasteryInfo> = {}
        for (const row of d.cars.filter(isRecord)) {
          if (typeof row.car !== 'string') continue
          out[row.car] = {
            races: numField(row.races), wins: numField(row.wins), driftPoints: numField(row.driftPoints),
            level: numField(row.level), points: numField(row.points),
            nextAt: typeof row.next_at === 'number' ? row.next_at : null,
          }
        }
        setMastery(out)
      })
      .catch(() => { /* badges stay hidden */ })
  }, [])
  useEffect(() => {
    refreshMeta()
  }, [refreshMeta])
  useEffect(() => {
    // A hand-edited save (or a guest) cannot race a vehicle/finish that was
    // never bought: fall back once ownership is actually known. While the
    // shop loads, sanitizeGarage keeps races on the free default instead
    // and the saved choice survives untouched.
    if (shopStatus !== 'ready' && shopStatus !== 'guest') return
    const clean = sanitizeGarage(garageRef.current, shop, shopStatus)
    if (clean.car !== garageRef.current.car || clean.paint !== garageRef.current.paint) {
      changeGarage({ car: clean.car, paint: clean.paint })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shop, shopStatus])
  const buyFinish = async (id: string): Promise<void> => {
    if (buying) return
    setBuying(id)
    setOfferNote(null)
    try {
      const result = await buyShopItem(getRunnerClientId(), id)
      const clean = cleanShop(result.state)
      if (clean) {
        setShop(clean)
        setShopStatus('ready')
        setOffer(null)
        changeGarage({ paint: id })
        refreshBalances()
      } else {
        setOfferNote(result.error === 'not_enough_coins' ? t('speed.notEnough') : result.error === 'auth' ? t('speed.offerSignin') : t('hub.err.failed'))
      }
    } finally {
      setBuying(null)
    }
  }
  const buyVehicle = async (id: BodyId): Promise<void> => {
    const def = CAR_DEF_BY_ID[id]
    if (!def?.shopId || buying) return
    setBuying(def.shopId)
    setOfferNote(null)
    try {
      const result = await buyShopItem(getRunnerClientId(), def.shopId)
      const clean = cleanShop(result.state)
      if (clean) {
        setShop(clean)
        setShopStatus('ready')
        // Bought is not chosen: stay on the preview and let the player tap
        // "Select this car" — buying must not silently swap the main car.
        setOffer(null)
        setOfferNote(t('speed.boughtNote'))
        refreshBalances()
      } else {
        setOfferNote(result.error === 'not_enough_coins' ? t('speed.notEnough') : result.error === 'auth' ? t('speed.offerSigninCar') : t('hub.err.failed'))
      }
    } finally {
      setBuying(null)
    }
  }
  /** Tapping a car only previews it; it never becomes the main car by itself. */
  const pickCar = (id: BodyId): void => {
    setOfferNote(null)
    if (id === garage.car) {
      setPreviewCar(null)
      setPreviewLook(null)
      setOffer(null)
      gameRef.current?.setGarage(garage)
      return
    }
    const look = ownLook(id)
    setPreviewCar(id)
    setPreviewLook(look)
    setOffer(carOwned(id) ? null : `car:${id}`)
    gameRef.current?.previewGarage({ car: id, ...look })
  }
  /** The one explicit way the main car changes. */
  const equipCar = (id: BodyId): void => {
    if (!carOwned(id) || id === garage.car) return
    const look = previewing && previewCar === id && previewLook ? previewLook : ownLook(id)
    const next: Garage = { car: id, ...look }
    setPreviewCar(null)
    setPreviewLook(null)
    setOffer(null)
    setOfferNote(null)
    saveCarLook(id, look)
    setGarage(next)
    gameRef.current?.setGarage(next)
  }
  const [board, setBoard] = useState<SpeedBoard | null | 'loading'>(null)
  const boardOpen = screen === 'board'
  const [boardTrack, setBoardTrack] = useState<string>(() => trackId)
  const [shareSheet, setShareSheet] = useState<ShareState | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [sent, setSent] = useState<{ state: 'sending' | 'guest' | 'failed' | 'ok'; rank?: number; newBest?: boolean } | null>(null)
  const [ghostNote, setGhostNote] = useState('')

  // Online room. The connection and the race live in refs (the room's callbacks
  // are captured once, when it is created); React state only mirrors the latest
  // snapshot for the lobby panel.
  const onlineOpen = screen === 'online'
  const [joinCode, setJoinCode] = useState(() => roomCodeFromUrl())
  const [roomSnap, setRoomSnap] = useState<RoomSnapshot | null>(null)
  const [onlineBusy, setOnlineBusy] = useState<'create' | 'join' | 'quick' | null>(null)
  const [onlineJoined, setOnlineJoined] = useState(false)
  const [onlineError, setOnlineError] = useState<string | null>(null)
  const [onlineFailures, setOnlineFailures] = useState(0)
  const lastLookRef = useRef<string>('')
  const roomRef = useRef<OnlineRoom | null>(null)
  const snapRef = useRef<RoomSnapshot | null>(null)
  const startedKeyRef = useRef<string | null>(null)
  const prevStatusRef = useRef<RoomSnapshot['status'] | null>(null)
  const tRef = useRef(t)
  tRef.current = t

  const onlineToast = (key: string) => {
    setToast(tRef.current(key))
    window.setTimeout(() => setToast(null), 3200)
  }
  // One handler for every snapshot, from the constructor and from startSync
  // alike; it is idempotent, so a snapshot delivered twice starts nothing twice.
  const handleRoom = (room: RoomSnapshot) => {
    snapRef.current = room
    setRoomSnap(room)
    setOnlineFailures(0)
    // Results (or a rematch lobby) must land on screen even if the player
    // wandered to another Speed screen while the room finished without them.
    if ((room.status === 'done' || room.status === 'lobby') && screenRef.current !== 'online') setScreen('online')
    const game = gameRef.current
    const connection = roomRef.current
    const mySeat = connection?.seat ?? null
    const isHost = mySeat != null && room.host === mySeat
    if (room.status === 'lobby') {
      if (prevStatusRef.current === 'done') game?.toMenu()
      startedKeyRef.current = null
      // Stream everyone's car in while the room waits, so the countdown
      // never starts on ghost cars.
      game?.preloadCars(room.players.map((player) => player.look.car))
    }
    if ((room.status === 'countdown' || room.status === 'racing') && game && connection) {
      const key = `${room.seed}:${room.goAt}`
      if (startedKeyRef.current !== key) {
        startedKeyRef.current = key
        const racers = room.players.map((player) => ({
          seat: player.seat,
          name: player.name,
          look: player.look,
          control: (player.seat === mySeat ? 'local' : 'remote') as 'local' | 'remote' | 'bot',
        }))
        if (room.bots) {
          for (let index = 0; racers.length < 6; index += 1) {
            racers.push({
              seat: `bot-${index}`,
              name: BOT_NAMES[index % BOT_NAMES.length],
              look: botLook(room.seed ?? 0, index),
              control: 'bot' as const,
            })
          }
        }
        trackEvent('speed_start', { track: room.track, mode: room.mode, context: 'online' })
        game.startOnline({
          track: room.track,
          mode: room.mode,
          seed: room.seed ?? 0,
          goAtServerMs: room.goAt ?? connection.serverNow(),
          laps: room.laps,
          serverNow: () => roomRef.current?.serverNow() ?? Date.now(),
          racers,
          isHost,
        })
      }
    }
    if ((room.status === 'countdown' || room.status === 'racing' || room.status === 'done') && game) {
      game.applyOnline(room)
      game.setOnlineHost(isHost)
    }
    prevStatusRef.current = room.status
  }
  const handleOnlineError = (code: string, failures = 1, terminal = false) => {
    setOnlineFailures(failures)
    // The room or the seat is gone for good: stop pretending, land back on the
    // online entry with the reason, instead of a frozen lobby/race.
    if (terminal || code === 'bad_token' || code === 'nocode') {
      roomRef.current?.forgetSeat()
      const wasRacing = snapRef.current && snapRef.current.status !== 'lobby'
      roomRef.current?.stop()
      roomRef.current = null
      snapRef.current = null
      startedKeyRef.current = null
      prevStatusRef.current = null
      setRoomSnap(null)
      setOnlineJoined(false)
      setOnlineFailures(0)
      setOnlineError(onlineErrorKey(code))
      setScreen('online')
      if (wasRacing) gameRef.current?.toMenu()
      return
    }
    // Sync retries on its own; only the first failure is worth a toast.
    if (failures <= 1) onlineToast(onlineErrorKey(code))
  }
  const enterRoom = async (kind: 'create' | 'join' | 'quick', codeOverride?: string) => {
    if (onlineBusy || roomRef.current) return
    setOnlineBusy(kind)
    setOnlineError(null)
    const room = new OnlineRoom({ onRoom: handleRoom, onError: handleOnlineError })
    roomRef.current = room
    try {
      // The look that enters the room is the sanitized garage (never a raw
      // save that may name an unowned vehicle/finish).
      const look: Look = sanitizeGarage(garageRef.current, shopRef.current, shopStatusRef.current)
      lastLookRef.current = JSON.stringify(look)
      if (kind === 'create') await room.create(look)
      else if (kind === 'quick') {
        // Quick-join prefers the track/mode picked in Quick Race; a room
        // that is already waiting keeps its own configuration.
        const preferMode = modeRef.current === 'items' ? 'items' : 'speed'
        await room.quickJoin(look, { track: trackIdRef.current, mode: preferMode })
      } else await room.join(codeOverride ?? joinCode, look)
      if (roomRef.current !== room) return // left/superseded while joining
      setOnlineJoined(true)
      setOnlineFailures(0)
      gameRef.current?.uiCue('join')
      room.startSync(() => gameRef.current?.onlineSyncState() ?? null, handleRoom)
    } catch (error) {
      if (roomRef.current !== room) return
      roomRef.current = null
      try {
        void room.leave()
      } catch {
        /* it never joined */
      }
      if ((error as { code?: unknown } | null)?.code !== 'cancelled') {
        setOnlineError(onlineErrorKey((error as { code?: unknown; error?: unknown } | null)?.code ?? (error as { error?: unknown } | null)?.error))
      }
    } finally {
      if (roomRef.current === room || !roomRef.current) setOnlineBusy(null)
    }
  }
  const leaveOnline = () => {
    const status = snapRef.current?.status
    try {
      roomRef.current?.leave()
    } catch {
      /* already gone */
    }
    roomRef.current = null
    snapRef.current = null
    startedKeyRef.current = null
    prevStatusRef.current = null
    setRoomSnap(null)
    setOnlineJoined(false)
    setOnlineError(null)
    setOnlineBusy(null)
    setOnlineFailures(0)
    lastLookRef.current = ''
    // Leaving a room lands on the Speed home, never out of the game.
    setScreen('home')
    if (status && status !== 'lobby') gameRef.current?.toMenu()
  }
  // A refresh mid-room reclaims the seat: if this tab held one recently,
  // rejoin it on arrival instead of landing on an empty entry form.
  const resumeTried = useRef(false)
  useEffect(() => {
    if (resumeTried.current) return
    resumeTried.current = true
    const saved = savedSeat()
    const invite = roomCodeFromUrl()
    // An invite link wins over a remembered seat in a different room: the
    // player followed a link to *this* room, not back into the old one.
    if (saved && !roomRef.current && (invite.length !== 6 || invite === saved.code)) {
      setJoinCode(saved.code)
      setScreen('online')
      void enterRoom('join', saved.code)
    } else if (invite.length === 6 && saved && invite !== saved.code) {
      clearSavedSeat(saved.code, saved.token)
    }
    // enterRoom reads refs/state setters only; run once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(
    () => () => {
      try {
        roomRef.current?.leave()
      } catch {
        /* already gone */
      }
      roomRef.current = null
    },
    [],
  )
  const onlineAction = (action: RoomAction, payload?: Record<string, unknown>) => {
    const room = roomRef.current
    if (!room) return
    void room.action(action, payload).catch((error: unknown) => {
      if (roomRef.current !== room) return
      // A too-fast quick chat is not worth a toast; everything else is.
      if (action !== 'chat') onlineToast(onlineErrorKey((error as { code?: unknown } | null)?.code))
    })
  }
  // The shop (ownership) or the garage changed while waiting in a room:
  // push the fresh look so the lobby and the grid show who actually races.
  useEffect(() => {
    const room = roomRef.current
    const snap = snapRef.current
    if (!room || !snap || (snap.status !== 'lobby' && snap.status !== 'done')) return
    const look: Look = sanitizeGarage(garage, shop, shopStatus)
    const key = JSON.stringify(look)
    if (key === lastLookRef.current) return
    lastLookRef.current = key
    void room.setLook(look).catch(() => {
      lastLookRef.current = ''
    })
  }, [shop, shopStatus, garage, roomSnap?.status])
  const onlineConfig = (patch: { track?: string; mode?: 'speed' | 'items'; bots?: boolean }) => {
    const room = snapRef.current
    if (!room) return
    onlineAction('config', { track: room.track, mode: room.mode, bots: !!room.bots, ...patch })
  }
  const onlineRacing = !!roomSnap && (roomSnap.status === 'countdown' || roomSnap.status === 'racing')
  // Online finish: claim the Gold the server verified, once per room race.
  const claimedKeyRef = useRef<string | null>(null)
  useEffect(() => {
    if (!roomSnap || roomSnap.status !== 'done') {
      if (roomSnap?.status === 'lobby') setOnlineEarned(null)
      return
    }
    const key = `${roomSnap.code}:${roomSnap.goAt}`
    if (claimedKeyRef.current === key) return
    claimedKeyRef.current = key
    const mine = roomSnap.results?.find((r) => r.seat === roomRef.current?.seat)
    trackEvent('speed_finish', { track: roomSnap.track, mode: roomSnap.mode, place: mine?.place ?? 0, context: 'online' })
    if (!readSession() || !roomRef.current) {
      setOnlineEarned({ gold: 0, capped: false, none: true, seasonPoints: 0 })
      return
    }
    void roomRef.current
      .claim()
      .then((data) => {
        const gold = typeof data.gold === 'number' ? data.gold : 0
        setOnlineEarned({
          gold,
          capped: data.reason === 'daily_limit' || (gold > 0 && typeof data.prize === 'number' && gold < data.prize),
          none: gold === 0 && data.reason !== 'daily_limit',
          seasonPoints: typeof data.seasonPoints === 'number' ? data.seasonPoints : 0,
        })
        refreshBalances()
        refreshMeta()
      })
      .catch(() => setOnlineEarned(null))
    // refreshBalances is stable enough for a once-per-race claim.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomSnap?.status, roomSnap?.code, roomSnap?.goAt])

  const pickTrack = (next: string) => {
    setTrackId(next)
    gameRef.current?.setTrack(next)
    try {
      localStorage.setItem('mochiro.speed.track', next)
    } catch {
      /* ignore */
    }
  }
  const pickMode = (next: Mode) => {
    setMode(next)
    try {
      localStorage.setItem('mochiro.speed.mode', next)
    } catch {
      /* ignore */
    }
  }
  const boardSeq = useRef(0)
  const loadBoard = (track: string) => {
    const seq = (boardSeq.current += 1)
    setBoard('loading')
    const clientId = readSession() ? getRunnerClientId() : undefined
    void fetchSpeedBoard(track, clientId).then((next) => {
      // A slow answer for the previous track must not overwrite this one.
      if (boardSeq.current === seq) setBoard(cleanBoard(next))
    })
  }
  const openBoard = () => {
    setBoardTrack(trackId)
    setScreen('board')
    loadBoard(trackId)
  }
  // Landing straight on the board (dev harness) loads it like the menu door does.
  const boardLoadedOnce = useRef(false)
  useEffect(() => {
    if (screen !== 'board' || boardLoadedOnce.current) return
    boardLoadedOnce.current = true
    if (board === null) loadBoard(boardTrack)
    // loadBoard/boardTrack are mount-time here; openBoard handles later opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen])
  const raceGhost = async (rank: number, name: string) => {
    const raw = await fetchSpeedGhost(boardTrack, rank)
    const found =
      raw && Array.isArray(raw.runs) && raw.runs.every((n) => typeof n === 'number' && Number.isFinite(n)) && typeof raw.car === 'string' ? raw : null
    // The ghost is simulated on the engine's current track, so move there first.
    if (found) pickTrack(boardTrack)
    const ok = found ? gameRef.current?.setGhostRun(found.runs, found.car) : null
    setGhostNote(ok ? t('speed.ghostVs', { name }) : t('speed.noGhost'))
    if (ok) {
      pickMode('trial')
      setScreen('quick')
    }
  }
  const [touch] = useState(() => typeof window !== 'undefined' && ('ontouchstart' in window || navigator.maxTouchPoints > 0))
  // Speed funnel (anonymous, no PII): lobby in, race started, race finished.
  const lobbyTracked = useRef(false)
  useEffect(() => {
    if (lobbyTracked.current) return
    lobbyTracked.current = true
    trackEvent('speed_lobby', { screen })
    // Mount-time only: the funnel's first step.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // One place builds the engine, so a quality change in settings can rebuild it
  // in the lobby (the renderer bakes quality in at construction) without losing
  // the garage or the mute choice.
  const shopRef = useRef<ShopState | null>(null)
  shopRef.current = shop
  /** The current offline race's ticket and the finish report, for retries. */
  const ticketRef = useRef<string | null>(null)
  /** The cup stage this race belongs to, told to the server at finish so it
   *  can keep the run and score the season. Null for an ordinary race. */
  const cupRaceRef = useRef<{ id: string; stage: number } | null>(null)
  const ticketSeq = useRef(0)
  const lastFinishRef = useRef<{ track: string; mode: string; place: number; total: number; car: string; runs: number[]; difficulty: Difficulty } | null>(null)
  const reportFinish = useCallback(async (race: { track: string; mode: string; place: number; total: number; car: string; runs: number[]; difficulty: Difficulty }): Promise<void> => {
    lastFinishRef.current = race
    const ticket = ticketRef.current
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const { ok, status, data } = await postJson('speed/finish', {
        client_id: getRunnerClientId(),
        ...race,
        ...(ticket ? { ticket } : {}),
        ...(cupRaceRef.current ? { cup: cupRaceRef.current } : {}),
      })
      if (ok && data && typeof data.gold === 'number' && typeof data.prize === 'number') {
        const gold = data.gold
        const prize = data.prize
        setEarned({
          gold, prize, capped: !data.counted || gold < prize,
          weeklyGold: typeof data.weeklyGold === 'number' ? data.weeklyGold : 0,
          tetGold: typeof data.tetGold === 'number' ? data.tetGold : 0,
          tetItem: typeof data.tetItem === 'string',
          seasonPoints: typeof data.seasonPoints === 'number' ? data.seasonPoints : 0,
        })
        refreshBalances()
        refreshMeta()
        return
      }
      // Finished faster than the ticket's minimum believable race: the
      // ticket is unspent, wait out the server's retry_after and resend.
      const retryAfter = typeof data?.retry_after_seconds === 'number' ? data.retry_after_seconds : null
      if (status === 422 && retryAfter !== null && attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, Math.min(20000, Math.max(500, retryAfter * 1000))))
        continue
      }
      // A refusal (4xx) will not heal by retrying; a network/5xx might.
      if (status >= 400 && status < 500) break
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 700 * (attempt + 1)))
    }
    setEarned('failed')
    refreshBalances()
  }, [refreshBalances, refreshMeta])
  const trackIdRef = useRef(trackId)
  trackIdRef.current = trackId
  const startRace = useCallback(
    (nextMode: Mode, opts: { context?: 'normal' | 'onboard' | 'test'; laps?: number; difficulty?: Difficulty; garageOverride?: Garage; track?: string; cup?: { id: string; stage: number } } = {}) => {
      const game = gameRef.current
      if (!game || shopStatusRef.current === 'loading') return
      const context = opts.context ?? 'normal'
      cupRaceRef.current = opts.cup ?? null
      raceContextRef.current = context
      if (opts.track && opts.track !== trackIdRef.current) {
        trackIdRef.current = opts.track
        setTrackId(opts.track)
        game.setTrack(opts.track)
      }
      setCupResult(null)
      const clean = opts.garageOverride ?? sanitizeGarage(garageRef.current, shopRef.current, shopStatusRef.current)
      game.setGarage(clean, false)
      setEarned(null)
      lastFinishRef.current = null
      const raceDifficulty = opts.difficulty ?? difficultyRef.current
      trackEvent('speed_start', { track: trackIdRef.current, mode: nextMode, difficulty: raceDifficulty, context })
      const seq = (ticketSeq.current += 1)
      ticketRef.current = null
      // Onboarding and test drives are one lap and never claim: no ticket,
      // the race just runs (the server replay expects the full race).
      if (context !== 'normal' || !readSession()) {
        game.begin(nextMode, undefined, { laps: opts.laps ?? null, difficulty: raceDifficulty })
        return
      }
      // The ticket's seed is the race: wait for it (the loading gate follows),
      // but never longer than the request deadline — then race unclaimable.
      void requestTicket(trackIdRef.current, nextMode, clean.car, raceDifficulty).then((issued) => {
        if (ticketSeq.current !== seq || gameRef.current !== game) return
        ticketRef.current = issued?.ticket ?? null
        game.begin(nextMode, issued?.seed, { laps: null, difficulty: raceDifficulty })
      })
    },
    [],
  )
  /** The onboarding lap: Sakura, item race (so the item lesson can fire),
   *  easy rivals, one lap. Skippable from the home card. */
  const startOnboard = () => {
    pickTrack('sakura')
    trackIdRef.current = 'sakura'
    startRace('items', { context: 'onboard', laps: 1, difficulty: 'easy' })
  }
  /** One lap in a previewed car, owned or not. No Gold; main car untouched. */
  const startTestDrive = () => {
    startRace('speed', { context: 'test', laps: 1, difficulty: 'easy', garageOverride: shownLook })
  }
  /** Cups: start (or resume) a three-stage cup. Each stage is a normal
   *  race on the cup's next track; points and the medal are local pride. */
  const saveCup = (run: CupRun | null) => {
    setCup(run)
    cupRef.current = run
    try {
      if (run) localStorage.setItem(CUP_KEY, JSON.stringify(run))
      else localStorage.removeItem(CUP_KEY)
    } catch { /* this session only */ }
  }
  const startCupStage = (run: CupRun) => {
    const def = CUPS.find((c) => c.id === run.cupId)
    if (!def) return
    startRace('speed', { track: def.tracks[run.stage], cup: { id: run.cupId, stage: run.stage } })
  }
  const startCup = (cupId: string) => {
    const run: CupRun = cupRef.current?.cupId === cupId ? cupRef.current : { cupId, stage: 0, points: 0, places: [] }
    saveCup(run)
    trackEvent('speed_cup_start', { cup: cupId, stage: run.stage })
    startCupStage(run)
  }
  const abandonCup = () => saveCup(null)
  const mutedRef = useRef(muted)
  mutedRef.current = muted
  const reduceMotionRef = useRef(reduceMotion)
  reduceMotionRef.current = reduceMotion
  const pendingAutoTier = useRef<Quality | null>(null)
  const createGame = useCallback(
    (nextQuality: Quality, track: string): SpeedGame | null => {
      const canvas = canvasRef.current
      if (!canvas) return null
      const game = new SpeedGame(canvas, {
        quality: nextQuality,
        track,
        onHud: setHud,
        onAutoTier: (q) => { pendingAutoTier.current = q },
        onRaceDone: (race) => {
          trackEvent('speed_finish', { track: race.track, mode: race.mode, difficulty: race.difficulty, place: race.place, context: raceContextRef.current })
          if (raceContextRef.current === 'onboard') finishOnboard()
          if (raceContextRef.current !== 'normal') {
            // Test drive / onboarding: restore the main car for the showcase
            // and claim nothing.
            const main = sanitizeGarage(garageRef.current, shopRef.current, shopStatusRef.current)
            gameRef.current?.setGarage(main, false)
            setEarned(null)
            return
          }
          if (!readSession()) setEarned('guest')
          else void reportFinish(race)
          // Cup accounting: this finish was a cup stage when the active cup
          // expects this track at its current stage. Points land at once;
          // the results card offers the next stage (or the medal).
          const run = cupRef.current
          const def = run ? CUPS.find((c) => c.id === run.cupId) : null
          if (run && def && def.tracks[run.stage] === race.track && race.mode === 'speed') {
            const points = run.points + (CUP_POINTS[race.place - 1] ?? 0)
            const places = [...run.places, race.place]
            const done = run.stage >= 2
            setCupResult({ cupId: run.cupId, stage: run.stage, points, places, done })
            if (done) {
              trackEvent('speed_cup_finish', { cup: run.cupId, points })
              setCupBest((prev) => {
                const next = { ...prev, [run.cupId]: Math.max(prev[run.cupId] ?? 0, points) }
                try { localStorage.setItem(CUP_BEST_KEY, JSON.stringify(next)) } catch { /* session only */ }
                return next
              })
              saveCup(null)
            } else {
              saveCup({ cupId: run.cupId, stage: run.stage + 1, points, places })
            }
          }
        },
      })
      // The React garage is the label the player reads; the showcase must show
      // that same car, not whatever an unsanitised save still holds.
      game.setGarage(garageRef.current)
      game.setDifficulty(difficultyRef.current)
      game.setMuted(mutedRef.current)
      game.setReduceMotion(reduceMotionRef.current)
      gameRef.current = game
      return game
    },
    [reportFinish],
  )
  useEffect(() => {
    const game = createGame(quality(), firstTrack.current)
    if (!game) return
    // Dev harness only: land in a paused race so the pause screen can be shot.
    let pauseTimer = 0
    if (initialScreen === 'pause') {
      game.begin('speed')
      pauseTimer = window.setTimeout(() => game.setPaused(true), 900)
    }
    return () => {
      window.clearTimeout(pauseTimer)
      game.dispose()
      if (gameRef.current === game) gameRef.current = null
    }
    // createGame is stable; initialScreen is a mount-time choice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createGame])

  const phase = hud?.phase ?? 'menu'
  // The studio showcase behind the lobby screens; the quick-race screen stands
  // on the chosen track instead, so picking a track changes the scenery.
  useEffect(() => {
    const game = gameRef.current
    if (!game || phase !== 'menu' || game.isRacing) return
    // Auto-quality tier change requested mid-race lands here, at the menu:
    // rebuild at the new tier without overwriting the player's saved choice
    // (that choice stays the ceiling the controller may climb back to).
    if (pendingAutoTier.current && pendingAutoTier.current !== qualityState) {
      const next = pendingAutoTier.current
      pendingAutoTier.current = null
      setQualityState(next)
      const old = gameRef.current
      old?.dispose()
      gameRef.current = null
      createGame(next, trackIdRef.current)
      return
    }
    if (screen !== 'garage' && previewCar) {
      // Leaving without selecting: the preview is dropped and the showcase
      // goes back to the main car, untouched.
      setPreviewCar(null)
      setPreviewLook(null)
      game.setGarage(garage)
    }
    if (screen === 'quick') {
      game.setShowcaseView(false)
      game.preloadGrid()
    }
    else if (screen === 'garage') game.setGarageView(true)
    else game.setShowcaseView(true, screen === 'home' && !reduceMotion ? 0.14 : 0)
  }, [screen, phase, reduceMotion, qualityState, previewCar, garage])

  const applyQuality = (next: Quality) => {
    if (next === qualityState) return
    setQualityState(next)
    saveSetting({ quality: next })
    const old = gameRef.current
    old?.dispose()
    gameRef.current = null
    const game = createGame(next, trackId)
    game?.uiCue('click')
  }
  const applyShowFps = (next: boolean) => {
    setShowFps(next)
    saveSetting({ showFps: next })
  }
  const applyReduceMotion = (next: boolean) => {
    setReduceMotion(next)
    gameRef.current?.setReduceMotion(next)
    try {
      localStorage.setItem(REDUCE_MOTION_KEY, next ? '1' : '0')
    } catch {
      /* the choice holds for this session */
    }
  }
  const claimQuest = async (questId: string) => {
    if (claiming) return
    setClaiming(questId)
    const result = await economyAction(getRunnerClientId(), { kind: 'quest', quest: questId })
    const clean = cleanEconomy(result.state)
    if (clean) setEconomy(clean)
    if (result.ok) refreshBalances()
    if (result.ok && result.reward) {
      setToast(`+${result.reward.toLocaleString()} ${t('eco.coins')}`)
      window.setTimeout(() => setToast(null), 2600)
      gameRef.current?.uiCue('ready')
    }
    setClaiming(null)
  }

  const game = gameRef.current
  const finishedTrial = hud?.phase === 'finished' && hud.mode === 'trial'
  const submittedRunRef = useRef<string>('')
  const submitRun = useCallback(async (): Promise<void> => {
    const run = gameRef.current?.getRun()
    if (!run) return
    if (!readSession()) {
      setSent({ state: 'guest' })
      return
    }
    setSent({ state: 'sending' })
    let hero: string | null = null
    try {
      hero = (JSON.parse(localStorage.getItem('arcrush.settings') || '{}') as { character?: string }).character ?? null
    } catch {
      /* no hero */
    }
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const { ok, status, data } = await postJson('speed/run', {
        client_id: getRunnerClientId(),
        track: run.track,
        car: run.car,
        hero,
        time: run.time,
        runs: run.runs,
      }, 10000)
      if (ok && data && !data.error && typeof data.rank === 'number') {
        setSent({ state: 'ok', rank: data.rank, newBest: !!data.new_best })
        refreshBalances()
        return
      }
      if (status >= 400 && status < 500) break
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 700 * (attempt + 1)))
    }
    setSent({ state: 'failed' })
  }, [refreshBalances])
  useEffect(() => {
    if (!finishedTrial) {
      setSent(null)
      submittedRunRef.current = ''
      return
    }
    const run = gameRef.current?.getRun()
    if (!run) return
    const key = `${run.track}:${run.time}:${run.runs.length}`
    if (submittedRunRef.current === key) return
    submittedRunRef.current = key
    void submitRun()
  }, [finishedTrial, submitRun])
  useEffect(() => {
    if (screen === 'home' || phase !== 'menu') return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      // Escape steps back to the Speed home; leaving a joined room is a tap.
      if (!roomRef.current) setScreen('home')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [screen, phase])
  const racing = phase === 'countdown' || phase === 'racing'
  // The studio badges live bottom-right, exactly where the desktop speedometer
  // and the home menu sit: Speed owns the whole screen, so they step aside for
  // every Speed screen. See studio-badge.ts.
  const badgesHidden = true
  useEffect(() => {
    if (badgesHidden) document.documentElement.dataset.badges = 'hidden'
    else delete document.documentElement.dataset.badges
    return () => {
      delete document.documentElement.dataset.badges
    }
  }, [badgesHidden])
  // Dialogs/screens take focus on arrival (heading first), so keyboard and
  // screen-reader users land where the eye does. preventScroll: the canvas
  // behind must not jump.
  useEffect(() => {
    if (phase !== 'menu') return
    const heading = document.querySelector<HTMLElement>('.ar-sp-panel h1, .ar-sp-garage h2')
    heading?.focus({ preventScroll: true })
  }, [screen, phase])
  const speedFx = hud ? Math.max(0, Math.min(1, (hud.kmh - 110) / 110)) + (hud.boosting ? 0.35 : 0) : 0
  useEffect(() => {
    if (garageOpen) carsRef.current?.querySelector('.is-on')?.scrollIntoView({ inline: 'center', block: 'nearest' })
  }, [garageOpen, shownCar, carClass])

  const tierName = ['', 'MINI', 'SUPER', 'ULTRA'][hud?.tier ?? 0]
  // Name the camera as it changes (C key, button or gamepad), never on load.
  const cameraSeen = useRef<string | null>(null)
  useEffect(() => {
    const camera = hud?.camera
    if (!camera) return
    if (cameraSeen.current && cameraSeen.current !== camera) {
      setToast(t(`speed.camera.${camera}`))
      window.setTimeout(() => setToast(null), 1600)
    }
    cameraSeen.current = camera
  }, [hud?.camera, t])

  // The finished race as a picture to send: made on tap, so the share sheet that follows is a fresh tap away.
  const openShare = async () => {
    const me = hud?.results?.find((r) => r.isPlayer)
    if (!hud || !me) return
    setShareSheet({ status: 'making' })
    const total = hud.results?.length ?? 1
    const blob = await drawSpeedCard({
      mode: hud.mode,
      track: hud.track,
      place: hud.place,
      total,
      time: me.finished ? me.time : null,
      bestLap: hud.bestLap ?? null,
      car: t(`speed.car.${garage.car}`),
      player: readSession() ? loadRunnerName() : '',
      win: hud.place === 1 && total > 1,
      labels: {
        title: t('hub.speed.name'),
        mode: t(`speed.mode.${hud.mode}`),
        track: t(`speed.track.${hud.track}`),
        result: t('speed.cardResult'),
        time: t('speed.cardTime'),
        lap: t('speed.cardLap'),
        car: t('speed.cardCar'),
        cta: t('speed.cardCta'),
      },
    })
    setShareSheet(blob ? { status: 'ready', blob, url: URL.createObjectURL(blob) } : { status: 'error' })
  }
  const closeShare = () => {
    if (shareSheet?.status === 'ready') URL.revokeObjectURL(shareSheet.url)
    setShareSheet(null)
  }
  const sayToast = (key: string) => {
    setToast(t(key))
    window.setTimeout(() => setToast(null), 2200)
  }

  const playerName = player.signedIn || (player.name && player.name !== 'Runner') ? player.name : t('hub.guest')
  const gold = economy?.bank ?? shop?.bank ?? player.bank
  const claimableQuests = economy?.quests.filter((q) => !q.claimed && q.progress >= q.target).length ?? 0
  const goHome = () => {
    gameRef.current?.toMenu()
    setScreen('home')
  }
  const menuItems: { id: SpeedScreen; icon: LucideIcon; label: string; tag: string; badge?: number; onClick?: () => void }[] = [
    { id: 'quick', icon: Flag, label: t('speed.quick'), tag: t('speed.quick.tag') },
    { id: 'online', icon: Users, label: t('speed.online.title'), tag: t('speed.online.tag') },
    { id: 'cup', icon: Medal, label: t('speed.cup'), tag: t('speed.cup.tag') },
    { id: 'season', icon: CalendarDays, label: t('speed.season.title'), tag: t('speed.season.tag'), badge: season?.claimable ? 1 : undefined },
    { id: 'garage', icon: Car, label: t('speed.garage'), tag: t('speed.garage.tag') },
    { id: 'board', icon: Trophy, label: t('speed.board'), tag: t('speed.board.tag'), onClick: openBoard },
    { id: 'quests', icon: Target, label: t('speed.quests'), tag: t('speed.quests.tag'), badge: claimableQuests },
    { id: 'settings', icon: SettingsIcon, label: t('speed.settings'), tag: t('speed.settings.tag') },
    { id: 'help', icon: CircleHelp, label: t('speed.help'), tag: t('speed.help.tag') },
  ]
  const weeklyLabel = weekly
    ? weekly.kind === 'drift'
      ? t('speed.weekly.drift', { track: t(`speed.track.${weekly.track}`), target: (weekly.target ?? 0).toLocaleString() })
      : weekly.kind === 'trial'
        ? t('speed.weekly.trial', { track: t(`speed.track.${weekly.track}`), target: weekly.target ?? 0 })
        : t(weekly.kind === 'podium' ? 'speed.weekly.podium' : 'speed.weekly.win', {
            track: t(`speed.track.${weekly.track}`),
            mode: t(`speed.mode.${weekly.mode}`),
          })
    : ''
  const weeklyLeft = weekly
    ? (() => {
        const ms = Math.max(0, weekly.endsAt - Date.now())
        const days = Math.floor(ms / 86400000)
        const hours = Math.floor((ms % 86400000) / 3600000)
        return days > 0 ? `${days}d ${hours}h` : `${hours}h`
      })()
    : ''
  const startWeekly = () => {
    if (!weekly) return
    const mode = (['speed', 'items', 'trial', 'drift'].includes(weekly.mode) ? weekly.mode : 'speed') as Mode
    pickMode(mode)
    startRace(mode, { track: weekly.track })
  }
  const fmtDate = (ms: number) =>
    new Intl.DateTimeFormat(lang === 'vi' ? 'vi-VN' : 'en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(ms))
  const seasonName = (index: number) => t(`speed.season.name.${((index - 1) % 6) + 1}`)
  const seasonRange = (span: SeasonSpan) => t('speed.season.range', { from: fmtDate(span.start), to: fmtDate(span.end - 86_400_000) })
  const daysLeft = (endsAt: number) => Math.max(0, Math.ceil((endsAt - Date.now()) / 86_400_000))
  const badgeLabel = (badge: string) => t(`speed.season.badge.${['champion', 'gold', 'silver', 'bronze'].includes(badge) ? badge : 'racer'}`)
  const claimSeasonReward = async () => {
    if (!season?.claimable || claimingSeason) return
    setClaimingSeason(true)
    setSeasonMsg(null)
    const { ok, data } = await postJson('speed/season/claim', { client_id: getRunnerClientId(), season_key: season.claimable.season })
    setClaimingSeason(false)
    if (ok && data && typeof data.gold === 'number') {
      setSeasonMsg(t('speed.season.claimed', { n: data.gold.toLocaleString(), badge: badgeLabel(String(data.badge || 'racer')) }))
      refreshMeta()
      refreshBalances()
    } else {
      setSeasonMsg(t('speed.season.claimFail'))
    }
  }
  const tetLabel = (c: TetInfo['challenges'][number]) =>
    c.kind === 'drift'
      ? t('speed.tet.drift', { target: (c.target ?? 0).toLocaleString() })
      : c.kind === 'trial'
        ? t('speed.tet.trial', { target: c.target ?? 0 })
        : t('speed.tet.win')
  const startTet = (c: TetInfo['challenges'][number]) => {
    const mode = (['speed', 'items', 'trial', 'drift'].includes(c.modes[0]) ? c.modes[0] : 'speed') as Mode
    pickMode(mode)
    startRace(mode, { track: c.track })
  }
  const tetOn = tetDecorOn()
  const seasonBlock = (limit: number) =>
    season ? (
      <section className="ar-sp-season" aria-label={t('speed.season.title')}>
        <h2><Trophy size={18} /> {t('speed.season.of', { n: season.calendar.current.index })} · {seasonName(season.calendar.current.index)}</h2>
        <p>{seasonRange(season.calendar.current)} · {daysLeft(season.calendar.current.end) > 0 ? t('speed.season.left', { n: daysLeft(season.calendar.current.end) }) : t('speed.season.endsToday')}</p>
        {season.top.length === 0 ? (
          <p className="ar-sp-panel-note">{t('speed.season.empty')}</p>
        ) : (
          <ol className="ar-sp-board-list">
            {season.top.slice(0, limit).map((r) => (
              <li key={r.rank} className={r.you ? 'is-you' : ''}>
                <b>{r.rank}</b>
                <span>{r.name}</span>
                <small>{t('speed.season.pts', { n: r.points })}</small>
              </li>
            ))}
          </ol>
        )}
        {season.mine && <p className="ar-sp-panel-note">{t('speed.season.you', { rank: season.mine.rank, points: season.mine.points })}</p>}
      </section>
    ) : null
  const panelHead = (title: string) => (
    <div className="ar-sp-panel-head">
      <button type="button" className="ar-sp-back" onClick={() => setScreen('home')} aria-label={t('speed.toHome')}>
        <ArrowLeft size={22} strokeWidth={2.6} />
        <span>{t('speed.home')}</span>
      </button>
      <h1 tabIndex={-1}>{title}</h1>
      <span className="ar-sp-panel-head-spacer" aria-hidden="true" />
    </div>
  )

  return (
    <div className="ar-sp" data-phase={phase} data-screen={screen} data-reduced={reduceMotion ? '1' : '0'} data-photo={photoOn && phase === 'menu' ? '1' : '0'}>
      <canvas
        ref={canvasRef}
        className="ar-sp-canvas"
        style={
          photoOn && phase === 'menu'
            ? {
                transform: `scale(${photoCoverScale(photoZoom, photoTilt, window.innerWidth, window.innerHeight)}) rotate(${photoTilt}deg)`,
                filter: `brightness(${photoExposure})`,
              }
            : undefined
        }
      />
      <div className="ar-sp-speed-vignette" style={{ opacity: Math.min(1, speedFx) * 0.8 }} aria-hidden="true" />
      <div className="ar-sp-lines" style={{ opacity: Math.min(1, speedFx) }} aria-hidden="true" />
      <div className="ar-sp-vignette" data-tier={hud?.tier ?? 0} style={{ opacity: hud?.drifting ? 1 : 0 }} aria-hidden="true" />
      {showFps && hud && phase !== 'menu' && (
        <div className="ar-sp-perf" role="status" aria-label="FPS">
          <b>{hud.perf.fps} FPS</b>
          <span>{hud.perf.frameMs.toFixed(1)} ms · p95 {hud.perf.p95Ms.toFixed(1)} ms</span>
          {hud.perf.scale < 1 && <span>×{hud.perf.scale.toFixed(2)}</span>}
        </div>
      )}

      {hud?.loading && (
        <div className={`ar-sp-loading is-${hud.loading.kind}`} role="status" aria-live="polite">
          {(hud.loading.kind === 'showcase' || hud.loading.kind === 'race') && (
            <svg className="ar-sp-loading-car" viewBox="0 0 320 120" aria-hidden="true">
              <path d="M18 84 L34 62 Q40 54 58 52 L104 48 Q128 26 164 24 L206 24 Q238 26 262 48 L292 54 Q306 58 304 72 L302 84 Q301 90 294 90 L278 90 A24 24 0 0 0 232 90 L104 90 A24 24 0 0 0 58 90 L26 90 Q18 90 18 84 Z" />
              <circle cx="81" cy="90" r="17" />
              <circle cx="255" cy="90" r="17" />
            </svg>
          )}
          <div className="ar-sp-loading-row">
            {!hud.loading.failed && <LoaderCircle className="ar-sp-spin" size={20} aria-hidden="true" />}
            <span>
              {hud.loading.failed
                ? t('speed.loadFailed')
                : hud.loading.kind === 'race' || hud.loading.kind === 'online'
                  ? t('speed.loadingRace')
                  : t('speed.loadingCar', { car: t(`speed.car.${hud.loading.car}`) })}
            </span>
            {!hud.loading.failed && <b>{Math.round(hud.loading.progress * 100)}%</b>}
          </div>
          <div className="ar-sp-loading-bar" aria-hidden="true">
            <span style={{ width: `${Math.round(hud.loading.progress * 100)}%` }} />
          </div>
          {hud.loading.failed && (
            <div className="ar-sp-loading-actions">
              <button type="button" onClick={() => gameRef.current?.retryModels()}>
                <RotateCcw size={17} /> {t('speed.retryLoad')}
              </button>
              {hud.loading.kind === 'race' && (
                <button type="button" onClick={() => gameRef.current?.startAnyway()}>
                  <Play size={17} /> {t('speed.raceAnyway')}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {phase !== 'menu' && (
      <div className="ar-sp-top">
        {racing && hud && (
          <>
            {hud.mode !== 'trial' && hud.mode !== 'drift' && (
              <div className="ar-sp-place">
                <b>{hud.place}</b>
                <span>/{hud.total}</span>
              </div>
            )}
            <div className="ar-sp-lap">
              {hud.mode === 'drift' ? (
                <>
                  <div>
                    <Wind size={16} /> {t('speed.mode.drift')}
                  </div>
                  <small>{t('speed.driftLeft', { n: Math.max(0, Math.ceil(120 - hud.time)) })}</small>
                </>
              ) : (
                <>
                  <div>
                    <Flag size={16} /> {t('speed.lap', { n: hud.lap, max: hud.laps })}
                  </div>
                  <small>{fmt(hud.lapTime)}</small>
                </>
              )}
            </div>
          </>
        )}
        <span className="ar-sp-grow" />
        {onlineRacing && (
          <button type="button" className="ar-sp-on-leave-race" onClick={leaveOnline}>
            <LogOut size={18} /> {t('speed.online.leave')}
          </button>
        )}
        {racing && hud && (
          <button
            type="button"
            className="ar-sp-round"
            onClick={() => gameRef.current?.cycleCamera()}
            aria-label={`${t('speed.camera')}: ${t(`speed.camera.${hud.camera}`)}`}
            title={`${t('speed.camera')}: ${t(`speed.camera.${hud.camera}`)} (C)`}
          >
            <Video size={24} />
          </button>
        )}
        {racing && !hud?.paused && !roomSnap && (
          <button type="button" className="ar-sp-round" onClick={() => gameRef.current?.setPaused(true)} aria-label={t('hud.pause')} title={t('hud.pause')}>
            <Pause size={24} />
          </button>
        )}
        <button
          type="button"
          className="ar-sp-round"
          onClick={toggleMuted}
          aria-label={t('speed.sound')}
        >
          {muted ? <VolumeX size={24} /> : <Volume2 size={24} />}
        </button>
      </div>
      )}

      {racing && hud && (
        <>
          <svg className="ar-sp-minimap" viewBox="0 0 100 100" aria-hidden="true">
            <polyline points={hud.map.path} fill="none" stroke="rgba(255,255,255,0.9)" strokeWidth="7" strokeLinejoin="round" strokeLinecap="round" />
            <polyline points={hud.map.path} fill="none" stroke="#3a4152" strokeWidth="4.5" strokeLinejoin="round" strokeLinecap="round" />
            {hud.map.dots.map((d, i) => (
              <circle key={i} cx={d.x} cy={d.y} r={d.isPlayer ? 4.2 : 3} fill={d.color} stroke="#fff" strokeWidth={d.isPlayer ? 1.8 : 1.1} />
            ))}
          </svg>
          {/* Countdown digits only ever show during the countdown (or the
              brief GO): a stale hud must never leave a number parked in the
              middle of the race (user screenshot, 2026-12-23). */}
          {hud.count && (hud.phase === 'countdown' || hud.count === 'GO') && (
            <div className="ar-sp-count" key={hud.count}>
              {hud.count}
            </div>
          )}
          {(hud.flash || hud.flashKey) && (
            <div
              className="ar-sp-flash"
              key={hud.flashId}
              role="status"
              aria-live="polite"
              data-big={hud.flashKey.startsWith('flash:turbo') || hud.flashKey === 'flash:double' ? '1' : '0'}
            >
              {flashText(hud.flashKey, lang) ??
                (hud.flashKey
                  ? t(
                      touch
                        ? ({
                            'speed.itemFull': 'speed.itemFullTouch',
                            'speed.lesson.drive': 'speed.lesson.driveTouch',
                            'speed.lesson.item': 'speed.lesson.itemTouch',
                            'speed.lesson.drift': 'speed.lesson.driftTouch',
                            'speed.lesson.nitro': 'speed.lesson.nitroTouch',
                            'speed.lesson.stuck': 'speed.lesson.stuckTouch',
                          }[hud.flashKey] ?? hud.flashKey)
                        : hud.flashKey,
                    )
                  : hud.flash)}
            </div>
          )}
          {roomSnap && onlineFailures >= 2 && (
            <div className="ar-sp-reconnect" role="status" aria-live="polite">
              <LoaderCircle size={18} className="ar-sp-spin" /> {lang === 'vi' ? 'Mất kết nối — đang nối lại…' : 'Connection lost — reconnecting…'}
            </div>
          )}
          {hud.wrongWay && <div className="ar-sp-wrong">{t('speed.wrongWay')}</div>}
          <div
            className="ar-sp-drift"
            data-on={hud.drift.pending > 0 ? '1' : '0'}
            data-drifting={hud.drifting ? '1' : '0'}
            aria-label={t('speed.driftScore')}
          >
            <span className="ar-sp-drift-label">
              <Wind size={15} /> {t('speed.driftScore')}
              {hud.drift.mult > 1 && <em>×{hud.drift.mult}</em>}
            </span>
            <b>{hud.drift.pending.toLocaleString()}</b>
            <span className="ar-sp-drift-total">{hud.drift.total.toLocaleString()}</span>
            <span className="ar-sp-drift-grace">
              <i style={{ width: `${hud.drifting ? 100 : hud.drift.grace * 100}%` }} />
            </span>
          </div>
          {hud.drift.event && (
            <div className="ar-sp-drift-pop" key={hud.drift.event.seq} data-kind={hud.drift.event.kind} role="status">
              {hud.drift.event.kind === 'banked' ? '+' : '−'}
              {hud.drift.event.points.toLocaleString()} {t(hud.drift.event.kind === 'banked' ? 'speed.driftBanked' : 'speed.driftLost')}
            </div>
          )}
          {hud.threat && (
            <div className="ar-sp-threat" role="alert">
              <span>{t('speed.threat')} <small>{t(hud.item === 'shield' ? 'speed.threatShield' : 'speed.threatDodge')}</small></span>
              <i aria-hidden="true"><em style={{ width: `${Math.max(4, Math.min(100, ((hud.threatIn ?? 0) / 3.1) * 100))}%` }} /></i>
            </div>
          )}
          {!hud.threat && hud.hazardAhead !== null && hud.hazardAhead < 40 && (
            <div className="ar-sp-hazard" role="alert">{t('speed.hazardAhead')}</div>
          )}
          {hud.mode === 'items' && (
            <div className="ar-sp-item" data-has={hud.item ? '1' : '0'} aria-label={hud.item ? t(`speed.item.${hud.item}`) : t('speed.item.none')}>
              {hud.item ? (
                (() => {
                  const Icon = ITEM_ICON[hud.item]
                  return <Icon size={34} strokeWidth={2.4} />
                })()
              ) : (
                <Gift size={26} strokeWidth={2} />
              )}
              {hud.item && <small>{t(`speed.item.${hud.item}`)}</small>}
            </div>
          )}
          {hud.mode === 'items' && hud.item && !hud.paused && (
            <button
              type="button"
              className="ar-sp-usekey"
              aria-label={`${t(`speed.item.${hud.item}`)} — ${t('speed.itemUseKey')}`}
              title={t('speed.itemUseKey')}
              onPointerDown={(e) => {
                e.preventDefault()
                if (gameRef.current) gameRef.current.controls.touch.item = true
              }}
              onPointerUp={() => {
                if (gameRef.current) gameRef.current.controls.touch.item = false
              }}
              onPointerLeave={() => {
                if (gameRef.current) gameRef.current.controls.touch.item = false
              }}
              onPointerCancel={() => {
                if (gameRef.current) gameRef.current.controls.touch.item = false
              }}
              onLostPointerCapture={() => {
                if (gameRef.current) gameRef.current.controls.touch.item = false
              }}
              onContextMenu={(e) => e.preventDefault()}
            >
              <kbd>E</kbd>
              <span>
                {(() => {
                  const Icon = ITEM_ICON[hud.item]
                  return <Icon size={20} strokeWidth={2.6} />
                })()}
                {t(`speed.item.${hud.item}`)}
              </span>
            </button>
          )}
          {!hud.paused && (
            <button
              type="button"
              className="ar-sp-camkey"
              data-has-item={hud.mode === 'items' && hud.item ? '1' : '0'}
              onClick={() => gameRef.current?.cycleCamera()}
              aria-label={`${t('speed.cameraHint')} (C): ${t(`speed.camera.${hud.camera}`)}`}
              title={`${t('speed.cameraHint')} (C)`}
            >
              {touch ? <Video size={20} strokeWidth={2.6} /> : <kbd>C</kbd>}
              <span>{t('speed.cameraHint')}</span>
            </button>
          )}
          <div className="ar-sp-dash" aria-label={`${hud.kmh} km/h`}>
            <div className="ar-sp-speed">
              <svg className="ar-sp-arc" viewBox="0 0 120 74" aria-hidden="true">
                <path d="M 12 66 A 52 52 0 0 1 108 66" fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth="7" strokeLinecap="round" />
                <path
                  d="M 12 66 A 52 52 0 0 1 108 66"
                  fill="none"
                  stroke={hud.boosting ? '#ffd23a' : '#58b8ff'}
                  strokeWidth="7"
                  strokeLinecap="round"
                  strokeDasharray={`${Math.min(1, hud.kmh / 260) * 163.4} 163.4`}
                />
                <path
                  d="M 22 66 A 42 42 0 0 1 98 66"
                  fill="none"
                  stroke="#ff7a45"
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeDasharray={`${hud.nitro * 132} 132`}
                  opacity="0.9"
                />
              </svg>
              <Gauge size={20} />
              <span className="ar-sp-speed-num">
                <b>{hud.kmh}</b>
                <small>km/h</small>
              </span>
            </div>
            <div className="ar-sp-meters">
              <div className="ar-sp-meter is-drift" data-tier={hud.tier} data-on={hud.drifting ? '1' : '0'}>
                <i style={{ width: `${hud.drifting ? hud.charge * 100 : 0}%` }} />
                <em style={{ left: '28%' }} />
                <em style={{ left: '59%' }} />
                {hud.drifting && tierName && <span>{tierName}</span>}
              </div>
              <div className="ar-sp-meter is-nitro" data-on={hud.boosting ? '1' : '0'}>
                <i style={{ width: `${hud.nitro * 100}%` }} />
                <em style={{ left: '33.3%' }} />
                <em style={{ left: '66.6%' }} />
                <span>{hud.chain > 1 ? `${t('speed.nitro')} ×${hud.chain}` : t('speed.nitro')}</span>
              </div>
            </div>
          </div>
          {touch && !hud.paused && gameRef.current && <TouchPad controls={gameRef.current.controls} withItem={hud.mode === 'items'} itemReady={!!hud.item} />}
        </>
      )}

      {phase === 'menu' && screen === 'home' && (
        <div className={`ar-sp-home${tetOn ? ' is-tet' : ''}`}>
          {tetOn && (
            <div className="ar-sp-lanterns" aria-hidden="true">
              {Array.from({ length: 14 }, (_, i) => (
                <span key={i} className={`ar-sp-lantern is-${i % 3}`} style={{ left: `${2 + i * 7.2}%`, animationDelay: `${(i % 5) * 0.45}s` }} />
              ))}
            </div>
          )}
          <div className="ar-sp-home-top">
            <div className="ar-sp-player" aria-label={playerName}>
              <span className="ar-sp-player-avatar" aria-hidden="true">
                <Flag size={20} strokeWidth={2.6} />
              </span>
              <span className="ar-sp-player-who">
                <b>{playerName}</b>
                <small>
                  {seasonLevel != null && <>{t('speed.level', { n: seasonLevel })} · </>}
                  {gold != null ? (
                    <>
                      <Coins size={13} /> {gold.toLocaleString()}
                    </>
                  ) : (
                    <span className="ar-sp-player-note">{t('hub.guestNote')}</span>
                  )}
                </small>
              </span>
            </div>
            <span className="ar-sp-grow" />
            <button type="button" className="ar-sp-home-round" onClick={toggleMuted} aria-label={t('speed.sound')}>
              {muted ? <VolumeX size={23} /> : <Volume2 size={23} />}
            </button>
            <button type="button" className="ar-sp-to-mochiro" onClick={() => go('hub')}>
              <House size={20} strokeWidth={2.6} />
              <span>{t('speed.toMochiro')}</span>
            </button>
          </div>

          <div className="ar-sp-home-main">
            <div className="ar-sp-home-menu">
              <p className="ar-sp-home-kicker">{t('speed.home')}</p>
              <h1 className="ar-sp-home-title">
                Mochi <span>Speed</span>
              </h1>
              <p className="ar-sp-home-tag">{t('speed.tagline')}</p>
              {onboard && (
                <div className="ar-sp-onboard" role="note">
                  <b>{t('speed.onboard.title')}</b>
                  <p>{t('speed.onboard.body')}</p>
                  <div className="ar-sp-onboard-actions">
                    <button type="button" className="ar-sp-go" disabled={shopStatus === 'loading'} onClick={startOnboard}>
                      <Play size={19} fill="currentColor" /> {t('speed.onboard.start')}
                    </button>
                    <button type="button" className="ar-sp-ghost" onClick={finishOnboard}>
                      {t('speed.onboard.skip')}
                    </button>
                  </div>
                </div>
              )}
              {weekly && (
                <div className="ar-sp-weekly" role="note">
                  <span className="ar-sp-weekly-icon" aria-hidden="true"><Target size={22} strokeWidth={2.4} /></span>
                  <span className="ar-sp-weekly-text">
                    <b>{t('speed.weekly.title')}: {weeklyLabel}</b>
                    <small>
                      {weekly.claimed ? t('speed.weekly.claimed') : t('speed.weekly.reward', { n: weekly.reward })} · {t('speed.weekly.ends', { time: weeklyLeft })}
                    </small>
                  </span>
                  {!weekly.claimed && (
                    <button type="button" className="ar-sp-go ar-sp-weekly-go" disabled={shopStatus === 'loading'} onClick={startWeekly}>
                      <Play size={17} fill="currentColor" /> {t('speed.weekly.go')}
                    </button>
                  )}
                </div>
              )}
              {season && (
                <button type="button" className="ar-sp-season-strip" onClick={() => setScreen('season')}>
                  <span className="ar-sp-weekly-icon" aria-hidden="true"><CalendarDays size={22} strokeWidth={2.4} /></span>
                  <span className="ar-sp-weekly-text">
                    <b>{t('speed.season.of', { n: season.calendar.current.index })} · {seasonName(season.calendar.current.index)}</b>
                    <small>
                      {seasonRange(season.calendar.current)} · {daysLeft(season.calendar.current.end) > 0 ? t('speed.season.left', { n: daysLeft(season.calendar.current.end) }) : t('speed.season.endsToday')}
                      {season.mine ? <> · {t('speed.season.you', { rank: season.mine.rank, points: season.mine.points })}</> : null}
                      {season.claimable ? <> · {t('speed.season.claim', { n: season.claimable.gold.toLocaleString() })}</> : null}
                    </small>
                  </span>
                  <ChevronRight size={22} aria-hidden="true" />
                </button>
              )}
              {tet && (tet.active || tet.preview) && (
                <div className="ar-sp-tet-card" role="note">
                  <span className="ar-sp-weekly-icon is-tet" aria-hidden="true"><Sparkles size={22} strokeWidth={2.4} /></span>
                  <span className="ar-sp-weekly-text">
                    <b>{t('speed.tet.title')}</b>
                    <small>
                      {tet.preview
                        ? t('speed.tet.preview')
                        : `${t('speed.tet.left', { n: daysLeft(tet.endsAt) })} · ${tet.challenges.filter((c) => c.claimed).length}/3`}
                    </small>
                  </span>
                  <button type="button" className="ar-sp-go ar-sp-weekly-go" onClick={() => setScreen('season')}>
                    {t('speed.season.open')}
                  </button>
                </div>
              )}
              <nav className="ar-sp-home-nav" aria-label={t('speed.home')}>
                {menuItems.map(({ id, icon: Icon, label, tag, badge, onClick }) => (
                  <button
                    key={id}
                    type="button"
                    className={`ar-sp-home-item${id === 'quick' ? ' is-primary' : ''}`}
                    onClick={() => {
                      gameRef.current?.uiCue('click')
                      if (onClick) onClick()
                      else setScreen(id)
                    }}
                  >
                    <span className="ar-sp-home-item-icon" aria-hidden="true">
                      <Icon size={id === 'quick' ? 30 : 24} strokeWidth={2.4} />
                    </span>
                    <span className="ar-sp-home-item-text">
                      <b>{label}</b>
                      <small>{tag}</small>
                    </span>
                    {!!badge && (
                      <span className="ar-sp-home-badge" aria-label={t('speed.quests.ready', { n: badge })}>
                        {badge}
                      </span>
                    )}
                    <ChevronRight className="ar-sp-home-item-chev" size={22} aria-hidden="true" />
                  </button>
                ))}
              </nav>
            </div>
            <div className="ar-sp-home-car" aria-live="polite">
              <small>{t('speed.yourCar')}</small>
              <b>{t(`speed.car.${garage.car}`)}</b>
              <span>{t('speed.dragCar')}</span>
            </div>
          </div>
          <p className="ar-sp-credit ar-sp-home-credit">
            <a href="https://vinish.dev/free-3d-models/" target="_blank" rel="noreferrer">
              {t('speed.credit')}
            </a>
          </p>
        </div>
      )}

      {phase === 'menu' && screen === 'quick' && (
        <div className="ar-sp-panel-wrap">
          <div className="ar-sp-panel ar-sp-quick" role="dialog" aria-label={t('speed.quick')}>
            {panelHead(t('speed.quick'))}
            <div className="ar-sp-track-cards" role="radiogroup" aria-label={t('speed.track')}>
              {TRACKS_UI.map(({ id, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={trackId === id}
                  className={`ar-sp-track-card is-${id}${trackId === id ? ' is-on' : ''}`}
                  onClick={() => pickTrack(id)}
                >
                  <span className="ar-sp-track-card-icon" aria-hidden="true">
                    <Icon size={26} strokeWidth={2.4} />
                  </span>
                  <b>{t(`speed.track.${id}`)}</b>
                  <small>{t(`speed.track.${id}.tag`)}</small>
                  {trackId === id && (
                    <span className="ar-sp-track-card-check" aria-hidden="true">
                      <Check size={16} strokeWidth={3.2} />
                    </span>
                  )}
                </button>
              ))}
            </div>
            <div className="ar-sp-modes ar-sp-modes-dark" role="radiogroup" aria-label={t('speed.mode')}>
              {MODES.map(({ id, icon: Icon }) => (
                <button key={id} type="button" role="radio" aria-checked={mode === id} className={mode === id ? 'is-on' : ''} onClick={() => pickMode(id)}>
                  <Icon size={22} />
                  <b>{t(`speed.mode.${id}`)}</b>
                  <small>{t(`speed.mode.${id}.tag`)}</small>
                </button>
              ))}
            </div>
            {(mode === 'speed' || mode === 'items') && (
              <div className="ar-sp-difficulty" role="radiogroup" aria-label={t('speed.difficulty')}>
                <span className="ar-sp-difficulty-label">
                  <Gauge size={16} /> {t('speed.difficulty')}
                </span>
                {DIFFICULTIES_UI.map((d) => (
                  <button
                    key={d}
                    type="button"
                    role="radio"
                    aria-checked={difficulty === d}
                    className={difficulty === d ? 'is-on' : ''}
                    onClick={() => pickDifficulty(d)}
                  >
                    <b>{t(`speed.difficulty.${d}`)}</b>
                    <small>{t(`speed.difficulty.${d}.tag`)}</small>
                  </button>
                ))}
              </div>
            )}
            <div className="ar-sp-quick-meta">
              <span>
                <Flag size={15} /> {mode === 'drift' ? t('speed.driftMeta') : t('speed.laps', { n: 3, r: mode === 'trial' ? 1 : 6 })}
              </span>
              <span>
                <Car size={15} /> {t(`speed.car.${garage.car}`)}
              </span>
              <span>
                <Coins size={15} />{' '}
                {mode === 'trial'
                  ? t('speed.prizeTrial', { n: 300 })
                  : mode === 'drift'
                    ? t('speed.prizeDrift', { n: 300 })
                    : t('speed.prizeLine', {
                        first: racePrizeUi(1, trackId, difficulty),
                        last: racePrizeUi(6, trackId, difficulty),
                      })}
              </span>
              {mode === 'trial' && hud?.ghostTime ? (
                <span>
                  <Timer size={15} /> {t('speed.ghost')}: {fmt(hud.ghostTime)}
                </span>
              ) : null}
              {hud?.bestLap ? (
                <span>
                  <Trophy size={15} /> {t('speed.best')}: {fmt(hud.bestLap)}
                </span>
              ) : null}
              {hud?.drift.bestTotal != null ? (
                <span>
                  <Wind size={15} /> {t('speed.driftBest')}: {hud.drift.bestTotal.toLocaleString()}
                </span>
              ) : null}
            </div>
            {ghostNote && <p className="ar-sp-quick-note">{ghostNote}</p>}
            <button
              type="button"
              className="ar-sp-go ar-sp-quick-go"
              disabled={!game || shopStatus === 'loading'}
              aria-disabled={!game || shopStatus === 'loading'}
              onClick={() => startRace(mode)}
            >
              <Play size={26} fill="currentColor" /> {shopStatus === 'loading' ? t('speed.online.connecting') : t('speed.race')}
            </button>
            <button type="button" className="ar-sp-quick-garage" onClick={() => setScreen('garage')}>
              <Car size={19} /> {t('speed.garage')} · {t(`speed.car.${garage.car}`)}
            </button>
          </div>
        </div>
      )}

      {phase === 'menu' && screen === 'quests' && (
        <div className="ar-sp-panel-wrap">
          <div className="ar-sp-panel" role="dialog" aria-label={t('speed.quests')}>
            {panelHead(t('speed.quests'))}
            {!player.signedIn ? (
              <p className="ar-sp-panel-note">{t('speed.quests.guest')}</p>
            ) : !economy ? (
              <p className="ar-sp-panel-note">{economyTried ? t('speed.quests.failed') : t('speed.quests.loading')}</p>
            ) : (
              <>
                <p className="ar-sp-panel-note">
                  {t('quest.resets', {
                    time: (() => {
                      const ms = Math.max(0, new Date(economy.resetsAt).getTime() - Date.now())
                      const h = Math.floor(ms / 3600000)
                      const m = Math.floor((ms % 3600000) / 60000)
                      return h > 0 ? t('time.hm', { h, m }) : t('time.m', { m })
                    })(),
                  })}
                </p>
                <ul className="ar-sp-quests">
                  {economy.quests.map((quest) => {
                    const done = quest.progress >= quest.target
                    const pct = Math.min(100, (quest.progress / Math.max(1, quest.target)) * 100)
                    const labelN = quest.id === 'time' ? Math.round(quest.target / 60) : quest.target.toLocaleString()
                    const progressText =
                      quest.id === 'time'
                        ? `${Math.floor(quest.progress / 60)}/${Math.round(quest.target / 60)}`
                        : `${Math.min(quest.progress, quest.target).toLocaleString()}/${quest.target.toLocaleString()}`
                    return (
                      <li key={quest.id} className={quest.claimed ? 'is-claimed' : done ? 'is-done' : ''}>
                        <div className="ar-sp-quest-main">
                          <b>{t(`quest.${quest.id}`, { n: labelN })}</b>
                          <span className="ar-sp-quest-bar" aria-hidden="true">
                            <i style={{ width: `${pct}%` }} />
                          </span>
                          <small>
                            {progressText} · +{quest.reward.toLocaleString()} {t('eco.coins')}
                          </small>
                        </div>
                        {quest.claimed ? (
                          <span className="ar-sp-quest-state">
                            <Check size={17} strokeWidth={3} /> {t('quest.claimed')}
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="ar-sp-quest-claim"
                            disabled={!done || claiming === quest.id}
                            onClick={() => void claimQuest(quest.id)}
                          >
                            {done ? <Sparkles size={17} /> : <Lock size={16} />} {t('quest.claim')}
                          </button>
                        )}
                      </li>
                    )
                  })}
                </ul>
                <p className="ar-sp-panel-note">{t('quest.note')}</p>
              </>
            )}
          </div>
        </div>
      )}

      {phase === 'menu' && screen === 'settings' && (
        <div className="ar-sp-panel-wrap">
          <div className="ar-sp-panel" role="dialog" aria-label={t('speed.settings')}>
            {panelHead(t('speed.settings'))}
            <section className="ar-sp-set-group">
              <h2>{t('speed.set.quality')}</h2>
              <div className="ar-sp-seg" role="radiogroup" aria-label={t('speed.set.quality')}>
                {(['low', 'medium', 'high'] as Quality[]).map((q) => (
                  <button key={q} type="button" role="radio" aria-checked={qualityState === q} className={qualityState === q ? 'is-on' : ''} onClick={() => applyQuality(q)}>
                    {t(`set.quality.${q}`)}
                  </button>
                ))}
              </div>
              <p>{t('speed.set.qualityNote')}</p>
            </section>
            <section className="ar-sp-set-group">
              <h2>{t('speed.set.weather')}</h2>
              <div className="ar-sp-seg" role="radiogroup" aria-label={t('speed.set.weather')}>
                {(['default', 'golden', 'mist'] as WeatherVariant[]).map((w) => (
                  <button key={w} type="button" role="radio" aria-checked={weather === w} className={weather === w ? 'is-on' : ''} onClick={() => { setWeather(w); gameRef.current?.setWeatherVariant(w) }}>
                    {t(`speed.set.weather.${w}`)}
                  </button>
                ))}
              </div>
              <p>{t('speed.set.weatherNote')}</p>
            </section>
            <section className="ar-sp-set-group">
              <h2>{t('speed.set.sound')}</h2>
              <div className="ar-sp-seg ar-sp-seg-2" role="radiogroup" aria-label={t('speed.set.sound')}>
                <button type="button" role="radio" aria-checked={!muted} className={!muted ? 'is-on' : ''} onClick={() => muted && toggleMuted()}>
                  <Volume2 size={18} /> {t('speed.set.soundOn')}
                </button>
                <button type="button" role="radio" aria-checked={muted} className={muted ? 'is-on' : ''} onClick={() => !muted && toggleMuted()}>
                  <VolumeX size={18} /> {t('speed.set.soundOff')}
                </button>
              </div>
            </section>
            <section className="ar-sp-set-group">
              <div className="ar-sp-volume">
                <label htmlFor="sp-vol-music">
                  <span>{t('speed.set.music')}</span>
                  <b>{Math.round(volumes.music * 100)}%</b>
                </label>
                <input
                  id="sp-vol-music"
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(volumes.music * 100)}
                  onChange={(e) => applyVolumes(Number(e.target.value) / 100, volumes.sfx)}
                />
              </div>
              <div className="ar-sp-volume">
                <label htmlFor="sp-vol-sfx">
                  <span>{t('speed.set.sfx')}</span>
                  <b>{Math.round(volumes.sfx * 100)}%</b>
                </label>
                <input
                  id="sp-vol-sfx"
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(volumes.sfx * 100)}
                  onChange={(e) => applyVolumes(volumes.music, Number(e.target.value) / 100)}
                />
              </div>
            </section>
            <section className="ar-sp-set-group">
              <h2>{t('speed.set.camera')}</h2>
              <div className="ar-sp-seg ar-sp-seg-4" role="radiogroup" aria-label={t('speed.set.camera')}>
                {(['far', 'near', 'cockpit', 'hood'] as CameraMode[]).map((cam) => (
                  <button
                    key={cam}
                    type="button"
                    role="radio"
                    aria-checked={hud?.camera === cam}
                    className={hud?.camera === cam ? 'is-on' : ''}
                    onClick={() => gameRef.current?.setCamera(cam)}
                  >
                    {t(`speed.camera.${cam}`)}
                  </button>
                ))}
              </div>
            </section>
            <section className="ar-sp-set-group">
              <div className="ar-sp-set-row">
                <span>
                  <b>{t('speed.set.motion')}</b>
                  <small>{t('speed.set.motionNote')}</small>
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={reduceMotion}
                  aria-label={t('speed.set.motion')}
                  className={`ar-sp-switch${reduceMotion ? ' is-on' : ''}`}
                  onClick={() => applyReduceMotion(!reduceMotion)}
                >
                  <i aria-hidden="true" />
                </button>
              </div>
              <div className="ar-sp-set-row">
                <span>
                  <b>{t('speed.set.fps')}</b>
                  <small>{t('speed.set.fpsNote')}</small>
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={showFps}
                  aria-label={t('speed.set.fps')}
                  className={`ar-sp-switch${showFps ? ' is-on' : ''}`}
                  onClick={() => applyShowFps(!showFps)}
                >
                  <i aria-hidden="true" />
                </button>
              </div>
              <div className="ar-sp-set-row">
                <span>
                  <b>{t('lang.label')}</b>
                  <small>{lang === 'vi' ? 'Tiếng Việt' : 'English'}</small>
                </span>
                <div className="ar-sp-seg ar-sp-seg-lang" role="radiogroup" aria-label={t('lang.label')}>
                  <button type="button" role="radio" aria-checked={lang === 'vi'} className={lang === 'vi' ? 'is-on' : ''} onClick={() => setLang('vi')}>
                    VI
                  </button>
                  <button type="button" role="radio" aria-checked={lang === 'en'} className={lang === 'en' ? 'is-on' : ''} onClick={() => setLang('en')}>
                    EN
                  </button>
                </div>
              </div>
            </section>
            <section className="ar-sp-set-group">
              <h2>{t('speed.set.keys')}</h2>
              <ul className="ar-sp-keys">
                <li><span>{t('speed.key.steer')}</span><kbd>←</kbd><kbd>→</kbd><kbd>A</kbd><kbd>D</kbd></li>
                <li><span>{t('speed.key.drift')}</span><kbd>Space</kbd><kbd>Z</kbd></li>
                <li><span>{t('speed.key.nitro')}</span><kbd>Shift</kbd><kbd>X</kbd><kbd>W</kbd></li>
                <li><span>{t('speed.key.item')}</span><kbd>E</kbd></li>
                <li><span>{t('speed.key.camera')}</span><kbd>C</kbd></li>
                <li><span>{t('speed.key.reset')}</span><kbd>R</kbd></li>
                <li><span>{t('speed.key.pause')}</span><kbd>Esc</kbd><kbd>P</kbd></li>
                <li><span>{t('speed.key.mute')}</span><kbd>M</kbd></li>
              </ul>
              <p>{t('speed.key.touch')}</p>
            </section>
          </div>
        </div>
      )}

      {phase === 'menu' && screen === 'help' && (
        <div className="ar-sp-panel-wrap">
          <div className="ar-sp-panel" role="dialog" aria-label={t('speed.help')}>
            {panelHead(t('speed.help'))}
            <section className="ar-sp-help-group">
              <h2><Flag size={19} /> {t('speed.help.goal')}</h2>
              <p>{t('speed.help.goalBody')}</p>
              <p>{t(touch ? 'speed.tip.touch' : 'speed.tip.keys')}</p>
              {!touch && <p>{t('speed.tip.pause')}</p>}
            </section>
            <section className="ar-sp-help-group">
              <h2><Wind size={19} /> {t('speed.help.drift')}</h2>
              <p>{t('speed.tip.drift')}</p>
              <p>{t('speed.tip.nitro')}</p>
              <p>{t(touch ? 'speed.tip.cameraTouch' : 'speed.tip.camera')}</p>
            </section>
            <section className="ar-sp-help-group">
              <h2><Gift size={19} /> {t('speed.help.items')}</h2>
              <p>{t('speed.tip.items')}</p>
              <ul className="ar-sp-help-items">
                {(Object.keys(ITEM_ICON) as ItemKind[]).map((kind) => {
                  const Icon = ITEM_ICON[kind]
                  return (
                    <li key={kind}>
                      <Icon size={20} /> {t(`speed.item.${kind}`)}
                    </li>
                  )
                })}
              </ul>
            </section>
            <section className="ar-sp-help-group">
              <h2><Timer size={19} /> {t('speed.help.trial')}</h2>
              <p>{t('speed.help.trialBody')}</p>
            </section>
            <section className="ar-sp-help-group">
              <h2><Users size={19} /> {t('speed.help.online')}</h2>
              <p>{t('speed.help.onlineBody')}</p>
            </section>
            <button type="button" className="ar-sp-go" onClick={() => setScreen('quick')}>
              <Play size={24} fill="currentColor" /> {t('speed.quick')}
            </button>
          </div>
        </div>
      )}

      {garageOpen && phase === 'menu' && !photo && <p className="ar-sp-hint">{t('speed.garageHint')}</p>}
      {garageOpen && phase === 'menu' && !photo && (
        <div className="ar-sp-specs" aria-live="polite">
          <b>{t(`speed.car.${shownCar}`)}</b>
          <span className={`ar-sp-car-badge${shownCar === garage.car ? ' is-main' : ' is-preview'}`}>
            {shownCar === garage.car ? t('speed.mainCar') : t('speed.previewing')}
          </span>
          <small>{t(`speed.car.${shownCar}.tag`)}</small>
          {(() => {
            const m = mastery[shownCar]
            if (!readSession()) return <span className="ar-sp-mastery"><Medal size={14} /> {t('speed.mastery.guest')}</span>
            if (!m || m.races === 0) return <span className="ar-sp-mastery"><Medal size={14} /> {t('speed.mastery.none')}</span>
            return (
              <span className="ar-sp-mastery" aria-label={t('speed.mastery')}>
                <Medal size={14} className={`ar-sp-medal is-lv${m.level}`} /> <b>{t('speed.mastery.level', { n: m.level })}</b>{' '}
                {t('speed.mastery.stats', { races: m.races, wins: m.wins, drift: m.driftPoints.toLocaleString() })}
                <small>{m.nextAt ? t('speed.mastery.next', { points: m.points, next: m.nextAt, level: m.level + 1 }) : t('speed.mastery.max')}</small>
              </span>
            )
          })()}
          <span className="ar-sp-drive-style">{t(`speed.driveStyle.${styleOf(shownCar)}`)}</span>
          {(() => {
            const mine = CAR_DEF_BY_ID[shownCar].stats
            const main = CAR_DEF_BY_ID[garage.car].stats
            const rows: { key: string; value: number; main: number; text: string; delta: string; lo: number; hi: number; lower?: boolean }[] = [
              { key: 'top', value: mine.top * 3.6, main: main.top * 3.6, text: `${Math.round(mine.top * 3.6)} km/h`, delta: `${mine.top >= main.top ? '+' : ''}${Math.round((mine.top - main.top) * 3.6)}`, lo: 140, hi: 175 },
              { key: 'zero100', value: measureZero100(mine), main: measureZero100(main), text: `${measureZero100(mine).toFixed(2)}s`, delta: `${measureZero100(mine) >= measureZero100(main) ? '+' : ''}${(measureZero100(mine) - measureZero100(main)).toFixed(2)}s`, lo: 1.2, hi: 2.4, lower: true },
              { key: 'grip', value: mine.grip, main: main.grip, text: `×${mine.grip.toFixed(2)}`, delta: `${mine.grip >= main.grip ? '+' : ''}${(mine.grip - main.grip).toFixed(2)}`, lo: 0.9, hi: 1.2 },
              { key: 'brake', value: mine.brake ?? 42, main: main.brake ?? 42, text: `${(mine.brake ?? 42).toFixed(0)} m/s²`, delta: `${(mine.brake ?? 42) >= (main.brake ?? 42) ? '+' : ''}${((mine.brake ?? 42) - (main.brake ?? 42)).toFixed(0)}`, lo: 30, hi: 52 },
              { key: 'nitroPower', value: (mine.nitroPower ?? 1) * 30, main: (main.nitroPower ?? 1) * 30, text: `+${Math.round((mine.nitroPower ?? 1) * 30)}%`, delta: `${(mine.nitroPower ?? 1) >= (main.nitroPower ?? 1) ? '+' : ''}${Math.round(((mine.nitroPower ?? 1) - (main.nitroPower ?? 1)) * 30)}%`, lo: 20, hi: 40 },
              { key: 'drift', value: (mine.driftRetention ?? 0.965) * 100, main: (main.driftRetention ?? 0.965) * 100, text: `${Math.round((mine.driftRetention ?? 0.965) * 100)}%`, delta: `${(mine.driftRetention ?? 0.965) >= (main.driftRetention ?? 0.965) ? '+' : ''}${Math.round(((mine.driftRetention ?? 0.965) - (main.driftRetention ?? 0.965)) * 100)}%`, lo: 92, hi: 100 },
            ]
            return rows.map((r) => {
              const share = Math.max(0.04, Math.min(1, (r.value - r.lo) / (r.hi - r.lo)))
              const better = r.lower ? r.value < r.main : r.value > r.main
              const worse = r.lower ? r.value > r.main : r.value < r.main
              return (
                <span key={r.key} className="ar-sp-stat">
                  <em>{t(`speed.stat.${r.key}`)}</em>
                  <u><i style={{ width: `${Math.round((r.lower ? 1 - share : share) * 100)}%` }} /></u>
                  <b className="ar-sp-stat-num">{r.text}</b>
                  {shownCar !== garage.car && <small className={better ? 'is-better' : worse ? 'is-worse' : ''}>{r.delta}</small>}
                </span>
              )
            })
          })()}
          {shownCar !== garage.car && <small className="ar-sp-vs-main">{t('speed.vsMain', { car: t(`speed.car.${garage.car}`) })}</small>}
          <button type="button" className="ar-sp-listen" onClick={() => gameRef.current?.previewEngine(shownCar)}>
            <Volume2 size={15} /> {t('speed.listenEngine')}
          </button>
        </div>
      )}
      {garageOpen && phase === 'menu' && !photo && (
        <div className="ar-sp-garage" role="dialog" aria-label={t('speed.garage')}>
          <div className="ar-sp-garage-head">
            <h2 tabIndex={-1}>{t('speed.garage')}</h2>
            <div className="ar-sp-classes" role="tablist" aria-label={t('speed.car')}>
            {(['all', ...CAR_CLASSES] as const).map((c) => (
              <button key={c} type="button" role="tab" aria-selected={carClass === c} className={carClass === c ? 'is-on' : ''} onClick={() => setCarClass(c)}>
                {t(`speed.class.${c}`)}
              </button>
            ))}
            </div>
            <button
              type="button"
              className="ar-sp-photo-open"
              onClick={() => {
                resetPhoto()
                setPhoto(true)
              }}
            >
              <Camera size={18} /> {t('speed.photo.open')}
            </button>
            <button type="button" className="ar-sp-go" onClick={() => setScreen('home')}>
              <ArrowLeft size={20} strokeWidth={2.8} /> {t('speed.home')}
            </button>
          </div>
          <div className="ar-sp-cars" role="radiogroup" aria-label={t('speed.car')} ref={carsRef}>
            {CAR_DEFS.filter((c) => carClass === 'all' || c.class === carClass).map(({ id }) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={shownCar === id}
                aria-label={id === garage.car ? `${t(`speed.car.${id}`)} · ${t('speed.mainCar')}` : t(`speed.car.${id}`)}
                className={`${shownCar === id ? 'is-on' : ''}${id === garage.car ? ' is-main' : ''}${carOwned(id) ? '' : ' is-locked'}`}
                onClick={() => pickCar(id)}
              >
                <img
                  className="ar-sp-car-thumb"
                  src={`${import.meta.env.BASE_URL}speed/thumbs/${id}.webp?v=${THUMB_HASHES[id] ?? 'dev'}`}
                  alt=""
                  loading="lazy"
                  draggable={false}
                />
                <b>{t(`speed.car.${id}`)}</b>
                {id === garage.car && <small className="ar-sp-main-badge"><Check size={12} /> {t('speed.mainCar')}</small>}
                {(mastery[id]?.level ?? 0) > 0 && (
                  <small className="ar-sp-mastery-badge"><Medal size={12} /> Lv {mastery[id].level}</small>
                )}
                {!carOwned(id) && <small><Lock size={12} /> {carPrice(id).toLocaleString()} {t('speed.gold')}</small>}
              </button>
            ))}
          </div>
          <div className="ar-sp-offer ar-sp-select-car" role="status">
            <b>{t(`speed.car.${shownCar}`)}</b>
            {shownCar === garage.car ? (
              <>
                <small>{t('speed.mainCarNote')}</small>
                <button type="button" className="ar-sp-go" disabled>
                  <Check size={16} /> {t('speed.isMainCar')}
                </button>
              </>
            ) : carOwned(shownCar) ? (
              <>
                <small>{t('speed.previewOwnedNote', { car: t(`speed.car.${garage.car}`) })}</small>
                <button type="button" className="ar-sp-go" onClick={() => equipCar(shownCar)}>
                  {t('speed.selectCar')}
                </button>
              </>
            ) : (
              <>
                <small>{t('speed.testDriveNote', { car: t(`speed.car.${garage.car}`) })}</small>
                <button type="button" className="ar-sp-go" disabled={!readSession() || !!buying} aria-busy={!!buying} onClick={() => void buyVehicle(shownCar)}>
                  {t('speed.buyGold', { n: carPrice(shownCar).toLocaleString() })}
                </button>
                {!readSession() && <small>{t('speed.offerSigninCar')}</small>}
              </>
            )}
            {shownCar !== garage.car && (
              <button type="button" className="ar-sp-ghost ar-sp-test-drive" disabled={shopStatus === 'loading'} onClick={startTestDrive}>
                <Play size={16} fill="currentColor" /> {t('speed.testDrive')}
              </button>
            )}
            {offerNote && <small>{offerNote}</small>}
          </div>
          <div className="ar-sp-classes ar-sp-tabs" role="tablist" aria-label={t('speed.garage')}>
            {(['paint', 'livery', 'wheels', 'glow'] as const).map((tab) => (
              <button key={tab} type="button" role="tab" aria-selected={garageTab === tab} className={garageTab === tab ? 'is-on' : ''} onClick={() => setGarageTab(tab)}>
                {t(`speed.tab.${tab}`)}
              </button>
            ))}
          </div>
          {garageTab === 'paint' && (<>
          <div className="ar-sp-swatches">
            {rowLabel('paint', t('speed.paint'), paintName(shownLook.paint))}
            {PAINTS.map((c) => (
              <button key={c} type="button" aria-label={colourName(c)} title={colourName(c)} {...hoverProps('paint', colourName(c))} aria-pressed={shownLook.paint === c} className={shownLook.paint === c ? 'is-on' : ''} style={{ background: c }} onClick={() => changeGarage({ paint: c })} />
            ))}
          </div>
          <div className="ar-sp-swatches">
            {rowLabel('customPaint', t('speed.custom'), isHex(shownLook.paint) && !PAINTS.includes(shownLook.paint) ? shownLook.paint.toUpperCase() : t(`speed.style.${shownLook.finishStyle}`))}
            <input type="color" aria-label={`${t('speed.custom')} ${isHex(shownLook.paint) ? shownLook.paint.toUpperCase() : ''}`} title={isHex(shownLook.paint) ? shownLook.paint.toUpperCase() : t('speed.custom')} {...hoverProps('customPaint', isHex(shownLook.paint) ? shownLook.paint.toUpperCase() : t('speed.custom'))} className="ar-sp-colour" value={isHex(shownLook.paint) ? shownLook.paint : '#ff5c9a'} onChange={(e) => changeGarage({ paint: e.target.value })} />
            {FINISH_STYLES.map((f) => (
              <button key={f} type="button" aria-pressed={shownLook.finishStyle === f} className={`ar-sp-pill-btn${shownLook.finishStyle === f ? ' is-on' : ''}`} onClick={() => changeGarage({ finishStyle: f })}>
                {t(`speed.style.${f}`)}
              </button>
            ))}
          </div>
          <div className="ar-sp-swatches ar-sp-finishes">
            {rowLabel('finishes', t('speed.finishes'), PREMIUM_PAINTS[shownLook.paint] ? paintName(shownLook.paint) : t('speed.liv.none'))}
            {PREMIUM_IDS.map((id) => (
              <button
                key={id}
                type="button"
                aria-label={t(`speed.paint.${id}`)}
                title={t(`speed.paint.${id}`)}
                {...hoverProps('finishes', t(`speed.paint.${id}`))}
                aria-pressed={shownLook.paint === id}
                className={`${shownLook.paint === id ? 'is-on' : ''}${owned(id) ? '' : ' is-locked'}`}
                style={{ background: `linear-gradient(135deg, #fff8 0%, ${PREMIUM_PAINTS[id].colour} 45%, #000a 140%)` }}
                onClick={() => (owned(id) ? changeGarage({ paint: id }) : setOffer(offer === id ? null : id))}
              >
                {!owned(id) && <Lock size={13} />}
              </button>
            ))}
          </div>
          {offer && !offer.startsWith('car:') && (
            <div className="ar-sp-offer" role="status">
              <b>{t(`speed.paint.${offer}`)}</b>
              {shop?.catalog.paints?.[offer]?.gold != null ? (
                <button type="button" className="ar-sp-go" disabled={!readSession() || !!buying} aria-busy={!!buying} onClick={() => void buyFinish(offer)}>
                  {t('speed.buyGold', { n: (shop?.catalog.paints?.[offer]?.gold ?? 0).toLocaleString() })}
                </button>
              ) : (
                <>
                  <small>{t('speed.usdcOnly', { n: shop?.catalog.paints?.[offer]?.usdc ?? '' })}</small>
                  <button type="button" className="ar-sp-go" onClick={() => go('runner', 'shop')}>
                    {t('speed.openShop')}
                  </button>
                </>
              )}
              {!readSession() && <small>{t('speed.offerSignin')}</small>}
              {offerNote && <small>{offerNote}</small>}
            </div>
          )}
          </>)}
          {garageTab === 'wheels' && (<>
          <div className="ar-sp-swatches">
            {rowLabel('rims', t('speed.stripe'), colourName(shownLook.stripe))}
            {STRIPES.map((c) => (
              <button key={c} type="button" aria-label={colourName(c)} title={colourName(c)} {...hoverProps('rims', colourName(c))} aria-pressed={shownLook.stripe === c} className={shownLook.stripe === c ? 'is-on' : ''} style={{ background: c }} onClick={() => changeGarage({ stripe: c })} />
            ))}
          </div>
          <div className="ar-sp-swatches">
            {rowLabel('customRims', t('speed.custom'), isHex(shownLook.stripe) && !STRIPES.includes(shownLook.stripe) ? shownLook.stripe.toUpperCase() : colourName(shownLook.stripe))}
            <input type="color" aria-label={`${t('speed.custom')} ${isHex(shownLook.stripe) ? shownLook.stripe.toUpperCase() : ''}`} title={isHex(shownLook.stripe) ? shownLook.stripe.toUpperCase() : t('speed.custom')} {...hoverProps('customRims', isHex(shownLook.stripe) ? shownLook.stripe.toUpperCase() : t('speed.custom'))} className="ar-sp-colour" value={isHex(shownLook.stripe) ? shownLook.stripe : '#ffffff'} onChange={(e) => changeGarage({ stripe: e.target.value })} />
          </div>
          <div className="ar-sp-swatches">
            {rowLabel('glass', t('speed.glass'), t(`speed.glass.${shownLook.glass}`))}
            {GLASS_TINTS.map((g) => (
              <button key={g.id} type="button" aria-label={t(`speed.glass.${g.id}`)} title={t(`speed.glass.${g.id}`)} {...hoverProps('glass', t(`speed.glass.${g.id}`))} aria-pressed={shownLook.glass === g.id} className={shownLook.glass === g.id ? 'is-on' : ''} style={{ background: g.colour }} onClick={() => changeGarage({ glass: g.id })} />
            ))}
          </div>
          </>)}
          {garageTab === 'livery' && (<>
          <div className="ar-sp-swatches ar-sp-livery">
            {rowLabel('livery', t('speed.livery'), colourName(shownLook.livery.colour))}
            {STRIPE_KINDS.map((k) => (
              <button key={k} type="button" aria-pressed={shownLook.livery.stripes === k} className={`ar-sp-pill-btn${shownLook.livery.stripes === k ? ' is-on' : ''}`} onClick={() => changeGarage({ livery: { ...shownLook.livery, stripes: k } })}>
                {t(`speed.liv.${k}`)}
              </button>
            ))}
            {LIVERY_COLOURS.map((c) => (
              <button key={c} type="button" aria-label={colourName(c)} title={colourName(c)} {...hoverProps('livery', colourName(c))} aria-pressed={shownLook.livery.colour === c} className={shownLook.livery.colour === c ? 'is-on' : ''} style={{ background: c }} onClick={() => changeGarage({ livery: { ...shownLook.livery, colour: c } })} />
            ))}
            <input type="color" aria-label={`${t('speed.custom')} ${isHex(shownLook.livery.colour) ? shownLook.livery.colour.toUpperCase() : ''}`} title={isHex(shownLook.livery.colour) ? shownLook.livery.colour.toUpperCase() : t('speed.custom')} {...hoverProps('livery', isHex(shownLook.livery.colour) ? shownLook.livery.colour.toUpperCase() : t('speed.custom'))} className="ar-sp-colour" value={isHex(shownLook.livery.colour) ? shownLook.livery.colour : '#ffffff'} onChange={(e) => changeGarage({ livery: { ...shownLook.livery, colour: e.target.value } })} />
            <span className="ar-sp-number">
              <button type="button" className="ar-sp-pill-btn" aria-label={t('speed.liv.numberDown')} onClick={() => changeGarage({ livery: { ...shownLook.livery, number: shownLook.livery.number <= 0 ? 99 : shownLook.livery.number - 1 } })}>
                −
              </button>
              <b>{shownLook.livery.number > 0 ? `#${shownLook.livery.number}` : t('speed.liv.noNumber')}</b>
              <button type="button" className="ar-sp-pill-btn" aria-label={t('speed.liv.numberUp')} onClick={() => changeGarage({ livery: { ...shownLook.livery, number: shownLook.livery.number >= 99 ? 0 : shownLook.livery.number + 1 } })}>
                +
              </button>
            </span>
          </div>
          </>)}
          {garageTab === 'glow' && (
          <div className="ar-sp-swatches">
            {rowLabel('glow', t('speed.underglow'), shownLook.underglow === 'none' ? t('speed.liv.none') : colourName(shownLook.underglow))}
            {UNDERGLOWS.map((c) => (
              <button key={c} type="button" aria-label={c === 'none' ? t('speed.liv.none') : colourName(c)} title={c === 'none' ? t('speed.liv.none') : colourName(c)} {...hoverProps('glow', c === 'none' ? t('speed.liv.none') : colourName(c))} aria-pressed={shownLook.underglow === c} className={shownLook.underglow === c ? 'is-on' : ''} style={{ background: c === 'none' ? 'transparent' : c }} onClick={() => changeGarage({ underglow: c })}>
                {c === 'none' ? '∅' : ''}
              </button>
            ))}
            <input type="color" aria-label={`${t('speed.custom')} ${isHex(shownLook.underglow) ? shownLook.underglow.toUpperCase() : ''}`} title={isHex(shownLook.underglow) ? shownLook.underglow.toUpperCase() : t('speed.custom')} {...hoverProps('glow', isHex(shownLook.underglow) ? shownLook.underglow.toUpperCase() : t('speed.custom'))} className="ar-sp-colour" value={isHex(shownLook.underglow) ? shownLook.underglow : '#19e3ff'} onChange={(e) => changeGarage({ underglow: e.target.value })} />
          </div>
          )}
        </div>
      )}

      {photoOn && phase === 'menu' && (
        <div className="ar-sp-photo" role="dialog" aria-label={t('speed.photo.title')}>
          <div className="ar-sp-photo-grid" aria-hidden="true" />
          <p className="ar-sp-photo-hint">{t('speed.photo.hint')}</p>
          <div className="ar-sp-photo-bar">
            <label className="ar-sp-photo-slider">
              <span>
                {t('speed.photo.zoom')} <b>{photoZoom.toFixed(2)}×</b>
              </span>
              <input type="range" min={100} max={250} step={5} value={Math.round(photoZoom * 100)} onChange={(e) => setPhotoZoom(Number(e.target.value) / 100)} />
            </label>
            <label className="ar-sp-photo-slider">
              <span>
                {t('speed.photo.tilt')} <b>{photoTilt.toFixed(1)}°</b>
              </span>
              <input type="range" min={-8} max={8} step={0.5} value={photoTilt} onChange={(e) => setPhotoTilt(Number(e.target.value))} />
            </label>
            <label className="ar-sp-photo-slider">
              <span>
                {t('speed.photo.exposure')} <b>{Math.round(photoExposure * 100)}%</b>
              </span>
              <input type="range" min={50} max={160} step={5} value={Math.round(photoExposure * 100)} onChange={(e) => setPhotoExposure(Number(e.target.value) / 100)} />
            </label>
            <div className="ar-sp-photo-actions">
              <button type="button" className="ar-sp-photo-icon" onClick={resetPhoto} aria-label={t('speed.photo.reset')} title={t('speed.photo.reset')}>
                <RotateCcw size={18} />
              </button>
              <button type="button" className="ar-sp-photo-save" disabled={photoBusy} aria-busy={photoBusy} onClick={savePhoto}>
                <Download size={18} /> {photoBusy ? t('speed.photo.saving') : t('speed.photo.save')}
              </button>
              <button type="button" className="ar-sp-photo-icon" autoFocus onClick={() => setPhoto(false)} aria-label={t('speed.close')} title={t('speed.close')}>
                <X size={19} />
              </button>
            </div>
            {photoNote && (
              <p className={`ar-sp-photo-note${photoNote === 'failed' ? ' is-failed' : ''}`} role="status">
                {t(photoNote === 'saved' ? 'speed.photo.saved' : 'speed.photo.failed')}
              </p>
            )}
          </div>
        </div>
      )}

      {phase === 'menu' && screen === 'cup' && (
        <div className="ar-sp-panel-wrap">
          <div className="ar-sp-panel" role="dialog" aria-label={t('speed.cup')}>
            {panelHead(t('speed.cup'))}
            <p className="ar-sp-panel-note">{t('speed.cup.note')}</p>
            {CUPS.map((def) => {
              const active = cup?.cupId === def.id ? cup : null
              const best = cupBest[def.id]
              const medal = best ? cupMedal(best) : null
              return (
                <section key={def.id} className="ar-sp-cup-card" aria-label={t(`speed.cup.${def.id}`)}>
                  <h2>
                    <Medal size={20} className={medal ? `ar-sp-medal is-${medal}` : 'ar-sp-medal'} /> {t(`speed.cup.${def.id}`)}
                    {best ? <small>{t('speed.cup.best', { points: best })}</small> : null}
                  </h2>
                  <ol className="ar-sp-cup-stages">
                    {def.tracks.map((trackId2, i) => (
                      <li key={trackId2} className={active && i < active.stage ? 'is-done' : active && i === active.stage ? 'is-next' : ''}>
                        <b>{i + 1}</b> {t(`speed.track.${trackId2}`)}
                        {active && active.places[i] ? <small>#{active.places[i]}</small> : null}
                      </li>
                    ))}
                  </ol>
                  <div className="ar-sp-cup-actions">
                    <button type="button" className="ar-sp-go" disabled={shopStatus === 'loading'} onClick={() => startCup(def.id)}>
                      <Play size={19} fill="currentColor" />{' '}
                      {active ? t('speed.cup.resume', { n: active.stage + 1, points: active.points }) : t('speed.cup.start')}
                    </button>
                    {active && (
                      <button type="button" className="ar-sp-ghost" onClick={abandonCup}>
                        {t('speed.cup.abandon')}
                      </button>
                    )}
                  </div>
                </section>
              )
            })}
          </div>
        </div>
      )}

      {phase === 'menu' && screen === 'season' && (
        <div className="ar-sp-panel-wrap">
          <div className={`ar-sp-panel ar-sp-season-panel${tetOn ? ' is-tet' : ''}`} role="dialog" aria-label={t('speed.season.title')}>
            {panelHead(t('speed.season.title'))}
            {tetOn && (
              <div className="ar-sp-lanterns is-panel" aria-hidden="true">
                {Array.from({ length: 10 }, (_, i) => (
                  <span key={i} className={`ar-sp-lantern is-${i % 3}`} style={{ left: `${3 + i * 10}%`, animationDelay: `${(i % 4) * 0.5}s` }} />
                ))}
              </div>
            )}
            {!season && <p className="ar-sp-panel-note">{t('speed.sendFail')}</p>}
            {season && (
              <>
                <section className="ar-sp-season-hero">
                  <h2>{t('speed.season.of', { n: season.calendar.current.index })} · {seasonName(season.calendar.current.index)}</h2>
                  <p>
                    {seasonRange(season.calendar.current)} ·{' '}
                    {daysLeft(season.calendar.current.end) > 0 ? t('speed.season.left', { n: daysLeft(season.calendar.current.end) }) : t('speed.season.endsToday')}
                  </p>
                  <p className="ar-sp-panel-note">{t('speed.season.note')}</p>
                  {season.mine ? (
                    <p className="ar-sp-season-mine">
                      {t('speed.season.you', { rank: season.mine.rank, points: season.mine.points })}
                      <small>{t('speed.season.breakdown', { online: season.mine.online, cup: season.mine.cup, weekly: season.mine.weekly })}</small>
                    </p>
                  ) : (
                    !readSession() && <p className="ar-sp-panel-note">{t('speed.season.guest')}</p>
                  )}
                </section>

                {season.claimable && (
                  <section className="ar-sp-season-claim" role="note">
                    <p>{t('speed.season.claimable', { n: season.claimable.index, rank: season.claimable.rank, points: season.claimable.points })}</p>
                    <button type="button" className="ar-sp-go" disabled={claimingSeason} aria-busy={claimingSeason} onClick={() => void claimSeasonReward()}>
                      <Gift size={19} /> {t('speed.season.claim', { n: season.claimable.gold.toLocaleString() })}
                    </button>
                  </section>
                )}
                {seasonMsg && <p className="ar-sp-panel-note" role="status">{seasonMsg}</p>}

                <section className="ar-sp-season" aria-label={t('speed.season.title')}>
                  <h2><Trophy size={18} /> {t('speed.season.title')}</h2>
                  {season.top.length === 0 ? (
                    <p className="ar-sp-panel-note">{t('speed.season.empty')}</p>
                  ) : (
                    <ol className="ar-sp-board-list">
                      {season.top.map((r) => (
                        <li key={r.rank} className={r.you ? 'is-you' : ''}>
                          <b>{r.rank}</b>
                          <span>
                            {r.name}
                            <small className="ar-sp-season-break">{t('speed.season.breakdown', { online: r.online, cup: r.cup, weekly: r.weekly })}</small>
                          </span>
                          <small>{t('speed.season.pts', { n: r.points })}</small>
                        </li>
                      ))}
                    </ol>
                  )}
                </section>

                <section className="ar-sp-season" aria-label={t('speed.season.calendar')}>
                  <h2><CalendarDays size={18} /> {t('speed.season.calendar')}</h2>
                  <ol className="ar-sp-season-cal">
                    {season.calendar.previous && (
                      <li>
                        <small>{t('speed.season.prev')}</small>
                        <b>{t('speed.season.of', { n: season.calendar.previous.index })} · {seasonName(season.calendar.previous.index)}</b>
                        <span>{seasonRange(season.calendar.previous)}</span>
                      </li>
                    )}
                    <li className="is-current">
                      <small>{t('speed.season.current')}</small>
                      <b>{t('speed.season.of', { n: season.calendar.current.index })} · {seasonName(season.calendar.current.index)}</b>
                      <span>{seasonRange(season.calendar.current)}</span>
                    </li>
                    <li>
                      <small>{t('speed.season.next')}</small>
                      <b>{t('speed.season.of', { n: season.calendar.next.index })} · {seasonName(season.calendar.next.index)}</b>
                      <span>{seasonRange(season.calendar.next)}</span>
                    </li>
                  </ol>
                </section>

                <section className="ar-sp-season" aria-label={t('speed.season.how')}>
                  <h2><Target size={18} /> {t('speed.season.how')}</h2>
                  <ul className="ar-sp-season-how">
                    <li>{t('speed.season.how.online')}</li>
                    <li>{t('speed.season.how.cup')}</li>
                    <li>{t('speed.season.how.weekly')}</li>
                  </ul>
                </section>

                <section className="ar-sp-season" aria-label={t('speed.season.rewards')}>
                  <h2><Gift size={18} /> {t('speed.season.rewards')}</h2>
                  <ol className="ar-sp-season-rewards">
                    {season.rewards.map((r, i) => (
                      <li key={r.maxRank}>
                        <span>
                          {r.maxRank === 1
                            ? t('speed.season.reward.rank', { rank: 1 })
                            : t('speed.season.reward.range', { from: (season.rewards[i - 1]?.maxRank ?? 0) + 1, to: r.maxRank })}
                        </span>
                        <b>{r.gold.toLocaleString()} Gold</b>
                        <small><Medal size={14} /> {badgeLabel(r.badge)}</small>
                      </li>
                    ))}
                    <li>
                      <span>{t('speed.season.reward.all')}</span>
                      <b>{season.participation.gold.toLocaleString()} Gold</b>
                      <small><Medal size={14} /> {badgeLabel(season.participation.badge)}</small>
                    </li>
                  </ol>
                  {season.badges.length > 0 && (
                    <>
                      <h3 className="ar-sp-season-badges-title">{t('speed.season.badges')}</h3>
                      <ul className="ar-sp-season-badges">
                        {season.badges.map((b) => (
                          <li key={b.season}>
                            <Medal size={16} className={`ar-sp-medal is-${b.badge === 'champion' || b.badge === 'gold' ? 'gold' : b.badge === 'silver' ? 'silver' : 'bronze'}`} />
                            {t('speed.season.badgeLine', { n: Number(b.season.replace(/\D/g, '')) || b.season, rank: b.rank, badge: badgeLabel(b.badge) })}
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </section>
              </>
            )}

            {tet && (tet.active || tet.preview) && (
              <section className="ar-sp-tet" aria-label={t('speed.tet.title')}>
                <h2><Sparkles size={19} /> {t('speed.tet.title')}</h2>
                <p>
                  {t('speed.tet.range', { from: fmtDate(tet.startsAt), to: fmtDate(tet.endsAt - 86_400_000), tet: fmtDate(tet.tetDayAt) })}
                  {tet.active ? <> · {t('speed.tet.left', { n: daysLeft(tet.endsAt) })}</> : null}
                </p>
                {tet.preview && <p className="ar-sp-tet-preview">{t('speed.tet.preview')}</p>}
                <p className="ar-sp-panel-note">{t('speed.tet.note', { n: tet.completionGold })}</p>
                <ul className="ar-sp-tet-list">
                  {tet.challenges.map((c) => (
                    <li key={c.id} className={c.claimed ? 'is-done' : ''}>
                      <span>
                        <b>{tetLabel(c)}</b>
                        <small>{c.claimed ? t('speed.tet.done') : t('speed.tet.reward', { n: c.reward })}</small>
                      </span>
                      {!c.claimed && (
                        <button type="button" className="ar-sp-go ar-sp-tet-go" disabled={shopStatus === 'loading'} onClick={() => startTet(c)}>
                          <Play size={16} fill="currentColor" /> {t('speed.tet.go')}
                        </button>
                      )}
                      {c.claimed && <Check size={20} aria-hidden="true" />}
                    </li>
                  ))}
                </ul>
                {tet.completed && <p className="ar-sp-tet-completed">{t('speed.tet.completed')}</p>}
              </section>
            )}
          </div>
        </div>
      )}

      {boardOpen && phase === 'menu' && (
        <div className="ar-sp-panel-wrap">
          <div className="ar-sp-panel" role="dialog" aria-label={t('speed.board')}>
            {panelHead(t('speed.board'))}
            <div className="ar-sp-seg ar-sp-seg-5" role="tablist" aria-label={t('speed.track')}>
              {TRACKS_UI.map(({ id, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={boardTrack === id}
                  className={boardTrack === id ? 'is-on' : ''}
                  onClick={() => {
                    setBoardTrack(id)
                    loadBoard(id)
                  }}
                >
                  <Icon size={17} /> {t(`speed.track.${id}`)}
                </button>
              ))}
            </div>
            {board === 'loading' && <p className="ar-sp-panel-note">{t('speed.sending')}</p>}
            {board && board !== 'loading' && (
              <>
                {board.top.length === 0 && <p className="ar-sp-panel-note">{t('speed.boardEmpty')}</p>}
                <ol className="ar-sp-board-list">
                  {board.top.slice(0, 10).map((r) => (
                    <li key={r.rank} className={board.mine?.rank === r.rank ? 'is-you' : ''}>
                      <b>{r.rank}</b>
                      <span>{r.name}</span>
                      <small>{fmt(r.time_ms / 1000)}</small>
                      <button type="button" className="ar-sp-mini" onClick={() => void raceGhost(r.rank, r.name)} aria-label={t('speed.ghostVs', { name: r.name })} title={t('speed.ghostVs', { name: r.name })}>
                        <Timer size={17} />
                      </button>
                    </li>
                  ))}
                </ol>
                {board.mine && (
                  <p className="ar-sp-panel-note">
                    {t('speed.yours')}: #{board.mine.rank} · {fmt(board.mine.time_ms / 1000)}
                  </p>
                )}
              </>
            )}
            {board === null && (
              <>
                <p className="ar-sp-panel-note">{t('speed.sendFail')}</p>
                <button type="button" className="ar-sp-go" onClick={() => loadBoard(boardTrack)}>
                  <RotateCcw size={20} /> {t('speed.boardRetry')}
                </button>
              </>
            )}
            {ghostNote && <p className="ar-sp-panel-note">{ghostNote}</p>}
            {seasonBlock(10)}
          </div>
        </div>
      )}

      {onlineOpen && !roomSnap && phase === 'menu' && (
        <div className="ar-sp-panel-wrap">
          <div className="ar-sp-panel ar-sp-online-card" role="dialog" aria-label={t('speed.online.title')}>
            {panelHead(t('speed.online.title'))}
            <p className="ar-sp-on-sub">{t('speed.online.tagline')}</p>
            <button type="button" className="ar-sp-go ar-sp-on-quick" disabled={!!onlineBusy || onlineJoined} onClick={() => void enterRoom('quick')}>
              <Zap size={24} /> {t('speed.online.quick')}
            </button>
            <p className="ar-sp-on-quicktag">{t('speed.online.quickTag')}</p>
            <button type="button" className="ar-sp-ghost ar-sp-on-private" disabled={!!onlineBusy || onlineJoined} onClick={() => void enterRoom('create')}>
              <Users size={20} /> {t('speed.online.createPrivate')}
            </button>
            <form
              className="ar-sp-on-join"
              onSubmit={(event) => {
                event.preventDefault()
                if (joinCode.length === 6) void enterRoom('join')
              }}
            >
              <label>
                {t('speed.online.codeLabel')}
                <input
                  value={joinCode}
                  placeholder={t('speed.online.codePlaceholder')}
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  maxLength={6}
                  disabled={!!onlineBusy || onlineJoined}
                  onChange={(event) => setJoinCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
                />
              </label>
              <button type="submit" disabled={joinCode.length !== 6 || !!onlineBusy || onlineJoined}>
                {t('speed.online.join')}
              </button>
            </form>
            {(onlineBusy || onlineJoined) && (
              <p className="ar-sp-on-connecting" role="status">
                <LoaderCircle size={20} className="ar-sp-spin" /> {t('speed.online.connecting')}
              </p>
            )}
            {onlineError && (
              <p className="ar-sp-on-error" role="alert">
                {t(onlineError)}
              </p>
            )}
            <button
              type="button"
              className="ar-sp-on-leave"
              onClick={() => {
                if (roomRef.current) leaveOnline()
                else setScreen('home')
              }}
            >
              <ArrowLeft size={18} /> {onlineJoined ? t('speed.online.leave') : t('speed.toHome')}
            </button>
            {seasonBlock(5)}
          </div>
        </div>
      )}
      {roomSnap && (roomSnap.status === 'done' || (onlineOpen && roomSnap.status === 'lobby')) && (
        <OnlineLobby
          reconnecting={onlineFailures >= 2}
          drift={hud?.drift}
          earned={onlineEarned}
          room={roomSnap}
          mySeat={roomRef.current?.seat ?? null}
          inviteLink={inviteLinkFor(roomSnap.code)}
          onReady={(ready) => { gameRef.current?.uiCue(ready ? 'ready' : 'click'); onlineAction('ready', { ready }) }}
          onConfig={onlineConfig}
          onStart={() => { gameRef.current?.uiCue('click'); onlineAction('start') }}
          onChat={(kind) => { gameRef.current?.uiCue('chat'); onlineAction('chat', { kind }) }}
          onAgain={() => { gameRef.current?.uiCue('click'); onlineAction('again') }}
          onLeave={leaveOnline}
        />
      )}

      {hud?.paused && racing && !roomSnap && (
        <div className="ar-sp-menu" role="dialog" aria-modal="true" aria-label={t('pause.title')}>
          <div className="ar-sp-card">
            <h1>{t('pause.title')}</h1>
            <button type="button" className="ar-sp-go" onClick={() => gameRef.current?.setPaused(false)}>
              <Play size={22} /> {t('pause.resume')}
            </button>
            <button type="button" className="ar-sp-ghost" disabled={shopStatus === 'loading'} onClick={() => startRace(hud.mode)}>
              <RotateCcw size={18} /> {t('speed.again')}
            </button>
            <button type="button" className="ar-sp-ghost" onClick={goHome}>
              <House size={18} /> {t('speed.toHome')}
            </button>
          </div>
        </div>
      )}

      {phase === 'finished' && hud?.results && !roomSnap && (
        <div className="ar-sp-menu">
          <div className="ar-sp-card">
            <h1>{hud.mode === 'drift' ? t('speed.driftDone') : hud.mode === 'trial' ? t('speed.trialDone') : hud.place === 1 ? t('speed.win') : t('speed.finish', { place: lang === 'vi' ? `${hud.place}` : (ORDINAL[hud.place] ?? `${hud.place}`) })}</h1>
            {earned === 'guest' ? (
              <p className="ar-sp-earned">{t('speed.earnedGuest')}</p>
            ) : earned && earned !== 'failed' && earned.gold > 0 ? (
              <p className="ar-sp-earned">{t('speed.earned', { n: earned.gold.toLocaleString() })}</p>
            ) : earned && earned !== 'failed' && earned.capped ? (
              <p className="ar-sp-earned">{t('speed.earnedCap')}</p>
            ) : earned === 'failed' ? (
              <p className="ar-sp-earned">
                {t('speed.sendFail')}{' '}
                <button
                  type="button"
                  className="ar-sp-mini"
                  style={{ width: 'auto', padding: '0 12px' }}
                  onClick={() => lastFinishRef.current && void reportFinish(lastFinishRef.current)}
                >
                  {t('speed.boardRetry')}
                </button>
              </p>
            ) : null}
            {earned && earned !== 'guest' && earned !== 'failed' && earned.weeklyGold > 0 && (
              <p className="ar-sp-earned is-weekly"><Target size={15} /> {t('speed.weekly.earned', { n: earned.weeklyGold })}</p>
            )}
            {earned && earned !== 'guest' && earned !== 'failed' && earned.tetGold > 0 && (
              <p className="ar-sp-earned is-tet"><Sparkles size={15} /> {t('speed.tet.earned', { n: earned.tetGold })}{earned.tetItem ? <> · {t('speed.tet.item')}</> : null}</p>
            )}
            {earned && earned !== 'guest' && earned !== 'failed' && earned.seasonPoints > 0 && (
              <p className="ar-sp-earned is-season"><Trophy size={15} /> {t('speed.season.earned', { n: earned.seasonPoints })}</p>
            )}
            {cupResult && (
              <p className="ar-sp-earned is-cup">
                <Medal size={15} className={cupResult.done && cupMedal(cupResult.points) ? `ar-sp-medal is-${cupMedal(cupResult.points)}` : 'ar-sp-medal'} />{' '}
                {t('speed.cup.stage', { n: cupResult.stage + 1 })} · {t(cupResult.done ? 'speed.cup.total' : 'speed.cup.points', { points: cupResult.points })}
                {cupResult.done && <> · {t(`speed.cup.medal.${cupMedal(cupResult.points) ?? 'none'}`)}</>}
              </p>
            )}
            <ol className="ar-sp-results">
              {hud.results.map((r, i) => (
                <li key={`${r.place}-${r.name}-${i}`} className={r.isPlayer ? 'is-you' : ''}>
                  <b>{r.place}</b>
                  <i style={{ background: r.color }} />
                  <span>{r.isPlayer ? t('speed.you') : r.name}</span>
                  <small>{r.finished ? fmt(r.time) : '—'}</small>
                </li>
              ))}
            </ol>
            {hud.mode === 'trial' && hud.ghostTime && (
              <p className="ar-sp-sub">
                {t('speed.ghost')}: {fmt(hud.ghostTime)}
              </p>
            )}
            {hud.bestLap && (
              <p className="ar-sp-sub">
                {t('speed.best')}: {fmt(hud.bestLap)}
              </p>
            )}
            {hud.drift.total > 0 && (
              <p className="ar-sp-sub">
                <Wind size={14} /> {t('speed.driftScore')}: <b>{hud.drift.total.toLocaleString()}</b>
                {hud.drift.bestChain > 0 && (
                  <>
                    {' · '}
                    {t('speed.driftChain')}: {hud.drift.bestChain.toLocaleString()}
                  </>
                )}
                {hud.drift.newBest ? (
                  <>
                    {' · '}
                    <b>{t('speed.driftNewBest')}</b>
                  </>
                ) : (
                  hud.drift.bestTotal != null && (
                    <>
                      {' · '}
                      {t('speed.driftBest')}: {hud.drift.bestTotal.toLocaleString()}
                    </>
                  )
                )}
              </p>
            )}
            {finishedTrial && sent && (
              <p className={`ar-sp-sent is-${sent.state}`} role="status">
                {sent.state === 'sending' && t('speed.sending')}
                {sent.state === 'guest' && t('speed.guestNote')}
                {sent.state === 'failed' && t('speed.sendFail')}
                {sent.state === 'ok' && (sent.newBest ? t('speed.sentBest', { rank: sent.rank ?? 0 }) : t('speed.sentRank', { rank: sent.rank ?? 0 }))}
                {sent.state === 'failed' && (
                  <>
                    {' '}
                    <button type="button" className="ar-sp-mini" style={{ width: 'auto', padding: '0 12px' }} onClick={() => void submitRun()}>
                      {t('speed.boardRetry')}
                    </button>
                  </>
                )}
              </p>
            )}
            {cupResult && !cupResult.done && cup ? (
              <button type="button" className="ar-sp-go" disabled={shopStatus === 'loading'} onClick={() => startCupStage(cup)}>
                <Play size={22} fill="currentColor" /> {t('speed.cup.next')}: {t(`speed.track.${CUPS.find((c) => c.id === cup.cupId)?.tracks[cup.stage]}`)}
              </button>
            ) : (
              <button type="button" className="ar-sp-go" disabled={shopStatus === 'loading'} onClick={() => startRace(hud.mode)}>
                <RotateCcw size={22} /> {t('speed.again')}
              </button>
            )}
            <button type="button" className="ar-sp-ghost" onClick={() => void openShare()}>
              <Share2 size={20} /> {t('speed.share')}
            </button>
            <button type="button" className="ar-sp-ghost" onClick={goHome}>
              <House size={18} /> {t('speed.toHome')}
            </button>
          </div>
        </div>
      )}
      {shareSheet && (
        <ShareSheet
          state={shareSheet}
          text={t('speed.shareText', { result: hud?.place && (hud.results?.length ?? 1) > 1 ? `#${hud.place}` : fmt(hud?.results?.find((r) => r.isPlayer)?.time ?? 0) })}
          link="https://mochiro.xyz/#/speed"
          onToast={sayToast}
          onClose={closeShare}
        />
      )}
      {toast && (
        <div className="ar-sp-toast" role="status">
          {toast}
        </div>
      )}
    </div>
  )
}
