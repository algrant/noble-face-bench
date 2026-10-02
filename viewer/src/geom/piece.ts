// The cut piece = face (non-zero fill) + bridges in the gaps beside each pinch
// − halving slots − notches for other pieces' bridges. Every copy is placed by
// the chosen symmetry group, so this one piece decides the whole model.
import { difference, differenceRegion, grow, intersectRegion, union } from './clip';
import type { BridgeStyle, Design, FaceFill, MultiPolygon, PieceConfig, Poly, Ring, Sheet, Vec2, Vec3 } from '../types';
import { clearTrim, edgeSection, equalTrim, lineFrame, sheetSpan, swapSection, tabExtension, type EdgeSection } from './edges';
import { cross, dot, inFace, inMP, isLeft, mul, ringArea } from './math';

export interface Gap { a1: number; a2: number; alpha: number; mid: number; maxL: number }

/** Everything piece geometry depends on. */
export interface Ctx { p: Poly; D: Design; cfg: PieceConfig; gaps: Gap[][]; sheet: Sheet }

export interface Piece {
  mp: MultiPolygon;
  t: number;
  bbox: [number, number, number, number];
  /** set when the cut could not be computed; mp is then the plain face */
  error?: string;
}

export interface SlotInfo { e: 0 | 1; u: number; fixed: boolean; seed: number; free: boolean; conflict: boolean }

export const mmPerUnit = (sheet: Sheet) => Math.max(1, sheet.diam || 200) / 2;
const close = (r: Ring): Ring => [...r, r[0]];

/** Empty wedges beside a pinch, between the edges that pass through it. */
/** The edges leaving a self-crossing point, as rays sorted by angle. */
export function raysAt(face: Vec2[], X: Vec2): { ang: number; len: number }[] {
  const rays: { ang: number; len: number }[] = [];
  for (let i = 0; i < face.length; i++) {
    const a = face[i], b = face[(i + 1) % face.length], L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
    if (Math.abs(isLeft(a, b, X)) / Math.sqrt(L2) > 1e-4) continue;
    const t = ((X[0] - a[0]) * (b[0] - a[0]) + (X[1] - a[1]) * (b[1] - a[1])) / L2;
    for (const [q, ok] of [[a, t > 1e-6], [b, t < 1 - 1e-6]] as const)
      if (ok) rays.push({ ang: Math.atan2(q[1] - X[1], q[0] - X[0]), len: Math.hypot(q[0] - X[0], q[1] - X[1]) });
  }
  return rays.sort((r, s) => r.ang - s.ang);
}

export function gapsAt(face: Vec2[], X: Vec2, fill: FaceFill = 'filled'): Gap[] {
  const rays = raysAt(face, X);
  const gaps: Gap[] = [];
  rays.forEach((r1, i) => {
    const r2 = rays[(i + 1) % rays.length];
    const a2 = r2.ang + (i === rays.length - 1 ? 2 * Math.PI : 0), alpha = a2 - r1.ang;
    if (alpha < 1e-4 || alpha > Math.PI - 1e-4) return;
    const mid = (r1.ang + a2) / 2;
    // probe 1e-3 out: pinch points are stored to 5 decimals, so a closer probe can land on the wrong side
    if (inFace([X[0] + 1e-3 * Math.cos(mid), X[1] + 1e-3 * Math.sin(mid)], face, fill)) return;
    gaps.push({ a1: r1.ang, a2, alpha, mid, maxL: Math.min(r1.len, r2.len) });
  });
  return gaps;
}

export const gapsFor = (p: Poly, fill: FaceFill = 'filled') => p.crossings.map(X => gapsAt(p.face, X, fill));

/**
 * What a self-crossing point is, from the gaps around it: a pinch (two gaps, the
 * lobes meet only at the point, so it needs a bridge), an inner corner (one gap,
 * material on three sides, a fill is optional), or surrounded (no gaps).
 */
export type CrossingKind = 'pinch' | 'corner' | 'surrounded';
export const crossingKind = (gaps: Gap[]): CrossingKind => (gaps.length >= 2 ? 'pinch' : gaps.length === 1 ? 'corner' : 'surrounded');

