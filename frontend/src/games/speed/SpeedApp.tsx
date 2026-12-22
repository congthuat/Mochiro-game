// Mochi Speed: the screen around the race. The race itself runs in engine/ and talks to this
// through one callback, a few times a second.
import { useEffect, useRef, useState } from 'react'
import { Bomb, House, LoaderCircle, Lock, LogOut, Moon, Share2, Car, ListOrdered, Droplets, Flag, Gauge, Gift, Pause, Play, Rocket, RotateCcw, Shield, Timer, Trophy, Users, Video, Volume2, VolumeX, Wind, Zap, type LucideIcon } from 'lucide-react'
import { useT } from '../../lib/i18n'
import { go } from '../../hub/router'
import { readSession } from '../../lib/auth'
import { getRunnerClientId, loadRunnerName } from '../../lib/runnerApi'
import { buyShopItem, fetchShop, type ShopState } from '../../lib/shopApi'
import { fetchSpeedBoard, fetchSpeedGhost, reportSpeedRace, submitSpeedRun, type SpeedBoard } from '../../lib/speedApi'
import { SpeedGame, type Hud, type Mode } from './engine/game'
import { loadMuted } from './engine/audio'
import type { ItemKind } from './engine/items'
import { CAR_CLASSES, CAR_DEFS, DEFAULT_GARAGE, FINISH_STYLES, GLASS_TINTS, LIVERY_COLOURS, PAINTS, PREMIUM_IDS, PREMIUM_PAINTS, STRIPES, STRIPE_KINDS, UNDERGLOWS, isHex, loadGarage, type BodyId, type CarClass, type Garage } from './engine/cars'
import type { Quality } from './engine/world'
import { OnlineRoom, type Look, type RoomAction, type RoomSnapshot } from './net/online'
import { botDriverLook, cleanDriverLook, type DriverLook } from './engine/driver-look'
import { OnlineLobby } from './ui/OnlineLobby'
import { TouchPad } from './ui/TouchPad'
import { drawSpeedCard } from './ui/shareCard'
import { ShareSheet, type ShareState } from './ui/ShareSheet'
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

const fmt = (seconds: number): string => {
  const s = Math.max(0, seconds)
  const m = Math.floor(s / 60)
  return `${m}:${(s % 60).toFixed(2).padStart(5, '0')}`
}

const ITEM_ICON: Record<ItemKind, LucideIcon> = { bomb: Bomb, slick: Droplets, shield: Shield, gas: Zap, rocket: Rocket }
const MODES: { id: Mode; icon: LucideIcon }[] = [
  { id: 'speed', icon: Gauge },
  { id: 'items', icon: Gift },
  { id: 'trial', icon: Timer },
]

const TRACKS_UI: { id: string; icon: LucideIcon }[] = [
  { id: 'sakura', icon: Flag },
  { id: 'neon', icon: Zap },
  { id: 'saigon', icon: Moon },
]

const ORDINAL = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th']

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
    driver: botDriverLook(seed, index),
  }
}

/** The player's driver: their chosen hero, in the costume/accessories that hero wears, pet shotgun. */
const playerDriverLook = (shop: ShopState | null): DriverLook => {
  let hero = 'kai'
  try {
    hero = (JSON.parse(localStorage.getItem('arcrush.settings') || '{}') as { character?: string }).character ?? hero
  } catch {
    /* the default hero drives */
  }
  const slots = shop?.slots?.[hero]
  return cleanDriverLook({
    hero,
    costume: shop?.costumes?.[hero] ?? null,
    head: slots?.head ?? null,
    back: slots?.back ?? null,
    face: slots?.face ?? null,
    pet: shop?.equipped?.pet ?? null,
  })
}

const onlineErrorKey = (code: unknown): string =>
  code === 'nocode' || code === 'full' || code === 'started' ? `speed.online.err.${code}` : 'speed.online.err.network'

