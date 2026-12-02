import { Ghost, Lock, Play } from 'lucide-react'
import { DIFFICULTIES, type DifficultyId } from '../../../runner/config'
import { formatNumber, useT } from '../../../lib/i18n'
import { formatScore } from '../../../runner/utils'
import type { BoostId, ShopState } from '../../../lib/shopApi'
import { LoadoutBar } from './LoadoutBar'

/** Difficulty, the best score, and the one big button: PLAY, or the price to unlock the hero. */
export function PlayDock({
  difficulty,
  onDifficultyChange,
  best,
  unlocked,
  price,
  bank,
  buying,
  onStart,
  onUnlock,
  shop,
  onLoadout,
  onShop,
  ghostName,
  onGhost,
}: {
  difficulty: DifficultyId
  onDifficultyChange: (id: DifficultyId) => void
  best: number | null
  unlocked: boolean
  price: number
  bank: number
  buying: boolean
  onStart: () => void
  onUnlock: () => void
  shop: ShopState | null
  onLoadout: (ids: BoostId[]) => void
  onShop: () => void
  /** The ghost being raced, if any; the pill opens the picker. */
  ghostName: string | null
  onGhost: () => void
}) {
  const t = useT()
  const short = bank < price
  return (
    <div className="ar-home-dock">
      <div className="ar-home-bestrow">
        {best !== null && best > 0 && (
          <p className="ar-home-best">
            {t('home.best')}: <b>{formatScore(best)}</b>
          </p>
        )}
        {unlocked && (
          <button type="button" className={`ar-home-ghostpill${ghostName ? ' is-on' : ''}`} onClick={onGhost}>
            <Ghost size={14} aria-hidden="true" /> {ghostName ?? t('ghost.pill')}
          </button>
        )}
      </div>
      {unlocked && <LoadoutBar shop={shop} onChange={onLoadout} onShop={onShop} />}
      <div className="ar-home-diff" role="radiogroup" aria-label={t('set.difficulty')}>
        {DIFFICULTIES.map((item) => (
          <button
            key={item.id}
            type="button"
            role="radio"
            aria-checked={difficulty === item.id}
            className={difficulty === item.id ? 'is-active' : ''}
            onClick={() => onDifficultyChange(item.id)}
          >
            {t(`diff.${item.id}`)}
            <small>{t('diff.mult', { score: item.score, gold: item.bank })}</small>
          </button>
        ))}
      </div>
      {unlocked ? (
        <button type="button" className="ar-home-play" onClick={onStart}>
          <Play aria-hidden="true" /> {t('home.play')}
        </button>
      ) : (
        <>
          <button type="button" className="ar-home-play is-unlock" disabled={buying || short} onClick={onUnlock}>
            <Lock size={24} aria-hidden="true" /> {t('menu.unlock', { price: formatNumber(price) })}
          </button>
          {short && <p className="ar-home-need">{t('menu.needMore', { n: formatNumber(price - bank) })}</p>}
        </>
      )}
    </div>
  )
}
