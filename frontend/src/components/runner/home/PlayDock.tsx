import { Lock, Play } from 'lucide-react'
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
}) {
  const t = useT()
  const short = bank < price
  return (
    <div className="ar-home-dock">
      {best !== null && best > 0 && (
        <p className="ar-home-best">
          {t('home.best')}: <b>{formatScore(best)}</b>
        </p>
      )}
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
        <div className="ar-home-playrow">
          <button type="button" className="ar-home-play" onClick={onStart}>
            <Play aria-hidden="true" /> {t('home.play')}
          </button>
          <LoadoutBar shop={shop} onChange={onLoadout} onShop={onShop} />
        </div>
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
