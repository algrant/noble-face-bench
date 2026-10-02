import type { MultiPolygon, Ring, Vec2, Vec3 } from '../types';

export const isLeft = (a: Vec2, b: Vec2, p: Vec2) => (b[0] - a[0]) * (p[1] - a[1]) - (p[0] - a[0]) * (b[1] - a[1]);

/** Winding number of polygon Q around p (non-zero rule: inside when ≠ 0). */
export function winding(p: Vec2, Q: Vec2[]): number {
  let w = 0;
  for (let i = 0, n = Q.length; i < n; i++) {
    const a = Q[i], b = Q[(i + 1) % n];
    if (a[1] <= p[1]) { if (b[1] > p[1] && isLeft(a, b, p) > 0) w++; }
    else if (b[1] <= p[1] && isLeft(a, b, p) < 0) w--;
  }
  return w;
}

/** Even-odd point in ring (rings from the polygon booleans are simple). */
export function inRing(p: Vec2, R: Ring): boolean {
  let inside = false;
  for (let i = 0, j = R.length - 1; i < R.length; j = i++) {
    const a = R[i], b = R[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** Whether p is material in a face outline under the chosen fill. */
export const inFace = (p: Vec2, face: Vec2[], fill: 'filled' | 'open' = 'filled') => {
  const w = winding(p, face);
  return fill === 'open' ? w % 2 !== 0 : w !== 0;
};

export const inMP = (p: Vec2, mp: MultiPolygon) => mp.some(poly => inRing(p, poly[0]) && !poly.slice(1).some(h => inRing(p, h)));

export function segDist(p: Vec2, a: Vec2, b: Vec2): number {
  const vx = b[0] - a[0], vy = b[1] - a[1], L = vx * vx + vy * vy || 1;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / L));
  return Math.hypot(p[0] - a[0] - t * vx, p[1] - a[1] - t * vy);
}

/** Row-major 3x3 times vector, and its transpose (the inverse, for rotations and reflections). */
export const mul = (R: number[], v: Vec3): Vec3 => [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]];
export const mulT = (R: number[], v: Vec3): Vec3 => [R[0] * v[0] + R[3] * v[1] + R[6] * v[2], R[1] * v[0] + R[4] * v[1] + R[7] * v[2], R[2] * v[0] + R[5] * v[1] + R[8] * v[2]];
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];

export const ringArea = (r: Ring) => Math.abs(r.reduce((s, q, i) => (i ? s + r[i - 1][0] * q[1] - q[0] * r[i - 1][1] : 0), 0)) / 2;