/** Default: bridge the widest gap at each pinch a third of the way out, curved; leave inner corners open. */
export function defaultConfig(p: Poly, fill: FaceFill = 'filled'): PieceConfig {
  const gaps = gapsFor(p, fill);
  return {
    fill,
    bridges: gaps.map(g => {
      let best = -1;
      g.forEach((q, j) => { if (best < 0 || q.alpha > g[best].alpha) best = j; });
      return g.map((_, j) => (j === best && crossingKind(g) === 'pinch' ? 0.35 : 0));
    }),
    styles: gaps.map(g => g.map(() => 'curve' as const)),
    slots: {},
    clear: 0.2,
  };
}

/** A saved config is reused only if it still fits this polyhedron's pinches and gaps. */
export function fitsConfig(p: Poly, cfg: PieceConfig | undefined): cfg is PieceConfig {
  const gaps = gapsFor(p, cfg?.fill);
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

/**
 * The region between X and a boundary across the sector a1 → a2 (less than a half
 * turn), meeting each ray at distance L: a straight line, or the fillet arc
 * tangent to both rays, the same paths a bridge uses.
 */
function sectorRing(X: Vec2, a1: number, a2: number, L: number, style: BridgeStyle): Ring {
  const out = (a: number, r: number): Vec2 => [X[0] + r * Math.cos(a), X[1] + r * Math.sin(a)];
  const alpha = a2 - a1, T1 = out(a1, L), T2 = out(a2, L);
  if (style === 'straight' || alpha > Math.PI - 1e-3) return [X, T1, T2, X];
  const h = alpha / 2, rho = L * Math.tan(h), d = rho / Math.sin(h), mid = (a1 + a2) / 2;
  const C: Vec2 = [X[0] + d * Math.cos(mid), X[1] + d * Math.sin(mid)];
  const s = Math.atan2(T1[1] - C[1], T1[0] - C[0]);
  let de = Math.atan2(T2[1] - C[1], T2[0] - C[0]) - s;
  while (de <= -Math.PI) de += 2 * Math.PI;
  while (de > Math.PI) de -= 2 * Math.PI;
  const ring: Ring = [X, T1];
  for (let i = 1; i < 24; i++) { const a = s + de * i / 24; ring.push([C[0] + rho * Math.cos(a), C[1] + rho * Math.sin(a)]); }
  ring.push(T2, X);
  return ring;
}

/**
 * Relief around a self-crossing point, where several pieces meet: the material
 * within the given distance of the point along every edge through it is cut away,
 * bounded by the same kind of path as the bridge (straight or curved). The bridge
 * then runs as a band from the relief out to its reach.
 */
export function reliefRings(ctx: Ctx): Ring[] {
  const m = mmPerUnit(ctx.sheet);
  return ctx.p.crossings.flatMap((X, k) => {
    const r = (ctx.cfg.reliefs?.[k] ?? 0) / m;
    if (r <= 0) return [];
    const rays = raysAt(ctx.p.face, X);
    if (rays.length < 2) return [];
    const bridged = (ctx.cfg.bridges[k] ?? []).findIndex(v => v > 0);
    const style = ctx.cfg.styles[k]?.[bridged >= 0 ? bridged : 0] ?? 'curve';
    const rings: Ring[] = [];
    rays.forEach((r1, i) => {
      const r2 = rays[(i + 1) % rays.length];
      let a1 = r1.ang, a2 = r2.ang + (i === rays.length - 1 ? 2 * Math.PI : 0);
      const L = Math.min(r, 0.95 * Math.min(r1.len, r2.len));
      // split anything a half turn or wider at its bisector
      const parts = a2 - a1 >= Math.PI - 1e-3 ? [[a1, (a1 + a2) / 2], [(a1 + a2) / 2, a2]] : [[a1, a2]];
      for ([a1, a2] of parts) rings.push(sectorRing(X, a1, a2, L, style));
    });
    return rings;
  });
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

/** The shared edge that carries on past a slot's start end along the same line, if any. */
export function edgePastSlot(ctx: Ctx, i: number): number | null {
  const s = slotOf(ctx, i), c = ctx.p.contacts[i];
  if (!s || !c.ends[s.e].Fe || c.ends[s.e].F) return null;
  const E = s.e ? c.b : c.a, O = s.e ? c.a : c.b, L = Math.hypot(O[0] - E[0], O[1] - E[1]);
  const d: Vec2 = [(E[0] - O[0]) / L, (E[1] - O[1]) / L], tol = 1e-4;
  const j = ctx.p.contacts.findIndex(q => {
    if (q.kind !== 'edge') return false;
    for (const [P, Q] of [[q.a, q.b], [q.b, q.a]]) {
      if (Math.hypot(P[0] - E[0], P[1] - E[1]) > tol) continue;
      const vx = Q[0] - E[0], vy = Q[1] - E[1], n = Math.hypot(vx, vy);
      if (n > tol && Math.abs(vx * d[1] - vy * d[0]) / n < 1e-3 && vx * d[0] + vy * d[1] > 0) return true;
    }
    return false;
  });
  return j < 0 ? null : j;
}

/**
 * Whether a slot opening onto a shared edge shaves a strip off it (null: it doesn't
 * open onto one). By default it stops when that edge has a joint of its own, which
 * shaving would cut away, and shaves otherwise.
 */
export function slotRunOut(ctx: Ctx, i: number): 'shave' | 'stop' | null {
  const j = edgePastSlot(ctx, i), s = slotOf(ctx, i);
  if (j == null || !s) return null;
  const choice = ctx.cfg.slots[s.seed]?.runOut;
  if (choice) return choice;
  const mode = ctx.cfg.edges?.[edgeOrbit(ctx.D, j).rep]?.mode ?? 'overlap';
  return mode === 'overlap' ? 'shave' : 'stop';
}

/**
 * How far past a slot's start end a bridge at that pinch runs alongside the line.
 * Along a plain shared edge each piece lies on one side of the line and they meet
 * at the fold; a bridge fills the gap on the other side, so wherever it runs within
 * a slot's width of the line it passes through the other piece's edge strip (and
 * its fingers or tabs). The slot's band clears both: this piece's strip, and its
 * own bridge where it crosses into the other's. Every piece is the same shape, so
 * both are read off the canonical bridges: at this line, and at the partner line.
 */
function reachPast(ctx: Ctx, i: number, e: 0 | 1, W: number, bridges: Ring[]): number {
  const { p, D } = ctx, c = p.contacts[i], j = D.partner[i];
  const ends: [Vec2, Vec2][] = [e ? [c.b, c.a] : [c.a, c.b]];
  if (j != null) {
    const q = p.contacts[j], [qa, qb] = D.flip[i] ? [q.b, q.a] : [q.a, q.b];
    ends.push(e ? [qb, qa] : [qa, qb]);
  }
  let reach = 0;
  for (const [E, O] of ends) {
    const L = Math.hypot(E[0] - O[0], E[1] - O[1]);
    if (L < 1e-9) continue;
    const d: Vec2 = [(E[0] - O[0]) / L, (E[1] - O[1]) / L];
    for (const ring of bridges) {
      // only bridges at this end's pinch
      if (!ring.some(v => Math.hypot(v[0] - E[0], v[1] - E[1]) < W)) continue;
      for (const v of ring) {
        const x = v[0] - E[0], y = v[1] - E[1], r = x * d[0] + y * d[1], lat = Math.abs(x * d[1] - y * d[0]);
        if (r > 0 && lat <= W) reach = Math.max(reach, r);
      }
    }
  }
  return reach > 0 ? reach + W * 0.25 : 0;
}

/** Slot rectangle for contact i: from its start end to the split point, carried on until it leaves the outline. */
export function slotRing(ctx: Ctx, i: number, t: number, clear: number, solid?: MultiPolygon, bridges?: Ring[]): Ring | null {
  const s = slotOf(ctx, i);
  if (!s || s.conflict) return null;
  const c = ctx.p.contacts[i], A = c.a, B = c.b, E = s.e ? B : A;
  const P: Vec2 = [A[0] + s.u * (B[0] - A[0]), A[1] + s.u * (B[1] - A[1])];
  let dx = P[0] - E[0], dy = P[1] - E[1];
  const L = Math.hypot(dx, dy);
  if (L < 1e-9) return null;
  dx /= L; dy /= L;
  // The slot must hold the other sheet wherever it passes through this one. At
  // height z in this sheet, a point d across the line is inside the other sheet
  // when zlo <= d·delta + z·gamma <= zhi; the slot spans every such d. Centred
  // sheets give the familiar width t·cot(θ/2), symmetric about the line.
  const across = crossBand(ctx, c.g, [dx, dy], t, clear);
  if (!across) return null;
  const W = across[1] - across[0];
  // Carry the slot on until both of its sides have left the outline. Where the
  // edge meets the slot at a slant, one side exits sooner than the other; stopping
  // short would leave a lip of material in the mouth. A bridge can also add
  // material past the face's edge, which this covers too.
  // Where the slot opens onto a shared edge running on along the line, carrying on
  // would shave the whole edge: only do that when asked to. Otherwise cut only as
  // far as the other piece reaches across the line there (its bridge at the pinch).
  let run = W * 0.25;
  const runOut = slotRunOut(ctx, i);
  if (runOut === 'stop') run = Math.max(run, reachPast(ctx, i, s.e, W, bridges ?? bridgeRings(ctx)));
  else if (solid) {
    const step = Math.max(t / 16, 1e-4);
    for (const off of [across[0], (across[0] + across[1]) / 2, across[1]]) {
      const ox = -dy * off, oy = dx * off;
      let r = 0;
      for (let s = step; s < 2; s += step) {
        if (!inMP([E[0] + ox - dx * s, E[1] + oy - dy * s], solid)) break;
        r = s;
      }
      run = Math.max(run, r + step);
    }
  }
  const ext = run + clear;
  const f: Vec2 = [E[0] - dx * ext, E[1] - dy * ext], to: Vec2 = [P[0] + dx * clear / 2, P[1] + dy * clear / 2];
  const at = (q: Vec2, off: number): Vec2 => [q[0] - dy * off, q[1] + dx * off];
  return [at(f, across[1]), at(to, across[1]), at(to, across[0]), at(f, across[0]), at(f, across[1])];
}

/**
 * Where the other sheet passes through this one across a crossing line, as
 * offsets either side of the line (perpendicular to dir, model units). At height z
 * in this sheet, a point d across the line is inside the other sheet when
 * zlo <= d·delta + z·gamma <= zhi; the band spans every such d. Centred sheets give
 * the familiar width t·cot(θ/2), symmetric about the line.
 */
export function crossBand(ctx: Ctx, g: number, dir: Vec2, t: number, clear: number): [number, number] | null {
  const lf = lineFrame(ctx, g);
  if (!lf) return null;
  const [zlo, zhi] = sheetSpan(ctx.sheet.exact ?? 'middle', t);
  const ds = [zlo, zhi].flatMap(z => [zlo - clear, zhi + clear].map(b => (b - z * lf.gamma) / lf.delta));
  const sgn = -dir[1] * lf.w2[0] + dir[0] * lf.w2[1] >= 0 ? 1 : -1;
  const lo = Math.min(...ds) * sgn, hi = Math.max(...ds) * sgn;
  return [Math.min(lo, hi), Math.max(lo, hi)];
}

/** Crossings that can't take a halving slot: the ones a mortise can join. */
export const needsMortise = (ctx: Ctx, i: number) => {
  const c = ctx.p.contacts[i];
  if (c.kind !== 'cross') return false;
  const s = slotOf(ctx, i);
  return !s || s.conflict;
};

/**
 * Mortises: a closed hole round the whole crossing, with an allowance on every
 * side so the other piece can be angled through. One class of the orbit gets the
 * hole and the other stays whole as the tenon; a crossing that is its own partner
 * gets the hole in both pieces.
 */
export function mortiseRings(ctx: Ctx, t: number, clear: number): Ring[] {
  const { p, D, cfg } = ctx, m = mmPerUnit(ctx.sheet), allow = (cfg.mortiseAllowance ?? ctx.sheet.thick) / m, out: Ring[] = [];
  p.contacts.forEach((c, i) => {
    if (!needsMortise(ctx, i)) return;
    const orbit = edgeOrbit(D, i), choice = cfg.mortises?.[orbit.rep];
    if (!choice) return;
    const hole = orbit.self || ((choice.who ?? 'rep') === 'rep' ? orbit.isRep : !orbit.isRep);
    if (!hole) return;
    const L = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]);
    if (L < 1e-9) return;
    const e: Vec2 = [(c.b[0] - c.a[0]) / L, (c.b[1] - c.a[1]) / L], band = crossBand(ctx, c.g, e, t, clear);
    if (!band) return;
    const at = (s: number, d: number): Vec2 => [c.a[0] + e[0] * s - e[1] * d, c.a[1] + e[1] * s + e[0] * d];
    // the hole's ends, chosen on the orbit's seed line; copies running the other way flip them
    let u0 = choice.from ?? -allow / L, u1 = choice.to ?? 1 + allow / L;
    if (D.srev[i]) [u0, u1] = [1 - u1, 1 - u0];
    const [lo, hi] = [band[0] - allow / 2, band[1] + allow / 2], [s0, s1] = [Math.min(u0, u1) * L, Math.max(u0, u1) * L];
    out.push([at(s0, lo), at(s1, lo), at(s1, hi), at(s0, hi), at(s0, lo)]);
  });
  return out;
}

