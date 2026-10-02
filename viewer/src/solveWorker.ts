// Runs the solver off the main thread, so the page stays responsive while it searches.
import { solve } from './geom/solve';
import type { Poly, Sheet } from './types';

self.onmessage = (e: MessageEvent<{ p: Poly; sheet: Sheet }>) => {
  const { p, sheet } = e.data;
  const sol = solve(p, sheet, { refine: 2, passes: 2, budgetMs: 20_000, onProgress: done => self.postMessage({ progress: done }) });
  self.postMessage({ done: { design: sol.design, exact: sol.exact, cfg: sol.cfg, verdict: sol.assessment.verdict, evals: sol.evals } });
};
