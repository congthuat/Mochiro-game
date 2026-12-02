import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, Lock } from 'lucide-react'
import { CHARACTERS, CHARACTER_IDS, heroColorCss } from '../../../runner/config'
import { formatNumber, useT } from '../../../lib/i18n'
import { claimableRewards, type ClaimRequest, type ProgressState, type Reward } from '../../../lib/progressApi'
import { GoldCoin } from '../GoldCoin'
import { ItemArt } from '../ShopPanel'
import { Sheet } from './Sheet'
import { TeamsPanel } from './TeamsPanel'

type Tab = 'season' | 'heroes' | 'sets' | 'community' | 'teams'

/** What a reward is, as a row of small chips: Gold first, then each item with its count. */
function RewardChips({ reward, dim }: { reward: Reward; dim?: boolean }) {
  const t = useT()
  return (
    <span className={`ar-prog-reward${dim ? ' is-dim' : ''}`}>
      {reward.gold ? (
        <span className="ar-prog-chip">
          <GoldCoin size={18} /> {formatNumber(reward.gold)}
        </span>
      ) : null}
      {reward.items?.map(({ item, qty }) => (
        <span key={item} className="ar-prog-chip" title={t(`shop.item.${item}`)}>
          <ItemArt id={item} size={22} />
          {qty > 1 ? <b>×{qty}</b> : null}
        </span>
      ))}
    </span>
  )
}

function Bar({ value, label }: { value: number; label?: ReactNode }) {
  return (
    <span className="ar-prog-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)}>
      <span style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
      {label ? <em>{label}</em> : null}
    </span>
  )
}