export default function SpeedApp() {
  const t = useT()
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
      return saved === 'items' || saved === 'trial' ? saved : 'speed'
    } catch {
      return 'speed'
    }
  })
  const [trackId, setTrackId] = useState<string>(() => {
    try {
      const saved = localStorage.getItem('mochiro.speed.track')
      return saved === 'neon' || saved === 'saigon' ? saved : 'sakura'
    } catch {
      return 'sakura'
    }
  })
  const firstTrack = useRef(trackId)
  const [garage, setGarage] = useState<Garage>(() => loadGarage())
  const [garageOpen, setGarageOpen] = useState(false)
  const carsRef = useRef<HTMLDivElement>(null)
  const [carClass, setCarClass] = useState<'all' | CarClass>('all')
  const [garageTab, setGarageTab] = useState<'paint' | 'livery' | 'wheels' | 'glow'>('paint')
  const changeGarage = (patch: Partial<Garage>) => {
    const next = { ...garage, ...patch }
    setGarage(next)
    gameRef.current?.setGarage(next)
  }
  const [shop, setShop] = useState<ShopState | null>(null)
  const [offer, setOffer] = useState<string | null>(null)
  const [offerNote, setOfferNote] = useState<string | null>(null)
  const [earned, setEarned] = useState<number | null>(null)
  const owned = (id: string): boolean => (shop?.inventory?.[id] ?? 0) > 0
  useEffect(() => {
    if (readSession()) void fetchShop(getRunnerClientId()).then(setShop)
  }, [])
  useEffect(() => {
    gameRef.current?.setDriverLook(playerDriverLook(shop))
  }, [shop])
  const buyFinish = async (id: string): Promise<void> => {
    setOfferNote(null)
    const result = await buyShopItem(getRunnerClientId(), id)
    if (result.state) {
      setShop(result.state)
      setOffer(null)
      changeGarage({ paint: id })
    } else {
      setOfferNote(result.error === 'not_enough_coins' ? t('speed.notEnough') : result.error === 'auth' ? t('speed.offerSignin') : t('hub.err.failed'))
    }
  }
  const [board, setBoard] = useState<SpeedBoard | null | 'loading'>(null)
  const [boardOpen, setBoardOpen] = useState(false)
  const [shareSheet, setShareSheet] = useState<ShareState | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [sent, setSent] = useState<{ state: 'sending' | 'guest' | 'failed' | 'ok'; rank?: number; newBest?: boolean } | null>(null)
  const [ghostNote, setGhostNote] = useState('')

  // Online room. The connection and the race live in refs (the room's callbacks
  // are captured once, when it is created); React state only mirrors the latest
  // snapshot for the lobby panel.
  const [onlineOpen, setOnlineOpen] = useState(() => roomCodeFromUrl().length === 6)
  const [joinCode, setJoinCode] = useState(() => roomCodeFromUrl())
  const [roomSnap, setRoomSnap] = useState<RoomSnapshot | null>(null)
  const [onlineBusy, setOnlineBusy] = useState<'create' | 'join' | null>(null)
  const [onlineJoined, setOnlineJoined] = useState(false)
  const [onlineError, setOnlineError] = useState<string | null>(null)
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
    const game = gameRef.current
    const connection = roomRef.current
    const mySeat = connection?.seat ?? null
    const isHost = mySeat != null && room.host === mySeat
    if (room.status === 'lobby') {
      if (prevStatusRef.current === 'done') game?.toMenu()
      startedKeyRef.current = null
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
  const handleOnlineError = (code: string, failures = 1) => {
    // Sync retries on its own; only the first failure is worth a toast.
    if (failures <= 1) onlineToast(onlineErrorKey(code))
  }
  const enterRoom = async (kind: 'create' | 'join') => {
    if (onlineBusy || roomRef.current) return
    setOnlineBusy(kind)
    setOnlineError(null)
    const room = new OnlineRoom({ onRoom: handleRoom, onError: handleOnlineError })
    roomRef.current = room
    try {
      const look: Look = { ...loadGarage(), driver: playerDriverLook(shop) }
      if (kind === 'create') await room.create(look)
      else await room.join(joinCode, look)
      setOnlineJoined(true)
      gameRef.current?.uiCue('join')
      room.startSync(() => gameRef.current?.onlineSyncState() ?? null, handleRoom)
    } catch (error) {
      roomRef.current = null
      try {
        room.leave()
      } catch {
        /* it never joined */
      }
      setOnlineError(onlineErrorKey((error as { code?: unknown; error?: unknown } | null)?.code ?? (error as { error?: unknown } | null)?.error))
    } finally {
      setOnlineBusy(null)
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
    setOnlineOpen(false)
    if (status && status !== 'lobby') gameRef.current?.toMenu()
  }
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
    void roomRef.current?.action(action, payload).catch((error: unknown) => {
      // A too-fast quick chat is not worth a toast; everything else is.
      if (action !== 'chat') onlineToast(onlineErrorKey((error as { code?: unknown } | null)?.code))
    })
  }
  const onlineConfig = (patch: { track?: string; mode?: 'speed' | 'items'; bots?: boolean }) => {
    const room = snapRef.current
    if (!room) return
    onlineAction('config', { track: room.track, mode: room.mode, bots: !!room.bots, ...patch })
  }
  const onlineRacing = !!roomSnap && (roomSnap.status === 'countdown' || roomSnap.status === 'racing')

  const openBoard = () => {
    setBoardOpen(true)
    setBoard('loading')
    const clientId = readSession() ? getRunnerClientId() : undefined
    void fetchSpeedBoard(gameRef.current?.trackId ?? trackId, clientId).then((next) => setBoard(next))
  }
  const raceGhost = async (rank: number, name: string) => {
    const found = await fetchSpeedGhost(gameRef.current?.trackId ?? trackId, rank)
    const ok = found ? gameRef.current?.setGhostRun(found.runs, found.car) : null
    setGhostNote(ok ? t('speed.ghostVs', { name }) : t('speed.noGhost'))
    if (ok) {
      pickMode('trial')
      setBoardOpen(false)
    }
  }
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
  const [touch] = useState(() => typeof window !== 'undefined' && ('ontouchstart' in window || navigator.maxTouchPoints > 0))

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const game = new SpeedGame(canvas, { quality: quality(), track: firstTrack.current, onHud: setHud, onRaceDone: (race) => {
        if (readSession()) void reportSpeedRace(getRunnerClientId(), race).then((r) => r?.gold && setEarned(r.gold))
      },
    })
    game.setGarage(loadGarage())
    game.setDriverLook(playerDriverLook(null))
    gameRef.current = game
    return () => {
      game.dispose()
      gameRef.current = null
    }
  }, [])

  const game = gameRef.current
  const finishedTrial = hud?.phase === 'finished' && hud.mode === 'trial'
  useEffect(() => {
    if (!finishedTrial) {
      setSent(null)
      return
    }
    const run = gameRef.current?.getRun()
    if (!run) return
    if (!readSession()) {
      setSent({ state: 'guest' })
      return
    }
    setSent({ state: 'sending' })
    let alive = true
    let hero: string | null = null
    try {
      hero = (JSON.parse(localStorage.getItem('arcrush.settings') || '{}') as { character?: string }).character ?? null
    } catch {
      /* no hero */
    }
    void submitSpeedRun(getRunnerClientId(), run, hero).then((r) => {
      if (alive) setSent(r.ok ? { state: 'ok', rank: r.rank, newBest: r.newBest } : { state: 'failed' })
    })
    return () => {
      alive = false
    }
  }, [finishedTrial])
  useEffect(() => {
    if (!garageOpen && !boardOpen && !onlineOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setGarageOpen(false)
      gameRef.current?.setGarageView(false)
      setBoardOpen(false)
      // Escape only closes the entry panel; leaving a joined room is a tap.
      if (!roomRef.current) setOnlineOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [garageOpen, boardOpen, onlineOpen])
  const phase = hud?.phase ?? 'menu'
  const racing = phase === 'countdown' || phase === 'racing'
  // The studio badges live bottom-right, exactly where the desktop speedometer sits.
  // While the race (or garage/board/share sheet) owns the screen, tell the page chrome
  // to step aside; the menu keeps the badges. See studio-badge.ts.
  const badgesHidden = racing || phase === 'finished' || garageOpen || boardOpen || !!shareSheet || onlineOpen
  useEffect(() => {
    if (badgesHidden) document.documentElement.dataset.badges = 'hidden'
    else delete document.documentElement.dataset.badges
    return () => {
      delete document.documentElement.dataset.badges
    }
  }, [badgesHidden])
  const speedFx = hud ? Math.max(0, Math.min(1, (hud.kmh - 110) / 110)) + (hud.boosting ? 0.35 : 0) : 0
  useEffect(() => {
    if (garageOpen) carsRef.current?.querySelector('.is-on')?.scrollIntoView({ inline: 'center', block: 'nearest' })
  }, [garageOpen, garage.car, carClass])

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

  return (
    <div className="ar-sp" data-phase={phase}>
      <canvas ref={canvasRef} className="ar-sp-canvas" />
      <div className="ar-sp-speed-vignette" style={{ opacity: Math.min(1, speedFx) * 0.8 }} aria-hidden="true" />
      <div className="ar-sp-lines" style={{ opacity: Math.min(1, speedFx) }} aria-hidden="true" />
      <div className="ar-sp-vignette" data-tier={hud?.tier ?? 0} style={{ opacity: hud?.drifting ? 1 : 0 }} aria-hidden="true" />

      <div className="ar-sp-top">
        {!racing && (
          <button type="button" className="ar-sp-pill" onClick={() => go('hub')} aria-label={t('hub.toLobby')} title={t('hub.toLobby')}>
            <House size={22} strokeWidth={2.6} /> {t('hub.lobby')}
          </button>
        )}
        {racing && hud && (
          <>
            {hud.mode !== 'trial' && (
              <div className="ar-sp-place">
                <b>{hud.place}</b>
                <span>/{hud.total}</span>
              </div>
            )}
            <div className="ar-sp-lap">
              <div>
                <Flag size={16} /> {t('speed.lap', { n: hud.lap, max: hud.laps })}
              </div>
              <small>{fmt(hud.lapTime)}</small>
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

      {racing && hud && (
        <>
          <svg className="ar-sp-minimap" viewBox="0 0 100 100" aria-hidden="true">
            <polyline points={hud.map.path} fill="none" stroke="rgba(255,255,255,0.9)" strokeWidth="7" strokeLinejoin="round" strokeLinecap="round" />
            <polyline points={hud.map.path} fill="none" stroke="#3a4152" strokeWidth="4.5" strokeLinejoin="round" strokeLinecap="round" />
            {hud.map.dots.map((d, i) => (
              <circle key={i} cx={d.x} cy={d.y} r={d.isPlayer ? 4.2 : 3} fill={d.color} stroke="#fff" strokeWidth={d.isPlayer ? 1.8 : 1.1} />
            ))}
          </svg>
          {hud.count && (
            <div className="ar-sp-count" key={hud.count}>
              {hud.count}
            </div>
          )}
          {(hud.flash || hud.flashKey) && (
            <div className="ar-sp-flash" key={hud.flashId} data-big={hud.flash.includes('TURBO') || hud.flash.includes('DOUBLE') ? '1' : '0'}>
              {hud.flashKey ? t(touch && hud.flashKey === 'speed.itemFull' ? 'speed.itemFullTouch' : hud.flashKey) : hud.flash}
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
          {hud.threat && <div className="ar-sp-threat">{t('speed.threat')}</div>}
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
          <div className="ar-sp-dash">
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

      {phase === 'menu' && !garageOpen && !onlineOpen && (
        <div className="ar-sp-menu">
          <div className="ar-sp-card">
            <h1>Mochi Speed</h1>
            <p className="ar-sp-sub">{t('speed.tagline')}</p>
            <div className="ar-sp-modes" role="radiogroup" aria-label={t('speed.mode')}>
              {MODES.map(({ id, icon: Icon }) => (
                <button key={id} type="button" role="radio" aria-checked={mode === id} className={mode === id ? 'is-on' : ''} onClick={() => pickMode(id)}>
                  <Icon size={22} />
                  <b>{t(`speed.mode.${id}`)}</b>
                  <small>{t(`speed.mode.${id}.tag`)}</small>
                </button>
              ))}
            </div>
            <div className="ar-sp-tracks" role="radiogroup" aria-label={t('speed.track')}>
              {TRACKS_UI.map(({ id, icon: Icon }) => (
                <button key={id} type="button" role="radio" aria-checked={trackId === id} className={`is-${id}${trackId === id ? ' is-on' : ''}`} onClick={() => pickTrack(id)}>
                  <Icon size={20} />
                  <b>{t(`speed.track.${id}`)}</b>
                </button>
              ))}
            </div>
            <div className="ar-sp-track">
              <span>{t(`speed.track.${hud?.track ?? trackId}`)}</span>
              <small>{t('speed.laps', { n: 3, r: mode === 'trial' ? 1 : 6 })}</small>
              {mode === 'trial' && hud?.ghostTime && (
                <small>
                  <Timer size={13} /> {t('speed.ghost')}: {fmt(hud.ghostTime)}
                </small>
              )}
              {hud?.bestLap && (
                <small>
                  <Trophy size={13} /> {t('speed.best')}: {fmt(hud.bestLap)}
                </small>
              )}
              {hud?.drift.bestTotal != null && (
                <small>
                  <Wind size={13} /> {t('speed.driftBest')}: {hud.drift.bestTotal.toLocaleString()}
                </small>
              )}
            </div>
            <ul className="ar-sp-tips">
              <li>{t(touch ? 'speed.tip.touch' : 'speed.tip.keys')}</li>
              <li>{t('speed.tip.drift')}</li>
              <li>{t('speed.tip.nitro')}</li>
              {mode === 'items' && <li>{t('speed.tip.items')}</li>}
              <li>{t(touch ? 'speed.tip.cameraTouch' : 'speed.tip.camera')}</li>
              {!touch && <li>{t('speed.tip.pause')}</li>}
            </ul>
            <button type="button" className="ar-sp-go" onClick={() => {
                setEarned(null)
                game?.begin(mode)
              }}
              disabled={!game}
            >
              {t('speed.race')}
            </button>
            <button
              type="button"
              className="ar-sp-online-btn"
              onClick={() => {
                setOnlineError(null)
                setOnlineOpen(true)
              }}
            >
              <Users size={24} /> {t('speed.online.title')}
            </button>
            <button
              type="button"
              className="ar-sp-ghost"
              onClick={() => {
                setGarageOpen(true)
                gameRef.current?.setGarageView(true)
              }}
            >
              <Car size={18} /> {t('speed.garage')}
            </button>
            <button type="button" className="ar-sp-ghost" onClick={openBoard}>
              <ListOrdered size={18} /> {t('speed.board')}
            </button>
            {ghostNote && <p className="ar-sp-sub">{ghostNote}</p>}
            <button type="button" className="ar-sp-ghost" onClick={() => go('hub')}>
              {t('hub.toLobby')}
            </button>
            <p className="ar-sp-credit">
              <a href="https://vinish.dev/free-3d-models/" target="_blank" rel="noreferrer">
                {t('speed.credit')}
              </a>
            </p>
          </div>
        </div>
      )}

      {garageOpen && phase === 'menu' && <p className="ar-sp-hint">{t('speed.garageHint')}</p>}
      {garageOpen && phase === 'menu' && (
        <div className="ar-sp-specs" aria-live="polite">
          <b>{t(`speed.car.${garage.car}`)}</b>
          <small>{t(`speed.car.${garage.car}.tag`)}</small>
          {(['top', 'accel', 'grip', 'nitroFill'] as const).map((key) => {
            const values = CAR_DEFS.map((c) => c.stats[key])
            const lo = Math.min(...values)
            const hi = Math.max(...values)
            const mine = CAR_DEFS.find((c) => c.id === garage.car)?.stats[key] ?? lo
            const share = hi === lo ? 0.6 : 0.25 + (0.75 * (mine - lo)) / (hi - lo)
            return (
              <span key={key} className="ar-sp-stat">
                <em>{t(`speed.stat.${key}`)}</em>
                <u>
                  <i style={{ width: `${Math.round(share * 100)}%` }} />
                </u>
              </span>
            )
          })}
        </div>
      )}
      {garageOpen && phase === 'menu' && (
        <div className="ar-sp-garage" role="dialog" aria-label={t('speed.garage')}>
          <div className="ar-sp-garage-head">
            <h2>{t('speed.garage')}</h2>
            <div className="ar-sp-classes" role="tablist" aria-label={t('speed.car')}>
            {(['all', ...CAR_CLASSES] as const).map((c) => (
              <button key={c} type="button" role="tab" aria-selected={carClass === c} className={carClass === c ? 'is-on' : ''} onClick={() => setCarClass(c)}>
                {t(`speed.class.${c}`)}
              </button>
            ))}
            </div>
            <button
              type="button"
              className="ar-sp-go"
              onClick={() => {
                setGarageOpen(false)
                gameRef.current?.setGarageView(false)
              }}
            >
              {t('speed.garageDone')}
            </button>
          </div>
          <div className="ar-sp-cars" role="radiogroup" aria-label={t('speed.car')} ref={carsRef}>
            {CAR_DEFS.filter((c) => carClass === 'all' || c.class === carClass).map(({ id }) => (
              <button key={id} type="button" role="radio" aria-checked={garage.car === id} className={garage.car === id ? 'is-on' : ''} onClick={() => changeGarage({ car: id as BodyId })}>
                <b>{t(`speed.car.${id}`)}</b>
              </button>
            ))}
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
            <span>{t('speed.paint')}</span>
            {PAINTS.map((c) => (
              <button key={c} type="button" aria-label={c} aria-pressed={garage.paint === c} className={garage.paint === c ? 'is-on' : ''} style={{ background: c }} onClick={() => changeGarage({ paint: c })} />
            ))}
          </div>
          <div className="ar-sp-swatches">
            <span>{t('speed.custom')}</span>
            <input type="color" aria-label={t('speed.custom')} className="ar-sp-colour" value={isHex(garage.paint) ? garage.paint : '#ff5c9a'} onChange={(e) => changeGarage({ paint: e.target.value })} />
            {FINISH_STYLES.map((f) => (
              <button key={f} type="button" aria-pressed={garage.finishStyle === f} className={`ar-sp-pill-btn${garage.finishStyle === f ? ' is-on' : ''}`} onClick={() => changeGarage({ finishStyle: f })}>
                {t(`speed.style.${f}`)}
              </button>
            ))}
          </div>
          <div className="ar-sp-swatches ar-sp-finishes">
            <span>{t('speed.finishes')}</span>
            {PREMIUM_IDS.map((id) => (
              <button
                key={id}
                type="button"
                aria-label={t(`speed.paint.${id}`)}
                title={t(`speed.paint.${id}`)}
                aria-pressed={garage.paint === id}
                className={`${garage.paint === id ? 'is-on' : ''}${owned(id) ? '' : ' is-locked'}`}
                style={{ background: `linear-gradient(135deg, #fff8 0%, ${PREMIUM_PAINTS[id].colour} 45%, #000a 140%)` }}
                onClick={() => (owned(id) ? changeGarage({ paint: id }) : setOffer(offer === id ? null : id))}
              >
                {!owned(id) && <Lock size={13} />}
              </button>
            ))}
          </div>
          {offer && (
            <div className="ar-sp-offer" role="status">
              <b>{t(`speed.paint.${offer}`)}</b>
              {shop?.catalog.paints?.[offer]?.gold != null ? (
                <button type="button" className="ar-sp-go" disabled={!readSession()} onClick={() => void buyFinish(offer)}>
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
            <span>{t('speed.stripe')}</span>
            {STRIPES.map((c) => (
              <button key={c} type="button" aria-label={c} aria-pressed={garage.stripe === c} className={garage.stripe === c ? 'is-on' : ''} style={{ background: c }} onClick={() => changeGarage({ stripe: c })} />
            ))}
          </div>
          <div className="ar-sp-swatches">
            <span>{t('speed.custom')}</span>
            <input type="color" aria-label={t('speed.custom')} className="ar-sp-colour" value={isHex(garage.stripe) ? garage.stripe : '#ffffff'} onChange={(e) => changeGarage({ stripe: e.target.value })} />
          </div>
          <div className="ar-sp-swatches">
            <span>{t('speed.glass')}</span>
            {GLASS_TINTS.map((g) => (
              <button key={g.id} type="button" aria-label={t(`speed.glass.${g.id}`)} title={t(`speed.glass.${g.id}`)} aria-pressed={garage.glass === g.id} className={garage.glass === g.id ? 'is-on' : ''} style={{ background: g.colour }} onClick={() => changeGarage({ glass: g.id })} />
            ))}
          </div>
          </>)}
          {garageTab === 'livery' && (<>
          <div className="ar-sp-swatches ar-sp-livery">
            <span>{t('speed.livery')}</span>
            {STRIPE_KINDS.map((k) => (
              <button key={k} type="button" aria-pressed={garage.livery.stripes === k} className={`ar-sp-pill-btn${garage.livery.stripes === k ? ' is-on' : ''}`} onClick={() => changeGarage({ livery: { ...garage.livery, stripes: k } })}>
                {t(`speed.liv.${k}`)}
              </button>
            ))}
            {LIVERY_COLOURS.map((c) => (
              <button key={c} type="button" aria-label={c} aria-pressed={garage.livery.colour === c} className={garage.livery.colour === c ? 'is-on' : ''} style={{ background: c }} onClick={() => changeGarage({ livery: { ...garage.livery, colour: c } })} />
            ))}
            <input type="color" aria-label={t('speed.custom')} className="ar-sp-colour" value={isHex(garage.livery.colour) ? garage.livery.colour : '#ffffff'} onChange={(e) => changeGarage({ livery: { ...garage.livery, colour: e.target.value } })} />
            <span className="ar-sp-number">
              <button type="button" className="ar-sp-pill-btn" aria-label={t('speed.liv.numberDown')} onClick={() => changeGarage({ livery: { ...garage.livery, number: garage.livery.number <= 0 ? 99 : garage.livery.number - 1 } })}>
                −
              </button>
              <b>{garage.livery.number > 0 ? `#${garage.livery.number}` : t('speed.liv.noNumber')}</b>
              <button type="button" className="ar-sp-pill-btn" aria-label={t('speed.liv.numberUp')} onClick={() => changeGarage({ livery: { ...garage.livery, number: garage.livery.number >= 99 ? 0 : garage.livery.number + 1 } })}>
                +
              </button>
            </span>
          </div>
          </>)}
          {garageTab === 'glow' && (
          <div className="ar-sp-swatches">
            <span>{t('speed.underglow')}</span>
            {UNDERGLOWS.map((c) => (
              <button key={c} type="button" aria-label={c === 'none' ? t('speed.liv.none') : c} aria-pressed={garage.underglow === c} className={garage.underglow === c ? 'is-on' : ''} style={{ background: c === 'none' ? 'transparent' : c }} onClick={() => changeGarage({ underglow: c })}>
                {c === 'none' ? '∅' : ''}
              </button>
            ))}
            <input type="color" aria-label={t('speed.custom')} className="ar-sp-colour" value={isHex(garage.underglow) ? garage.underglow : '#19e3ff'} onChange={(e) => changeGarage({ underglow: e.target.value })} />
          </div>
          )}
        </div>
      )}

      {boardOpen && phase === 'menu' && (
        <div className="ar-sp-menu">
          <div className="ar-sp-card">
            <h1>{t('speed.board')}</h1>
            <p className="ar-sp-sub">{t(`speed.track.${hud?.track ?? trackId}`)}</p>
            {board === 'loading' && <p className="ar-sp-sub">{t('speed.sending')}</p>}
            {board && board !== 'loading' && (
              <>
                {board.top.length === 0 && <p className="ar-sp-sub">{t('speed.boardEmpty')}</p>}
                <ol className="ar-sp-results ar-sp-board">
                  {board.top.slice(0, 10).map((r) => (
                    <li key={r.rank}>
                      <b>{r.rank}</b>
                      <span>{r.name}</span>
                      <small>{fmt(r.time_ms / 1000)}</small>
                      <button type="button" className="ar-sp-mini" onClick={() => void raceGhost(r.rank, r.name)} aria-label={t('speed.ghostVs', { name: r.name })} title={t('speed.ghostVs', { name: r.name })}>
                        <Timer size={16} />
                      </button>
                    </li>
                  ))}
                </ol>
                {board.mine && (
                  <p className="ar-sp-sub">
                    {t('speed.yours')}: #{board.mine.rank} · {fmt(board.mine.time_ms / 1000)}
                  </p>
                )}
              </>
            )}
            {board === null && <p className="ar-sp-sub">{t('speed.sendFail')}</p>}
            <button type="button" className="ar-sp-go" onClick={() => setBoardOpen(false)}>
              {t('speed.close')}
            </button>
          </div>
        </div>
      )}

      {onlineOpen && !roomSnap && (
        <div className="ar-sp-menu">
          <div className="ar-sp-card ar-sp-online-card" role="dialog" aria-label={t('speed.online.title')}>
            <h1>{t('speed.online.title')}</h1>
            <p className="ar-sp-on-sub">{t('speed.online.tagline')}</p>
            <button type="button" className="ar-sp-go" disabled={!!onlineBusy || onlineJoined} onClick={() => void enterRoom('create')}>
              <Users size={24} /> {t('speed.online.create')}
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
                else setOnlineOpen(false)
              }}
            >
              <LogOut size={18} /> {onlineJoined ? t('speed.online.leave') : t('speed.online.back')}
            </button>
          </div>
        </div>
      )}
      {onlineOpen && roomSnap && (roomSnap.status === 'lobby' || roomSnap.status === 'done') && (
        <OnlineLobby
          drift={hud?.drift}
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
        <div className="ar-sp-menu" role="dialog" aria-label={t('pause.title')}>
          <div className="ar-sp-card">
            <h1>{t('pause.title')}</h1>
            <button type="button" className="ar-sp-go" onClick={() => gameRef.current?.setPaused(false)}>
              <Play size={22} /> {t('pause.resume')}
            </button>
            <button type="button" className="ar-sp-ghost" onClick={() => game?.begin(hud.mode)}>
              <RotateCcw size={18} /> {t('speed.again')}
            </button>
            <button type="button" className="ar-sp-ghost" onClick={() => game?.toMenu()}>
              {t('speed.menu')}
            </button>
            <button type="button" className="ar-sp-ghost" onClick={() => go('hub')}>
              {t('hub.toLobby')}
            </button>
          </div>
        </div>
      )}

      {phase === 'finished' && hud?.results && !roomSnap && (
        <div className="ar-sp-menu">
          <div className="ar-sp-card">
            <h1>{hud.mode === 'trial' ? t('speed.trialDone') : hud.place === 1 ? t('speed.win') : t('speed.finish', { place: ORDINAL[hud.place] ?? `${hud.place}` })}</h1>
            {earned ? <p className="ar-sp-earned">{t('speed.earned', { n: earned.toLocaleString() })}</p> : null}
            <ol className="ar-sp-results">
              {hud.results.map((r) => (
                <li key={r.name} className={r.isPlayer ? 'is-you' : ''}>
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
              </p>
            )}
            <button
              type="button"
              className="ar-sp-go"
              onClick={() => {
                setEarned(null)
                game?.begin(hud.mode)
              }}
            >
              <RotateCcw size={22} /> {t('speed.again')}
            </button>
            <button type="button" className="ar-sp-ghost" onClick={() => void openShare()}>
              <Share2 size={20} /> {t('speed.share')}
            </button>
            <button type="button" className="ar-sp-ghost" onClick={() => game?.toMenu()}>
              {t('speed.menu')}
            </button>
            <button type="button" className="ar-sp-ghost" onClick={() => go('hub')}>
              {t('hub.toLobby')}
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
