// Cabin measurements and cockpit camera maths. Vehicles carry no driver or
// pet (removed 2026-12-23 at the owner's request); the cabin numbers still
// place the detailed cockpit interior and the in-car cameras. Pure data (no
// three.js) so scripts/speed-driver-check.ts can verify the cockpit
// projection against the measured vertices of every vehicle.
import type { VehicleKind } from './cars'

/** The cabin of one car, measured from its real model (car-model.ts), in car-local metres. */
export interface Cabin {
  /** Centre of the steering wheel. */
  wheel: { x: number; y: number; z: number }
  /** Steering wheel radius. */
  wheelRadius: number
  /** Top of the glass over the seat. */
  glassTop: number
  /** Top of the seat cushion. */
  cushionY: number
  /** Ordinary car unless this is a formula car, motorcycle or heavy vehicle.
      For a motorcycle, `wheel` is the handlebar centre and `wheelRadius` the
      half-spread of the grips. */
  kind?: VehicleKind
}

/**
 * Key dimensions of the detailed cockpit interior, derived from one car's
 * measured cabin.
 *
 * Two failed passes taught the proportions the hard way. Eye 0.38 m behind
 * the wheel put the wheel centre below the frame and the dash pad became a
 * black slab. Eye 1.12 m behind the wheel fixed the projection numbers but
 * read as sitting in the back seat of a bus: giant mirror, passenger seat
 * back filling a quarter of the frame, screens floating like tablets — the
 * screenshot the user sent back on 2026-12-22. A real driver's eye sits
 * ~0.58 m behind the wheel centre and ~0.30 m above it, with a wide lens;
 * the dash rear edge is ~0.30 m ahead of the wheel. These numbers are chosen
 * by projected screen position (projectCockpit below, checked in
 * scripts/speed-driver-check.ts) AND by screenshot: the harness in
 * frontend/harness.html renders the real game headlessly, and no cockpit
 * change ships without looking at the picture.
 */
export interface CockpitLayout {
  /** Interior width across the dash/doors (m), inside the body shell. */
  width: number
  /** Top of the dash pad at its rear (driver-side) edge. */
  dashTopY: number
  /** Rear edge of the dash pad, nearest the driver. */
  dashRearZ: number
  /** Front edge of the dash pad, under the windscreen. */
  dashZ: number
  /** Reference (desktop) cockpit eye. cockpitCamera adapts it to the aspect. */
  eyeX: number
  eyeY: number
  eyeZ: number
  /** Headliner height: at the glass top, never through the roof. */
  roofY: number
  clusterY: number
  clusterZ: number
  screenX: number
  screenY: number
  screenZ: number
  seatZ: number
}

export function cockpitLayout(cabin: Cabin, halfWidth: number): CockpitLayout {
  const eye = cockpitCamera(cabin, 16 / 9)
  const kind = cabin.kind ?? 'car'
  return {
    width: Math.min(halfWidth * 2 - (kind === 'heavy' ? 0.28 : 0.1), kind === 'heavy' ? 2.2 : cabin.glassTop < 1.05 ? 1.32 : 1.94),
    // Stage 2: the dash sits lower (was +0.03 over the wheel centre, ~40% of
    // the frame with its face) so the road owns the middle of the picture.
    // Still no windscreen frame, still one compact cluster low behind the rim.
    dashTopY: cabin.wheel.y + (kind === 'heavy' ? -0.13 : kind === 'formula' || kind === 'moto' ? -0.16 : -0.05),
    dashRearZ: cabin.wheel.z + (kind === 'heavy' ? 0.34 : 0.3),
    dashZ: cabin.wheel.z + (kind === 'heavy' ? 0.86 : 0.78),
    eyeX: eye.x,
    eyeY: eye.y,
    eyeZ: eye.z,
    roofY: cabin.glassTop + 0.03,
    // One compact cluster, recessed low behind the wheel: its top stays
    // below the dash line and the horizon, never a floating slab in the
    // sightline (the two-frame cockpit the user sent back, 2026-12-23).
    clusterY: cabin.wheel.y + (kind === 'heavy' ? -0.04 : -0.01),
    clusterZ: cabin.wheel.z + 0.38,
    screenX: cabin.wheel.x - 0.45,
    screenY: cabin.wheel.y - 0.02,
    screenZ: cabin.wheel.z + 0.36,
    seatZ: cabin.wheel.z - 0.3,
  }
}

export interface CockpitCamera {
  x: number
  y: number
  z: number
  /** Vertical field of view in degrees, before the small speed stretch. */
  fov: number
  /** Look pitch in radians; positive looks slightly up, lowering the dash in frame. */
  pitch: number
}