/** The season track, hero mastery, collections and the community goal, in one sheet. */
export function ProgressSheet({
  progress,
  guest,
  busy,
  note,
  onClaim,
  onBuyPassGold,
  onBuyPassUsdc,
  onChanged,
  onClose,
}: {
  progress: ProgressState | null
  guest: boolean
  busy: string | null
  note: { tone: 'good' | 'bad'; text: string } | null
  onClaim: (request: ClaimRequest, key: string) => void
  onBuyPassGold: () => void
  onBuyPassUsdc: () => void
  /** Something that pays out changed (Gold, items): refresh the rest of the app. */
  onChanged: () => void
  onClose: () => void
}) {
  const t = useT()
  const [tab, setTab] = useState<Tab>('season')
  const trackRef = useRef<HTMLDivElement | null>(null)
  const claimable = claimableRewards(progress)

  // Open the track at the player's level, not at the top of 30 rows.
  useEffect(() => {
    if (tab !== 'season' || !progress) return
    const row = trackRef.current?.querySelector<HTMLElement>(`[data-level="${Math.min(progress.season.maxLevel, progress.season.level + 1)}"]`)
    row?.scrollIntoView({ block: 'center' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, progress === null])

  const tabs: [Tab, string][] = [
    ['season', t('prog.tab.season')],
    ['heroes', t('prog.tab.heroes')],
    ['sets', t('prog.tab.sets')],
    ['community', t('prog.tab.community')],
    ['teams', t('prog.tab.teams')],
  ]

  const claimButton = (request: ClaimRequest, key: string) => (
    <button type="button" className="ar-prog-claim" disabled={busy !== null} onClick={() => onClaim(request, key)}>
      {busy === key ? '…' : t('prog.claim')}
    </button>
  )

  const body = () => {
    if (tab === 'teams') return <TeamsPanel guest={guest} onChanged={onChanged} />
    if (!progress) return <p className="ar-hint" style={{ textAlign: 'center', padding: 24 }}>{t('prog.empty')}</p>
    const { season } = progress
    const daysLeft = Math.max(0, Math.ceil((season.end - Date.now()) / 86_400_000))
    const levelXp = season.level >= season.maxLevel ? season.xpPerLevel : season.xp - season.level * season.xpPerLevel

    if (tab === 'season') {
      return (
        <>
          <div className="ar-prog-head">
            <span className="ar-prog-level">{season.level}</span>
            <span className="ar-prog-headtext">
              <strong>{t(`season.name.${((season.index - 1) % 4) + 1}`)}</strong>
              <small>{t('prog.timeLeft', { d: daysLeft })}</small>
              <Bar value={levelXp / season.xpPerLevel} label={`${levelXp}/${season.xpPerLevel} XP`} />
            </span>
          </div>
          {!season.pass && (
            <div className="ar-prog-pass">
              <div>
                <strong>{t('prog.passTitle')}</strong>
                <p>{t('prog.passBody')}</p>
              </div>
              <div className="ar-prog-passbuy">
                <button type="button" className="ar-prog-buy is-gold" disabled={busy !== null} onClick={onBuyPassGold}>
                  <GoldCoin size={18} /> {formatNumber(season.passPrice.gold)}
                </button>
                <button type="button" className="ar-prog-buy is-usdc" disabled={busy !== null || guest} title={guest ? t('shop.needSignIn') : undefined} onClick={onBuyPassUsdc}>
                  {t('shop.usdcPrice', { n: season.passPrice.usdc })}
                </button>
              </div>
            </div>
          )}
          <div className="ar-prog-track" ref={trackRef}>
            <div className="ar-prog-row is-head">
              <span>{t('prog.levelShort')}</span>
              <span>{t('prog.free')}</span>
              <span>{t('prog.pass')}</span>
            </div>
            {season.track.map((row) => {
              const reached = row.level <= season.level
              return (
                <div key={row.level} data-level={row.level} className={`ar-prog-row${reached ? ' is-reached' : ''}${row.level === season.level + 1 ? ' is-next' : ''}`}>
                  <span className="ar-prog-lv">{row.level}</span>
                  <span className="ar-prog-cell">
                    <RewardChips reward={row.free} dim={!reached || row.freeClaimed} />
                    {row.freeClaimed ? (
                      <Check className="ar-prog-done" size={18} strokeWidth={3} aria-label={t('prog.claimed')} />
                    ) : reached ? (
                      claimButton({ kind: 'season', track: 'free', level: row.level }, `s-f-${row.level}`)
                    ) : (
                      <Lock size={14} aria-label={t('prog.locked')} />
                    )}
                  </span>
                  <span className={`ar-prog-cell is-pass${season.pass ? '' : ' is-locked'}`}>
                    <RewardChips reward={row.premium} dim={!reached || !season.pass || row.premiumClaimed} />
                    {row.premiumClaimed ? (
                      <Check className="ar-prog-done" size={18} strokeWidth={3} aria-label={t('prog.claimed')} />
                    ) : reached && season.pass ? (
                      claimButton({ kind: 'season', track: 'premium', level: row.level }, `s-p-${row.level}`)
                    ) : (
                      <Lock size={14} aria-label={t('prog.locked')} />
                    )}
                  </span>
                </div>
              )
            })}
          </div>
        </>
      )
    }

    if (tab === 'heroes') {
      return (
        <div className="ar-prog-list">
          {CHARACTER_IDS.map((id) => {
            const hero = progress.heroes[id]
            if (!hero) return null
            const nextClaim = hero.rewards.find((r) => r.reached && !r.claimed)
            const nextLevel = hero.rewards.find((r) => !r.reached)
            const levelXp = hero.level >= hero.maxLevel ? hero.xpPerLevel : hero.xp - (hero.level - 1) * hero.xpPerLevel
            return (
              <div key={id} className="ar-prog-item" style={{ ['--ar-accent' as string]: heroColorCss(id) }}>
                <span className="ar-prog-herodot" />
                <span className="ar-prog-itembody">
                  <strong>
                    {CHARACTERS[id].name} <small>{t('prog.level', { n: hero.level })}</small>
                  </strong>
                  <Bar value={levelXp / hero.xpPerLevel} label={hero.level >= hero.maxLevel ? t('prog.max') : `${levelXp}/${hero.xpPerLevel} XP`} />
                  {nextClaim ? <RewardChips reward={nextClaim.reward} /> : nextLevel ? <small className="ar-prog-next">{t('prog.nextAt', { n: nextLevel.level })}</small> : null}
                </span>
                {nextClaim ? claimButton({ kind: 'hero', hero: id, level: nextClaim.level }, `h-${id}-${nextClaim.level}`) : null}
              </div>
            )
          })}
        </div>
      )
    }

    if (tab === 'sets') {
      return (
        <div className="ar-prog-list">
          {progress.collections.map((set) => {
            const complete = set.owned.length === set.items.length
            return (
              <div key={set.id} className="ar-prog-item is-set">
                <span className="ar-prog-itembody">
                  <strong>
                    {t(`coll.${set.id}`)} <small>{set.owned.length}/{set.items.length}</small>
                  </strong>
                  <span className="ar-prog-setitems">
                    {set.items.map((item) => (
                      <span key={item} className={set.owned.includes(item) ? 'is-owned' : ''} title={t(`shop.item.${item}`)}>
                        <ItemArt id={item} size={34} />
                      </span>
                    ))}
                  </span>
                  <RewardChips reward={set.reward} dim={set.claimed} />
                </span>
                {set.claimed ? (
                  <Check className="ar-prog-done" size={20} strokeWidth={3} aria-label={t('prog.claimed')} />
                ) : complete ? (
                  claimButton({ kind: 'collection', id: set.id }, `c-${set.id}`)
                ) : (
                  <Lock size={16} aria-label={t('prog.locked')} />
                )}
              </div>
            )
          })}
        </div>
      )
    }

    const c = progress.community
    const hoursLeft = Math.max(0, Math.ceil((c.end - Date.now()) / 3_600_000))
    return (
      <div className="ar-prog-community">
        <h3>{t('prog.community.title')}</h3>
        <p>{t('prog.community.body')}</p>
        <Bar value={c.total / c.goal} label={`${formatNumber(Math.min(c.total, c.goal))} / ${formatNumber(c.goal)}`} />
        <p className="ar-hint">{c.reached ? t('prog.community.reached') : t('prog.community.timeLeft', { h: hoursLeft })}</p>
        <RewardChips reward={c.reward} dim={c.claimed} />
        {c.claimed ? (
          <p className="ar-prog-claimedline">
            <Check size={18} strokeWidth={3} /> {t('prog.claimed')}
          </p>
        ) : c.reached && c.joined ? (
          claimButton({ kind: 'community' }, 'community')
        ) : c.reached ? (
          <p className="ar-hint">{t('prog.community.notJoined')}</p>
        ) : (
          <p className="ar-hint">{c.joined ? t('prog.community.joined') : t('prog.community.play')}</p>
        )}
      </div>
    )
  }

  return (
    <Sheet title={t('prog.title')} onClose={onClose}>
      <div className="ar-prog-tabs" role="tablist">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'is-active' : ''} onClick={() => setTab(id)}>
            {label}
            {id === 'season' && claimable > 0 ? <span className="ar-prog-dot" /> : null}
          </button>
        ))}
      </div>
      {guest && <p className="ar-hint" style={{ margin: '8px 0 0' }}>{t('prog.guest')}</p>}
      {note && <p className={`ar-prog-note is-${note.tone}`}>{note.text}</p>}
      {body()}
    </Sheet>
  )
}
