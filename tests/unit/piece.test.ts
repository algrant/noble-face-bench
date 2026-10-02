// Geometry of the cut piece, on the real data, without a browser.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { computeCollisions } from '../../viewer/src/geom/collisions';
import { buildPiece, defaultConfig, gapsFor, slotOf, type Ctx } from '../../viewer/src/geom/piece';
import { pieceSVG } from '../../viewer/src/geom/svg';
import { defaultDesign } from '../../viewer/src/store';
import type { BridgeStyle, PieceConfig, Poly } from '../../viewer/src/types';

const data: Poly[] = JSON.parse(readFileSync(new URL('../../viewer/public/data.json', import.meta.url), 'utf8'));
const poly = (name: string) => data.find(p => p.name === name)!;
const crossings = (p: Poly) => p.contacts.flatMap((c, i) => (c.kind === 'cross' ? [i] : []));
const SHEET = { diam: 300, thick: 3 };

function ctxFor(name: string, opts: { design?: string; reach?: number[][]; style?: BridgeStyle; edit?: (c: PieceConfig) => void } = {}): Ctx {
  const p = poly(name);
  const D = opts.design ? p.designs.find(d => d.name === opts.design)! : p.designs[defaultDesign(p)];
  const cfg = defaultConfig(p);
  if (opts.reach) cfg.bridges = opts.reach.map(r => r.slice());
  if (opts.style) cfg.styles = cfg.styles.map(s => s.map(() => opts.style!));
  opts.edit?.(cfg);
  return { p, D, cfg, gaps: gapsFor(p), sheet: SHEET };
}

test('data covers all 148 polyhedra', () => {
  expect(data).toHaveLength(148);
});

describe('sC-5.1', () => {
  test('slots start from the ends the halving analysis gives', () => {
    const ctx = ctxFor('sC-5.1'), x = crossings(ctx.p);
    expect(x.map(i => slotOf(ctx, i)!.e)).toEqual([1, 1, 0]);
    expect(slotOf(ctx, x[2])!.fixed).toBe(true); // its own partner: split stays mid-line
  });

  for (const style of ['curve', 'straight'] as const) {
    test(`a ${style} bridge gives one piece with no collisions`, () => {
      for (const r of [0.2, 0.35, 0.6, 0.9]) {
        const ctx = ctxFor('sC-5.1', { reach: [[r, 0]], style }), piece = buildPiece(ctx);
        expect(piece.mp, `reach ${r}`).toHaveLength(1);
        expect(computeCollisions(ctx, piece).clash, `reach ${r}`).toBeLessThan(1);
      }
    });
  }

  test('without a bridge the flag comes loose', () => {
    expect(buildPiece(ctxFor('sC-5.1', { reach: [[0, 0]] })).mp).toHaveLength(2);
  });

  test('SVG output is a millimetre-sized cut path', () => {
    const ctx = ctxFor('sC-5.1'), svg = pieceSVG(ctx, buildPiece(ctx));
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="[\d.]+mm" height="[\d.]+mm"/);
    expect(svg.match(/<path /g)).toHaveLength(1);
    expect(svg).toContain('stroke="#ff0000"');
  });
});

describe('ID-1 under I', () => {
  test('flipping a slot flips every copy of that joint', () => {
    const base = ctxFor('ID-1', { design: 'I' }), seed = base.D.seed[crossings(base.p)[3]]!;
    const orbit = base.p.contacts.flatMap((_, i) => (base.D.seed[i] === seed ? [i] : []));
    const flipped = ctxFor('ID-1', { design: 'I', edit: c => { c.slots[seed] = { flip: true }; } });
    expect(orbit.map(i => slotOf(flipped, i)!.e)).toEqual(orbit.map(i => 1 - slotOf(base, i)!.e));
  });

  test('the split point moves the cut along its line', () => {
    const base = ctxFor('ID-1', { design: 'I' }), i = crossings(base.p)[0], seed = base.D.seed[i]!;
    const moved = ctxFor('ID-1', { design: 'I', edit: c => { c.slots[seed] = { u: 0.3 }; } });
    expect(slotOf(moved, i)!.u).toBeCloseTo(base.D.srev[i] ? 0.7 : 0.3);
  });

  test.todo('bridges and notches keep the piece in one part');
});

test('sC-6.1 overlap along its sharp edges is reported as sharp, not as a collision', () => {
  const ctx = ctxFor('sC-6.1', { reach: [[0, 0.35]] }), coll = computeCollisions(ctx, buildPiece(ctx));
  expect(coll.sharp).toBeGreaterThan(20);
  expect(coll.clash).toBeLessThan(1);
});
