// Does this design work? One verdict and a list of plain-language issues, each
// with a fix where one is obvious. "Works" means works with flexible sheet: rigid
// assembly is reported, not required.
import type { PieceConfig, Ring, Sheet, Vec3 } from '../types';
import { differenceRegion, grow, intersectRegion, union } from './clip';
import { suggestRelief, type Collisions } from './collisions';
import { edgeOverlap, sheetSpan } from './edges';
import { cross, ringArea } from './math';
import { crossingKind, edgeOrbit, filletRing, mmPerUnit, needsMortise, slotOf, type Ctx, type Piece } from './piece';

export type Severity = 'ok' | 'warn' | 'bad';
export type Verdict = 'works' | 'flexible' | 'fixes';
export type FixKind = 'bridges' | 'reliefs' | 'edges-trim' | 'edges-fingers' | 'design' | 'diameter' | 'mortises';

export interface Issue {
  id: string;
  severity: Severity;
  title: string;
  detail?: string;
  fixes?: { kind: FixKind; label: string }[];
  /** regions on the piece to highlight */
  marks?: Ring[];
}

/** The measurements behind the verdict, for comparing designs. */
export interface Metrics { error: boolean; parts: number; clash: number; unslotted: number; edgeWorst: number; pinchCrowd: number; thin: number; perSheet: number; dirs: number }

export interface Assessment { verdict: Verdict; issues: Issue[]; perSheet: number; sheets: number; metrics: Metrics }

/** Default laser bed, mm: 9 × 11 in. */
export const DEFAULT_BED: [number, number] = [228.6, 279.4];

/** Best rotation of the piece on the bed: how many fit in a simple grid, and the scale that would just fit one. */
function bedFit(piece: Piece, m: number, bed: [number, number]) {
  const pts = piece.mp.flatMap(poly => poly[0]);
  let best = { count: 0, scale: 0 };
  for (let deg = 0; deg < 180; deg += 2) {
    const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    const xs = pts.map(p => (p[0] * c - p[1] * s) * m), ys = pts.map(p => (p[0] * s + p[1] * c) * m);
    const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
    for (const [W, H] of [bed, [bed[1], bed[0]] as [number, number]]) {
      const count = Math.floor(W / w) * Math.floor(H / h);
      best = { count: Math.max(best.count, count), scale: Math.max(best.scale, Math.min(W / w, H / h)) };
    }
  }
  return best;
}

