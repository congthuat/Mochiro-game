// Mochi Speed: checking a time trial. The browser sends the inputs of the whole run and the time it says it got;
// the server plays the inputs again with the same engine (lib/speed-engine.js is a build of
// frontend/src/games/speed/engine, `bun run build:speed-engine`) and trusts only its own answer.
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
const LEGACY_CARS = new Set(['mochi', 'daifuku', 'ramune', 'taiyaki', 'dango', 'lachong'])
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

module.exports = { checkRun, HEROES, TRACK_IDS: engine.TRACK_IDS, LEGACY_CARS, SPECIAL_CARS, FREE_CARS }
