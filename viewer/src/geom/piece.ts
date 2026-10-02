// The cut piece = face (non-zero fill) + bridges in the gaps beside each pinch
// − halving slots − notches for other pieces' bridges. Every copy is placed by
// the chosen symmetry group, so this one piece decides the whole model.
import polygonClipping from 'polygon-clipping';
import type { Design, MultiPolygon, PieceConfig, Poly, Ring, Sheet, Vec2, Vec3 } from '../types';
import { cross, dot, inMP, isLeft, mul, winding } from './math';

export interface Gap { a1: number; a2: number; alpha: number; mid: number; maxL: number }

/** Everything piece geometry depends on. */
export interface Ctx { p: Poly; D: Design; cfg: PieceConfig; gaps: Gap[][]; sheet: Sheet }

export interface Piece { mp: MultiPolygon; t: number; bbox: [number, number, number, number] }

export interface SlotInfo { e: 0 | 1; u: number; fixed: boolean; seed: number; free: boolean; conflict: boolean }

export const mmPerUnit = (sheet: Sheet) => Math.max(1, sheet.diam || 200) / 2;
const close = (r: Ring): Ring => [...r, r[0]];

/** Empty wedges beside a pinch, between the edges that pass through it. */
export function gapsAt(face: Vec2[], X: Vec2): Gap[] {
  const rays: { ang: number; len: number }[] = [];
  for (let i = 0; i < face.length; i++) {
    const a = face[i], b = face[(i + 1) % face.length], L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
    if (Math.abs(isLeft(a, b, X)) / Math.sqrt(L2) > 1e-4) continue;
    const t = ((X[0] - a[0]) * (b[0] - a[0]) + (X[1] - a[1]) * (b[1] - a[1])) / L2;
    for (const [q, ok] of [[a, t > 1e-6], [b, t < 1 - 1e-6]] as const)
      if (ok) rays.push({ ang: Math.atan2(q[1] - X[1], q[0] - X[0]), len: Math.hypot(q[0] - X[0], q[1] - X[1]) });
  }
  rays.sort((r, s) => r.ang - s.ang);
  const gaps: Gap[] = [];
  rays.forEach((r1, i) => {
    const r2 = rays[(i + 1) % rays.length];
    const a2 = r2.ang + (i === rays.length - 1 ? 2 * Math.PI : 0), alpha = a2 - r1.ang;
    if (alpha < 1e-4 || alpha > Math.PI - 1e-4) return;
    const mid = (r1.ang + a2) / 2;
    if (winding([X[0] + 1e-5 * Math.cos(mid), X[1] + 1e-5 * Math.sin(mid)], face) !== 0) return;
    gaps.push({ a1: r1.ang, a2, alpha, mid, maxL: Math.min(r1.len, r2.len) });
  });
  return gaps;
}

export const gapsFor = (p: Poly) => p.crossings.map(X => gapsAt(p.face, X));

/** Default: bridge the widest gap at each pinch a third of the way out, curved. */
export function defaultConfig(p: Poly): PieceConfig {
  const gaps = gapsFor(p);
  return {
    bridges: gaps.map(g => {
      let best = -1;
      g.forEach((q, j) => { if (best < 0 || q.alpha > g[best].alpha) best = j; });
      return g.map((_, j) => (j === best ? 0.35 : 0));
    }),
    styles: gaps.map(g => g.map(() => 'curve' as const)),
    slots: {},
    clear: 0.2,
  };
}

/** A saved config is reused only if it still fits this polyhedron's pinches and gaps. */
export function fitsConfig(p: Poly, cfg: PieceConfig | undefined): cfg is PieceConfig {
  const gaps = gapsFor(p);
  return !!cfg && Array.isArray(cfg.bridges) && cfg.bridges.length === gaps.length && cfg.bridges.every((b, k) => b.length === gaps[k].length)
    && Array.isArray(cfg.styles) && cfg.styles.length === gaps.length;
}