export function assess(ctx: Ctx, piece: Piece, coll: Collisions | null): Assessment {
  const { p, D, cfg, sheet } = ctx, m = mmPerUnit(sheet), t = sheet.thick / m, issues: Issue[] = [];
  const mm2 = (a: number) => `${Math.round(a)} mm²`;

  if (piece.error) issues.push({ id: 'error', severity: 'bad', title: 'The cut could not be computed', detail: piece.error });

  // One piece. Loose bits under 1% of the piece (or 9 × thickness²) just fall out
  // on the cutter: report them, but they don't count as the piece falling apart.
  const partArea = piece.mp.map(poly => (ringArea(poly[0]) - poly.slice(1).reduce((a, h) => a + ringArea(h), 0)) * m * m);
  const mainArea = Math.max(...partArea), chip = Math.max(0.01 * mainArea, 9 * sheet.thick ** 2);
  const parts = partArea.filter(a => a >= chip).length, bits = partArea.filter(a => a < chip);
  if (parts > 1) {
    const unbridged = p.crossings.some((_, k) => crossingKind(ctx.gaps[k]) === 'pinch' && !(cfg.bridges[k] ?? []).some(r => r > 0));
    issues.push({
      id: 'parts', severity: 'bad', title: `Falls into ${parts} parts`,
      detail: 'The loose parts are shaded red on the piece.',
      fixes: unbridged ? [{ kind: 'bridges', label: 'Bridge every pinch' }] : undefined,
    });
  } else issues.push({ id: 'parts', severity: 'ok', title: 'One piece' });
  if (bits.length) issues.push({
    id: 'bits', severity: 'ok', title: `${bits.length} small bit${bits.length > 1 ? 's fall' : ' falls'} out (${Math.round(bits.reduce((s, a) => s + a, 0))} mm²)`,
    detail: 'Shaded red on the piece; they come away on the cutter.',
  });

  // collisions
  if (coll && coll.clash > 1) {
    const better = p.designs.findIndex(d => !d.clashes && !d.slotConflicts);
    issues.push({
      id: 'clash', severity: 'bad', title: `Runs into ${coll.pieces} other piece${coll.pieces > 1 ? 's' : ''} (${mm2(coll.clash)})`,
      detail: 'Shown red on the piece.',
      fixes: (D.clashes || D.slotConflicts) && better >= 0 && p.designs[better] !== D ? [{ kind: 'design', label: `Use symmetry ${p.designs[better].name}` }] : undefined,
    });
  } else if (coll) issues.push({ id: 'clash', severity: 'ok', title: 'No collisions' });

  // crossings that cannot take a halving slot, and are not mortised either
  const mortised = (i: number) => !!cfg.mortises?.[edgeOrbit(D, i).rep];
  const unslotted = p.contacts.flatMap((_, i) => (needsMortise(ctx, i) && !mortised(i) ? [i + 1] : []));
  const nMortised = p.contacts.filter((_, i) => needsMortise(ctx, i) && mortised(i)).length;
  if (unslotted.length) issues.push({
    id: 'slots', severity: 'warn', title: `${unslotted.length} crossing${unslotted.length > 1 ? 's' : ''} can't be slotted`,
    detail: `Lines ${unslotted.join(', ')}: the pieces pass through each other there with no way to slide together. A mortise (a closed hole one piece passes through) can join them.`,
    fixes: [{ kind: 'mortises', label: 'Mortise the sealed crossings' }],
  });

  // overlap beside shared edges left as plain overlap
  const [zlo, zhi] = sheetSpan(sheet.exact ?? 'middle', t);
  let worstEdge = 0;
  p.contacts.forEach((c, i) => {
    if (c.kind !== 'edge' || (cfg.edges?.[edgeOrbit(D, i).rep]?.mode ?? 'overlap') !== 'overlap') return;
    worstEdge = Math.max(worstEdge, edgeOverlap(ctx, i, zlo, zhi) * m);
  });
  if (worstEdge >= 1) issues.push({
    id: 'edges', severity: 'warn', title: `Sheets overlap up to ${worstEdge.toFixed(1)} mm beside shared edges`,
    detail: 'Neighbouring pieces would hold each other apart there.',
    fixes: [{ kind: 'edges-fingers', label: 'Finger-joint the edges' }, { kind: 'edges-trim', label: 'Trim the edges' }],
  });

  // A bridge that is mostly cut away: at a point where neighbouring pieces pinch
  // too, their bridges need the same space, and the notches made for them remove
  // this one. No reach or relief fixes that; interlocking the bridges would.
  const face = union([[...p.face, p.face[0]]], cfg.fill === 'open');
  p.crossings.forEach((_, k) => {
    (cfg.bridges[k] ?? []).forEach((reach, j) => {
      const ring = reach > 0 ? filletRing(ctx, k, j, reach) : null;
      if (!ring) return;
      const own = differenceRegion(union([ring]), face), ownArea = own.reduce((s, poly) => s + ringArea(poly[0]), 0);
      if (ownArea * m * m < 4) return;
      const kept = intersectRegion(own, piece.mp).reduce((s, poly) => s + ringArea(poly[0]) - poly.slice(1).reduce((a, h) => a + ringArea(h), 0), 0);
      if (kept / ownArea < 0.5) issues.push({
        // only a problem if the piece comes apart without it
        id: `bridge-${k}-${j}`, severity: parts > 1 ? 'warn' : 'ok', title: `Pinch ${k + 1}'s bridge is mostly cut away (${Math.round((100 * kept) / ownArea)}% left)`,
        detail: 'The neighbouring pieces pinch at the same point and their bridges need the same space, so the notches made for them remove this one. Try the other gap; if both are taken, this pinch cannot be bridged with identical pieces yet.',
      });
    });
  });

  // crowding right at the pinches (the polyhedron's own vertices always crowd a little: not counted)
  const pinchCrowd = coll ? coll.cells.filter(([x, y, kind]) => kind === 2 && p.crossings.some((X, k) => ctx.gaps[k].length && Math.hypot(x - X[0], y - X[1]) < 2 * t)).length * (coll.step * m) ** 2 : 0;
  if (coll && pinchCrowd > 2) {
    const canRelieve = p.crossings.some((_, k) => ctx.gaps[k].length && !((cfg.reliefs?.[k] ?? 0) > 0));
    issues.push({
      id: 'pinch', severity: 'warn', title: `Crowded at the pinch${p.crossings.length > 1 ? 'es' : ''} (${mm2(pinchCrowd)})`,
      fixes: canRelieve ? [{ kind: 'reliefs', label: 'Add reliefs at the pinches' }] : undefined,
    });
  }

  // Fragility. Anything an opening by the minimum width removes is thinner than it;
  // that alone also catches short finger tabs and sharp corner tips, which are
  // fine. Flag a thin spot only if it is a neck (losing it splits the piece) or a
  // slender strip (longer than twice the minimum width).
  const minW = 2 * t, opened = grow(grow(piece.mp, -minW / 2), minW / 2);
  const thin = differenceRegion(piece.mp, opened).filter(poly => {
    const a = ringArea(poly[0]);
    if (a * m * m < (sheet.thick / 2) ** 2) return false;
    if (a / minW > 2 * minW) return true;                                    // slender
    return differenceRegion(piece.mp, [poly]).length > piece.mp.length;       // a neck
  });
  if (thin.length) issues.push({
    id: 'thin', severity: 'warn', title: `${thin.length} spot${thin.length > 1 ? 's' : ''} thinner than ${(2 * sheet.thick).toFixed(1)} mm`,
    detail: 'Marked in orange: likely to snap. Widen bridges or frames, or move cuts apart.',
    marks: thin.map(poly => poly[0]),
  });

  // fit on the laser bed
  const bed = sheet.bed ?? DEFAULT_BED, fit = bedFit(piece, m, bed);
  const perSheet = fit.count, sheets = perSheet ? Math.ceil(p.nfaces / perSheet) : 0;
  if (!perSheet) issues.push({
    id: 'bed', severity: 'bad', title: `Too big for the ${bed[0]} × ${bed[1]} mm bed`,
    fixes: [{ kind: 'diameter', label: `Shrink to ${Math.floor(sheet.diam * fit.scale * 0.98)} mm across` }],
  });
  else issues.push({ id: 'bed', severity: 'ok', title: `${perSheet} per sheet · ${sheets} sheet${sheets > 1 ? 's' : ''} for all ${p.nfaces}` });

  // assembly: a halving joint only slides along its own line
  const dirs: Vec3[] = [];
  p.contacts.forEach((c, i) => {
    const s = c.kind === 'cross' ? slotOf(ctx, i) : null;
    if (!s || s.conflict) return;
    const nG = [0, 1, 2].map(k => D.place[c.g][3 * k] * p.frame.n[0] + D.place[c.g][3 * k + 1] * p.frame.n[1] + D.place[c.g][3 * k + 2] * p.frame.n[2]) as Vec3;
    const d = cross(p.frame.n, nG), L = Math.hypot(...d);
    if (L < 1e-9) return;
    const u = d.map(x => x / L) as Vec3;
    if (!dirs.some(q => Math.abs(q[0] * u[0] + q[1] * u[1] + q[2] * u[2]) > Math.cos(Math.PI / 180))) dirs.push(u);
  });
  if (dirs.length > 1 || nMortised) issues.push({
    id: 'assembly', severity: 'warn', title: 'Needs flexible sheet to assemble',
    detail: [
      dirs.length > 1 ? `Each piece slides onto its neighbours along ${dirs.length} different lines, so the last pieces must flex (or be glued) to go in.` : '',
      nMortised ? `${nMortised} crossing${nMortised > 1 ? 's are' : ' is'} joined by mortises: angle or flex the other piece through the hole.` : '',
    ].filter(Boolean).join(' '),
  });
  else if (dirs.length === 1) issues.push({ id: 'assembly', severity: 'ok', title: 'Slides together rigidly' });

  const blocking = issues.some(i => i.severity === 'bad' || (i.severity === 'warn' && i.id !== 'assembly'));
  const verdict: Verdict = blocking ? 'fixes' : issues.some(i => i.id === 'assembly' && i.severity === 'warn') ? 'flexible' : 'works';
  const metrics: Metrics = {
    error: !!piece.error, parts, clash: coll?.clash ?? 0, unslotted: unslotted.length,
    edgeWorst: worstEdge, pinchCrowd, thin: thin.length, perSheet, dirs: dirs.length,
  };
  return { verdict, issues, perSheet, sheets, metrics };
}

