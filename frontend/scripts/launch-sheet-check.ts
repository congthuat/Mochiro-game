// Regression check for the launch sheet load state: a failed game load must never
// settle as 'ready' (that lit the Play button for a game that never arrived).
// Run: bun scripts/launch-sheet-check.ts
import { settleLoad } from '../src/hub/loadState'

let failures = 0
const check = (name: string, ok: boolean): void => {
  console.log(`${ok ? 'ok' : 'FAIL'} - ${name}`)
  if (!ok) failures++
}

check('successful load is ready', (await settleLoad(async () => ({}))) === 'ready')
check(
  'rejected load is failed, not ready',
  (await settleLoad(async () => {
    throw new Error('chunk failed')
  })) === 'failed',
)
check(
  'synchronously throwing load is failed',
  (await settleLoad(() => {
    throw new Error('boom')
  })) === 'failed',
)

// Retry after a failure can still reach ready.
let attempts = 0
const flaky = async (): Promise<object> => {
  attempts++
  if (attempts === 1) throw new Error('offline')
  return {}
}
check('first attempt fails', (await settleLoad(flaky)) === 'failed')
check('retry succeeds', (await settleLoad(flaky)) === 'ready')

if (failures) process.exit(1)
console.log('launch-sheet load state: all checks passed')