/** Placement of copy g: the identity for the canonical piece. */
export const placement = (D: Design, g: number) => (g ? D.place[g] : [1, 0, 0, 0, 1, 0, 0, 0, 1]);

/** Keep the part of a convex polygon with lo <= p[1] <= hi (Sutherland–Hodgman on two lines). */
function clipBand(poly: Vec2[], lo: number, hi: number): Vec2[] {
  const clip = (pts: Vec2[], inside: (q: Vec2) => boolean, cut: (a: Vec2, b: Vec2) => Vec2) => {
    const out: Vec2[] = [];
    pts.forEach((q, i) => {
      const prev = pts[(i + pts.length - 1) % pts.length];
      if (inside(q)) { if (!inside(prev)) out.push(cut(prev, q)); out.push(q); }
      else if (inside(prev)) out.push(cut(prev, q));
    });
    return out;
  };
  const at = (y: number) => (a: Vec2, b: Vec2): Vec2 => { const f = (y - a[1]) / (b[1] - a[1]); return [a[0] + f * (b[0] - a[0]), y]; };
  return clip(clip(poly, q => q[1] >= lo, at(lo)), q => q[1] <= hi, at(hi));
}

/** Convex hull (monotone chain), counter-clockwise. */
function hull(pts: Vec2[]): Vec2[] {
  const P = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (P.length < 3) return P;
  const half = (list: Vec2[]) => {
    const h: Vec2[] = [];
    for (const q of list) {
      while (h.length >= 2 && isLeft(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop();
      h.push(q);
    }
    h.pop();
    return h;
  };
  return [...half(P), ...half([...P].reverse())];
}

/**
 * Room for every other piece's bridges. Another piece G meets this piece's plane
 * along a line. In coordinates s along that line, d across it in this plane, e
 * across it in G's plane and z through this sheet, a point of G's bridge collides
 * where (s, e) is in the bridge, |z| <= t/2 and the point lies inside G's sheet.
 * For each triangle of the bridge that set is convex, so its outline in this
 * plane is the convex hull of its cross-sections on the four bounding planes
 * (the two faces of each sheet). The union of the hulls is the exact notch.
 * Every piece gets the same cut, so each bridge always finds its notch.
 */
export function notchRings(ctx: Ctx, t: number, clear: number): Ring[] {
  const { p, D } = ctx, { c, u, v, n } = p.frame, out: Ring[] = [];
  const [zlo, zhi] = sheetSpan(ctx.sheet.exact ?? 'middle', t);
  const minArea = (t / 60) ** 2;   // about (0.05 mm)² for 3 mm sheet
  const bridges = bridgeRings(ctx);
  if (!bridges.length) return out;
  const lift = (q: Vec2): Vec3 => [c[0] + q[0] * u[0] + q[1] * v[0], c[1] + q[0] * u[1] + q[1] * v[1], c[2] + q[0] * u[2] + q[1] * v[2]];
  const flat = (P: Vec3): Vec2 => { const w: Vec3 = [P[0] - c[0], P[1] - c[1], P[2] - c[2]]; return [dot(w, u), dot(w, v)]; };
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
      const pieces: Ring[] = [];
      const P3 = br.map(q => mul(R, lift(q)));
      const h = P3.map(P => dot([P[0] - c[0], P[1] - c[1], P[2] - c[2]], n));
      if (Math.min(...h) > zhi + t + clear || Math.max(...h) < zlo - t - clear) continue;
      const se = P3.map(P => { const w: Vec3 = [P[0] - a3[0], P[1] - a3[1], P[2] - a3[2]]; return [dot(w, dir), dot(w, wG)] as Vec2; });
      const toF = (s: number, d: number) => flat([a3[0] + s * dir[0] + d * wF[0], a3[1] + s * dir[1] + d * wF[1], a3[2] + s * dir[2] + d * wF[2]]);
      // inside G's sheet: glo <= d·delta + z·gamma <= ghi; on G's plane e = d·alpha + z·beta
      const glo = zlo - clear, ghi = zhi + clear, k = beta - al * gamma / delta;
      const sorted = (a: number, b: number): [number, number] => (a < b ? [a, b] : [b, a]);
      // the bridge is star-shaped from the pinch (its first point): fan it into triangles
      for (let i = 1; i < se.length - 2; i++) {
        const tri: Vec2[] = [se[0], se[i], se[i + 1]], pts: Vec2[] = [];
        // cross-sections on this sheet's faces
        for (const z of [zlo, zhi]) {
          const [dlo, dhi] = sorted((glo - z * gamma) / delta, (ghi - z * gamma) / delta);
          const [elo, ehi] = sorted(dlo * al + z * beta, dhi * al + z * beta);
          for (const [s, e] of clipBand(tri, elo, ehi)) pts.push([s, (e - z * beta) / al]);
        }
        // cross-sections on G's sheet faces, d·delta + z·gamma = b, for zlo <= z <= zhi
        for (const b of [glo, ghi]) {
          const e0 = b * al / delta;
          const [elo, ehi] = sorted(e0 + k * zlo, e0 + k * zhi);
          for (const [s, e] of clipBand(tri, elo, ehi)) {
            const zs = Math.abs(k) < 1e-9 ? [zlo, zhi] : [(e - e0) / k];
            for (const z of zs) pts.push([s, (b - z * gamma) / delta]);
          }
        }
        if (pts.length < 3) continue;
        const h = hull(pts);
        if (ringArea([...h, h[0]]) < minArea) continue;     // a sliver: nothing to cut
        pieces.push([...h.map(([s, d]) => toF(s, d)), toF(...h[0])]);
      }
      // merge this bridge's pieces locally: cheap, and leaves the final cut a few shapes instead of thousands
      if (pieces.length) for (const poly of union(pieces)) out.push(...poly);
    }
  });
  return out;
}