/**
 * The cockpit eye for a screen aspect: a real driver's head position, ~0.58 m
 * behind the wheel centre on desktop, almost over the seat axis, with a wide
 * 66° lens. A portrait phone pulls the eye a little further back and widens
 * the lens so the wheel, cluster and screen stay inside the narrow frame.
 */
export function cockpitCamera(cabin: Cabin, aspect: number): CockpitCamera {
  const t = Math.max(0, Math.min(1, (aspect - 0.55) / 0.75))
  const lerp = (a: number, b: number): number => a + (b - a) * t
  const kind = cabin.kind ?? 'car'
  if (kind === 'moto') {
    return { x: 0, y: cabin.wheel.y + lerp(0.48, 0.42), z: cabin.wheel.z - lerp(0.86, 0.62), fov: lerp(74, 68), pitch: lerp(0.02, 0.01) }
  }
  if (kind === 'formula') {
    return { x: 0, y: cabin.wheel.y + lerp(0.42, 0.37), z: cabin.wheel.z - lerp(0.82, 0.62), fov: lerp(74, 69), pitch: lerp(0.02, 0.01) }
  }
  if (kind === 'heavy') {
    // Further back and higher than a car: at 0.54 m behind the big truck
    // wheel the rim filled the frame and hid the cluster (Daichi cockpit
    // screenshot, 2026-12-23).
    return {
      x: cabin.wheel.x * lerp(0.85, 0.9),
      y: Math.min(cabin.wheel.y + lerp(0.46, 0.42), cabin.glassTop - 0.08),
      z: cabin.wheel.z - lerp(1.05, 0.78),
      fov: lerp(72, 66),
      pitch: lerp(0.035, 0.02),
    }
  }
  const lowCanopy = cabin.glassTop < 1.05
  return {
    x: cabin.wheel.x * lerp(0.85, 0.9),
    y: lowCanopy ? cabin.wheel.y + lerp(0.46, 0.42) : Math.min(cabin.wheel.y + lerp(0.36, 0.34), cabin.glassTop - 0.06),
    z: cabin.wheel.z - (lowCanopy ? lerp(1.05, 0.74) : lerp(0.98, 0.58)),
    fov: lerp(72, 66),
    pitch: lerp(0.03, 0.015),
  }
}

export interface ScreenPoint {
  /** -1 left edge .. 1 right edge. */
  x: number
  /** 0 bottom edge .. 1 top edge. */
  y: number
}

export interface CockpitProjection {
  aspect: number
  dashTop: ScreenPoint
  wheelCentre: ScreenPoint
  wheelTop: ScreenPoint
  wheelBottom: ScreenPoint
  wheelLeft: ScreenPoint
  wheelRight: ScreenPoint
  clusterCentre: ScreenPoint
  clusterTop: ScreenPoint
  horizon: ScreenPoint
}

/**
 * Projects the cockpit's key points onto a screen of the given aspect, in car
 * space looking along +z. Note the sign: looking along +z, the driver's side
 * (+x, where every measured wheel sits) is the LEFT of the frame.
 */
export function projectCockpit(cabin: Cabin, halfWidth: number, aspect: number): CockpitProjection {
  const L = cockpitLayout(cabin, halfWidth)
  const eye = cockpitCamera(cabin, aspect)
  const tanV = Math.tan((eye.fov * Math.PI) / 360)
  const tanH = tanV * aspect
  const project = (x: number, y: number, z: number): ScreenPoint => {
    const dx = x - eye.x
    const dy = y - eye.y
    const dz = z - eye.z
    const depth = dy * Math.sin(eye.pitch) + dz * Math.cos(eye.pitch)
    const vert = dy * Math.cos(eye.pitch) - dz * Math.sin(eye.pitch)
    return { x: -dx / (depth * tanH), y: (vert / (depth * tanV) + 1) / 2 }
  }
  const wx = cabin.wheel.x
  const wy = cabin.wheel.y
  const wz = cabin.wheel.z
  const wr = cabin.wheelRadius
  return {
    aspect,
    dashTop: project(eye.x, L.dashTopY, L.dashRearZ),
    wheelCentre: project(wx, wy, wz),
    wheelTop: project(wx, wy + wr, wz),
    wheelBottom: project(wx, wy - wr, wz),
    wheelLeft: project(wx + wr, wy, wz),
    wheelRight: project(wx - wr, wy, wz),
    clusterCentre: project(wx, L.clusterY, L.clusterZ),
    clusterTop: project(wx, L.clusterY + 0.07, L.clusterZ),
    horizon: project(eye.x, eye.y, eye.z + 100),
  }
}
