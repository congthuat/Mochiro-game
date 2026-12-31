// Mochi Speed track facts the server needs to judge a claim: lap length, the shortest
// believable race, and a coarse centreline to check a reported position against the
// distance it claims. The shapes mirror frontend/src/games/speed/engine/track.ts
// (sakura/neon are sine loops, the rest are authored point by point); if a track's outline
// changes there, change it here too or honest online states start being refused.
//
// Lengths are the curve lengths the client measures (Track.length), not the polyline
// through the outline points, because `dist` on the wire is counted in curve metres.
const TRACK_INFO = {
  sakura: { length: 1468.2, minFinishS: 80, minTicketS: 75 },
  neon: { length: 1507.7, minFinishS: 80, minTicketS: 75 },
  saigon: { length: 1474.4, minFinishS: 92, minTicketS: 88 },
  // The desert lap is 2.1 km of mostly flat-out road (~144 s for the
  // autopilot); the snow lap is technical (~147 s). Minimums sit well under
  // a great human run and well over anything a shortcut could claim.
  desert: { length: 2100.6, minFinishS: 118, minTicketS: 112 },
  snow: { length: 1783.0, minFinishS: 122, minTicketS: 116 },
  // Di Sản Việt: ~1.9 km of wide straights through four gates; minimums set
  // after measuring the autopilot, well under a great human lap.
  heritage: { length: 2045.3, minFinishS: 112, minTicketS: 106 },
  // Phố Cổ: ~1.55 km of narrow street and square corners; the autopilot
  // laps it in ~135 s over three laps, minimums well under a great human run.
  phoco: { length: 1552.8, minFinishS: 108, minTicketS: 102 },
}

/** Drift practice is a fixed two minutes on the clock (DRIFT_PRACTICE_SECONDS). */
const DRIFT_MIN_TICKET_S = 110

function sineLoop(count, base, terms, xScale) {
  const points = []
  for (let i = 0; i < count; i += 1) {
    const a = (i / count) * Math.PI * 2
    let r = base
    for (const [k, amp, phase] of terms) r += base * amp * Math.sin(k * a + phase)
    points.push([Math.cos(a) * r * xScale, Math.sin(a) * r])
  }
  return points
}

const OUTLINES = {
  sakura: () => sineLoop(44, 160, [[2, 0.22, 0.6], [3, 0.13, 1.9], [5, 0.07, 0.4]], 1.55),
  neon: () => sineLoop(52, 150, [[2, 0.18, 2.2], [4, 0.09, 0.3], [6, 0.03, 1.1]], 1.8),
  saigon: () => [
    [-44, 168], [66, 166], [176, 163], [251, 149], [305, 119], [330, 69],
    [326, 17], [298, -20], [259, -40], [211, -32], [154, -52], [92, -46],
    [30, -62], [-30, -57], [-92, -71], [-149, -72], [-193, -77], [-225, -69],
    [-248, -44], [-259, -4], [-261, 44], [-258, 92], [-241, 130], [-197, 155],
    [-130, 168],
  ],
  desert: () => [
    [-380, -150], [-180, -156], [40, -158], [250, -152],
    [360, -128], [425, -70], [442, 8], [408, 84],
    [322, 138], [205, 162], [80, 150], [-40, 166],
    [-170, 158], [-292, 138], [-385, 92], [-432, 18],
    [-430, -68], [-408, -122],
  ],
  snow: () => [
    [-240, -170], [-70, -178], [100, -172], [225, -148],
    [300, -92], [306, -8], [248, 58], [158, 44],
    [96, -6], [38, 34], [-14, 96], [-86, 128],
    [-162, 104], [-206, 152], [-282, 160], [-348, 104],
    [-360, 8], [-324, -88], [-288, -142],
  ],
  heritage: () => [
    [-320, -170], [-80, -178], [160, -172], [330, -140],
    [405, -60], [410, 40], [350, 120], [220, 165],
    [20, 178], [-200, 168], [-350, 120], [-415, 30],
    [-410, -70], [-375, -140],
  ],
  phoco: () => [
    [-160, -150], [-40, -150], [90, -150], [190, -150],
    [232, -149], [254, -140], [264, -118], [266, -88],
    [266, -20], [266, 55], [262, 105],
    [252, 134], [228, 150], [190, 157], [110, 158], [70, 157],
    [44, 151], [33, 128], [32, 104], [22, 83], [-8, 77],
    [-90, 76], [-180, 76], [-232, 72], [-256, 52], [-264, 18],
    [-264, -50], [-260, -105], [-248, -134], [-218, -148],
  ],
}

// Centreline segments with cumulative arc length, built once. The polyline through the
// outline points is a few metres shorter than the curve over a lap, so arc positions are
// scaled to the curve length before they are compared with a claimed `dist`.
const CENTRELINES = {}
for (const [id, outline] of Object.entries(OUTLINES)) {
  const points = outline()
  const segments = []
  let total = 0
  for (let i = 0; i < points.length; i += 1) {
    const [x1, z1] = points[i]
    const [x2, z2] = points[(i + 1) % points.length]
    const len = Math.hypot(x2 - x1, z2 - z1)
    segments.push({ x1, z1, dx: x2 - x1, dz: z2 - z1, len, start: total })
    total += len
  }
  CENTRELINES[id] = { segments, total, scale: TRACK_INFO[id].length / total }
}

/**
 * Where (x, z) sits on a track: `arc` metres along the lap from the start line and
 * `off` metres from the centreline. Null for an unknown track.
 */
function projectOnTrack(track, x, z) {
  const line = CENTRELINES[track]
  if (!line) return null
  let best = null
  for (const s of line.segments) {
    const t = s.len === 0 ? 0 : Math.max(0, Math.min(1, ((x - s.x1) * s.dx + (z - s.z1) * s.dz) / (s.len * s.len)))
    const px = s.x1 + s.dx * t
    const pz = s.z1 + s.dz * t
    const off = Math.hypot(x - px, z - pz)
    if (!best || off < best.off) best = { arc: (s.start + s.len * t) * line.scale, off }
  }
  return best
}

/** The centreline point `arc` metres along the lap (wraps). Used by tests to place a car honestly. */
function pointAtArc(track, arc) {
  const line = CENTRELINES[track]
  if (!line) return null
  const length = TRACK_INFO[track].length
  const target = (((arc % length) + length) % length) / line.scale
  for (const s of line.segments) {
    if (target <= s.start + s.len || s === line.segments[line.segments.length - 1]) {
      const t = s.len === 0 ? 0 : Math.max(0, Math.min(1, (target - s.start) / s.len))
      return { x: s.x1 + s.dx * t, z: s.z1 + s.dz * t }
    }
  }
  return null
}

/** Shortest believable seconds between a race ticket being issued and its finish. */
function minTicketSeconds(track, mode) {
  if (mode === 'drift') return DRIFT_MIN_TICKET_S
  return TRACK_INFO[track]?.minTicketS ?? 75
}

module.exports = { TRACK_INFO, DRIFT_MIN_TICKET_S, projectOnTrack, pointAtArc, minTicketSeconds }
