// Thickness check: sample this piece's sheet and ask, for every sample, whether
// another copy of the piece (placed by the symmetry group) occupies it.
import type { Vec2, Vec3 } from '../types';
import { inMP, inRing, mul, mulT, segDist } from './math';
import { edgeOverlap, sheetSpan } from './edges';
import { filletRing, mmPerUnit, reliefRings, type Ctx, type Piece } from './piece';

/** 0 collision · 1 thin edge seam (< 1 mm) · 2 crowded corner or pinch · 3 edge overlap (≥ 1 mm) */
export type CellKind = 0 | 1 | 2 | 3;
/** [x, y, kind, other piece] */
export type Cell = [number, number, CellKind, number];

export interface Collisions {
  cells: Cell[];
  /** sample spacing, model units */
  step: number;
  /** areas in mm² */
  clash: number;
  seam: number;
  corner: number;
  sharp: number;
  /** pieces collided with (kind 0) */
  pieces: number;
  /** per pinch, per gap: how far a bridge can reach (fraction of maxL) before touching another piece */
  free: number[][];
}

/**
 * Smallest relief (mm, measured along the edges) at self-crossing point k whose
 * shape covers the crowding found close around it: real collisions and pinch
 * crowding within four sheet thicknesses, and edge overlap within two. Longer runs
 * of edge overlap are left to the edge treatments. Capped below the bridges'
 * reach at this point, so a bridge still joins the lobes.
 */
export function suggestRelief(ctx: Ctx, coll: Collisions, k: number): number {
  const m = mmPerUnit(ctx.sheet), X = ctx.p.crossings[k], t = ctx.sheet.thick / m;
  const near = coll.cells.filter(([x, y, kind]) => {
    const d = Math.hypot(x - X[0], y - X[1]);
    return kind === 0 || kind === 2 ? d < 4 * t : kind === 3 ? d < 2 * t : false;
  });
  if (!near.length) return 0;
  // the relief scales about the point: binary-search the size that covers every crowded sample
  const covers = (rMm: number) => {
    const rings = reliefRings({ ...ctx, cfg: { ...ctx.cfg, reliefs: ctx.p.crossings.map((_, i) => (i === k ? rMm : 0)) } });
    return near.every(([x, y]) => rings.some(r => inRing([x, y], r)));
  };
  let lo = 0, hi = 12 * ctx.sheet.thick;
  if (!covers(hi)) return 0;
  for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (covers(mid)) hi = mid; else lo = mid; }
  let r = hi + coll.step * m;
  const bridged = (ctx.cfg.bridges[k] ?? []).map((f, j) => f * (ctx.gaps[k]?.[j]?.maxL ?? 0) * m).filter(L => L > 0);
  if (bridged.length) r = Math.min(r, 0.7 * Math.max(...bridged));
  return Math.ceil(r * 2) / 2;   // round up to 0.5 mm
}

/**
 * resolution: samples across the piece (150 for display; a search can use fewer).
 * free: also work out how far each bridge could reach (skipped in a search).
 */
