// Haptic feedback through the Vibration API (Android browsers; iOS Safari has none, and the calls
// then do nothing). Every cue is a few milliseconds so it feels like a tick, not a buzz, and the
// player can switch it off in Settings.
let enabled = true
let last = 0

export function setHaptics(on: boolean): void {
  enabled = on
}

/** One vibration, with a floor between cues so a stream of coins is not a continuous hum. */
export function buzz(pattern: number | number[], minGapMs = 0): void {
  if (!enabled || typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return
  const now = performance.now()
  if (now - last < minGapMs) return
  last = now
  try {
    navigator.vibrate(pattern)
  } catch {
    // Some browsers refuse outside a user gesture; a missed tick is fine.
  }
}

/** The cue that goes with a game sound, by its name. */
export function hapticFor(sound: string): void {
  switch (sound) {
    case 'coin':
      buzz(6, 110)
      break
    case 'land':
      buzz(10, 80)
      break
    case 'power':
    case 'shield':
      buzz(22, 60)
      break
    case 'boost':
      buzz([18, 30, 30], 80)
      break
    case 'smash':
      buzz(28, 60)
      break
    case 'hit':
      buzz([70, 40, 140])
      break
    default:
      break
  }
}