export function buildPiece(ctx: Ctx): Piece {
  const m = mmPerUnit(ctx.sheet), t = (ctx.sheet.thick || 3) / m, clear = (ctx.cfg.clear || 0) / m;
  let mp: MultiPolygon, error: string | undefined;
  try {
    const edges = edgeRings(ctx, t, clear), bridges = bridgeRings(ctx);
    const solid = union([close(ctx.p.face), ...bridges, ...edges.add], ctx.cfg.fill === 'open');
    const cuts = [
      ...ctx.p.contacts.map((_, i) => slotRing(ctx, i, t, clear, solid, bridges)).filter((r): r is Ring => !!r),
      ...notchRings(ctx, t, clear),
      ...mortiseRings(ctx, t, clear),
      ...reliefRings(ctx),
    ];
    mp = difference(solid, cuts);
    // Edge trims and finger gaps keep clear of bridges: a bridge attaches to its
    // lobes along these edges, so cutting the strip beside it would cut it loose.
    // Its notches already make room for the neighbour there.
    if (edges.cut.length) {
      const keep = bridges.length ? grow(union(bridges), edges.depth + t / 2) : [];
      const edgeCut = keep.length ? differenceRegion(union(edges.cut), keep) : union(edges.cut);
      mp = differenceRegion(mp, edgeCut);
    }
    mp = differenceRegion(mp, windowRegion(ctx, mp));
    // hand-placed holes last: they are decoration, and must not get a frame of their own
    const holes = holeRings(ctx);
    if (holes.length) mp = difference(mp, holes);
    // scraps smaller than a sheet-thickness square (where two cuts meet at a corner,
    // or a slot shaves an arm tip) fall out on the cutter
    mp = mp.filter(poly => ringArea(poly[0]) * m * m >= Math.max(1, ctx.sheet.thick ** 2));
    if (!mp.length) throw new Error('nothing left after cutting');
  } catch (err) {
    // never pass off the uncut face as a result: say the cut failed
    mp = union([close(ctx.p.face)], ctx.cfg.fill === 'open');
    error = err instanceof Error ? err.message : String(err);
  }
  const xs = mp.flatMap(poly => poly[0].map(q => q[0])), ys = mp.flatMap(poly => poly[0].map(q => q[1]));
  return { mp, t, bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], error };
}

