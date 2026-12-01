import { Check, Lock } from 'lucide-react'
import { CHARACTERS, CHARACTER_IDS, heroColorCss, type CharacterId } from '../../../runner/config'
import { formatNumber, useT } from '../../../lib/i18n'
import type { EconomyState } from '../../../lib/runnerApi'
import { heroPrice, heroUnlocked } from '../RushEconomy'
import { PerkGlyph } from './perkIcon'
import { Sheet } from './Sheet'

/** Every hero at a glance, with the whole ability text (the carousel shows one at a time). */
export function HeroSheet({
  character,
  economy,
  levels,
  onPick,
  onClose,
}: {
  character: CharacterId
  economy: EconomyState | null
  levels?: Record<string, number>
  onPick: (id: CharacterId) => void
  onClose: () => void
}) {
  const t = useT()
  return (
    <Sheet title={t('home.heroes')} onClose={onClose}>
      <div className="ar-home-heroes">
        {CHARACTER_IDS.map((id) => {
          const spec = CHARACTERS[id]
          const owned = heroUnlocked(economy, id)
          const price = heroPrice(economy, id)
          const active = id === character
          return (
            <button
              key={id}
              type="button"
              className={`ar-home-herocard ar-home-candy${active ? ' is-active' : ''}`}
              style={{ ['--ar-accent' as string]: heroColorCss(id) }}
              onClick={() => {
                onPick(id)
                onClose()
              }}
            >
              <span className="ar-home-herodot" />
              {levels?.[id] ? <span className="ar-home-herolvl">{t('prog.level', { n: levels[id] })}</span> : null}
              <span className="ar-home-heroname">{spec.name}</span>
              <span className="ar-home-heroperk">
                <PerkGlyph id={spec.perk.id} size={18} />
                <span>{t(`perk.${spec.perk.id}`)}</span>
              </span>
              {active ? (
                <span className="ar-home-herostatus">
                  <Check size={13} strokeWidth={3} aria-hidden="true" /> {t('char.inUse')}
                </span>
              ) : !owned ? (
                <span className="ar-home-herostatus is-price">
                  <Lock size={12} aria-hidden="true" /> {formatNumber(price)}
                </span>
              ) : price > 0 ? (
                <span className="ar-home-herostatus">{t('shop.owned')}</span>
              ) : null}
            </button>
          )
        })}
      </div>
    </Sheet>
  )
}