export function computeCollisions(ctx: Ctx, pc: Piece, opts: { resolution?: number; free?: boolean } = {}): Collisions {
  const { p, D } = ctx, { c, u, v, n } = p.frame, t = pc.t, [x0, y0, x1, y1] = pc.bbox, m = mmPerUnit(ctx.sheet);
  const [zlo, zhi] = sheetSpan(ctx.sheet.exact ?? 'middle', t);
  const step = Math.max(x1 - x0, y1 - y0) / (opts.resolution ?? 150);
  const others = D.place.map((R, g) => (g ? { g, R, cg: mul(R, c), ng: mul(R, n) } : null)).filter(o => !!o);
  // Two sheets meeting at a shared edge overlap beside it, by an amount set by the
  // angle between them and where each sheet sits on its plane: measured exactly in
  // the cross-section. Under 1 mm reads as a seam; more is a real edge overlap.
  // "notch" is the same measure on the far side of the edge, where a bridge sits.
  const seams: Record<number, { a: Vec2; b: Vec2; sharp: boolean; w: number; notch: number }[]> = {};
  p.contacts.forEach((k, i) => {
    if (k.kind !== 'edge') return;
    const w = edgeOverlap(ctx, i, zlo, zhi);
    (seams[k.g] ||= []).push({ a: k.a, b: k.b, sharp: w * m >= 1, w: w + step, notch: edgeOverlap(ctx, i, zlo, zhi, true) + step });
  });
  // corners and pinches are where several pieces meet at one point: crowded by nature
  const near = (q: Vec2, r: number) => p.face.some(V => Math.hypot(q[0] - V[0], q[1] - V[1]) < r) || p.crossings.some(X => Math.hypot(q[0] - X[0], q[1] - X[1]) < 0.75 * r);
  // which other piece (if any) occupies point (x, y) of this piece's sheet
  const probe = (x: number, y: number): number => {
    for (const z of [zlo + 0.05 * t, (zlo + zhi) / 2, zhi - 0.05 * t]) {
      const P: Vec3 = [c[0] + x * u[0] + y * v[0] + z * n[0], c[1] + x * u[1] + y * v[1] + z * n[1], c[2] + x * u[2] + y * v[2] + z * n[2]];
      for (const o of others) {
        const dz = (P[0] - o.cg[0]) * o.ng[0] + (P[1] - o.cg[1]) * o.ng[1] + (P[2] - o.cg[2]) * o.ng[2];
        if (dz <= zlo || dz >= zhi) continue;
        const Q = mulT(o.R, P), d = [Q[0] - c[0], Q[1] - c[1], Q[2] - c[2]];
        if (inMP([d[0] * u[0] + d[1] * u[1] + d[2] * u[2], d[0] * v[0] + d[1] * v[1] + d[2] * v[2]], pc.mp)) return o.g;
      }
    }
    return -1;
  };
  const seamKind = (q: Vec2, g: number): CellKind | 0 => {
    const s = (seams[g] || []).find(s => segDist(q, s.a, s.b) < s.w);
    return s ? (s.sharp ? 3 : 1) : 0;
  };
  const notchable = (q: Vec2, g: number) => (seams[g] || []).some(s => segDist(q, s.a, s.b) < s.notch);

  const cells: Cell[] = [], touched = new Set<number>(), count = [0, 0, 0, 0];
  for (let y = y0 + step / 2; y < y1; y += step) for (let x = x0 + step / 2; x < x1; x += step) {
    if (!inMP([x, y], pc.mp)) continue;
    const hit = probe(x, y);
    if (hit < 0) continue;
    const kind = (seamKind([x, y], hit) || (near([x, y], 2 * t) ? 2 : 0)) as CellKind;
    cells.push([x, y, kind, hit]);
    count[kind]++;
    if (kind === 0) touched.add(hit);
  }

  // How far each gap's bridge can reach before it runs into another piece: sample
  // the largest bridge; a point at distance r along a ray whose bridge boundary is
  // at R is first covered at reach r / R. Hits beside a shared edge are handled by notches.
  const free = opts.free === false ? p.crossings.map((_, k) => ctx.gaps[k].map(() => 1)) : p.crossings.map((X, k) => ctx.gaps[k].map((g, j) => {
    const ring = filletRing(ctx, k, j, 1);
    if (!ring) return 1;
    let lim = 1;
    for (let ri = 0; ri <= 40; ri++) {
      const phi = g.a1 + 0.02 * g.alpha + 0.96 * g.alpha * ri / 40, dir = [Math.cos(phi), Math.sin(phi)];
      let R = 0;
      for (let s = 0; s <= 1.0001; s += 0.01) if (inRing([X[0] + dir[0] * s * g.maxL * 1.5, X[1] + dir[1] * s * g.maxL * 1.5], ring)) R = s * g.maxL * 1.5;
      for (let si = 1; si <= 30; si++) {
        const r = R * si / 30;
        if (r < 1.5 * t || r / R >= lim) continue;
        const q: Vec2 = [X[0] + dir[0] * r, X[1] + dir[1] * r], hit = probe(q[0], q[1]);
        if (hit >= 0 && !notchable(q, hit)) { lim = r / R; break; }
      }
    }
    return lim;
  }));

  const a = (step * m) ** 2;
  return { cells, step, clash: count[0] * a, seam: count[1] * a, corner: count[2] * a, sharp: count[3] * a, pieces: touched.size, free };
}