/** Bridge in gap j of pinch k. Both shapes scale about the pinch with reach, so reach 1 bounds every smaller one. */
export function filletRing(ctx: Ctx, k: number, j: number, reach: number): Ring | null {
  const g = ctx.gaps[k]?.[j];
  if (!g || reach <= 0) return null;
  const X = ctx.p.crossings[k], L = reach * g.maxL;
  // the sides run along the lobe edges; tuck them 0.5° into the lobes so the union fuses
  const tuck = 0.5 * Math.PI / 180, out = (a: number, r: number): Vec2 => [X[0] + r * Math.cos(a), X[1] + r * Math.sin(a)];
  if ((ctx.cfg.styles[k]?.[j] ?? 'curve') === 'straight') {
    return [X, out(g.a1 - tuck, L * 0.98), out(g.a1, L), out(g.a2, L), out(g.a2 + tuck, L * 0.98), X];
  }
  const h = g.alpha / 2, rho = L * Math.tan(h), d = rho / Math.sin(h);
  const C: Vec2 = [X[0] + d * Math.cos(g.mid), X[1] + d * Math.sin(g.mid)];
  const T1 = out(g.a1, L), T2 = out(g.a2, L);
  const s = Math.atan2(T1[1] - C[1], T1[0] - C[0]);
  let de = Math.atan2(T2[1] - C[1], T2[0] - C[0]) - s;
  while (de <= -Math.PI) de += 2 * Math.PI;
  while (de > Math.PI) de -= 2 * Math.PI;
  const ring: Ring = [X, out(g.a1 - tuck, L * 0.98), T1];
  for (let i = 1; i < 32; i++) { const a = s + de * i / 32; ring.push([C[0] + rho * Math.cos(a), C[1] + rho * Math.sin(a)]); }
  ring.push(T2, out(g.a2 + tuck, L * 0.98), X);
  return ring;
}

export const bridgeRings = (ctx: Ctx) =>
  ctx.cfg.bridges.flatMap((b, k) => b.map((reach, j) => filletRing(ctx, k, j, reach))).filter((r): r is Ring => !!r);

/** Which end contact i is cut from, and where the two halves meet (fraction from end A). */
export function slotOf(ctx: Ctx, i: number): SlotInfo | null {
  const { p, D, cfg } = ctx, c = p.contacts[i];
  if (c.kind !== 'cross' || D.slot[i] == null || D.seed[i] == null) return null;
  const seed = D.seed[i] as number, choice = cfg.slots[seed] ?? {}, fixed = D.splitFixed.includes(seed);
  const e = ((D.slot[i] as number) ^ (choice.flip && D.slotFree[seed] ? 1 : 0)) as 0 | 1;
  let u = fixed ? 0.5 : choice.u ?? 0.5;
  if (D.srev[i]) u = 1 - u;
  return { e, u, fixed, seed, free: D.slotFree[seed], conflict: D.conflictSeeds.includes(seed) };
}

/** Slot rectangle for contact i: from its start end to the split point, carried on until it leaves the outline. */
export function slotRing(ctx: Ctx, i: number, t: number, clear: number, solid?: MultiPolygon): Ring | null {
  const s = slotOf(ctx, i);
  if (!s || s.conflict) return null;
  const c = ctx.p.contacts[i], A = c.a, B = c.b, E = s.e ? B : A;
  const P: Vec2 = [A[0] + s.u * (B[0] - A[0]), A[1] + s.u * (B[1] - A[1])];
  let dx = P[0] - E[0], dy = P[1] - E[1];
  const L = Math.hypot(dx, dy);
  if (L < 1e-9) return null;
  dx /= L; dy /= L;
  // a sheet of thickness t crossing at angle θ needs a perpendicular-cut slot of t·cot(θ/2)
  const W = t / Math.tan(c.theta * Math.PI / 360) + clear;
  // a bridge can add material past the face's edge: keep cutting until the slot leaves it
  let run = 0;
  if (solid) {
    const step = Math.max(t / 8, 1e-4);
    for (let r = step; r < 2; r += step) {
      if (!inMP([E[0] - dx * r, E[1] - dy * r], solid)) break;
      run = r;
    }
  }
  const ext = run + W * 0.25 + clear;
  const f: Vec2 = [E[0] - dx * ext, E[1] - dy * ext], to: Vec2 = [P[0] + dx * clear / 2, P[1] + dy * clear / 2];
  const nx = -dy * W / 2, ny = dx * W / 2;
  return [[f[0] + nx, f[1] + ny], [to[0] + nx, to[1] + ny], [to[0] - nx, to[1] - ny], [f[0] - nx, f[1] - ny], [f[0] + nx, f[1] + ny]];
}

/** Placement of copy g: the identity for the canonical piece. */
export const placement = (D: Design, g: number) => (g ? D.place[g] : [1, 0, 0, 0, 1, 0, 0, 0, 1]);

/**
 * Room for every other piece's bridges. Another piece G meets this piece's plane
 * along a line; at height z inside this sheet, the points also inside G's sheet
 * form a strip along that line, and a point there belongs to G's bridge when its
 * projection onto G's plane lands in the bridge. Sampling z through the thickness
 * and taking the union gives the region to cut. Every piece gets the same cut, so
 * each bridge always finds its notch.
 */
