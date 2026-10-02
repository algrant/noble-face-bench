// Search the design choices for the best piece: first by whether it works, then by
// the fewest and smallest problems, then by keeping the most material. A design is
// a symmetry group, an exact surface, a face fill, and the piece settings (bridges,
// reliefs, edge treatments); slots, notches and the rest follow from those.
import { assess, type Assessment, type Metrics } from './assess';
import { computeCollisions, suggestRelief } from './collisions';
import { union } from './clip';
import { ringArea } from './math';
import { buildPiece, crossingKind, defaultConfig, edgeOrbit, gapsFor, needsMortise, type Ctx } from './piece';
import type { EdgeChoice, ExactSurface, FaceFill, MortiseChoice, PieceConfig, Poly, Sheet } from '../types';

export interface Candidate { design: number; exact: ExactSurface; cfg: PieceConfig }
export interface Solution extends Candidate { assessment: Assessment; score: number[]; evals: number }

const RANK = { works: 0, flexible: 1, fixes: 2 } as const;

/** Lexicographic score: lower is better. */
function scoreOf(a: Assessment, kept: number): number[] {
  const m: Metrics = a.metrics;
  return [
    m.error ? 1 : 0,
    m.parts - 1,
    Math.round(m.clash),
    m.unslotted,
    m.edgeWorst >= 1 ? Math.round(m.edgeWorst * 10) : 0,
    m.thin,
    m.pinchCrowd > 2 ? Math.round(m.pinchCrowd) : 0,
    m.perSheet ? 0 : 1,
    RANK[a.verdict],
    Math.round((1 - kept) * 1000),   // material removed, per mille
  ];
}
const better = (a: number[], b: number[]) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i]; return false; };

const solidArea = (mp: ReturnType<typeof buildPiece>['mp']) => mp.reduce((s, poly) => s + ringArea(poly[0]) - poly.slice(1).reduce((x, h) => x + ringArea(h), 0), 0);

export function evaluate(p: Poly, cand: Candidate, sheet: Sheet, resolution = 60) {
  const fill = cand.cfg.fill ?? 'filled';
  const ctx: Ctx = { p, D: p.designs[cand.design], cfg: cand.cfg, gaps: gapsFor(p, fill), sheet: { ...sheet, exact: cand.exact } };
  const piece = buildPiece(ctx), coll = computeCollisions(ctx, piece, { resolution, free: false });
  const assessment = assess(ctx, piece, coll);
  const face = solidArea(union([[...p.face, p.face[0]]], fill === 'open')) || 1;
  return { ctx, piece, coll, assessment, score: scoreOf(assessment, Math.min(1, solidArea(piece.mp) / face)) };
}

export interface SolveOptions {
  /** most starting points refined by coordinate descent */
  refine?: number;
  passes?: number;
  resolution?: number;
  /** also try tabs that close the inside corner */
  wide?: boolean;
  /** stop refining after this long (ms); the best found so far is returned */
  budgetMs?: number;
  /** extra starting points, e.g. the last solution found, so a re-run can't do worse */
  seeds?: Candidate[];
  onProgress?: (done: number, best: Solution) => void;
}

