// Mochi Speed: checking a time trial and an offline race. The browser sends the inputs of the whole
// run; the server plays them again with the same engine (lib/speed-engine.js is a build of
// frontend/src/games/speed/engine, `bun run build:speed-engine`) and trusts only its own answer —
// the trial's time, and the race's place. A ticket plus a wait plus a claimed place pays nothing.
//
// Different browsers round sin() and exp() in the last digit, so the replay may differ by a hair from the browser's
// clock. A claim is accepted when it is within a little of the replay; the replay's time is what gets stored.
const engine = require('./speed-engine')
const { VEHICLES } = require('./vehicles')

const TOLERANCE_S = 0.75
const TOLERANCE_RATIO = 0.012
const HEROES = new Set(['kai', 'mika', 'bjorn', 'nyx', 'rin', 'tim', 'ezgi', 'jeremy'])

// The garage's first five cars: gone from the garage, still in the engine so old board
// rows replay. They cannot be owned, so a *new* board run in one is refused (see
// routes/speed.js) — otherwise the fastest top speed in the game would be a free legacy car.
const LEGACY_CARS = new Set(['mochi', 'daifuku', 'ramune', 'taiyaki', 'dango', 'lachong', 'vinbus'])
/** Bought vehicles, by body id: owning `car_<body>` in the inventory unlocks the body. */
const SPECIAL_CARS = new Set(Object.values(VEHICLES).map((v) => v.body))
/** The twenty-one free garage cars. */
const FREE_CARS = new Set(Object.keys(engine.CARS).filter((id) => !LEGACY_CARS.has(id) && !SPECIAL_CARS.has(id)))

/** { ok, time, bestLap } for a good run; { ok: false, error } for anything else. */
function checkRun({ track, car, runs, claimed }) {
  if (!engine.TRACK_IDS.includes(track)) return { ok: false, error: 'unknown_track' }
  if (!Object.hasOwn(engine.CARS, car)) return { ok: false, error: 'unknown_car' }
  if (engine.validRuns(runs) === null) return { ok: false, error: 'bad_run' }
  const played = engine.simulate(track, car, runs)
  if (!played?.finished) return { ok: false, error: 'unfinished_run' }
  const claim = Number(claimed)
  if (!Number.isFinite(claim) || Math.abs(played.time - claim) > Math.max(TOLERANCE_S, claim * TOLERANCE_RATIO)) return { ok: false, error: 'replay_mismatch' }
  return { ok: true, time: played.time, bestLap: played.bestLap }
}

const MODES = new Set(['speed', 'items', 'trial', 'drift'])

/**
 * { ok, place, total, time, dist } for a race recording that really finishes on the
 * ticket's seed; { ok: false, error } otherwise. The claimed place is not an input:
 * the replay's place is the only one that pays. Different browsers may round a
 * photo-finish the other way — the server's place stands, as its time does on the
 * board — but an unfinished replay is refused without spending the ticket, so an
 * honest recording that disagrees by a hair can be sent again.
 */
function checkRace({ track, mode, car, seed, runs, difficulty }) {
  if (!engine.TRACK_IDS.includes(track)) return { ok: false, error: 'unknown_track' }
  if (!MODES.has(mode)) return { ok: false, error: 'bad_race' }
  if (!Object.hasOwn(engine.CARS, car)) return { ok: false, error: 'unknown_car' }
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) return { ok: false, error: 'bad_race' }
  if (engine.validRuns(runs) === null) return { ok: false, error: 'bad_run' }
  const played = engine.simulateRace(track, mode, car, seed, runs, difficulty)
  if (!played?.finished) return { ok: false, error: 'unfinished_run' }
  return { ok: true, place: played.place, total: played.total, time: played.time, dist: played.dist, driftScore: played.driftScore ?? 0 }
}

module.exports = { checkRun, checkRace, HEROES, TRACK_IDS: engine.TRACK_IDS, LEGACY_CARS, SPECIAL_CARS, FREE_CARS }