export function notchRings(ctx: Ctx, t: number, clear: number): Ring[] {
  const { p, D } = ctx, { c, u, v, n } = p.frame, out: Ring[] = [];
  const bridges = bridgeRings(ctx);
  if (!bridges.length) return out;
  const lift = (q: Vec2): Vec3 => [c[0] + q[0] * u[0] + q[1] * v[0], c[1] + q[0] * u[1] + q[1] * v[1], c[2] + q[0] * u[2] + q[1] * v[2]];
  const flat = (P: Vec3): Vec2 => { const w: Vec3 = [P[0] - c[0], P[1] - c[1], P[2] - c[2]]; return [dot(w, u), dot(w, v)]; };
  const zs = [-0.5, -0.33, -0.17, 0, 0.17, 0.33, 0.5].map(f => f * t);
  D.place.forEach((R, g) => {
    if (!g) return;
    const nG = mul(R, n), cG = mul(R, c);
    let dir = cross(n, nG);
    const sn = Math.hypot(...dir);
    if (sn < 1e-6) return;
    dir = dir.map(x => x / sn) as Vec3;
    // a point on both planes: step from c within this plane towards G's plane
    const wF = cross(dir, n), hF = dot([cG[0] - c[0], cG[1] - c[1], cG[2] - c[2]], nG) / dot(wF, nG);
    const a3: Vec3 = [c[0] + hF * wF[0], c[1] + hF * wF[1], c[2] + hF * wF[2]];
    const wG = cross(dir, nG), alpha = dot(wF, wG), beta = dot(n, wG), delta = dot(wF, nG), gamma = dot(n, nG);
    const al = Math.abs(alpha) < 1e-3 ? Math.sign(alpha || 1) * 1e-3 : alpha;
    if (Math.abs(delta) < 1e-9) return;
    for (const br of bridges) {
      const P3 = br.map(q => mul(R, lift(q)));
      const h = P3.map(P => dot([P[0] - c[0], P[1] - c[1], P[2] - c[2]], n));
      if (Math.min(...h) > t / 2 + clear || Math.max(...h) < -t / 2 - clear) continue;
      const se = P3.map(P => { const w: Vec3 = [P[0] - a3[0], P[1] - a3[1], P[2] - a3[2]]; return [dot(w, dir), dot(w, wG)] as Vec2; });
      const s0 = Math.min(...se.map(q => q[0])) - clear, s1 = Math.max(...se.map(q => q[0])) + clear;
      const toF = (s: number, d: number) => flat([a3[0] + s * dir[0] + d * wF[0], a3[1] + s * dir[1] + d * wF[1], a3[2] + s * dir[2] + d * wF[2]]);
      for (const z of zs) {
        // inside G's sheet: |d·delta + z·gamma| <= t/2 (+ clearance)
        const da = (-(t / 2 + clear) - z * gamma) / delta, db = ((t / 2 + clear) - z * gamma) / delta;
        const lo = Math.min(da, db), hi = Math.max(da, db);
        const strip: Ring = [toF(s0, lo), toF(s1, lo), toF(s1, hi), toF(s0, hi), toF(s0, lo)];
        const ring = se.map(([s, e]) => toF(s, (e - z * beta) / al));
        try {
          for (const poly of polygonClipping.intersection([ring], [strip])) out.push(poly[0] as Ring);
        } catch { /* degenerate sliver */ }
      }
    }
  });
  return out;
}

export function buildPiece(ctx: Ctx): Piece {
  const m = mmPerUnit(ctx.sheet), t = (ctx.sheet.thick || 3) / m, clear = (ctx.cfg.clear || 0) / m;
  let mp: MultiPolygon;
  try {
    mp = polygonClipping.union([close(ctx.p.face)], ...bridgeRings(ctx).map(r => [r])) as MultiPolygon;
    const solid = mp;
    const cuts = [
      ...ctx.p.contacts.map((_, i) => slotRing(ctx, i, t, clear, solid)).filter((r): r is Ring => !!r),
      ...notchRings(ctx, t, clear),
    ].map(r => [r]);
    if (cuts.length) mp = polygonClipping.difference(mp, ...cuts) as MultiPolygon;
  } catch {
    mp = [[close(ctx.p.face)]];
  }
  const xs = mp.flatMap(poly => poly[0].map(q => q[0])), ys = mp.flatMap(poly => poly[0].map(q => q[1]));
  return { mp, t, bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
}