/* ---------- decoration ---------- */

/** Round holes placed by hand. */
export function holeRings(ctx: Ctx): Ring[] {
  const m = mmPerUnit(ctx.sheet);
  return (ctx.cfg.holes ?? []).filter(h => h.r > 0).map(h => {
    const ring: Ring = [];
    for (let j = 0; j <= 48; j++) { const a = (2 * Math.PI * j) / 48; ring.push([h.x + (h.r / m) * Math.cos(a), h.y + (h.r / m) * Math.sin(a)]); }
    return ring;
  });
}


/**
 * Windows in the piece's interior. The finished piece (slots, notches, trims and
 * reliefs already cut) shrinks inwards by the border width; what is left is the
 * window, so a frame of exactly that width stays around the outline and around
 * every slot and notch. Opening the result by the corner radius rounds its
 * corners. Windows too small to be worth cutting are dropped.
 */
export function windowRegion(ctx: Ctx, mp: MultiPolygon): MultiPolygon {
  const w = ctx.cfg.windows;
  if (!w?.on || !(w.border > 0)) return [];
  const m = mmPerUnit(ctx.sheet), border = w.border / m, radius = Math.max(0, w.radius) / m;
  let win = grow(mp, -border);
  if (w.from === 'face') {
    // follow the original face: inset its own outline by the frame, ignoring bridges,
    // slots and edge work, and keep only a minimum-width strip (2 × thickness) clear
    // of those so no joint is cut through
    const keep = Math.min(border, 2 * ctx.sheet.thick / m);
    win = intersectRegion(grow(union([close(ctx.p.face)], ctx.cfg.fill === 'open'), -border), grow(mp, -keep));
  }
  if (radius > 0) win = grow(grow(win, -radius), radius);
  const minArea = (2 * border) ** 2;
  return win.filter(poly => ringArea(poly[0]) - poly.slice(1).reduce((s, h) => s + ringArea(h), 0) >= minArea);
}

