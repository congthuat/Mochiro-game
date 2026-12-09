// Mochiro screens: loading, main menu, pause, results, settings, help, board.
import { Check, Home, Loader2, Medal, Play, RotateCcw, Settings as SettingsIcon, Share2, Shield, Smartphone, Trash2, Trophy, Volume2, X } from 'lucide-react'
import { GoldCoin } from './GoldCoin'
import { formatCompact, formatDistance, formatScore, formatSpeed, formatTime } from '../../runner/utils'
import { useState } from 'react'
import { CHARACTERS, DIFFICULTIES, type CharacterId, type DifficultyId } from '../../runner/config'
import { formatNumber, useLang, useT } from '../../lib/i18n'
import { clearSession, readSession, type AuthAccount } from '../../lib/auth'
import { deleteAccount } from '../../lib/socialApi'
import { getRunnerClientId, type BoardScope, type EconomyState, type NameState, type SeasonInfo } from '../../lib/runnerApi'
import type { BoostId, ShopState } from '../../lib/shopApi'
import type { ClaimRequest, ProgressGain, ProgressState as RewardsState } from '../../lib/progressApi'
import { achievementsDue, claimableCount, formatLeft, heroPrice, heroUnlocked, inviteDue, useNow } from './RushEconomy'
import { HomeTopBar } from './home/HomeTopBar'
import { HeroShowcase } from './home/HeroShowcase'
import { HomeRails } from './home/HomeRails'
import { PlayDock } from './home/PlayDock'
import { BottomTabs } from './home/BottomTabs'
import { HeroSheet } from './home/HeroSheet'
import { ProfileSheet } from './home/ProfileSheet'
import { MoreSheet } from './home/MoreSheet'
import { ProgressSheet } from './home/ProgressSheet'
import { GiftInboxSheet } from './home/GiftInboxSheet'
import { GhostSheet } from './home/GhostSheet'
import type { GhostChoice } from '../../lib/ghostChoice'
import type {
  ArcBrand,
  GlobalStats,
  HudState,
  LeaderboardEntry,
  ProgressState,
  RunnerProfile,
  RunSummary,
  Settings,
} from '../../runner/types'

export function RushLoading({ progress }: { progress: ProgressState }) {
  const t = useT()
  return (
    <div className="ar-loading">
      <div className="ar-spin" />
      <div className="ar-display text-[15px] tracking-[0.28em] text-[#16233d]">{t('app.name')}</div>
      <div className="ar-loading-bar">
        <span style={{ width: `${Math.round(progress.pct * 100)}%` }} />
      </div>
      <div className="ar-hint">{progress.label}</div>
    </div>
  )
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="ar-stat">
      <div className="ar-stat-value">{value}</div>
      <div className="ar-stat-label">{label}</div>
    </div>
  )
}

