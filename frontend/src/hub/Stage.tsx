// Your hero on a podium in the middle of the lobby, wearing what you wear. The 3D scene starts after the page has been
// painted (the first paint must not wait for it); until it is ready, or on a device with no WebGL, a soft portrait stands in.
import { useEffect, useRef, useState } from 'react'
import { Gift, Shirt } from 'lucide-react'
import { useT } from '../lib/i18n'
import { CHARACTERS } from '../runner/config'
import { piecesOf } from '../runner/accessory-pieces'
import { heroColour, type Player } from '../player/usePlayer'
import { go } from './router'

type StageApi = import('../runner/fitting-stage').FittingStage

export function Stage({ player, gift }: { player: Player; gift?: { reward: number; onClaim: () => void } | null }) {
  const t = useT()
  const canvas = useRef<HTMLCanvasElement>(null)
  const stage = useRef<StageApi | null>(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const spec = CHARACTERS[player.hero]

  useEffect(() => {
    let disposed = false
    const el = canvas.current
    if (!el) return
    const start = (): void => {
      void import('../runner/fitting-stage')
        .then(({ FittingStage }) => {
          if (disposed) return
          const next = new FittingStage(el, player.hero, 'medium')
          next.onReady = () => setReady(true)
          stage.current = next
        })
        .catch(() => setFailed(true))
    }
    // After the first paint: the idle callback where there is one, a short timer where there is not.
    const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback
    const handle = idle ? idle(start, { timeout: 900 }) : window.setTimeout(start, 250)
    return () => {
      disposed = true
      if (idle) (window as unknown as { cancelIdleCallback: (h: number) => void }).cancelIdleCallback(handle)
      else window.clearTimeout(handle)
      stage.current?.dispose()
      stage.current = null
    }
    // The stage is built once; the effects below keep it in step with the player.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    stage.current?.setHero(player.hero)
  }, [player.hero, ready])
  useEffect(() => {
    stage.current?.setCostume(player.costume)
    stage.current?.setPieces(piecesOf(player.pieces))
  }, [player.costume, player.pieces, player.hero, ready])

  return (
    <section className="hb-stage" aria-label={spec.name}>
      <div className="hb-stage-glow" style={{ ['--hero' as string]: heroColour(player.hero) }} aria-hidden="true" />
      <canvas ref={canvas} className={`hb-stage-canvas${ready ? ' is-ready' : ''}`} />
      {!ready && !failed && <span className="hb-stage-hold" aria-hidden="true" style={{ ['--hero' as string]: heroColour(player.hero) }}>{spec.name.slice(0, 1)}</span>}
      {gift && (
        <button type="button" className="hb-stage-gift" onClick={gift.onClaim}>
          <Gift size={20} /> {t('hub.giftChip', { n: gift.reward })}
        </button>
      )}
      <button type="button" className="hb-stage-edit" onClick={() => go('runner', 'wardrobe')}>
        <Shirt size={20} /> {t('hub.change')}
      </button>
    </section>
  )
}
