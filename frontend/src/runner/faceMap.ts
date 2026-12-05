// Where a hero's face lives in the head texture: a free block of the 1024² atlas, front-projected,
// 480 px per bind-space unit. Every persona paints its face here, and the expression layer
// (expression.ts) repaints the eyes, brows and mouth in the same place.
export const FACE = { left: 400, top: 320, scale: 480, half: 0.6, bottom: 1.18, ceiling: 1.92 } as const
export const faceU = (x: number): number => FACE.left + (x + FACE.half) * FACE.scale
export const faceV = (y: number): number => FACE.top + (FACE.ceiling - y) * FACE.scale
