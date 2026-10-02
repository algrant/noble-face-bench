// Where the sheet sits relative to the polyhedron's planes, and what that does to
// each line where two pieces meet. Every face's normal points away from the
// centre, so "outward" is the same for every copy of the piece.
import type { ExactSurface, Vec2, Vec3 } from '../types';
import { cross, dot, inFace, mul } from './math';
import type { Ctx } from './piece';

/** The sheet occupies zlo <= z <= zhi along the outward normal (model units). */
export function sheetSpan(exact: ExactSurface, t: number): [number, number] {
  return exact === 'inside' ? [0, t] : exact === 'outside' ? [-t, 0] : [-t / 2, t / 2];
}

/** Geometry of the line where piece g's plane meets this one. */
export interface LineFrame {
  /** unit normal to the line within this piece's plane, as 3D and as 2D face coordinates */
  w3: Vec3;
  w2: Vec2;
  /** w·nG and n·nG: a point at (d across, z up) lies at distance d·delta + z·gamma from G's plane */
  delta: number;
  gamma: number;
  nG: Vec3;
}

export function lineFrame(ctx: Ctx, g: number): LineFrame | null {
  const { p, D } = ctx, { u, v, n } = p.frame, nG = mul(D.place[g], n);
  let dir = cross(n, nG);
  const sn = Math.hypot(...dir);
  if (sn < 1e-9) return null;
  dir = dir.map(x => x / sn) as Vec3;
  const w3 = cross(dir, n);
  return { w3, w2: [dot(w3, u), dot(w3, v)], delta: dot(w3, nG), gamma: dot(n, nG), nG };
}

/** Clip a convex polygon to the half-plane a·p <= b. */
function clipHalf(poly: Vec2[], a: Vec2, b: number): Vec2[] {
  const out: Vec2[] = [], f = (q: Vec2) => a[0] * q[0] + a[1] * q[1] - b;
  poly.forEach((q, i) => {
    const r = poly[(i + 1) % poly.length], fq = f(q), fr = f(r);
    if (fq <= 0) out.push(q);
    if ((fq < 0 && fr > 0) || (fq > 0 && fr < 0)) { const s = fq / (fq - fr); out.push([q[0] + s * (r[0] - q[0]), q[1] + s * (r[1] - q[1])]); }
  });
  return out;
}

/**
 * How far two sheets overlap beside a shared edge, measured across this piece
 * from the edge (model units). Works in the cross-section at right angles to the
 * edge: each sheet is a half-strip (its material side of the edge, between zlo
 * and zhi along its outward normal), and the overlap is their intersection.
 */
export function edgeOverlap(ctx: Ctx, i: number, zlo: number, zhi: number, beyond = false): number {
  const { p, D } = ctx, c = p.contacts[i], { c: c0, u, v, n } = p.frame;
  const lf = lineFrame(ctx, c.g);
  if (!lf) return 0;
  // step 1e-3 off the edge to test sides: well clear of rounding in the stored placements
  const mid: Vec2 = [(c.a[0] + c.b[0]) / 2, (c.a[1] + c.b[1]) / 2], eps = 1e-3;
  // this piece's material side of the edge
  const fill = ctx.cfg.fill ?? 'filled';
  const sF = inFace([mid[0] + eps * lf.w2[0], mid[1] + eps * lf.w2[1]], p.face, fill) ? 1 : -1;
  // the neighbour's material side: step off the edge within its plane and test in its own frame
  const dir = cross(n, lf.nG), sn = Math.hypot(...dir), wG = cross(dir.map(x => x / sn) as Vec3, lf.nG);
  const mid3: Vec3 = [0, 1, 2].map(k => c0[k] + mid[0] * u[k] + mid[1] * v[k]) as Vec3;
  const probe: Vec3 = [0, 1, 2].map(k => mid3[k] + eps * wG[k]) as Vec3;
  const R = D.place[c.g], back = [R[0] * probe[0] + R[3] * probe[1] + R[6] * probe[2], R[1] * probe[0] + R[4] * probe[1] + R[7] * probe[2], R[2] * probe[0] + R[5] * probe[1] + R[8] * probe[2]];
  const rel: Vec3 = [back[0] - c0[0], back[1] - c0[1], back[2] - c0[2]];
  const sG = inFace([dot(rel, u), dot(rel, v)], p.face, fill) ? 1 : -1;
  // cross-section basis: x along this piece's material, y along its outward normal
  const xF: Vec3 = lf.w3.map(x => x * sF) as Vec3;
  const to2 = (w: Vec3): Vec2 => [dot(w, xF), dot(w, n)];
  const gw = to2(wG.map(x => x * sG) as Vec3), gn = to2(lf.nG);
  const big = 1e3 * (zhi - zlo + 1);
  // this sheet: on its material side of the edge, or (beyond) carried on past it, as a bridge would be
  let poly: Vec2[] = beyond ? [[-big, zlo], [0, zlo], [0, zhi], [-big, zhi]] : [[0, zlo], [big, zlo], [big, zhi], [0, zhi]];
  poly = clipHalf(poly, [-gw[0], -gw[1]], 0);                        // neighbour's material side
  poly = clipHalf(poly, [-gn[0], -gn[1]], -zlo);                     // neighbour's sheet: zlo <= p·gn
  poly = clipHalf(poly, gn, zhi);                                    //                    p·gn <= zhi
  return poly.length ? Math.max(0, ...poly.map(q => (beyond ? -q[0] : q[0]))) : 0;
}