/* ---------- edge treatments ---------- */

/** An edge orbit: the lower class of an edge and its partner, and whether the two are the same. */
export function edgeOrbit(D: Design, i: number) {
  const cls = D.cls[i], j = D.partner[i], pcls = j == null ? cls : D.cls[j];
  return { rep: Math.min(cls, pcls), isRep: cls <= pcls, self: cls === pcls };
}

/**
 * Finger count along an edge of model length L: from the target width, then made
 * valid. A self-partnered edge (a half-turn swaps the two pieces along it) needs an
 * even count: the pattern must equal its own complement reversed. Any other edge
 * uses an odd count with one class owning both ends, so the pattern reads the same
 * either way along the edge and its partner gets the complement.
 */
export function fingerCount(Lmm: number, widthMm: number, self: boolean, override?: number): number {
  const want = override ?? Math.max(1, Math.round(Lmm / Math.max(0.5, widthMm)));
  if (self) return Math.max(2, want % 2 ? want + 1 : want);
  return Math.max(1, want % 2 ? want : want + 1);
}

/** Material to add (tabs) and cut (trims, finger gaps) along every shared edge, per the edge choices. */
export function edgeRings(ctx: Ctx, t: number, clear: number): { add: Ring[]; cut: Ring[]; depth: number } {
  const { p, D, cfg } = ctx, add: Ring[] = [], cut: Ring[] = [];
  let depth = 0;   // deepest cut back from any edge
  const choices = cfg.edges ?? {};
  if (!Object.values(choices).some(c => c.mode !== 'overlap')) return { add, cut, depth };
  const m = mmPerUnit(ctx.sheet), [zlo, zhi] = sheetSpan(ctx.sheet.exact ?? 'middle', t), eps = t * 1e-3;
  p.contacts.forEach((c, i) => {
    if (c.kind !== 'edge') return;
    const orbit = edgeOrbit(D, i), choice = choices[orbit.rep];
    if (!choice || choice.mode === 'overlap') return;
    const S = edgeSection(ctx, i, zlo, zhi);
    if (!S) return;
    const L = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]), e: Vec2 = [(c.b[0] - c.a[0]) / L, (c.b[1] - c.a[1]) / L];
    // a band along the edge: s from s0 to s1 along it, d from d0 to d1 into this piece's material
    const band = (s0: number, s1: number, d0: number, d1: number): Ring => {
      const at = (s: number, d: number): Vec2 => [c.a[0] + e[0] * s + S.m2[0] * d, c.a[1] + e[1] * s + S.m2[1] * d];
      return [at(s0, d0), at(s1, d0), at(s1, d1), at(s0, d1), at(s0, d0)];
    };
    const shape = choice.shape ?? 'outside';
    // this piece owning a stretch: run its tab out to close the corner
    const own = (s0: number, s1: number) => {
      const ext = tabExtension(S, shape);
      if (ext > eps) add.push(band(s0, s1, -ext, eps));
      else if (ext < -eps) { cut.push(band(s0, s1, -eps, -ext)); depth = Math.max(depth, -ext); }
    };
    // the neighbour owning a stretch: cut this piece back clear of the neighbour's tab
    const yieldTo = (s0: number, s1: number, pad: number) => {
      const trim = clearTrimFor(S, tabExtension(swapSection(S), shape));
      cut.push(band(Math.max(0, s0 - pad), Math.min(L, s1 + pad), -eps, trim + clear));
      depth = Math.max(depth, trim + clear);
    };
    if (choice.mode === 'trim') {
      const d = equalTrim(S) + clear / 2;
      cut.push(band(0, L, -eps, d));
      depth = Math.max(depth, d);
    } else if (choice.mode === 'butt') {
      if (orbit.self) return;   // symmetry forces both pieces alike: no runner possible
      const runs = (choice.runner ?? 'rep') === 'rep' ? orbit.isRep : !orbit.isRep;
      if (runs) own(0, L); else yieldTo(0, L, 0);
    } else {
      const n = fingerCount(L * m, cfg.fingerWidth ?? 3 * ctx.sheet.thick, orbit.self, choice.count);
      const endsMine = orbit.self || ((choice.runner ?? 'rep') === 'rep' ? orbit.isRep : !orbit.isRep);
      for (let k = 0; k < n; k++) {
        const s0 = (k * L) / n, s1 = ((k + 1) * L) / n, mine = (k % 2 === 0) === endsMine;
        if (mine) own(s0, s1); else yieldTo(s0, s1, clear / 2);
      }
    }
  });
  return { add, cut, depth };
}

/** Trim this sheet needs to clear the neighbour's sheet carried past the edge by ext. */
function clearTrimFor(S: EdgeSection, extOther: number): number {
  return clearTrim(swapSection(S), extOther);
}