export function RushMenu({
  name,
  onNameChange,
  onStart,
  onOpen,
  profile,
  character,
  tryOn = null,
  onTryOnDone,
  onCharacterChange,
  difficulty,
  onDifficultyChange,
  account,
  onSignOut,
  onSignIn,
  nameState,
  quality,
  economy,
  buying,
  onUnlock,
  canInstall,
  onInstall,
  inviteFrom,
  onRace,
  raceWins = null,
  shop = null,
  onLoadout,
  progress = null,
  progressBusy = null,
  progressNote = null,
  onClaim,
  onBuyPassGold,
  onBuyPassUsdc,
  giftCount = 0,
  onSocialChanged,
  ghostChoice = null,
  onGhostChange,
}: {
  ghostChoice?: GhostChoice | null
  onGhostChange: (choice: GhostChoice | null) => void
  giftCount?: number
  /** Gold or items changed through a gift, a team reward or a claim. */
  onSocialChanged: () => void
  progress?: RewardsState | null
  progressBusy?: string | null
  progressNote?: { tone: 'good' | 'bad'; text: string } | null
  onClaim: (request: ClaimRequest, key: string) => void
  onBuyPassGold: () => void
  onBuyPassUsdc: () => void
  /** Live race entry; absent while the race server is not set up. */
  onRace?: () => void
  raceWins?: number | null
  /** The shop's view for this player: boosts owned, the loadout, equipped looks. */
  shop?: ShopState | null
  onLoadout: (ids: BoostId[]) => void
  economy: EconomyState | null
  buying: boolean
  onUnlock: (id: CharacterId) => void
  /** The browser offered to install the game (or it is iOS Safari, which needs a hint). */
  canInstall: boolean
  onInstall: () => void
  /** Name of the player whose invite link brought a not-yet-signed-in visitor here. */
  inviteFrom: { name: string; welcome: number } | null
  brand: ArcBrand | null
  name: string
  character: CharacterId
  /** A costume being tried on over the hero (not bought, not saved), and the way back out of it. */
  tryOn?: string | null
  onTryOnDone?: (reopenShop: boolean) => void
  onCharacterChange: (id: CharacterId) => void
  difficulty: DifficultyId
  onDifficultyChange: (id: DifficultyId) => void
  account: AuthAccount | null
  onSignOut: () => void
  onSignIn: () => void
  nameState: NameState
  quality: 'low' | 'medium' | 'high'
  onNameChange: (value: string) => void
  onStart: () => void
  onOpen: (panel: 'help' | 'board' | 'settings' | 'shop' | 'quests' | 'achievements' | 'invite' | 'daily' | 'wallet' | 'badges' | 'book') => void
  profile: RunnerProfile | null
}) {
  const t = useT()
  const [sheet, setSheet] = useState<'heroes' | 'profile' | 'more' | 'progress' | 'gifts' | 'ghost' | null>(null)
  const unlocked = heroUnlocked(economy, character)
  const price = heroPrice(economy, character)
  const played = (profile?.runs ?? 0) > 0 ? profile : null
  const closeSheet = () => setSheet(null)

  return (
    <div className="ar-screen ar-screen-home">
      <div className="ar-home-sky" aria-hidden="true">
        <span className="ar-home-cloud" />
        <span className="ar-home-cloud" />
        <span className="ar-home-cloud" />
      </div>

      <div className="ar-home-inner">
        <HomeTopBar
          account={account}
          name={name}
          nameState={nameState}
          bank={economy?.bank ?? null}
          onProfile={() => setSheet('profile')}
          onShop={() => onOpen('shop')}
          onSettings={() => onOpen('settings')}
          onSignIn={onSignIn}
        >
          <HomeRails
            economy={economy}
            onOpen={onOpen}
            onRace={unlocked ? onRace : undefined}
            raceWins={raceWins !== null && raceWins > 0 ? raceWins : null}
            progress={progress}
            onSeason={() => setSheet('progress')}
          />
        </HomeTopBar>

        <div className="ar-home-main">
          <HeroShowcase
            character={character}
            onChange={onCharacterChange}
            quality={quality}
            level={progress?.heroes[character]?.level ?? null}
            costumes={{ ...(shop?.costumes ?? {}), ...(tryOn ? { [character]: tryOn } : {}) }}
          />
          {tryOn && (
            <div className="ar-tryon" role="status">
              <span className="ar-tryon-name">{t('costume.trying', { name: t(`shop.item.${tryOn}`) })}</span>
              <button type="button" className="ar-btn ar-btn-sm ar-btn-primary" onClick={() => onTryOnDone?.(true)}>
                {t('costume.backToShop')}
              </button>
              <button type="button" className="ar-btn ar-btn-sm" onClick={() => onTryOnDone?.(false)}>
                {t('costume.stopTry')}
              </button>
            </div>
          )}
        </div>

        {/* Not disabled while the name is taken: a taken name is refused where it matters, the
            save, and the run keeps the name already on the profile. A dead PLAY button is a wall. */}
        <PlayDock
          difficulty={difficulty}
          onDifficultyChange={onDifficultyChange}
          best={played ? played.best_score : null}
          unlocked={unlocked}
          price={price}
          bank={economy?.bank ?? 0}
          buying={buying}
          onStart={onStart}
          onUnlock={() => onUnlock(character)}
          shop={shop}
          onLoadout={onLoadout}
          onShop={() => onOpen('shop')}
          ghostName={ghostChoice?.name ?? null}
          onGhost={() => setSheet('ghost')}
        />

        <BottomTabs
          active={sheet === 'heroes' ? 'heroes' : sheet === 'more' ? 'more' : null}
          badges={{
            quests: claimableCount(economy),
            more: achievementsDue(economy) + inviteDue(economy) + giftCount,
          }}
          onTab={(tab) => {
            if (tab === 'shop') onOpen('shop')
            else if (tab === 'quests') onOpen('quests')
            else if (tab === 'ranks') onOpen('board')
            else setSheet(tab === 'heroes' ? 'heroes' : 'more')
          }}
        />
      </div>

      {sheet === 'heroes' && (
        <HeroSheet
          character={character}
          economy={economy}
          levels={progress ? Object.fromEntries(Object.entries(progress.heroes).map(([id, hero]) => [id, hero.level])) : undefined}
          onPick={onCharacterChange}
          onClose={closeSheet}
        />
      )}
      {sheet === 'progress' && (
        <ProgressSheet
          progress={progress}
          guest={account === null}
          busy={progressBusy}
          note={progressNote}
          onClaim={onClaim}
          onBuyPassGold={onBuyPassGold}
          onBuyPassUsdc={onBuyPassUsdc}
          onChanged={onSocialChanged}
          onClose={closeSheet}
        />
      )}
      {sheet === 'ghost' && <GhostSheet choice={ghostChoice} guest={account === null} onPick={onGhostChange} onClose={closeSheet} />}
      {sheet === 'gifts' && <GiftInboxSheet onChanged={onSocialChanged} onClose={closeSheet} />}
      {sheet === 'profile' && (
        <ProfileSheet
          account={account}
          name={name}
          nameState={nameState}
          profile={profile}
          onNameChange={onNameChange}
          onSignOut={() => {
            closeSheet()
            onSignOut()
          }}
          onSignIn={() => {
            closeSheet()
            onSignIn()
          }}
          onClose={closeSheet}
        />
      )}
      {sheet === 'more' && (
        <MoreSheet
          economy={economy}
          canInstall={canInstall}
          inviteFrom={inviteFrom}
          signedIn={account !== null}
          onOpen={onOpen}
          onInstall={onInstall}
          onSignIn={onSignIn}
          giftCount={giftCount}
          onGifts={() => setSheet('gifts')}
          onClose={closeSheet}
        />
      )}
    </div>
  )
}

