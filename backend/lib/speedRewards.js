// Mochi Speed Gold: one table for offline and online, so the two can never
// drift apart. Cosmetics-only economy: Gold buys looks, never pace.
//
// A win pays 450 (three times the old 150, which lost to a Mochi Run run by
// ~5x). Difficulty scales the whole table — easy rivals pay less, hard
// rivals pay more — and Sài Gòn's longer lap scales it too. Trial pays on
// the replayed time against the track's par, drift practice on the banked
// drift points the server replay computed: neither is a flat handout any
// more. Online pays the same place table (normal difficulty) but only for
// a verified finish against at least one other human, inside its own daily
// cap, so two accounts trading wins in a private room farm a bounded,
// slow trickle instead of the offline allowance.
const PRIZES = [450, 300, 210, 120, 60, 30]
const DIFFICULTY_MULT = { easy: 0.7, normal: 1, hard: 1.4 }
const DIFFICULTIES = new Set(Object.keys(DIFFICULTY_MULT))
/** Longer laps pay more: Sài Gòn ~20% longer on the clock, the snow peak
 *  ~45%, the desert ~45% (2.1 km lap). Prizes scale to match. */
const TRACK_PRIZE_SCALE = { saigon: 1.25, snow: 1.45, desert: 1.45, heritage: 1.4, phoco: 1.35 }
/** Offline Speed Gold a day (all modes together). ~7 normal wins. */
const GOLD_PER_DAY = 3000
/** Online Speed Gold a day, on top of the offline cap but much tighter. */
const ONLINE_GOLD_PER_DAY = 900
/** Online races that count towards quests/XP in a day. */
const ONLINE_RACES_PER_DAY = 10

const cleanDifficulty = (value) => (DIFFICULTIES.has(String(value)) ? String(value) : 'normal')

/** Gold for a place in a bot race at a difficulty (place 1..6). */
function racePrize({ track, place, difficulty }) {
  const base = PRIZES[Math.min(Math.max(place, 1), PRIZES.length) - 1]
  return Math.round(base * (TRACK_PRIZE_SCALE[track] ?? 1) * (DIFFICULTY_MULT[cleanDifficulty(difficulty)] ?? 1))
}

/**
 * Trial par times (seconds, 3 laps): the autopilot laps Sakura in ~99s,
 * Neon ~115s, Sài Gòn ~120s, the desert ~144s, the snow peak ~147s, so par
 * sits a little above a good human run. At par the trial pays 150; every second under par adds, every
 * second over takes away, floored so finishing always pays something and
 * capped below a race win.
 */
const TRIAL_PAR_S = { sakura: 112, neon: 128, saigon: 134, desert: 158, snow: 162, heritage: 150, phoco: 148 }
function trialPrize({ track, timeS }) {
  const par = TRIAL_PAR_S[track] ?? TRIAL_PAR_S.sakura
  const t = Number(timeS)
  if (!Number.isFinite(t) || t <= 0) return 30
  return Math.round(Math.min(300, Math.max(30, 150 + (par - t) * 6)))
}

/**
 * Drift practice pays on banked points from the server replay: a solid
 * two minutes banks a few thousand. 60 Gold to show up and slide, then
 * 1 Gold per 25 points, capped at 300.
 */
function driftPrize({ driftScore }) {
  const score = Math.max(0, Number(driftScore) || 0)
  return Math.round(Math.min(300, 60 + score / 25))
}

/** The prize an offline finish pays, by mode. `checked` is the replay's verdict. */
function offlinePrize({ track, mode, place, difficulty, timeS, driftScore }) {
  if (mode === 'trial') return trialPrize({ track, timeS })
  if (mode === 'drift') return driftPrize({ driftScore })
  return racePrize({ track, place, difficulty })
}

/**
 * Online prize: the place table at normal difficulty, but only a verified
 * finisher in a field with at least two distinct signed-in owners earns
 * (`humans` is that distinct-owner count). Bots-only rooms, guest alt
 * accounts and DNFs pay nothing — that is the anti-farm line, with the
 * daily cap behind it.
 */
function onlinePrize({ track, place, humans, finished }) {
  if (!finished || humans < 2) return 0
  return racePrize({ track, place, difficulty: 'normal' })
}

module.exports = {
  PRIZES,
  DIFFICULTY_MULT,
  DIFFICULTIES,
  TRACK_PRIZE_SCALE,
  GOLD_PER_DAY,
  ONLINE_GOLD_PER_DAY,
  ONLINE_RACES_PER_DAY,
  TRIAL_PAR_S,
  cleanDifficulty,
  racePrize,
  trialPrize,
  driftPrize,
  offlinePrize,
  onlinePrize,
}
