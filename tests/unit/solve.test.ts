// The solver, on the real data.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { evaluate, solve } from '../../viewer/src/geom/solve';
import type { Poly } from '../../viewer/src/types';

const data: Poly[] = JSON.parse(readFileSync(new URL('../../viewer/public/data.json', import.meta.url), 'utf8'));
const poly = (name: string) => data.find(p => p.name === name)!;
const SHEET = { diam: 200, thick: 3 };

test('the cube works once the inside face is exact: no edge treatment needed', () => {
  const s = solve(poly('C-1'), SHEET);
  expect(s.assessment.verdict).toBe('works');
  expect(s.exact).toBe('inside');
});

test('sC-5.1 works with flexible sheet after the wider search', () => {
  const s = solve(poly('sC-5.1'), SHEET, { refine: 3, passes: 3, wide: true });
  expect(['works', 'flexible']).toContain(s.assessment.verdict);
  expect(s.assessment.metrics.parts).toBe(1);
}, 60_000);

test("the solver's answer re-checks to the same verdict at full resolution", () => {
  const p = poly('I-2'), s = solve(p, SHEET);
  expect(evaluate(p, s, SHEET, 150).assessment.verdict).toBe(s.assessment.verdict);
}, 60_000);
