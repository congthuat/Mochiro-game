// Mochiro — React shell: HUD, screens, persistence and the runner lifecycle.
import { mochiroFaviconHref } from '../runner/mochiro'
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { AuthGate } from '../components/runner/AuthGate'
import { readSession, refreshSession, signOut, type AuthAccount } from '../lib/auth'
import '../runner/ui.css'
import '../runner/home.css'
import '../runner/panels.css'
import '@fontsource-variable/fredoka'

import { Runner } from '../runner/Runner'
import { arcArtwork } from '../runner/arc'
import type { ArcBrand, GlobalStats, HudState, LeaderboardEntry, Phase, PickupEvent, PowerKind, ProgressState, RunSummary, RunnerProfile, Settings, ToastMsg } from '../runner/types'
import type { RushAction } from '../runner/input'
import { CHARACTERS, type CharacterId } from '../runner/config'
import { HitOverlay, RushHud, RushToasts, SwipeHint } from '../components/runner/RushHud'
import {
  RushGameOver,
  RushHelp,
  RushLeaderboard,
  RushLoading,
  RushMenu,
  RushPause,
  RushSettings,
  RushInstallHint,
} from '../components/runner/RushScreens'
const RushZoneBook = lazy(() => import('../components/runner/RushZoneBook').then((m) => ({ default: m.RushZoneBook })))
const RushStore = lazy(() => import('../components/runner/ShopPanel').then((m) => ({ default: m.RushStore })))
import type { TrailId, PetId } from '../runner/looks'
import { installErrorReporting, setAnalyticsEnabled, track } from '../lib/analytics'
import { fetchGhostData, fetchGifts, type GhostData } from '../lib/socialApi'
import { readGhostChoice, writeGhostChoice, type GhostChoice } from '../lib/ghostChoice'
const GiftModal = lazy(() => import('../components/runner/GiftModal').then((m) => ({ default: m.GiftModal })))
import { claimReward, fetchProgress, type ClaimRequest, type ProgressGain, type ProgressState as RewardsState, type Reward } from '../lib/progressApi'
import { buyShopItem, equipLook, fetchShop, saveLoadout, wearCostume, wearPiece, type BoostId, type LookId, type LookSlot, type ShopState } from '../lib/shopApi'
import {
  fetchRunnerLeaderboard,
  fetchPendingRun,
  fetchRunnerProfile,
  getRunnerClientId,
  loadRunnerName,
  checkRunnerName,
  type NameState,
  saveRunnerProfile,
  storeRunnerName,
  startRunnerTicket,
  submitRunnerRun,
  SubmitError,
  addPendingRun,
  bumpPendingRun,
  loadPendingRuns,
  removePendingRun,
  type PendingRun,
  type SubmitResult,
  type OffBoardReason,
  cachedEconomy,
  economyAction,
  fetchEconomy,
  type BoardScope,
  type EconomyAction,
  type EconomyState,
  type SeasonInfo,
  captureInviteCode,
  forgetInviteCode,
  lookupInvite,
  inviteLink,
} from '../lib/runnerApi'
import { getLang, translate } from '../lib/i18n'
import { go, routeArg } from '../hub/router'
import { drawShareCard } from '../lib/shareCard'
import { RushShareSheet, type ShareSheetState } from '../components/runner/RushShare'
import { setupPwa, type PwaInstall } from '../lib/pwa'
import {
  RushAchievements,
  RushInvite,
  RushDaily,
  RushQuests,
  TutorialCoach,
  heroUnlocked,
  nextCoachStep,
  type CoachStep,
  type EcoNote,
} from '../components/runner/RushEconomy'
const RushWallet = lazy(() => import('../components/runner/RushWallet').then((m) => ({ default: m.RushWallet })))
const RushBadges = lazy(() => import('../components/runner/RushBadges').then((m) => ({ default: m.RushBadges })))
import { RaceHud, RaceLobby, RaceRecap, RaceResult, raceDisplayName } from '../components/runner/RushRace'
import {
  RaceClient,
  clearPendingMatch,
  createPrivateRoom,
  fetchMatch,
  fetchRaceStats,
  idleRace,
  loadPendingMatch,
  raceAvailable,
  takeRaceLink,
  type RaceHandlers,
  type RaceStanding,
  type RaceStatus,
} from '../runner/race'

const SETTINGS_KEY = 'arcrush.settings'
const BEST_KEY = 'arcrush.best'
const TUTORIAL_KEY = 'mochiro.tutorialDone'

function tutorialDone(): boolean {
  try {
    return window.localStorage.getItem(TUTORIAL_KEY) === '1'
  } catch {
    return true
  }
}

function markTutorialDone(): void {
  try {
    window.localStorage.setItem(TUTORIAL_KEY, '1')
  } catch {
    /* storage unavailable */
  }
}

const DEFAULT_SETTINGS: Settings = {
  character: 'kai',
  difficulty: 'normal',
  master: 0.85,
  music: 0.5,
  sfx: 0.85,
  quality: 'auto',
  shake: true,
  showFps: false,
  haptics: true,
  leftHanded: false,
  // Starts from the device's own accessibility setting.
  reduceMotion: typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true,
  analytics: true,
}

function loadSettings(): Settings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY)
    if (!raw) return DEFAULT_SETTINGS
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) }
  } catch {
    return DEFAULT_SETTINGS
  }
}

function storeSettings(settings: Settings): void {
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
  } catch {
    /* storage unavailable */
  }
}

function loadBest(): number {
  if (typeof window === 'undefined') return 0
  try {
    return Number(window.localStorage.getItem(BEST_KEY) ?? 0) || 0
  } catch {
    return 0
  }
}

function storeBest(value: number): void {
  try {
    window.localStorage.setItem(BEST_KEY, String(Math.floor(value)))
  } catch {
    /* storage unavailable */
  }
}

type Panel = 'none' | 'race' | 'settings' | 'help' | 'board' | 'auth' | 'shop' | 'quests' | 'daily' | 'achievements' | 'invite' | 'install' | 'wallet' | 'badges' | 'book'

/**
 * Dev-server only: the browser checks in `scripts/` drive the menu and the run without a
 * real wallet or Google account, so they set `arcrush.guest = 1`. A production build
 * drops this branch entirely — players always meet the sign-in gate.
 */
function devBypass(): boolean {
  if (!import.meta.env.DEV) return false
  try {
    return window.localStorage.getItem('arcrush.guest') === '1'
  } catch {
    return false
  }
}


/** Where the finished run's trip to the board stands, as the game-over screen tells it. */
type SubmitState = 'idle' | 'sending' | 'done' | 'queued' | 'rate' | 'auth' | 'rejected' | 'duplicate'

/** App-side toasts count down from -1 so they never share an id with the runner's (1, 2, 3…). */
let appToastSeq = 0
const nextAppToastId = () => -++appToastSeq