export function solve(p: Poly, sheet: Sheet, opts: SolveOptions = {}): Solution {
  const res = opts.resolution ?? 60, t0 = Date.now(), budget = opts.budgetMs ?? Infinity;
  const outOfTime = () => Date.now() - t0 > budget;
  let evals = 0;
  const run = (c: Candidate) => { evals++; return evaluate(p, c, sheet, res); };

  // starting points: clash-free symmetry groups (at most three) × exact surface × face fill
  const clashFree = p.designs.map((d, i) => (!d.clashes && !d.slotConflicts ? i : -1)).filter(i => i >= 0);
  const designs = (clashFree.length ? clashFree : [0]).slice(0, 3);
  const exacts: ExactSurface[] = ['middle', 'inside', 'outside'];
  const fills: FaceFill[] = p.crossings.length ? ['filled', 'open'] : ['filled'];
  const starts: { cand: Candidate; score: number[] }[] = [];
  for (const design of designs) for (const exact of exacts) for (const fill of fills) {
    const cand = { design, exact, cfg: defaultConfig(p, fill) };
    starts.push({ cand, score: run(cand).score });
  }
  for (const cand of opts.seeds ?? []) if (p.designs[cand.design]) starts.push({ cand: structuredClone(cand), score: run(cand).score });
  starts.sort((a, b) => (better(a.score, b.score) ? -1 : better(b.score, a.score) ? 1 : 0));

  let best: Solution | null = null;
  for (const start of starts.slice(0, opts.refine ?? 2)) {
    let cand = structuredClone(start.cand), cur = run(cand);
    for (let pass = 0; pass < (opts.passes ?? 2); pass++) {
      let improved = false;
      const tryAll = (variants: PieceConfig[]) => {
        for (const cfg of variants) {
          if (outOfTime()) return;
          const next = { ...cand, cfg }, r = run(next);
          if (better(r.score, cur.score)) { cand = next; cur = r; improved = true; }
        }
      };
      // bridges at each self-crossing: none, or one gap at a few reaches
      cur.ctx.gaps.forEach((g, k) => {
        if (!g.length) return;
        const options: number[][] = [g.map(() => 0)];
        g.forEach((_, j) => { for (const r of [0.25, 0.4, 0.6]) options.push(g.map((_, i) => (i === j ? r : 0))); });
        tryAll(options.map(b => ({ ...cand.cfg, bridges: cand.cfg.bridges.map((x, i) => (i === k ? b : x)) })));
        // relief: off, or the suggested size
        const sug = crossingKind(g) && cur.coll ? suggestRelief(cur.ctx, cur.coll, k) : 0;
        const reliefs = (on: boolean) => p.crossings.map((_, i) => (i === k ? (on ? Math.max(sug, sheet.thick) : 0) : cand.cfg.reliefs?.[i] ?? 0));
        tryAll([{ ...cand.cfg, reliefs: reliefs(false) }, { ...cand.cfg, reliefs: reliefs(true) }]);
      });
      // each kind of shared edge: overlap, trim or fingers
      const reps = [...new Set(p.contacts.flatMap((c, i) => (c.kind === 'edge' ? [edgeOrbit(p.designs[cand.design], i).rep] : [])))];
      for (const rep of reps) {
        const choices: EdgeChoice[] = [{ mode: 'overlap' }, { mode: 'trim' }, { mode: 'fingers' }];
        if (opts.wide) choices.push({ mode: 'fingers', shape: 'inside' });
        tryAll(choices.map(ch => ({ ...cand.cfg, edges: { ...(cand.cfg.edges ?? {}), [rep]: ch } })));
      }
      // crossings with no halving slot: no mortise, or a mortise in either class
      const mctx: Ctx = { ...cur.ctx, cfg: cand.cfg };
      const mreps = new Map<number, boolean>();
      p.contacts.forEach((_, i) => { if (needsMortise(mctx, i)) { const o = edgeOrbit(p.designs[cand.design], i); mreps.set(o.rep, o.self); } });
      for (const [rep, self] of mreps) {
        // a crossing that is its own partner can also take a hole over each half: they meet in the middle
        const choices: (undefined | MortiseChoice)[] = self
          ? [undefined, { who: 'rep' }, { who: 'rep', from: -0.1, to: 0.6 }, { who: 'rep', from: 0.4, to: 1.1 }]
          : [undefined, { who: 'rep' }, { who: 'partner' }];
        tryAll(choices.map(ch => {
          const mortises = { ...(cand.cfg.mortises ?? {}) };
          if (ch) mortises[rep] = ch; else delete mortises[rep];
          return { ...cand.cfg, mortises };
        }));
      }
      // each slot orbit: which end it is cut from, and where the halves meet;
      // a slot across a narrow lobe can cut it loose, the other end may not
      const D = p.designs[cand.design], seeds = [...new Set(p.contacts.flatMap((c, i) => (c.kind === 'cross' && D.slot[i] != null && D.seed[i] != null && !D.conflictSeeds.includes(D.seed[i]!) ? [D.seed[i]!] : [])))];
      for (const seed of seeds) {
        const free = D.slotFree[seed], fixed = D.splitFixed.includes(seed), variants: PieceConfig[] = [];
        for (const flip of free ? [false, true] : [false]) for (const u of fixed ? [0.5] : [0.3, 0.5, 0.7])
          variants.push({ ...cand.cfg, slots: { ...cand.cfg.slots, [seed]: { flip, u } } });
        tryAll(variants);
      }
      if (!improved || outOfTime()) break;
    }
    const sol: Solution = { ...cand, assessment: cur.assessment, score: cur.score, evals };
    if (!best || better(sol.score, best.score)) best = sol;
    opts.onProgress?.(evals, best);
  }
  return { ...best!, evals };
}
