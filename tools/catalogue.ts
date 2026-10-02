// Solve every polyhedron and write viewer/public/catalogue.json: the verdict, the
// best settings found, the remaining issues and an outline thumbnail of the piece.
// Runs the solver in parallel worker threads. Usage: npm run catalogue [names...]
// (bundled with rolldown into build/catalogue.mjs, so Node runs plain JavaScript)
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { Clipper } from '@countertype/clipper2-ts';
import { buildPiece, gapsFor } from '../viewer/src/geom/piece';
import { solve, type Candidate } from '../viewer/src/geom/solve';
import type { ExactSurface, PieceConfig, Poly, Sheet } from '../viewer/src/types';

const ROOT = new URL('..', import.meta.url);   // the bundle lives in build/, one level down like tools/
const SHEET: Sheet = { diam: 200, thick: 3 };

export interface CatalogueEntry {
  name: string;
  verdict: 'works' | 'flexible' | 'fixes';
  design: string;
  exact: string;
  cfg: unknown;
  issues: { id: string; severity: string; title: string }[];
  parts: number;
  perSheet: number;
  /** piece outline, SVG path in a 100 × 100 box */
  thumb: string;
  evals: number;
  ms: number;
}

function thumbnail(p: Poly, sol: ReturnType<typeof solve>): string {
  const piece = buildPiece({ p, D: p.designs[sol.design], cfg: sol.cfg, gaps: gapsFor(p, sol.cfg.fill), sheet: { ...SHEET, exact: sol.exact } });
  const [x0, y0, x1, y1] = piece.bbox, s = 96 / Math.max(x1 - x0, y1 - y0), ox = 50 - ((x0 + x1) / 2) * s, oy = 50 + ((y0 + y1) / 2) * s;
  const rings = piece.mp.flat().map(r => r.slice(0, -1).map(([x, y]) => ({ x: ox + x * s, y: oy - y * s })));
  return Clipper.ramerDouglasPeuckerPathsD(rings, 0.3)
    .filter(r => r.length > 2)
    .map(r => 'M' + r.map(q => `${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join('L') + 'Z').join('');
}

function solveOne(p: Poly, prev?: CatalogueEntry): CatalogueEntry {
  // start from the last solution too: the search is time-bound, so a slow run could otherwise lose ground
  const design = prev ? p.designs.findIndex(d => d.name === prev.design) : -1;
  const seeds: Candidate[] = design >= 0 ? [{ design, exact: prev!.exact as ExactSurface, cfg: prev!.cfg as PieceConfig }] : [];
  const t0 = performance.now(), sol = solve(p, SHEET, { refine: 3, passes: 3, wide: true, budgetMs: 45_000, seeds });
  const a = sol.assessment;
  return {
    name: p.name, verdict: a.verdict, design: p.designs[sol.design].name, exact: sol.exact, cfg: sol.cfg,
    issues: a.issues.filter(i => i.severity !== 'ok').map(({ id, severity, title }) => ({ id, severity, title })),
    parts: a.metrics.parts, perSheet: a.perSheet, thumb: thumbnail(p, sol), evals: sol.evals, ms: Math.round(performance.now() - t0),
  };
}

if (isMainThread) {
  const data: Poly[] = JSON.parse(readFileSync(new URL('viewer/public/data.json', ROOT), 'utf8'));
  const only = process.argv.slice(2);
  const todo = (only.length ? data.filter(p => only.includes(p.name)) : data).map((p, i) => ({ p, i }))
    // biggest first, so the slow ones don't finish last
    .sort((a, b) => b.p.nfaces * b.p.contacts.length - a.p.nfaces * a.p.contacts.length);
  const results: CatalogueEntry[] = [];
  const workers = Math.max(1, Math.min(availableParallelism() - 1, todo.length));
  const t0 = Date.now();
  const out = new URL('viewer/public/catalogue.json', ROOT);
  const prev = new Map<string, CatalogueEntry>(existsSync(out) ? (JSON.parse(readFileSync(out, 'utf8')).entries as CatalogueEntry[]).map(e => [e.name, e]) : []);
  let next = 0, done = 0;
  await new Promise<void>((resolve, reject) => {
    for (let w = 0; w < workers; w++) {
      const worker = new Worker(fileURLToPath(import.meta.url));
      const feed = () => { if (next < todo.length) { const { p } = todo[next++]; worker.postMessage({ p, prev: prev.get(p.name) }); } else worker.terminate(); };
      worker.on('message', (entry: CatalogueEntry) => {
        results.push(entry);
        done++;
        process.stdout.write(`\r${done}/${todo.length} solved · ${((Date.now() - t0) / 1000).toFixed(0)}s · last ${entry.name} ${entry.verdict} (${(entry.ms / 1000).toFixed(1)}s)   `);
        if (done === todo.length) resolve();
        feed();
      });
      worker.on('error', reject);
      feed();
    }
  });
  // solving a few by name updates just those entries in the existing catalogue
  if (only.length) results.push(...[...prev.values()].filter(e => !only.includes(e.name)));
  const order = new Map(data.map((p, i) => [p.name, i]));
  results.sort((a, b) => order.get(a.name)! - order.get(b.name)!);
  writeFileSync(out, JSON.stringify({ sheet: SHEET, entries: results }));
  const tally = results.reduce<Record<string, number>>((t, r) => ({ ...t, [r.verdict]: (t[r.verdict] ?? 0) + 1 }), {});
  console.log(`\nwrote ${results.length} entries in ${((Date.now() - t0) / 1000).toFixed(0)}s:`, tally);
} else {
  parentPort!.on('message', ({ p, prev }: { p: Poly; prev?: CatalogueEntry }) => parentPort!.postMessage(solveOne(p, prev)));
  void workerData;
}