export default function RushApp() {
  const containerRef = useRef<HTMLDivElement>(null)
  const runnerRef = useRef<Runner | null>(null)

  const [phase, setPhase] = useState<Phase>('boot')
  const [progress, setProgress] = useState<ProgressState>({ pct: 0.06, label: translate('load.boot') })
  const [hud, setHud] = useState<HudState | null>(null)
  const [toasts, setToasts] = useState<ToastMsg[]>([])
  const [pickup, setPickup] = useState<PickupEvent | null>(null)
  const [summary, setSummary] = useState<RunSummary | null>(null)
  const [panel, setPanel] = useState<Panel>('none')
  // Opened from the lobby's Wardrobe or Shop button: that screen opens as soon as the menu is up (the daily gift waits),
  // and closing it sends the player back to the lobby.
  const lobbyArg = useRef<'shop' | 'wardrobe' | null>(((): 'shop' | 'wardrobe' | null => {
    const arg = routeArg()
    return arg === 'shop' || arg === 'wardrobe' ? arg : null
  })())
  const lobbyOpen = useRef(false)
  const [settings, setSettings] = useState<Settings>(loadSettings)
  const [name, setName] = useState<string>(() => loadRunnerName())
  // A name that is already someone else's is never written. The check runs on every
  // keystroke (debounced) and gates the save, so the stored profile always holds a name
  // that was free at the moment it was taken.
  const [nameState, setNameState] = useState<NameState>('ok')
  const nameTouched = useRef(false)
  const handleNameChange = useCallback((value: string) => {
    nameTouched.current = true
    setName(value)
  }, [])
  const [brand, setBrand] = useState<ArcBrand | null>(null)
  const [profile, setProfile] = useState<RunnerProfile | null>(null)
  const [entries, setEntries] = useState<LeaderboardEntry[]>([])
  /** Which board `entries` holds — the all-time list refreshes in the background too. */
  const [entriesScope, setEntriesScope] = useState<BoardScope | null>(null)
  const [stats, setStats] = useState<GlobalStats | null>(null)
  const [submitState, setSubmitState] = useState<SubmitState>('idle')
  const [inReview, setInReview] = useState(false)
  const [rank, setRank] = useState<number | null>(null)
  const [hitCount, setHitCount] = useState(0)
  const [hintSeen, setHintSeen] = useState(false)
  const [fatal, setFatal] = useState<string | null>(null)
  // Sign-in gate: playing needs an account (wallet or Google). There is no guest mode —
  // every run is tied to a player, so the board, the bank and the shop are one ledger.
  const [account, setAccount] = useState<AuthAccount | null>(() => readSession()?.account ?? null)
  const [gated, setGated] = useState<boolean>(() => !readSession() && !devBypass())
  const [isTouch] = useState<boolean>(
    () =>
      typeof window !== 'undefined' &&
      ('ontouchstart' in window || (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0))
  )

  const settingsRef = useRef(settings)
  const nameRef = useRef(name)
  const phaseRef = useRef<Phase>('boot')
  const panelRef = useRef<Panel>('none')
  const clientIdRef = useRef('')
  // The server's stamp on the run in progress; spent by the result post(s).
  const ticketRef = useRef<Promise<string | null>>(Promise.resolve(null))
  const [offBoard, setOffBoard] = useState<OffBoardReason>(null)
  const bestRef = useRef(loadBest())

  // ---- meta progression (wallet, shop, daily, quests, season) ----
  const [economy, setEconomy] = useState<EconomyState | null>(() =>
    typeof window === 'undefined' ? null : cachedEconomy(getRunnerClientId())
  )
  const [ecoBusy, setEcoBusy] = useState<string | null>(null)
  const [ecoNote, setEcoNote] = useState<EcoNote>(null)
  const [banked, setBanked] = useState<number | null>(null)
  const [bankInfo, setBankInfo] = useState<{ earned: number | null; capReached: boolean; capError: boolean }>({
    earned: null,
    capReached: false,
    capError: false,
  })
  const dailyOffered = useRef(false)
  const [boardScope, setBoardScope] = useState<BoardScope>('week')
  // The board of runs played without any shop boost is the main one; "all" is one tap away.
  const [pendingScore, setPendingScore] = useState<number | null>(null)
  // ---- the shop: boosts, looks, loadout ----
  const [shop, setShop] = useState<ShopState | null>(null)
  const shopRef = useRef<ShopState | null>(null)
  shopRef.current = shop
  /** A shop item the player is paying for in USDC; the wallet opens on its confirmation. */
  const [walletItem, setWalletItem] = useState<{ id: string; usdc: string } | null>(null)
  const [season, setSeason] = useState<SeasonInfo | null>(null)
  // ---- progression: the season track, hero mastery, collections, the community goal ----
  const [rewards, setRewards] = useState<RewardsState | null>(null)
  /** The shop item being given away, and how many gifts wait in the inbox. */
  const [giftItem, setGiftItem] = useState<string | null>(null)
  const [giftCount, setGiftCount] = useState(0)
  /** The ghost raced in solo runs, and its recorded run (fetched ahead so starting stays instant). */
  const [ghostChoice, setGhostChoice] = useState<GhostChoice | null>(readGhostChoice)
  const ghostDataRef = useRef<GhostData | null>(null)
  const [rewardsBusy, setRewardsBusy] = useState<string | null>(null)
  const [rewardsNote, setRewardsNote] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null)
  /** What the run that just ended earned: experience and level-ups. */
  const [gain, setGain] = useState<ProgressGain | null>(null)
  const [coach, setCoach] = useState<CoachStep | null>(null)
  const [shareSheet, setShareSheet] = useState<ShareSheetState | null>(null)
  const [shareMeta, setShareMeta] = useState<{ text: string; link: string }>({ text: '', link: 'https://mochiro.xyz' })
  const sharing = shareSheet?.status === 'making'
  const [inviteFrom, setInviteFrom] = useState<{ name: string; welcome: number } | null>(null)
  const [pwa, setPwa] = useState<PwaInstall | null>(null)
  const inviteTried = useRef<string | null>(null)

  // ---- live race ----
  const raceRef = useRef<RaceClient | null>(null)
  const [race, setRace] = useState<RaceStatus>(idleRace)
  const raceStageRef = useRef(race.stage)
  raceStageRef.current = race.stage
  const [raceCreating, setRaceCreating] = useState(false)
  const [watching, setWatching] = useState<string | null>(null)
  const [raceWins, setRaceWins] = useState<number | null>(null)
  const [recap, setRecap] = useState<{ standings: RaceStanding[]; reward: RaceStatus['reward']; won: boolean } | null>(null)
  const raceGoTimer = useRef(0)
  /** A ?race=CODE invite the page was opened with, joined once the menu is up. */
  const raceLink = useRef<string | null>(typeof window === 'undefined' ? null : takeRaceLink())

  settingsRef.current = settings
  const economyRef = useRef<EconomyState | null>(null)
  economyRef.current = economy
  nameRef.current = name
  phaseRef.current = phase
  panelRef.current = panel

  // Exposed on <html> so page chrome outside React (the studio badge) can step aside
  // while a run is on screen and the touch controls own the bottom corners.
  useEffect(() => {
    document.documentElement.dataset.phase = phase
  }, [phase])

  const pushToast = useCallback((toast: ToastMsg) => {
    setToasts((prev) => [...prev.slice(-2), toast])
    window.setTimeout(() => setToasts((prev) => prev.filter((item) => item.id !== toast.id)), 2400)
  }, [])

  // ------------------------------------------------------- run delivery --
  // Every finished run is written to the device first and only then sent, so a dropped
  // connection, a server hiccup or a reload never loses its coins. The game-over screen
  // retries the run on screen a few times; anything still unsent goes out later, when
  // the browser is back online, the tab returns, the player signs in or the app opens.
  /** The run the game-over screen is reporting on; a newer run takes the screen over. */
  const liveRunRef = useRef<string | null>(null)
  /** Runs with a request in flight, so the background flush never doubles one up. */
  const inFlight = useRef(new Set<string>())

  const refreshAfterBank = useCallback((clientId: string) => {
    void fetchEconomy(clientId).then((state) => {
      if (state) setEconomy(state)
    })
    void fetchRunnerLeaderboard()
      .then((board) => {
        setEntries(board.entries)
        setEntriesScope('all')
        setStats(board.stats)
      })
      .catch(() => undefined)
  }, [])

  const deliver = useCallback(
    async (item: PendingRun): Promise<{ ok: true; response: SubmitResult } | { ok: false; error: SubmitError }> => {
      inFlight.current.add(item.id)
      try {
        const response = await submitRunnerRun(item.clientId, item.name, item.run, item.ticket)
        removePendingRun(item.clientId, item.id)
        return { ok: true, response }
      } catch (issue) {
        const error = issue instanceof SubmitError ? issue : new SubmitError('network', 0, null)
        // 409 "already counted" and 422 "implausible" will never succeed: drop them.
        if (error.kind === 'rejected') removePendingRun(item.clientId, item.id)
        else bumpPendingRun(item.clientId, item.id)
        return { ok: false, error }
      } finally {
        inFlight.current.delete(item.id)
      }
    },
    []
  )

  /** Sends whatever is still waiting on this device, oldest first. Quiet unless it lands. */
  const flushPending = useCallback(async () => {
    const clientId = clientIdRef.current || getRunnerClientId()
    if (!readSession() || (typeof navigator !== 'undefined' && navigator.onLine === false)) return
    let landed = 0
    for (const item of loadPendingRuns(clientId)) {
      if (inFlight.current.has(item.id) || item.id === liveRunRef.current) continue
      const outcome = await deliver(item)
      if (outcome.ok) landed += 1
      else if (outcome.error.kind !== 'rejected') break // still offline or signed out: try later
    }
    if (landed > 0) {
      pushToast({ id: nextAppToastId(), kind: 'good', text: translate('over.sentLater') })
      refreshAfterBank(clientId)
    }
  }, [deliver, pushToast, refreshAfterBank])
  const flushRef = useRef(flushPending)
  flushRef.current = flushPending

  /** The game-over screen's own send: a few quick retries, then hand it to the queue. */
  const sendLiveRun = useCallback(
    async (item: PendingRun, summaryCoins: number) => {
      liveRunRef.current = item.id
      setSubmitState('sending')
      const waits = [1500, 4000, 9000]
      for (let attempt = 0; ; attempt++) {
        const outcome = await deliver(item)
        if (liveRunRef.current !== item.id) return
        if (outcome.ok) {
          const response = outcome.response
          if (response.profile) setProfile(response.profile)
          setRank(response.rank)
          setOffBoard(response.offBoard)
          setInReview(response.review)
          setGain(response.progress)
          // Coins from a run the server stamped go straight into the wallet.
          setBanked(response.banked ?? (response.offBoard === 'unverified' ? 0 : summaryCoins))
          setBankInfo({ earned: response.earned, capReached: response.capReached, capError: response.capError })
          setSubmitState('done')
          liveRunRef.current = null
          refreshAfterBank(item.clientId)
          void refreshRewardsRef.current()
          void loadGhostRef.current(readGhostChoice())
          void flushRef.current()
          return
        }
        const { kind, status } = outcome.error
        if (kind === 'rejected') {
          setSubmitState(status === 409 ? 'duplicate' : 'rejected')
          liveRunRef.current = null
          return
        }
        if (kind === 'auth') {
          setSubmitState('auth')
          liveRunRef.current = null
          return
        }
        if (attempt >= waits.length) {
          setSubmitState('queued')
          liveRunRef.current = null
          return
        }
        setSubmitState(kind === 'rate' ? 'rate' : 'sending')
        await new Promise((resolve) => window.setTimeout(resolve, waits[attempt] * (kind === 'rate' ? 2 : 1)))
        if (liveRunRef.current !== item.id) return
      }
    },
    [deliver, refreshAfterBank]
  )
  const sendLiveRef = useRef(sendLiveRun)
  sendLiveRef.current = sendLiveRun

  /** "Send now" on the game-over screen: everything waiting, immediately. */
  const resendNow = useCallback(() => {
    setSubmitState('sending')
    void flushRef.current().then(() => {
      const left = loadPendingRuns(clientIdRef.current || getRunnerClientId()).length
      setSubmitState(left === 0 ? 'done' : 'queued')
    })
  }, [])

  useEffect(() => {
    const kick = () => {
      if (document.visibilityState === 'visible') void flushRef.current()
    }
    window.addEventListener('online', kick)
    document.addEventListener('visibilitychange', kick)
    const first = window.setTimeout(kick, 2500)
    return () => {
      window.removeEventListener('online', kick)
      document.removeEventListener('visibilitychange', kick)
      window.clearTimeout(first)
    }
  }, [])

  // A sign-in (or a different account) is the moment a run held for "auth" can go out.
  useEffect(() => {
    if (account) void flushRef.current()
  }, [account])

  // Re-check the stored session against the server (it may have expired).
  useEffect(() => {
    if (!readSession()) return
    let cancelled = false
    void refreshSession().then((session) => {
      if (cancelled) return
      if (session.authenticated && session.account) setAccount(session.account)
      else {
        setAccount(null)
        setGated(true)
      }
    })
    return () => {
      cancelled = true
    }
  }, [])

  // --------------------------------------------------------------- backend --
  useEffect(() => {
    document.title = 'Mochiro — endless runner'
    // index.html ships a generic icon; the mark is vector, so the tab icon is built
    // from the very same source as the logo in the header.
    const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
    if (icon) {
      icon.type = 'image/svg+xml'
      icon.href = mochiroFaviconHref()
    }
    const clientId = getRunnerClientId()
    clientIdRef.current = clientId
    let cancelled = false
    setEconomy(cachedEconomy(clientId))
    void fetchEconomy(clientId).then((state) => {
      if (!cancelled && state) setEconomy(state)
    })

    const load = async () => {
      try {
        const [existing, board] = await Promise.all([fetchRunnerProfile(clientId), fetchRunnerLeaderboard()])
        if (cancelled) return
        if (board) {
          setEntries(board.entries)
          setEntriesScope('all')
          setStats(board.stats)
        }
        if (existing) {
          setProfile(existing)
          // The profile is the account's own name, so it wins — unless the player has
          // already started typing, in which case their edit is the newer intent.
          if (!nameTouched.current) setName(existing.name)
        } else {
          void saveRunnerProfile(clientId, nameRef.current).then((created) => {
            if (!cancelled && created) setProfile(created)
          })
        }
      } catch {
        /* the game runs fine offline — scores stay local */
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [account])

  // ------------------------------------------------------ invites + install --
  // A visitor who came in on someone's link sees who invited them, and the link is kept
  // until they sign in, when the invite is accepted on their behalf.
  useEffect(() => {
    const code = captureInviteCode()
    if (code && !readSession()) {
      void lookupInvite(code).then((info) => {
        if (info) setInviteFrom({ name: info.name, welcome: info.welcome })
        else forgetInviteCode()
      })
    }
    return setupPwa(setPwa)
  }, [])

  useEffect(() => {
    if (!account || !economy?.invite?.canJoin) return
    const code = captureInviteCode()
    if (!code || inviteTried.current === `${account.address}:${code}`) return
    if (economy.invite.code && economy.invite.code === code) {
      forgetInviteCode()
      return
    }
    inviteTried.current = `${account.address}:${code}`
    const clientId = clientIdRef.current || getRunnerClientId()
    void economyAction(clientId, { kind: 'invite', code }).then((outcome) => {
      if (outcome.state) setEconomy(outcome.state)
      if (outcome.error === 'offline') return
      forgetInviteCode()
      setInviteFrom(null)
      const by = outcome.state?.invite?.mine?.by
      if (outcome.ok && by) {
        pushToast({ id: nextAppToastId(), kind: 'good', text: translate('invite.joinedToast', undefined, { name: by }) })
      }
    })
  }, [account, economy, pushToast])

  // ------------------------------------------------------------------ game --
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    let runner: Runner | null = null
    try {
      runner = new Runner(container, settingsRef.current, bestRef.current)
    } catch (error) {
      console.error('[arcrush] renderer init failed', error)
      setFatal(translate('fatal.webgl'))
      return
    }
    runnerRef.current = runner

    const offs = [
      runner.events.on('phase', (next) => {
        phaseRef.current = next
        setPhase(next)
        if (next === 'menu') {
          setSummary(null)
          setRank(null)
          setSubmitState('idle')
          setPanel('none')
          liveRunRef.current = null
        }
      }),
      runner.events.on('progress', (state) => setProgress(state)),
      runner.events.on('hud', (state) => setHud(state)),
      runner.events.on('toast', (toast) => pushToast(toast)),
      runner.events.on('pickup', (event) => setPickup(event)),
      runner.events.on('brand', (value) => setBrand(value)),
      runner.events.on('damage', () => setHitCount((count) => count + 1)),
      // Live race: this runner crashed, or (spectating) saw the leader go through something.
      runner.events.on('raceOut', (out) => raceRef.current?.sendOut(out.distance)),
      runner.events.on('raceStrike', (strike) => raceRef.current?.sendStrike(strike.id, strike.at, strike.kind)),
      runner.events.on('action', (action) =>
        setCoach((step) => (step && step !== 'done' ? nextCoachStep(step, action) : step))
      ),
      runner.events.on('pauseKey', () => {
        if (panelRef.current !== 'none') {
          setPanel('none')
          return
        }
        const current = runnerRef.current
        if (!current) return
        if (phaseRef.current === 'playing') current.pause()
        else if (phaseRef.current === 'paused') current.resume()
      }),
      runner.events.on('result', (result) => {
        setSummary(result)
        setPanel('none')
        if (result.record) storeBest(result.score)
        track('run_end', {
          score: Math.round(result.score),
          distance: Math.round(result.distance),
          coins: result.coins,
          seconds: Math.round(result.duration),
          hero: settingsRef.current.character,
          mode: result.difficulty,
          record: result.record === true,
        })
        setSubmitState('sending')
        setInReview(false)
        const clientId = clientIdRef.current || getRunnerClientId()
        const runName = nameRef.current
        void ticketRef.current.then((ticket) => {
          const item = addPendingRun({ clientId, name: runName, ticket, run: {
          score: result.score,
          coins: result.coins,
          distance_m: result.distance,
          // Stored in world units per second, like distance_m is stored in metres.
          // It used to be converted to km/h here *and* by formatSpeed on the way out,
          // so the board advertised 842 km/h for a person on foot.
          top_speed: Math.round(result.topSpeed),
          best_combo: result.bestCombo,
          duration_s: Math.round(result.duration),
          difficulty: result.difficulty,
          hero: settingsRef.current.character,
          // A new personal best leaves its run behind as a ghost for others (and for you).
          ...(result.record ? { ghost: runnerRef.current?.takeGhost() ?? undefined } : {}),
          } })
          return sendLiveRef.current(item, result.coins)
        })
      }),
    ]

    // Dev-only QA seam used by scripts/runner-browser-check.ts.
    if (import.meta.env.DEV) {
      ;(window as unknown as { __arcrush?: unknown }).__arcrush = {
      portrait: (on: boolean) => runnerRef.current?.debugPortrait(on),
      studio: (on: boolean) => runnerRef.current?.debugStudio(on),
      gear: () => runnerRef.current?.debugGear() ?? [],
      bones: () => runnerRef.current?.debugBones() ?? {},
      weapons: () => runnerRef.current?.debugWeapons() ?? {},
      shield: (count: number) => runnerRef.current?.debugSetShield(count),
      carry: () => runnerRef.current?.debugCarry() ?? { ok: false },
      mask: (part: string, hidden: boolean) => runnerRef.current?.debugMask(part, hidden) ?? [],
      freeze: (frozen: boolean) => runnerRef.current?.debugFreezeFrame(frozen),
      overlap: () => runnerRef.current?.debugOverlap() ?? { ok: false },
      probe: () => runnerRef.current?.debugProbe(),
      parts: () => runnerRef.current?.debugParts(),
      stats: () => runnerRef.current?.debugStats(),
      sky: (fx: number[] | null) => runnerRef.current?.debugSky(fx),
      pick: (cols?: number, rows?: number) => runnerRef.current?.debugPick(cols, rows),
      patterns: () => runnerRef.current?.debugPatterns() ?? [],
      forcePattern: (kind: string) => runnerRef.current?.debugForcePattern(kind),
      patternOdds: (difficulty: number, zone: string, n?: number) => runnerRef.current?.debugPatternOdds(difficulty, zone, n) ?? {},
      obstacles: () => runnerRef.current?.debugObstacles() ?? [],
      event: (kind: string) => runnerRef.current?.debugEvent(kind as 'goldRush' | 'rushHour' | 'rockslide'),
      mover: (type: string, lanes: number[], z: number, opts?: { side?: 1 | -1; phase?: number; vz?: number }) =>
        runnerRef.current?.debugPlaceMover(type as Parameters<Runner['debugPlaceMover']>[0], lanes, z, opts),
      noFx: (on: boolean) => runnerRef.current?.debugNoFx(on),
      hair: (on: boolean) => runnerRef.current?.debugHair(on),
      coin: (on: boolean) => runnerRef.current?.debugCoin(on),
      billboard: (on: boolean) => runnerRef.current?.debugBillboard(on),
      juice: () => runnerRef.current?.debugJuice(),
      place: (kind: string, lane: number, z: number) =>
        runnerRef.current?.debugPlaceObstacle(kind as 'car' | 'ramp' | 'tunnel' | 'bus' | 'low' | 'tall', lane, z),
      drop: (height: number) => runnerRef.current?.debugDrop(height),
      clear: () => runnerRef.current?.debugClearObstacles(),
      lines: (on: boolean) => runnerRef.current?.debugSpeedLines(on),
      advance: (seconds: number) => runnerRef.current?.debugAdvance(seconds),
      distance: (metres: number) => runnerRef.current?.debugDistance(metres),
      journey: (seed?: number, first?: string) => runnerRef.current?.debugJourney(seed, first) ?? [],
      power: (kind: string | null) => runnerRef.current?.debugPower(kind as 'shield' | null),
      spawnPower: (kind: string, lane?: number) =>
        runnerRef.current?.debugSpawnPower(kind as 'shield' | 'magnet' | 'boost', lane),
      artwork: () => ({
        coin: arcArtwork.coin?.toDataURL() ?? null,
        billboard: arcArtwork.billboard?.toDataURL() ?? null,
        mark: arcArtwork.mark?.toDataURL() ?? null,
      }),
      street: (on: boolean) => runnerRef.current?.debugStreet(on),
      character: (id: CharacterId) => runnerRef.current?.setCharacter(id),
      facing: (radians: number) => runnerRef.current?.debugFacing(radians),
        snapshot: () => runnerRef.current?.debugSnapshot() ?? null,
        grant: (kind: PowerKind) => runnerRef.current?.debugGrant(kind),
        spawnObstacle: (kind: 'low' | 'tall' | 'tunnel', lane?: number) =>
          runnerRef.current?.debugSpawnObstacle(kind, lane),
        spawnCoins: (count?: number, lane?: number) => runnerRef.current?.debugSpawnCoins(count, lane),
      spawnSeal: (zone?: string) => runnerRef.current?.debugSpawnSeal(zone),
        freezeSpawns: (freeze: boolean) => runnerRef.current?.debugFreezeSpawns(freeze),
        pause: () => runnerRef.current?.pause(),
        resume: () => runnerRef.current?.resume(),
        finish: () => runnerRef.current?.debugFinish(),
        god: (on: boolean) => runnerRef.current?.debugGod(on),
        raceSim: (seed: number, opts?: { dt?: number; jitter?: number; seconds?: number; boostEvery?: number }) =>
          runnerRef.current?.debugRaceSim(seed, opts),
        raceLog: () => runnerRef.current?.debugRaceLog() ?? [],
        raceStatus: () => raceRef.current?.state ?? null,
        raceSelf: () => runnerRef.current?.raceState() ?? null,
        ui: () => ({ panel: panelRef.current, phase: phaseRef.current, economy: economyRef.current !== null }),
      }
    }

    void runner.boot()

    return () => {
      offs.forEach((off) => off())
      runner?.dispose()
      runnerRef.current = null
    }
  }, [pushToast])

  // Anonymous usage counts (Settings can turn them off) and crash reports, started once.
  useEffect(() => {
    setAnalyticsEnabled(settings.analytics)
  }, [settings.analytics])
  useEffect(() => {
    const stop = installErrorReporting()
    track('app_open', {
      lang: getLang(),
      touch: window.matchMedia?.('(pointer: coarse)').matches === true,
      standalone: window.matchMedia?.('(display-mode: standalone)').matches === true,
    })
    return stop
  }, [])
  useEffect(() => {
    if (panel !== 'none') track('panel_open', { panel })
  }, [panel])

  useEffect(() => {
    document.documentElement.dataset.reduceMotion = settings.reduceMotion ? '1' : '0'
  }, [settings.reduceMotion])

  useEffect(() => {
    runnerRef.current?.applySettings(settings)
    storeSettings(settings)
  }, [settings])

  // Shop upgrades stretch the helpful power-ups in the next run.
  const upgradeKey = economy ? JSON.stringify(economy.upgrades) : ''
  useEffect(() => {
    if (!economy) return
    runnerRef.current?.setUpgrades(economy.upgrades, economy.catalog.upgrades.step)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [upgradeKey, phase === 'menu'])

  // First run ever: a three-step coach (lane, jump, slide) over the live game.
  useEffect(() => {
    if (phase === 'playing' && coach === null && !tutorialDone() && raceStageRef.current === 'idle') setCoach('lane')
  }, [phase, coach])
  useEffect(() => {
    if (coach !== 'done') return
    markTutorialDone()
    const timer = window.setTimeout(() => setCoach(null), 2600)
    return () => window.clearTimeout(timer)
  }, [coach])

  useEffect(() => {
    const arg = lobbyArg.current
    if (!arg || !economy || phase !== 'menu' || gated) return
    lobbyArg.current = null
    lobbyOpen.current = true
    void import('../components/runner/ShopPanel').then((m) => {
      m.rememberShopTab(arg === 'wardrobe' ? 'wardrobe' : 'featured')
      setPanel('shop')
    })
  }, [economy, phase, gated])

  // The daily reward offers itself once per visit, on the menu.
  useEffect(() => {
    if (phase !== 'menu' || gated || panel !== 'none' || lobbyArg.current || lobbyOpen.current || dailyOffered.current) return
    if (!economy?.daily.claimable) return
    dailyOffered.current = true
    setPanel('daily')
  }, [phase, gated, panel, economy])

  useEffect(() => {
    if (panel !== 'board') return
    let cancelled = false
    void fetchRunnerLeaderboard(boardScope)
      .then((board) => {
        if (cancelled) return
        setEntries(board.entries)
        setEntriesScope(boardScope)
        setStats(board.stats)
        setSeason(board.season)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [panel, boardScope])

  // Whether a run of this player's is waiting for approval: asked whenever the board is opened, and
  // right after a run that was held.
  useEffect(() => {
    if (panel !== 'board') return
    let cancelled = false
    void fetchPendingRun(clientIdRef.current || getRunnerClientId()).then((score) => {
      if (!cancelled) setPendingScore(score)
    })
    return () => {
      cancelled = true
    }
  }, [panel, inReview])

  const refreshRewards = useCallback(async () => {
    const state = await fetchProgress(clientIdRef.current || getRunnerClientId())
    if (state) setRewards(state)
    return state
  }, [])
  const refreshRewardsRef = useRef(refreshRewards)
  refreshRewardsRef.current = refreshRewards
  useEffect(() => {
    void refreshRewards()
  }, [refreshRewards, account?.address])

  const rewardText = (reward: Reward) =>
    [reward.gold ? `+${reward.gold} ${translate('eco.coins')}` : '', ...(reward.items ?? []).map((i) => `${translate(`shop.item.${i.item}`)}${i.qty > 1 ? ` ×${i.qty}` : ''}`)]
      .filter(Boolean)
      .join(' · ')

  const handleClaim = useCallback(
    async (request: ClaimRequest, key: string) => {
      const clientId = clientIdRef.current || getRunnerClientId()
      setRewardsBusy(key)
      setRewardsNote(null)
      const result = await claimReward(clientId, request)
      setRewardsBusy(null)
      if (result.state) setRewards(result.state)
      if (result.reward) {
        runnerRef.current?.uiSound('click')
        track('claim', { kind: request.kind })
        setRewardsNote({ tone: 'good', text: `${translate('prog.claimedNote')} ${rewardText(result.reward)}` })
        void fetchEconomy(clientId).then((state) => state && setEconomy(state))
        void refreshShop()
      } else {
        setRewardsNote({ tone: 'bad', text: translate(result.error === 'pass_required' ? 'prog.err.pass' : 'prog.err.failed') })
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  )

  const handleBuyPassGold = useCallback(async () => {
    const pass = rewards?.season.passPrice
    if (!pass) return
    const clientId = clientIdRef.current || getRunnerClientId()
    setRewardsBusy('pass')
    setRewardsNote(null)
    const result = await buyShopItem(clientId, pass.id)
    setRewardsBusy(null)
    if (result.state) setShop(result.state)
    if (!result.error) {
      setRewardsNote({ tone: 'good', text: translate('prog.passBought') })
      void fetchEconomy(clientId).then((state) => state && setEconomy(state))
      void refreshRewards()
    } else {
      setRewardsNote({ tone: 'bad', text: translate(result.error === 'not_enough_coins' ? 'shop.notEnough' : 'shop.failed') })
    }
  }, [rewards, refreshRewards])

  const loadGhost = useCallback(async (choice: GhostChoice | null) => {
    ghostDataRef.current = null
    if (!choice) return
    const data = await fetchGhostData(choice.id)
    // A newer pick may have come in while this one loaded.
    if (data && readGhostChoice()?.id === choice.id) ghostDataRef.current = data
  }, [])
  useEffect(() => {
    void loadGhost(ghostChoice)
  }, [ghostChoice, loadGhost])
  const loadGhostRef = useRef(loadGhost)
  loadGhostRef.current = loadGhost
  const handleGhostChange = useCallback((choice: GhostChoice | null) => {
    writeGhostChoice(choice)
    setGhostChoice(choice)
    track('ghost_pick', { on: choice !== null })
  }, [])

  const refreshGifts = useCallback(async () => {
    if (!readSession()) {
      setGiftCount(0)
      return
    }
    const data = await fetchGifts(clientIdRef.current || getRunnerClientId())
    setGiftCount(data?.inbox.length ?? 0)
  }, [])
  useEffect(() => {
    void refreshGifts()
    const timer = window.setInterval(() => void refreshGifts(), 90_000)
    return () => window.clearInterval(timer)
  }, [refreshGifts, account?.address])

  /** A gift, a team reward or a claim changed Gold or items: reload what shows them. */
  const refreshSocial = useCallback(() => {
    const clientId = clientIdRef.current || getRunnerClientId()
    void fetchEconomy(clientId).then((state) => state && setEconomy(state))
    void refreshShop()
    void refreshGifts()
  }, [refreshGifts])

  const refreshShop = useCallback(async () => {
    const state = await fetchShop(clientIdRef.current || getRunnerClientId())
    if (state) setShop(state)
    return state
  }, [])

  // The shop follows the signed-in player: reload when the account changes.
  useEffect(() => {
    void refreshShop()
  }, [refreshShop, account?.address])

  // What the player has equipped is drawn on the runner.
  const trailLook = shop?.equipped.trail ?? null
  const petLook = shop?.equipped.pet ?? null
  useEffect(() => {
    runnerRef.current?.setLooks({ trail: trailLook as TrailId | null, pet: petLook as PetId | null })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trailLook, petLook, phase === 'menu'])

  const handleShopBuy = useCallback(async (item: string) => {
    const clientId = clientIdRef.current || getRunnerClientId()
    setEcoBusy(item)
    setEcoNote(null)
    const result = await buyShopItem(clientId, item)
    setEcoBusy(null)
    if (result.state) setShop(result.state)
    if (!result.error) {
      runnerRef.current?.uiSound('click')
      setEcoNote({ tone: 'ok', text: translate('shop.purchased') })
      track('purchase', { item, currency: 'gold' })
      void fetchEconomy(clientId).then((state) => state && setEconomy(state))
      return
    }
    setEcoNote({
      tone: 'bad',
      text: translate(result.error === 'not_enough_coins' ? 'shop.notEnough' : result.error === 'already_owned' ? 'shop.alreadyOwned' : 'shop.failed'),
    })
  }, [])

  // The costume each hero wears is drawn on the runner, like the trail and the pet.
  const wornCostumes = shop?.costumes
  const wornSlots = shop?.slots
  useEffect(() => {
    runnerRef.current?.setCostumes(wornCostumes ?? {}, wornSlots ?? {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wornCostumes, wornSlots, phase === 'menu'])

  const handleWear = useCallback((hero: string, costume: string | null) => {
    setShop((prev) => {
      if (!prev) return prev
      const next = { ...(prev.costumes ?? {}) }
      if (costume) next[hero] = costume
      else delete next[hero]
      return { ...prev, costumes: next }
    })
    void wearCostume(clientIdRef.current || getRunnerClientId(), hero, costume).then((result) => result.state && setShop(result.state))
  }, [])

  const handleWearPiece = useCallback((hero: string, slot: 'head' | 'back' | 'face', item: string | null) => {
    setShop((prev) => {
      if (!prev) return prev
      const slots = { ...(prev.slots ?? {}) }
      const mine = { ...(slots[hero] ?? {}) }
      if (item) mine[slot] = item
      else delete mine[slot]
      slots[hero] = mine
      return { ...prev, slots }
    })
    void wearPiece(clientIdRef.current || getRunnerClientId(), hero, slot, item).then((result) => result.state && setShop(result.state))
  }, [])

  const handleLoadout = useCallback((ids: BoostId[]) => {
    setShop((prev) => (prev ? { ...prev, loadout: ids } : prev))
    void saveLoadout(clientIdRef.current || getRunnerClientId(), ids).then((result) => result.state && setShop(result.state))
  }, [])

  const handleEquip = useCallback((slot: LookSlot, item: LookId | null) => {
    setShop((prev) => (prev ? { ...prev, equipped: { ...prev.equipped, [slot]: item } } : prev))
    void equipLook(clientIdRef.current || getRunnerClientId(), slot, item).then((result) => result.state && setShop(result.state))
  }, [])

  /** The boosts to take into the next run: the loadout, as far as the player really owns them. */
  const takeBoosts = useCallback((): BoostId[] => {
    const current = shopRef.current
    if (!current || raceStageRef.current !== 'idle') return []
    const ids = current.loadout.filter((id) => (current.inventory[id] ?? 0) > 0)
    if (ids.length) {
      // Shown as used up at once; the server's answer confirms it a moment later.
      setShop((prev) =>
        prev ? { ...prev, inventory: { ...prev.inventory, ...Object.fromEntries(ids.map((id) => [id, Math.max(0, (prev.inventory[id] ?? 0) - 1)])) } } : prev
      )
    }
    return ids
  }, [])

  const runEconomy = useCallback(async (action: EconomyAction, busyKey: string, success: (reward?: number) => string) => {
    const clientId = clientIdRef.current || getRunnerClientId()
    setEcoBusy(busyKey)
    setEcoNote(null)
    const outcome = await economyAction(clientId, action)
    setEcoBusy(null)
    if (outcome.state) setEconomy(outcome.state)
    if (outcome.ok) {
      runnerRef.current?.uiSound('click')
      setEcoNote({ tone: 'ok', text: success(outcome.reward) })
      return true
    }
    if (!outcome.state) void fetchEconomy(clientId).then((state) => state && setEconomy(state))
    setEcoNote({
      tone: 'bad',
      text: translate(outcome.error === 'not_enough_coins' ? 'shop.notEnough' : 'shop.failed'),
    })
    return false
  }, [])

  const handleBuy = useCallback(
    (item: string) =>
      void runEconomy({ kind: 'buy', item }, item, () => translate(item.startsWith('char:') ? 'shop.bought' : 'shop.upgraded')),
    [runEconomy]
  )
  const handleClaimDaily = useCallback(() => {
    void runEconomy({ kind: 'daily' }, 'daily', (reward) => translate('daily.got', undefined, { n: reward ?? 0 })).then(
      (ok) => {
        if (ok) window.setTimeout(() => setPanel((current) => (current === 'daily' ? 'none' : current)), 1200)
      }
    )
  }, [runEconomy])
  const handleClaimQuest = useCallback(
    (quest: string) =>
      void runEconomy({ kind: 'quest', quest }, quest, (reward) => translate('daily.got', undefined, { n: reward ?? 0 })),
    [runEconomy]
  )
  const handleClaimAchievement = useCallback(
    (group?: string) =>
      void runEconomy({ kind: 'achievement', group }, `ach:${group ?? 'all'}`, (reward) =>
        translate('daily.got', undefined, { n: reward ?? 0 })
      ),
    [runEconomy]
  )
  const handleClaimInvite = useCallback(
    () =>
      void runEconomy({ kind: 'inviteClaim' }, 'invite', (reward) => translate('daily.got', undefined, { n: reward ?? 0 })),
    [runEconomy]
  )

  // Draw the card first, then let the player share it from the preview. Sharing straight
  // from the game-over button failed on phones: drawing takes a moment, and by the time it
  // was done the browser no longer counted the tap, so it refused to open the share sheet.
  const handleShare = useCallback(async () => {
    if (!summary || shareSheet) return
    runnerRef.current?.uiSound('click')
    const code = economyRef.current?.invite?.code ?? null
    const link = code ? inviteLink(code) : 'https://mochiro.xyz'
    const lang = getLang()
    setShareMeta({
      link,
      text: translate('share.text', lang, { score: summary.score.toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-US') }),
    })
    setShareSheet({ status: 'making' })
    let blob: Blob | null = null
    try {
      blob = await drawShareCard({
        score: summary.score,
        distance: summary.distance,
        coins: summary.coins,
        bestCombo: summary.bestCombo,
        duration: summary.duration,
        record: summary.record,
        rank,
        difficulty: summary.difficulty,
        hero: CHARACTERS[settingsRef.current.character]?.name ?? 'Mochiro',
        player: nameRef.current.trim() || 'Runner',
        link,
        scene: runnerRef.current?.snapshot() ?? null,
        lang,
      })
    } catch {
      blob = null
    }
    setShareSheet((prev) => {
      if (!prev) return prev // closed while drawing
      return blob ? { status: 'ready', blob, url: URL.createObjectURL(blob) } : { status: 'error' }
    })
  }, [summary, shareSheet, rank])

  const closeShare = useCallback(() => {
    setShareSheet((prev) => {
      if (prev?.status === 'ready') window.setTimeout(() => URL.revokeObjectURL(prev.url), 1000)
      return null
    })
  }, [])

  const handleClaimSeason = useCallback(
    () => void runEconomy({ kind: 'season' }, 'season', (reward) => translate('daily.got', undefined, { n: reward ?? 0 })),
    [runEconomy]
  )

  useEffect(() => {
    if (!profile?.best_score) return
    if (profile.best_score > bestRef.current) {
      bestRef.current = profile.best_score
      storeBest(profile.best_score)
      runnerRef.current?.setBestScore(profile.best_score)
    }
  }, [profile])

  useEffect(() => {
    const trimmed = name.trim()
    if (trimmed.length < 2) {
      setNameState('short')
      return
    }
    setNameState('checking')
    let cancelled = false
    const timer = window.setTimeout(() => {
      void checkRunnerName(trimmed, getRunnerClientId())
        .then((result) => {
          if (!cancelled) setNameState(result)
        })
        // A check that cannot run must not lock the player out of their own game.
        .catch(() => {
          if (!cancelled) setNameState('ok')
        })
    }, 400)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [name])

  useEffect(() => {
    storeRunnerName(name)
    if (nameState !== 'ok') return
    const timer = window.setTimeout(() => {
      const clientId = clientIdRef.current
      if (!clientId) return
      void saveRunnerProfile(clientId, name)
        .then((updated) => {
          if (updated) setProfile(updated)
        })
        .catch(() => undefined)
    }, 800)
    return () => window.clearTimeout(timer)
  }, [name, nameState])

  useEffect(() => {
    const handler = () => {
      if (document.visibilityState === 'hidden') runnerRef.current?.pause()
    }
    document.addEventListener('visibilitychange', handler)
    return () => document.removeEventListener('visibilitychange', handler)
  }, [])

  const handleSignedIn = useCallback((next: AuthAccount) => {
    setAccount(next)
    setGated(false)
    try {
      // Left over from the old guest mode; it no longer means anything.
      window.localStorage.removeItem('arcrush.guest')
    } catch {
      /* ignore */
    }
  }, [])

  const handleSignOut = useCallback(() => {
    void signOut().then(() => {
      setAccount(null)
      setGated(true)
      runnerRef.current?.quitToMenu()
    })
  }, [])

  const handleStart = useCallback(() => {
    if (!heroUnlocked(economyRef.current, settingsRef.current.character)) {
      setPanel('shop')
      return
    }
    setSummary(null)
    setRank(null)
    setSubmitState('idle')
    setPanel('none')
    setHintSeen(false)
    setOffBoard(null)
    setBanked(null)
    setBankInfo({ earned: null, capReached: false, capError: false })
    setGain(null)
    setInReview(false)
    liveRunRef.current = null
    const boosts = takeBoosts()
    ticketRef.current = startRunnerTicket(clientIdRef.current || getRunnerClientId(), undefined, boosts)
    if (boosts.length) void ticketRef.current.then(() => void refreshShop())
    runnerRef.current?.setBoosts(boosts)
    runnerRef.current?.setGhost(ghostDataRef.current)
    track('run_start', { hero: settingsRef.current.character, mode: settingsRef.current.difficulty, boosts: boosts.length, ghost: ghostDataRef.current !== null, retry: false })
    runnerRef.current?.uiSound('click')
    runnerRef.current?.startRun()
  }, [])

  const handleRetry = useCallback(() => {
    setSummary(null)
    setRank(null)
    setSubmitState('idle')
    setHintSeen(false)
    setOffBoard(null)
    setBanked(null)
    setBankInfo({ earned: null, capReached: false, capError: false })
    setGain(null)
    setInReview(false)
    liveRunRef.current = null
    const boosts = takeBoosts()
    ticketRef.current = startRunnerTicket(clientIdRef.current || getRunnerClientId(), undefined, boosts)
    if (boosts.length) void ticketRef.current.then(() => void refreshShop())
    runnerRef.current?.setBoosts(boosts)
    runnerRef.current?.setGhost(ghostDataRef.current)
    track('run_start', { hero: settingsRef.current.character, mode: settingsRef.current.difficulty, boosts: boosts.length, ghost: ghostDataRef.current !== null, retry: true })
    runnerRef.current?.restartRun()
  }, [])

  const handleQuit = useCallback(() => {
    setPanel('none')
    runnerRef.current?.quitToMenu()
  }, [])

  const handleAction = useCallback((action: RushAction) => {
    runnerRef.current?.pressAction(action)
  }, [])

  const openPanel = useCallback((next: Panel) => {
    runnerRef.current?.uiSound('click')
    setPanel(next)
  }, [])

  // ------------------------------------------------------------ live race --
  // The race client speaks to the race server; the runner draws the shared road and the
  // other racers. Everything the player sees about the race comes from `race`.
  const raceHandlers = useRef<RaceHandlers>({
    change: (status) => setRace(status),
    start: (seed, players, you, goAt) => {
      window.clearTimeout(raceGoTimer.current)
      setPanel('none')
      setRecap(null)
      setWatching(null)
      // Joined a race that is well under way (a reload mid-race): the road cannot be
      // caught up with, so step out; the result still shows on the menu when it ends.
      if (performance.now() - goAt > 3000) {
        raceRef.current?.leave()
        pushToast({ id: nextAppToastId(), kind: 'warn', text: translate('race.err.started') })
        return
      }
      const rivals = players
        .filter((p) => p.id !== you)
        .map((p) => ({ id: p.id, name: raceDisplayName(p.name), character: (CHARACTERS[p.ch] ? p.ch : 'kai') as CharacterId, costume: p.co || undefined }))
      // The road is built now, during the countdown; the runner waits at the line until goAt.
      // Next tick, so the countdown is on screen before the (heavy) build.
      raceGoTimer.current = window.setTimeout(() => {
        const client = raceRef.current
        if (!client || client.state.matchId === null || client.state.stage === 'idle' || client.state.stage === 'error') return
        setHitCount(0)
        runnerRef.current?.startRace(seed, rivals, goAt)
      }, 30)
    },
    sample: (id, sample) => runnerRef.current?.raceSample(id, sample),
    out: (id, _out, self) => {
      if (self) runnerRef.current?.raceEliminate()
      else runnerRef.current?.raceOut(id)
    },
  })

  const joinRace = useCallback((target: { quick: true } | { code: string }) => {
    raceRef.current?.dispose()
    const client = new RaceClient(raceHandlers.current, clientIdRef.current || getRunnerClientId(), settingsRef.current.character)
    raceRef.current = client
    setRecap(null)
    setPanel('race')
    runnerRef.current?.uiSound('click')
    void client.join(target)
  }, [])

  /** The menu's "Live race" button: the lobby, with nothing joined yet. */
  const joinRaceLobby = useCallback(() => {
    if (!heroUnlocked(economyRef.current, settingsRef.current.character)) {
      setPanel('shop')
      return
    }
    runnerRef.current?.uiSound('click')
    if (raceRef.current?.state.stage === 'error') setRace(idleRace())
    setRecap(null)
    setPanel('race')
  }, [])

  const createRace = useCallback(async () => {
    setRaceCreating(true)
    const code = await createPrivateRoom()
    setRaceCreating(false)
    if (code.length === 4) joinRace({ code })
    else setRace({ ...idleRace(), stage: 'error', error: code as RaceStatus['error'] })
  }, [joinRace])

  /** Out of the race view, back to the menu. A race still running goes on without us. */
  const exitRace = useCallback((toast: boolean) => {
    window.clearTimeout(raceGoTimer.current)
    const client = raceRef.current
    const running = client?.state.stage === 'running' || client?.state.stage === 'countdown'
    client?.leave()
    client?.dispose()
    raceRef.current = null
    setRace(idleRace())
    setWatching(null)
    if (runnerRef.current?.racing) runnerRef.current.leaveRace()
    if (toast && running) pushToast({ id: nextAppToastId(), kind: 'good', text: translate('race.leftToast') })
  }, [pushToast])

  const raceAgain = useCallback(() => {
    const kind = raceRef.current?.state.kind ?? 'quick'
    exitRace(false)
    // A private room closes with its race; the lobby lets the host open a new one.
    if (kind === 'quick') joinRace({ quick: true })
    else {
      setRace(idleRace())
      setPanel('race')
    }
  }, [exitRace, joinRace])

  // Ten position reports a second while this runner is in the race.
  const racing = race.stage === 'countdown' || race.stage === 'running'
  useEffect(() => {
    if (!racing) return undefined
    const timer = window.setInterval(() => {
      const state = runnerRef.current?.raceState()
      if (state && !state.out) raceRef.current?.sendState(state)
    }, 100)
    return () => window.clearInterval(timer)
  }, [racing])

  // Out and watching: the camera follows whoever is furthest ahead among those still running.
  const spectating = phase === 'spectate' && race.stage !== 'idle'
  useEffect(() => {
    if (!spectating) return undefined
    const pick = () => {
      const status = raceRef.current?.state
      if (!status) return
      let best: string | null = null
      let far = -1
      for (const p of status.players) {
        if (p.id === status.you || status.outs[p.id]) continue
        const d = status.distances[p.id] ?? 0
        if (d > far) {
          far = d
          best = p.id
        }
      }
      if (!best) return
      runnerRef.current?.setSpectateTarget(best)
      setWatching((current) => (current === best ? current : best))
    }
    pick()
    const timer = window.setInterval(pick, 500)
    return () => window.clearInterval(timer)
  }, [spectating])

  // The connection gave out (or another tab took over) mid-race: back to the menu.
  useEffect(() => {
    if (race.stage !== 'error' || !runnerRef.current?.racing) return
    const error = race.error
    window.clearTimeout(raceGoTimer.current)
    runnerRef.current.leaveRace()
    raceRef.current?.dispose()
    raceRef.current = null
    setRace(idleRace())
    pushToast({ id: nextAppToastId(), kind: 'warn', text: translate(`race.err.${error ?? 'lost'}`) })
  }, [race.stage, race.error, pushToast])

  // On the menu: an invite link to join, the race tally, and the result of a race left early.
  const onMenu = phase === 'menu' && !gated
  useEffect(() => {
    if (!onMenu || !raceAvailable()) return undefined
    const code = raceLink.current
    if (code) {
      raceLink.current = null
      joinRace({ code })
    }
    let cancelled = false
    const clientId = clientIdRef.current || getRunnerClientId()
    void fetchRaceStats(clientId).then((stats) => {
      if (!cancelled && stats) setRaceWins(stats.wins)
    })
    const check = () => {
      const pending = loadPendingMatch()
      if (!pending || raceStageRef.current !== 'idle') return
      // A race has an hour's cap; one not filed long after that never will be.
      if (Date.now() - pending.at > 75 * 60 * 1000) {
        clearPendingMatch(pending.matchId)
        return
      }
      void fetchMatch(pending).then((outcome) => {
        if (cancelled || outcome === null) return
        clearPendingMatch(pending.matchId)
        if (outcome === 'gone') return
        setRecap({ standings: outcome.standings, reward: outcome.reward, won: outcome.you })
        if (outcome.you) void fetchEconomy(clientId).then((state) => state && setEconomy(state))
      })
    }
    check()
    const timer = window.setInterval(check, 15000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [onMenu, joinRace])

  // A paid win lands in the wallet: refresh the bank and the tally.
  useEffect(() => {
    if (!race.reward?.rewarded) return
    const clientId = clientIdRef.current || getRunnerClientId()
    void fetchEconomy(clientId).then((state) => state && setEconomy(state))
    setRaceWins((n) => (n ?? 0) + 1)
  }, [race.reward])

  useEffect(
    () => () => {
      window.clearTimeout(raceGoTimer.current)
      raceRef.current?.dispose()
    },
    []
  )

  if (fatal) {
    return (
      <div className="ar-root ar-fill flex w-full items-center justify-center bg-[#04050f] p-6">
        <div className="ar-panel max-w-[520px] px-7 py-6 text-center">
          <div className="ar-display text-[16px]">{translate('fatal.title')}</div>
          <p className="mt-3 text-[14px] leading-relaxed text-[#b9cdea]">{fatal}</p>
        </div>
      </div>
    )
  }

  const inRun = phase === 'playing' || phase === 'paused'
  const inRace = race.stage === 'countdown' || race.stage === 'running' || race.stage === 'done'

  if (gated && phase !== 'boot' && phase !== 'loading') {
    return (
      <div className="ar-root ar-fill relative w-full overflow-hidden bg-[#04050f]">
        <div ref={containerRef} className="absolute inset-0" />
        <AuthGate onSignedIn={handleSignedIn} inviteFrom={account ? null : inviteFrom} />
      </div>
    )
  }

  return (
    <div className="ar-root ar-fill relative w-full overflow-hidden bg-[#04050f]">
      <div ref={containerRef} className="absolute inset-0" />

      {inRun && hud && (
        <RushHud
          hud={hud}
          pickup={pickup}
          brandLogo={brand?.logo ?? null}
          onPause={() => runnerRef.current?.pause()}
          showFps={settings.showFps}
          isTouch={isTouch}
          leftHanded={settings.leftHanded}
          onAction={handleAction}
          race={inRace}
        />
      )}
      {inRace && race.stage !== 'done' && (phase === 'playing' || phase === 'spectate' || phase === 'menu') && (
        <RaceHud status={race} spectating={phase === 'spectate'} watching={watching} onLeave={() => exitRace(true)} />
      )}
      {race.stage === 'done' && race.standings && (
        <RaceResult status={race} signedIn={Boolean(account)} onAgain={raceAgain} onMenu={() => exitRace(false)} />
      )}
      {inRun && (
        <HitOverlay
          hitCount={hitCount}
          boosting={(hud?.boost ?? 0) > 0}
          shielded={Boolean(hud?.shield)}
        />
      )}
      <RushToasts toasts={toasts} />
      {phase === 'playing' && coach && !inRace && (
        <TutorialCoach
          step={coach}
          isTouch={isTouch}
          onSkip={() => {
            markTutorialDone()
            setCoach(null)
          }}
        />
      )}
      {isTouch && phase === 'playing' && !hintSeen && !coach && <SwipeHint onDone={() => setHintSeen(true)} />}

      {(phase === 'boot' || phase === 'loading') && <RushLoading progress={progress} />}

      {phase === 'menu' && !inRace && (
        <RushMenu
          brand={brand}
          name={name}
          onNameChange={handleNameChange}
          nameState={nameState}
          onStart={handleStart}
          onOpen={(next) => {
            setEcoNote(null)
            openPanel(next)
          }}
          economy={economy}
          buying={ecoBusy !== null}
          onUnlock={(id) => handleBuy(`char:${id}`)}
          profile={profile}
          character={settings.character}
          onCharacterChange={(id) => setSettings((prev) => ({ ...prev, character: id }))}
          difficulty={settings.difficulty}
          onDifficultyChange={(id) => setSettings((prev) => ({ ...prev, difficulty: id }))}
          account={account}
          onSignOut={handleSignOut}
          onSignIn={() => setPanel('auth')}
          quality={settings.quality === 'auto' ? 'medium' : settings.quality}
          canInstall={pwa !== null}
          onInstall={() => {
            if (!pwa) return
            if (pwa.kind === 'ios') openPanel('install')
            else void pwa.prompt().then((accepted) => accepted && setPwa(null))
          }}
          inviteFrom={inviteFrom}
          onRace={raceAvailable() ? () => joinRaceLobby() : undefined}
          raceWins={raceWins}
          shop={shop}
          onLoadout={handleLoadout}
          progress={rewards}
          progressBusy={rewardsBusy}
          progressNote={rewardsNote}
          onClaim={(request, key) => void handleClaim(request, key)}
          giftCount={giftCount}
          onSocialChanged={refreshSocial}
          ghostChoice={ghostChoice}
          onGhostChange={handleGhostChange}
          onBuyPassGold={() => void handleBuyPassGold()}
          onBuyPassUsdc={() => {
            const pass = rewards?.season.passPrice
            if (!pass) return
            setWalletItem({ id: pass.id, usdc: pass.usdc })
            openPanel('wallet')
          }}
        />
      )}

      {panel === 'race' && phase === 'menu' && !inRace && (
        <RaceLobby
          status={race}
          creating={raceCreating}
          onQuick={() => joinRace({ quick: true })}
          onCreate={() => void createRace()}
          onJoin={(code) => joinRace({ code })}
          onStartNow={() => raceRef.current?.startNow()}
          onCancel={() => exitRace(false)}
          onClose={() => {
            exitRace(false)
            setPanel('none')
          }}
        />
      )}
      {recap && phase === 'menu' && !inRace && panel === 'none' && (
        <RaceRecap
          standings={recap.standings}
          reward={recap.reward}
          won={recap.won}
          signedIn={Boolean(account)}
          onClose={() => setRecap(null)}
        />
      )}

      {phase === 'paused' && panel === 'none' && (
        <RushPause
          hud={hud}
          onResume={() => runnerRef.current?.resume()}
          onRestart={handleRetry}
          onSettings={() => openPanel('settings')}
          onQuit={handleQuit}
        />
      )}

      {phase === 'gameover' && summary && (
        <RushGameOver
          summary={summary}
          submitState={submitState}
          inReview={inReview}
          onResend={resendNow}
          rank={rank}
          offBoard={offBoard}
          onSignIn={() => setPanel('auth')}
          onRetry={handleRetry}
          onMenu={handleQuit}
          onLeaderboard={() => openPanel('board')}
          onRevive={() => runnerRef.current?.revive()}
          banked={banked}
          bankInfo={bankInfo}
          gain={gain}
          onShare={() => void handleShare()}
          sharing={sharing}
        />
      )}

      {shareSheet && (
        <RushShareSheet
          state={shareSheet}
          text={shareMeta.text}
          link={shareMeta.link}
          onToast={(kind, key) => pushToast({ id: nextAppToastId(), kind, text: translate(key) })}
          onClose={closeShare}
        />
      )}

      {panel === 'settings' && (
        <RushSettings
          settings={settings}
          onChange={setSettings}
          onClose={() => setPanel('none')}
          name={name}
          onNameChange={handleNameChange}
          nameState={nameState}
        />
      )}
      <Suspense fallback={null}>
      {panel === 'book' && <RushZoneBook onClose={() => setPanel('none')} />}
      {panel === 'help' && <RushHelp onClose={() => setPanel('none')} isTouch={isTouch} brand={brand} />}
      {panel === 'auth' && (
        <AuthGate
          onSignedIn={(next) => {
            handleSignedIn(next)
            setPanel('none')
          }}
          onDismiss={() => setPanel('none')}
          inviteFrom={inviteFrom}
        />
      )}
      {panel === 'board' && (
        <RushLeaderboard
          entries={entriesScope === boardScope ? entries : null}
          stats={stats}
          highlightRank={rank}
          onClose={() => setPanel('none')}
          scope={boardScope}
          onScope={setBoardScope}
          season={season}
          pending={pendingScore}
        />
      )}
      {panel === 'shop' && economy && (
        <RushStore
          economy={economy}
          shop={shop}
          busy={ecoBusy}
          note={ecoNote}
          guest={!account}
          onBuyUpgrade={handleBuy}
          onBuyGold={(item) => void handleShopBuy(item)}
          onBuyUsdc={(id, usdc) => {
            setEcoNote(null)
            setWalletItem({ id, usdc })
            openPanel('wallet')
          }}
          onEquip={handleEquip}
          hero={settings.character}
          onWear={handleWear}
          onWearPiece={handleWearPiece}
          onGift={(item) => {
            setEcoNote(null)
            setGiftItem(item)
          }}
          onTopup={() => {
            setEcoNote(null)
            setWalletItem(null)
            openPanel('wallet')
          }}
          onClose={() => {
            if (lobbyOpen.current) {
              lobbyOpen.current = false
              go('hub')
            } else setPanel('none')
          }}
        />
      )}
      {giftItem && economy && (() => {
        const catalog = shop?.catalog
        const price = catalog?.boosts[giftItem] ?? catalog?.looks[giftItem] ?? catalog?.bundles[giftItem] ?? catalog?.costumes?.[giftItem]
        if (!price) return null
        return (
          <GiftModal
            item={giftItem}
            gold={price.gold}
            usdc={price.usdc}
            bank={economy.bank}
            guest={!account}
            onUsdc={(recipient) => {
              setWalletItem({ id: `gift:${giftItem}:${encodeURIComponent(recipient)}`, usdc: price.usdc ?? '' })
              setGiftItem(null)
              openPanel('wallet')
            }}
            onSent={(recipient) => {
              setGiftItem(null)
              track('gift_sent', { item: giftItem, currency: 'gold' })
              refreshSocial()
              pushToast({ id: nextAppToastId(), kind: 'good', text: translate('gift.sent') + ' ' + recipient })
            }}
            onClose={() => setGiftItem(null)}
          />
        )
      })()}
      {panel === 'wallet' && (
        <RushWallet
          account={account}
          clientId={getRunnerClientId()}
          bank={economy ? economy.bank : null}
          onSignIn={() => setPanel('auth')}
          onEconomyChanged={() => {
            const id = getRunnerClientId()
            void fetchEconomy(id).then((state) => state && setEconomy(state))
            void refreshShop()
            void refreshRewards()
          }}
          intent={walletItem}
          onClose={() => {
            const boughtPass = walletItem?.id.startsWith('pass_') === true
            setWalletItem(null)
            setPanel(walletItem && !boughtPass ? 'shop' : 'none')
          }}
        />
      )}
      {panel === 'quests' && economy && (
        <RushQuests
          economy={economy}
          busy={ecoBusy}
          note={ecoNote}
          onClaim={handleClaimQuest}
          onClaimSeason={handleClaimSeason}
          onClose={() => setPanel('none')}
        />
      )}
      {panel === 'achievements' && economy && (
        <RushAchievements
          economy={economy}
          busy={ecoBusy}
          note={ecoNote}
          guest={!account}
          onClaim={handleClaimAchievement}
          onBadges={() => openPanel('badges')}
          onClose={() => setPanel('none')}
        />
      )}
      {panel === 'badges' && <RushBadges account={account} onSignIn={() => setPanel('auth')} onClose={() => setPanel('none')} />}
      {panel === 'invite' && economy && (
        <RushInvite
          economy={economy}
          busy={ecoBusy}
          note={ecoNote}
          inviteFrom={account ? null : inviteFrom}
          onSignIn={() => setPanel('auth')}
          onClaim={handleClaimInvite}
          onClose={() => setPanel('none')}
        />
      )}
      {panel === 'install' && <RushInstallHint onClose={() => setPanel('none')} />}
      {panel === 'daily' && economy && (
        <RushDaily economy={economy} busy={ecoBusy !== null} onClaim={handleClaimDaily} onClose={() => setPanel('none')} />
      )}
      </Suspense>
    </div>
  )
}
