// Ghost storage: a run is a flat list of [distance m, lane x, height y] taken every 0.25 s.
const { dbQuery } = require('../db/client')

const STEP_S = 0.25
const MAX_SAMPLES = 2400 // ten minutes of running
const HERO_IDS = new Set(['kai', 'mika', 'bjorn', 'nyx', 'rin', 'tim', 'ezgi', 'jeremy'])

/** Fastest believable pace between two samples, in metres per second (the game tops out near 46). */
const MAX_SPEED = 70

/** Keeps `flat` (numbers, three per sample) if it looks like a run; returns the cleaned array or null. */
function cleanSamples(flat) {
  if (!Array.isArray(flat) || flat.length < 12 || flat.length > MAX_SAMPLES * 3 || flat.length % 3 !== 0) return null
  const out = []
  let last = 0
  for (let i = 0; i < flat.length; i += 3) {
    const d = Number(flat[i])
    const x = Number(flat[i + 1])
    const y = Number(flat[i + 2])
    if (![d, x, y].every(Number.isFinite)) return null
    // Distance only grows, a lane is within the road, and a jump has a ceiling.
    if (d < last - 0.001 || d > 100_000 || Math.abs(x) > 8 || y < -1 || y > 12) return null
    if (i > 0 && (d - last) / STEP_S > MAX_SPEED) return null
    last = d
    out.push(Math.round(d * 10) / 10, Math.round(x * 10) / 10, Math.round(y * 10) / 10)
  }
  return out
}

/** Stores the ghost when it beats the one on file for this player. */
async function saveGhost(clientId, name, hero, score, distanceM, flat) {
  const samples = cleanSamples(flat)
  if (!samples) return false
  // The recording has to end where the run did, give or take a few seconds of road.
  const recorded = samples[samples.length - 3]
  if (Math.abs(recorded - distanceM) > Math.max(60, distanceM * 0.15)) return false
  const { rows } = await dbQuery(
    `INSERT INTO runner_ghosts (client_id, name, hero, score, distance_m, samples)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (client_id) DO UPDATE SET name = EXCLUDED.name, hero = EXCLUDED.hero, score = EXCLUDED.score,
       distance_m = EXCLUDED.distance_m, samples = EXCLUDED.samples, updated_at = NOW()
     WHERE runner_ghosts.score < EXCLUDED.score
     RETURNING id`,
    [clientId, String(name).slice(0, 40), HERO_IDS.has(String(hero)) ? String(hero) : null, Math.round(score), Math.round(distanceM), JSON.stringify(samples)]
  )
  return rows.length > 0
}

module.exports = { STEP_S, saveGhost, cleanSamples }