// Every panel below dismisses when the backdrop around it is clicked — the behaviour
// every dialog on the web has. The test is `event.target === event.currentTarget`: the
// click has to land on the backdrop itself, so a click that started inside the panel and
// ended outside it does not dismiss, because the target is then one of the panel's
// children. The pause panel resumes rather than closes, because that is what a click
// outside "paused" means.
export function RushPause({
  hud,
  onResume,
  onRestart,
  onSettings,
  onQuit,
}: {
  hud: HudState | null
  onResume: () => void
  onRestart: () => void
  onSettings: () => void
  onQuit: () => void
}) {
  const t = useT()
  return (
    <div
      className="ar-screen"
      onClick={(event) => {
        if (event.target === event.currentTarget) onResume()
      }}
    >
      <div className="ar-panel ar-modal" style={{ width: 'min(440px, 100%)' }}>
        <div className="ar-modal-title">{t('pause.title')}</div>
        <div className="ar-rows">
          <div className="ar-row">
            <span className="ar-row-name">{t('pause.score')}</span>
            <span className="ar-row-score">{formatScore(hud?.score ?? 0)}</span>
          </div>
          <div className="ar-row">
            <span className="ar-row-name">{t('pause.arc')}</span>
            <span className="ar-row-score">{hud?.coins ?? 0}</span>
          </div>
          <div className="ar-row">
            <span className="ar-row-name">{t('pause.distance')}</span>
            <span className="ar-row-score">{hud?.distance ?? 0} m</span>
          </div>
        </div>
        <div className="ar-menu-actions">
          <button className="ar-btn ar-btn-primary" onClick={onResume}>
            <Play size={15} /> {t('pause.resume')}
          </button>
          <div className="ar-menu-row">
            <button className="ar-btn" onClick={onRestart}>
              <RotateCcw size={14} /> {t('pause.restart')}
            </button>
            <button className="ar-btn" onClick={onSettings}>
              <SettingsIcon size={14} /> {t('menu.settings')}
            </button>
            <button className="ar-btn" onClick={onQuit}>
              <Home size={14} /> {t('over.menu')}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export function RushGameOver({
  summary,
  submitState,
  inReview = false,
  onResend,
  rank,
  offBoard,
  onSignIn,
  onRetry,
  onMenu,
  onLeaderboard,
  onRevive,
  banked,
  gain = null,
  onShare,
  sharing,
}: {
  banked: number | null
  gain?: ProgressGain | null
  onShare: () => void
  sharing: boolean
  summary: RunSummary
  submitState: 'idle' | 'sending' | 'done' | 'queued' | 'rate' | 'auth' | 'rejected' | 'duplicate'
  inReview?: boolean
  onResend?: () => void
  rank: number | null
  offBoard: 'guest' | 'unverified' | null
  onSignIn: () => void
  onRetry: () => void
  onMenu: () => void
  onLeaderboard: () => void
  onRevive: () => void
}) {
  const t = useT()
  return (
    <div className="ar-screen">
      <div className="ar-panel ar-modal" style={{ width: 'min(520px, 100%)', textAlign: 'center' }}>
        <div className="ar-modal-title">{t('over.title')}</div>
        <div className="ar-big-score mt-3">{formatScore(summary.score)}</div>
        {summary.record && <div className="ar-record">{t('over.record')}</div>}
        <div className="ar-over-mode">
          <span className={`ar-mode-tag is-${summary.difficulty}`}>{t(`diff.${summary.difficulty}`)}</span>
          {t('over.modeMult', { score: DIFFICULTIES.find((d) => d.id === summary.difficulty)?.score ?? 1 })}
        </div>
        {summary.busted && <div className="ar-bust">{t('over.busted')}</div>}
        {gain && gain.xp > 0 && (
          <div className="ar-over-gain" aria-live="polite">
            <span>{t('prog.gain', { n: gain.xp })}</span>
            {gain.seasonLevel > gain.seasonLevelBefore && <span className="is-up">{t('prog.seasonUp', { n: gain.seasonLevel })}</span>}
            {gain.hero && gain.heroLevel !== null && gain.heroLevelBefore !== null && gain.heroLevel > gain.heroLevelBefore && (
              <span className="is-up">{t('prog.heroUp', { hero: CHARACTERS[gain.hero as CharacterId]?.name ?? gain.hero, n: gain.heroLevel })}</span>
            )}
          </div>
        )}
        <div className="ar-result-grid">
          <Stat value={`${summary.coins}`} label={t('over.arc')} />
          <Stat value={`${summary.distance} m`} label={t('over.distance')} />
          <Stat value={`${formatSpeed(summary.topSpeed)}`} label={t('over.topSpeed')} />
          <Stat value={`${summary.bestCombo}`} label={t('over.bestCombo')} />
          <Stat value={formatTime(summary.duration)} label={t('over.time')} />
          <Stat value={rank ? `#${rank}` : '—'} label={t('over.rank')} />
        </div>
        {summary.missions.length > 0 && (
          <div className="ar-over-missions">
            <div className="ar-over-missions-title">{t('over.missions')}</div>
            {summary.missions.map((mission) => (
              <div key={mission.id} className={`ar-over-mission${mission.done ? ' is-done' : ''}`}>
                <span className="ar-over-mission-name">
                  {mission.done ? <Check size={12} /> : <span className="ar-over-mission-dot" />}
                  {t(`mission.${mission.id}`)}
                </span>
                <span className="ar-over-mission-count">
                  {mission.done ? `+${formatNumber(mission.reward)}` : `${formatNumber(Math.min(mission.progress, mission.target))}/${formatNumber(mission.target)}`}
                </span>
              </div>
            ))}
            {summary.nearMisses > 0 && (
              <div className="ar-over-mission">
                <span className="ar-over-mission-name">
                  <span className="ar-over-mission-dot" />
                  {t('over.nearMiss')}
                </span>
                <span className="ar-over-mission-count">{summary.nearMisses}</span>
              </div>
            )}
          </div>
        )}
        {submitState === 'done' && banked !== null && banked > 0 && (
          <div className="ar-banked">
            <GoldCoin size={18} /> {t('over.banked', { n: formatNumber(banked) })}
          </div>
        )}
        <div className="ar-hint mt-4">
          {submitState === 'sending' && t('over.submitting')}
          {submitState === 'done' && !offBoard && inReview && t('over.review')}
          {submitState === 'done' && !offBoard && !inReview && (rank ? `${t('over.submitted')} #${rank}` : t('over.submitted'))}
          {submitState === 'done' && offBoard === 'guest' && (
            <>
              {t('over.guestSaved')}{' '}
              <button type="button" className="ar-link" onClick={onSignIn}>
                {t('over.guestSignIn')}
              </button>
            </>
          )}
          {submitState === 'done' && offBoard === 'unverified' && t('over.unverified')}
          {submitState === 'rate' && t('over.slowDown')}
          {submitState === 'duplicate' && t('over.duplicate')}
          {submitState === 'rejected' && t('over.rejected')}
          {submitState === 'queued' && (
            <>
              {t('over.submitFailed')}{' '}
              {onResend && (
                <button type="button" className="ar-link" onClick={onResend}>
                  {t('over.submitRetry')}
                </button>
              )}
            </>
          )}
          {submitState === 'auth' && (
            <>
              {t('over.signedOut')}{' '}
              <button type="button" className="ar-link" onClick={onSignIn}>
                {t('over.guestSignIn')}
              </button>
            </>
          )}
        </div>
        <div className="ar-menu-actions">
          {!summary.revived && summary.coins >= summary.reviveCost && (
            <>
              <button className="ar-btn ar-btn-primary py-4" onClick={onRevive}>
                <Shield size={16} /> {t('over.revive')} · {summary.reviveCost} {t('over.reviveCost')}
              </button>
              <div className="ar-hint">{t('over.reviveHint')}</div>
            </>
          )}
          {!summary.revived && summary.coins < summary.reviveCost && <div className="ar-hint">{t('over.noCoins')}</div>}
          {/* The revive button above is the hero action of this screen; "sprint again"
              is the ordinary one. Both were filled gradients, so neither read as the
              choice — two primaries is the same as none. */}
          <div className="ar-menu-row">
            <button className="ar-btn py-4" onClick={onRetry}>
              <RotateCcw size={16} /> {t('over.again')}
            </button>
            <button className="ar-btn ar-btn-share py-4" disabled={sharing} onClick={onShare}>
              {sharing ? <Loader2 size={16} className="ar-spin-icon" /> : <Share2 size={16} />} {t('over.share')}
            </button>
          </div>
          <div className="ar-menu-row">
            <button className="ar-btn" onClick={onLeaderboard}>
              <Trophy size={14} /> {t('over.board')}
            </button>
            <button className="ar-btn" onClick={onMenu}>
              <Home size={14} /> {t('over.menu')}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function Slider({
  label,
  value,
  onChange,
}: {
  label: string
  value: number
  onChange: (value: number) => void
}) {
  return (
    <div className="ar-setting">
      <div className="ar-setting-head">
        <span>{label}</span>
        <span>{Math.round(value * 100)}%</span>
      </div>
      <input
        className="ar-range"
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  )
}

function Toggle({
  label,
  value,
  onChange,
}: {
  label: string
  value: boolean
  onChange: (value: boolean) => void
}) {
  return (
    <button className="ar-toggle w-full" onClick={() => onChange(!value)}>
      <span>{label}</span>
      <span className={`ar-switch ${value ? 'ar-switch-on' : ''}`} />
    </button>
  )
}

export function RushSettings({
  settings,
  onChange,
  onClose,
  name,
  onNameChange,
  nameState,
}: {
  settings: Settings
  onChange: (settings: Settings) => void
  onClose: () => void
  name: string
  onNameChange: (value: string) => void
  nameState: NameState
}) {
  const t = useT()
  const lang = useLang()
  const nameNotice =
    nameState === 'taken'
      ? t('name.taken')
      : nameState === 'short'
        ? t('name.short')
        : nameState === 'blocked'
          ? t('name.blocked')
          : null
  const update = (patch: Partial<Settings>) => onChange({ ...settings, ...patch })
  const qualities: Array<{ id: Settings['quality']; label: string }> = [
    { id: 'auto', label: t('set.quality.auto') },
    { id: 'low', label: t('set.quality.low') },
    { id: 'medium', label: t('set.quality.medium') },
    { id: 'high', label: t('set.quality.high') },
  ]

  return (
    <div
      className="ar-screen"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="ar-panel ar-modal">
        <div className="flex items-center justify-between">
          <div className="ar-modal-title">
            <Volume2 size={15} className="mr-2 inline" />
            {t('set.title')}
          </div>
          <button className="ar-btn ar-btn-sm" onClick={onClose}>
            <X size={14} /> {t('board.close')}
          </button>
        </div>

        {/* The one place a name can be changed once it is attached to an account. */}
        <div className="ar-setting">
          <div className="ar-setting-head">
            <span>{t('menu.runnerName')}</span>
          </div>
          <input
            className="ar-input"
            value={name}
            maxLength={20}
            onChange={(event) => onNameChange(event.target.value)}
          />
          {nameNotice && <p className="ar-name-error">{nameNotice}</p>}
        </div>

        <Slider label={t('set.master')} value={settings.master} onChange={(master) => update({ master })} />
        <Slider label={t('set.music')} value={settings.music} onChange={(music) => update({ music })} />
        <Slider label={t('set.effects')} value={settings.sfx} onChange={(sfx) => update({ sfx })} />

        <div className="ar-setting">
          <div className="ar-setting-head">
            <span>{t('set.graphics')}</span>
            <span>{settings.quality === 'auto' ? t('set.quality.adaptive') : t(`set.quality.${settings.quality}`)}</span>
          </div>
          <div className="ar-seg">
            {qualities.map((quality) => (
              <button
                key={quality.id}
                className={`ar-btn ar-btn-sm ${settings.quality === quality.id ? 'ar-seg-active' : ''}`}
                onClick={() => update({ quality: quality.id })}
              >
                {quality.label}
              </button>
            ))}
          </div>
        </div>

        <div className="ar-rows">
          <Toggle label={t('set.shake')} value={settings.shake} onChange={(shake) => update({ shake })} />
          <Toggle label={t('set.leftHanded')} value={settings.leftHanded} onChange={(leftHanded) => update({ leftHanded })} />
          <Toggle label={t('set.haptics')} value={settings.haptics} onChange={(haptics) => update({ haptics })} />
          <Toggle label={t('set.reduceMotion')} value={settings.reduceMotion} onChange={(reduceMotion) => update({ reduceMotion })} />
          <Toggle label={t('set.analytics')} value={settings.analytics} onChange={(analytics) => update({ analytics })} />
          <Toggle label={t('set.fps')} value={settings.showFps} onChange={(showFps) => update({ showFps })} />
        </div>

        {readSession() && <DeleteAccount />}
      </div>
    </div>
  )
}

/** Erase everything the server holds about this player. Typed confirmation, because it cannot be undone. */
function DeleteAccount() {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const word = t('privacy.word')
  const ready = typed.trim().toLowerCase() === word.toLowerCase()
  const erase = async () => {
    if (!ready || busy) return
    setBusy(true)
    setFailed(false)
    const result = await deleteAccount(getRunnerClientId())
    if (result.error) {
      setBusy(false)
      setFailed(true)
      return
    }
    clearSession()
    try {
      for (const key of Object.keys(localStorage)) if (key.startsWith('arcrush.') || key.startsWith('mochiro.')) localStorage.removeItem(key)
    } catch {
      /* storage can be blocked; the account is gone either way */
    }
    window.location.reload()
  }
  return (
    <div className="ar-setting ar-danger">
      {!open ? (
        <button type="button" className="ar-btn ar-btn-sm ar-btn-danger" onClick={() => setOpen(true)}>
          <Trash2 size={14} /> {t('privacy.delete')}
        </button>
      ) : (
        <>
          <p className="ar-hint">{t('privacy.warn')}</p>
          <input
            className="ar-input"
            value={typed}
            placeholder={t('privacy.type', { word })}
            onChange={(event) => setTyped(event.target.value)}
            autoComplete="off"
          />
          {failed && <p className="ar-name-error">{t('privacy.failed')}</p>}
          <div className="ar-seg">
            <button type="button" className="ar-btn ar-btn-sm" onClick={() => { setOpen(false); setTyped('') }}>
              {t('privacy.cancel')}
            </button>
            <button type="button" className="ar-btn ar-btn-sm ar-btn-danger" disabled={!ready || busy} onClick={() => void erase()}>
              {busy ? '…' : t('privacy.confirm')}
            </button>
          </div>
        </>
      )}
    </div>
  )
}

export function RushHelp({
  onClose,
  isTouch,
  brand,
}: {
  onClose: () => void
  isTouch: boolean
  brand: ArcBrand | null
}) {
  const t = useT()
  const keys: Array<{ key: string; label: string }> = [
    { key: 'A / D', label: t('help.lane') },
    { key: 'SPACE', label: t('help.jumpBarrier') },
    { key: 'S', label: t('help.slideBar') },
    { key: 'ESC', label: t('help.pause') },
  ]
  const touch: Array<{ key: string; label: string }> = [
    { key: 'SWIPE ←→', label: t('help.lane') },
    { key: 'SWIPE ↑', label: t('help.jump') },
    { key: 'SWIPE ↓', label: t('help.slide') },
    { key: 'TAP', label: t('help.jump') },
  ]

  return (
    <div
      className="ar-screen"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="ar-panel ar-modal">
        <div className="flex items-center justify-between">
          <div className="ar-modal-title">{t('help.title')}</div>
          <button className="ar-btn ar-btn-sm" onClick={onClose}>
            <X size={14} /> {t('board.close')}
          </button>
        </div>

        <p className="mt-4 text-[14px] leading-relaxed text-[#3c5170]">
          {t('help.intro', { brand: brand?.name ?? 'Arc' })}
        </p>

        <div className="ar-keys">
          {(isTouch ? touch : keys).map((item) => (
            <div key={item.key} className="ar-key">
              <kbd>{item.key}</kbd>
              <span>{item.label}</span>
            </div>
          ))}
        </div>

        <div className="ar-rows ar-help-rows">
          <div className="ar-row">
            <span className="ar-row-name">{t('help.pickups')}</span>
            <span className="ar-row-sub">
              <span className="ar-legend-good">{t('help.boons')}</span>
              <span className="ar-legend-sep"> · </span>
              <span className="ar-legend-bad">{t('help.hazards')}</span>
            </span>
          </div>
          <div className="ar-row">
            <span className="ar-row-name">{t('help.obstacles')}</span>
            <span className="ar-row-sub">{t('help.obstaclesSub')}</span>
          </div>
          <div className="ar-row">
            <span className="ar-row-name" style={{ color: '#5ce1ff' }}>
              {t('power.shield.label')}
            </span>
            <span className="ar-row-sub">{t('power.shield.hint')}</span>
          </div>
          <div className="ar-row">
            <span className="ar-row-name" style={{ color: '#c084fc' }}>
              {t('power.magnet.label')}
            </span>
            <span className="ar-row-sub">{t('power.magnet.hint')}</span>
          </div>
          <div className="ar-row">
            <span className="ar-row-name" style={{ color: '#ffb347' }}>
              {t('power.boost.label')}
            </span>
            <span className="ar-row-sub">{t('power.boost.hint')}</span>
          </div>
          <div className="ar-row">
            <span className="ar-row-name">{t('help.scoring')}</span>
            <span className="ar-row-sub">{t('help.payout')}</span>
          </div>
        </div>
      </div>
    </div>
  )
}

export function RushLeaderboard({
  entries,
  stats,
  onClose,
  highlightRank,
  scope,
  onScope,
  season,
  pending,
}: {
  /** null while the chosen board is still loading. */
  entries: LeaderboardEntry[] | null
  stats: GlobalStats | null
  onClose: () => void
  highlightRank: number | null
  scope: BoardScope
  onScope: (scope: BoardScope) => void
  season: SeasonInfo | null
  /** The player's best score that is waiting for approval, if any. */
  pending: number | null
}) {
  const t = useT()
  const now = useNow()
  return (
    <div
      className="ar-screen"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="ar-panel ar-modal">
        <div className="flex items-center justify-between">
          <div className="ar-modal-title">
            <Trophy size={15} className="mr-2 inline" />
            {t('board.title')}
          </div>
          <button className="ar-btn ar-btn-sm" onClick={onClose}>
            <X size={14} /> {t('board.close')}
          </button>
        </div>

        <div className="ar-seg mt-3">
          {(['week', 'all'] as BoardScope[]).map((id) => (
            <button
              key={id}
              className={`ar-btn ar-btn-sm ${scope === id ? 'ar-seg-active' : ''}`}
              onClick={() => onScope(id)}
            >
              {t(id === 'week' ? 'season.week' : 'season.all')}
            </button>
          ))}
        </div>

        {pending !== null && (
          <p className="ar-board-pending" role="status">
            {t('board.pending', { score: formatScore(pending) })}
          </p>
        )}

        {scope === 'week' && season && (
          <div className="ar-season-box">
            <div className="ar-season-ends">
              <Trophy size={14} /> {t('season.ends', { time: formatLeft(season.endsAt, now) })}
            </div>
            <div className="ar-row-sub">{t('season.prizes')}</div>
            {season.lastWeekTop.length > 0 && (
              <div className="ar-season-last">
                <span className="ar-row-sub">{t('season.lastTop')}:</span>
                {season.lastWeekTop.map((entry, index) => (
                  <span key={entry.id} className="ar-season-champ">
                    {['🥇', '🥈', '🥉'][index]} {entry.name}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="ar-hint mt-3">
          {stats
            ? t('board.stats', {
                runs: formatCompact(stats.runs),
                coins: formatCompact(stats.coins),
                far: formatDistance(stats.best_distance),
              })
            : '—'}
        </div>

        <div className="ar-rows">
          {entries === null && <div className="ar-row">{t('menu.connecting')}</div>}
          {entries?.length === 0 && <div className="ar-row">{t('board.empty')}</div>}
          {(entries ?? []).map((entry, index) => (
            <div
              key={entry.id}
              className={`ar-row ${scope === 'all' && highlightRank === index + 1 ? 'ar-row-highlight' : ''}`}
            >
              <span className={`ar-rank ${index < 3 ? 'ar-rank-medal' : ''}`}>
                {index < 3 ? <Medal size={16} /> : index + 1}
              </span>
              <div className="flex-1 overflow-hidden">
                <div className="ar-row-name">
                  {entry.name}
                  {entry.difficulty && entry.difficulty !== 'normal' && (
                    <span className={`ar-mode-tag is-${entry.difficulty}`}>{t(`diff.${entry.difficulty}`)}</span>
                  )}
                </div>
                <div className="ar-row-sub">
                  {t('board.row', {
                    coins: entry.coins,
                    dist: formatDistance(entry.distance_m),
                    speed: formatSpeed(entry.top_speed),
                  })}
                </div>
              </div>
              <span className="ar-row-score">{formatScore(entry.score)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

/** iOS Safari has no install button of its own to call, so the steps are shown instead. */
export function RushInstallHint({ onClose }: { onClose: () => void }) {
  const t = useT()
  return (
    <div
      className="ar-screen"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="ar-panel ar-modal" style={{ width: 'min(420px, 100%)' }}>
        <div className="flex items-center justify-between gap-3">
          <div className="ar-modal-title">
            <Smartphone size={15} className="mr-2 inline" />
            {t('pwa.title')}
          </div>
          <button className="ar-btn ar-btn-sm" onClick={onClose}>
            <X size={14} /> {t('board.close')}
          </button>
        </div>
        <div className="ar-invite-steps mt-3">
          <div>
            <span>1</span>
            {t('pwa.ios1')}
          </div>
          <div>
            <span>2</span>
            {t('pwa.ios2')}
          </div>
          <div>
            <span>3</span>
            {t('pwa.ios3')}
          </div>
        </div>
        <p className="ar-hint mt-3">{t('pwa.why')}</p>
      </div>
    </div>
  )
}
