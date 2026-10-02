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
 * The cross-section at right angles to a shared edge. x runs from the edge into
 * this piece's material, y along this piece's outward normal; the neighbour's
 * material direction (gw) and outward normal (gn) are expressed in the same basis.
 * Each sheet is a half-strip: this one x >= -ext, zlo <= y <= zhi; the neighbour's
 * p·gw >= -ext, zlo <= p·gn <= zhi. "ext" carries a sheet past the edge (> 0) or
 * trims it back (< 0).
 */
export interface EdgeSection { gw: Vec2; gn: Vec2; zlo: number; zhi: number; m2: Vec2 }

export function edgeSection(ctx: Ctx, i: number, zlo: number, zhi: number): EdgeSection | null {
  const { p, D } = ctx, c = p.contacts[i], { c: c0, u, v, n } = p.frame;
  const lf = lineFrame(ctx, c.g);
  if (!lf) return null;
  // step 1e-3 off the edge to test sides: well clear of rounding in the stored placements
  const mid: Vec2 = [(c.a[0] + c.b[0]) / 2, (c.a[1] + c.b[1]) / 2], eps = 1e-3;
  const fill = ctx.cfg.fill ?? 'filled';
  // this piece's material side of the edge
  const sF = inFace([mid[0] + eps * lf.w2[0], mid[1] + eps * lf.w2[1]], p.face, fill) ? 1 : -1;
  // the neighbour's material side: step off the edge within its plane and test in its own frame
  const dir = cross(n, lf.nG), sn = Math.hypot(...dir), wG = cross(dir.map(x => x / sn) as Vec3, lf.nG);
  const mid3: Vec3 = [0, 1, 2].map(k => c0[k] + mid[0] * u[k] + mid[1] * v[k]) as Vec3;
  const probe: Vec3 = [0, 1, 2].map(k => mid3[k] + eps * wG[k]) as Vec3;
  const R = D.place[c.g], back = [R[0] * probe[0] + R[3] * probe[1] + R[6] * probe[2], R[1] * probe[0] + R[4] * probe[1] + R[7] * probe[2], R[2] * probe[0] + R[5] * probe[1] + R[8] * probe[2]];
  const rel: Vec3 = [back[0] - c0[0], back[1] - c0[1], back[2] - c0[2]];
  const sG = inFace([dot(rel, u), dot(rel, v)], p.face, fill) ? 1 : -1;
  const xF: Vec3 = lf.w3.map(x => x * sF) as Vec3;
  const to2 = (w: Vec3): Vec2 => [dot(w, xF), dot(w, n)];
  return { gw: to2(wG.map(x => x * sG) as Vec3), gn: to2(lf.nG), zlo, zhi, m2: [lf.w2[0] * sF, lf.w2[1] * sF] };
}

/**
 * The same section seen from the neighbour. Both bases are orthonormal in 3D, so
 * this piece's axes in the neighbour's basis are the transposed dot products.
 * (m2 still refers to this piece's face coordinates.)
 */
export const swapSection = (S: EdgeSection): EdgeSection => ({ ...S, gw: [S.gw[0], S.gn[0]], gn: [S.gw[1], S.gn[1]] });

/** Area where the two sheets overlap, with each carried past (ext > 0) or trimmed back from (ext < 0) the edge. */
export function sectionOverlap(S: EdgeSection, extThis: number, extOther: number): number {
  const big = 1e3 * (S.zhi - S.zlo + 1);
  let poly: Vec2[] = [[-extThis, S.zlo], [big, S.zlo], [big, S.zhi], [-extThis, S.zhi]];
  poly = clipHalf(poly, [-S.gw[0], -S.gw[1]], extOther);   // p·gw >= -extOther
  poly = clipHalf(poly, [-S.gn[0], -S.gn[1]], -S.zlo);     // zlo <= p·gn
  poly = clipHalf(poly, S.gn, S.zhi);                      //        p·gn <= zhi
  let a = 0;
  for (let k = 0; k < poly.length; k++) { const q = poly[k], r = poly[(k + 1) % poly.length]; a += q[0] * r[1] - r[0] * q[1]; }
  return Math.abs(a) / 2;
}

const tiny = (S: EdgeSection) => ((S.zhi - S.zlo) * 1e-3) ** 2;

/** Smallest trim of the other sheet that clears this one, carried past the edge by ext. */
export function clearTrim(S: EdgeSection, ext: number): number {
  let lo = 0, hi = 40 * (S.zhi - S.zlo);
  if (sectionOverlap(S, ext, 0) <= tiny(S)) return 0;
  for (let k = 0; k < 40; k++) { const mid = (lo + hi) / 2; if (sectionOverlap(S, ext, -mid) <= tiny(S)) hi = mid; else lo = mid; }
  return hi;
}

/** Smallest trim, the same on both sheets, that leaves them just touching. */
export function equalTrim(S: EdgeSection): number {
  let lo = 0, hi = 40 * (S.zhi - S.zlo);
  if (sectionOverlap(S, 0, 0) <= tiny(S)) return 0;
  for (let k = 0; k < 40; k++) { const mid = (lo + hi) / 2; if (sectionOverlap(S, -mid, -mid) <= tiny(S)) hi = mid; else lo = mid; }
  return hi;
}

/**
 * How far this sheet must run past the edge for a tab to close the joint: to the
 * line where both sheets' outside faces meet (flush outside) or their inside faces
 * meet (flush inside). Negative means the tab stops short of the edge line.
 */
export function tabExtension(S: EdgeSection, shape: 'outside' | 'inside'): number {
  const z = shape === 'outside' ? S.zhi : S.zlo;
  // on this sheet's face y = z, where does the neighbour's face p·gn = z cross it?
  if (Math.abs(S.gn[0]) < 1e-9) return 0;
  const x = (z - z * S.gn[1]) / S.gn[0];
  return -x;
}

/** How far two sheets overlap beside a shared edge, measured across this piece from the edge (model units). */
export function edgeOverlap(ctx: Ctx, i: number, zlo: number, zhi: number, beyond = false): number {
  const S = edgeSection(ctx, i, zlo, zhi);
  if (!S) return 0;
  const big = 1e3 * (zhi - zlo + 1);
  // this sheet: on its material side of the edge, or (beyond) carried on past it, as a bridge would be
  let poly: Vec2[] = beyond ? [[-big, zlo], [0, zlo], [0, zhi], [-big, zhi]] : [[0, zlo], [big, zlo], [big, zhi], [0, zhi]];
  poly = clipHalf(poly, [-S.gw[0], -S.gw[1]], 0);
  poly = clipHalf(poly, [-S.gn[0], -S.gn[1]], -zlo);
  poly = clipHalf(poly, S.gn, zhi);
  return poly.length ? Math.max(0, ...poly.map(q => (beyond ? -q[0] : q[0]))) : 0;
}