/** What a fix changes: the piece design, the sheet, or the symmetry design. */
export function applyFix(ctx: Ctx, piece: Piece, coll: Collisions | null, kind: FixKind): { cfg?: PieceConfig; sheet?: Partial<Sheet>; design?: number } {
  const { p, D, cfg } = ctx, next: PieceConfig = structuredClone(cfg);
  switch (kind) {
    case 'bridges':
      next.bridges = ctx.gaps.map((g, k) => {
        if (crossingKind(g) !== 'pinch' || (cfg.bridges[k] ?? []).some(r => r > 0)) return cfg.bridges[k];
        let best = 0;
        g.forEach((q, j) => { if (q.alpha > g[best].alpha) best = j; });
        return g.map((_, j) => (j === best ? 0.35 : 0));
      });
      return { cfg: next };
    case 'reliefs':
      next.reliefs = p.crossings.map((_, k) => (cfg.reliefs?.[k] ?? 0) || (ctx.gaps[k].length && coll ? Math.max(suggestRelief(ctx, coll, k), ctx.sheet.thick) : 0));
      return { cfg: next };
    case 'edges-trim':
    case 'edges-fingers': {
      const mode = kind === 'edges-trim' ? 'trim' : 'fingers';
      next.edges = { ...(cfg.edges ?? {}) };
      p.contacts.forEach((c, i) => { if (c.kind === 'edge') { const r = edgeOrbit(D, i).rep; next.edges![r] = { ...(next.edges![r] ?? {}), mode }; } });
      return { cfg: next };
    }
    case 'design':
      return { design: p.designs.findIndex(d => !d.clashes && !d.slotConflicts) };
    case 'mortises':
      next.mortises = { ...(cfg.mortises ?? {}) };
      p.contacts.forEach((_, i) => { if (needsMortise(ctx, i)) next.mortises![edgeOrbit(D, i).rep] ??= { who: 'rep' }; });
      return { cfg: next };
    case 'diameter': {
      // the piece scales with the model, so shrink the model by the factor that just fits one piece
      const fit = bedFit(piece, mmPerUnit(ctx.sheet), ctx.sheet.bed ?? DEFAULT_BED);
      return { sheet: { diam: Math.floor(ctx.sheet.diam * fit.scale * 0.98) } };
    }
  }
}
