// Geometry of the cut piece, on the real data, without a browser.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { computeCollisions, suggestRelief } from '../../viewer/src/geom/collisions';
import { applyFix, assess } from '../../viewer/src/geom/assess';
import { inMP } from '../../viewer/src/geom/math';
import { edgeOverlap, sheetSpan } from '../../viewer/src/geom/edges';
import { differenceRegion, grow, union } from '../../viewer/src/geom/clip';
import { ringArea } from '../../viewer/src/geom/math';
import { holeRings, slotRunOut, windowRegion, mortiseRings, needsMortise, buildPiece, crossingKind, defaultConfig, edgeOrbit, fingerCount, gapsAt, gapsFor, mmPerUnit, slotOf, slotRing, type Ctx } from '../../viewer/src/geom/piece';
import { pieceSVG } from '../../viewer/src/geom/svg';
import { defaultDesign } from '../../viewer/src/store';
import type { BridgeStyle, EdgeChoice, ExactSurface, PieceConfig, Poly } from '../../viewer/src/types';

const data: Poly[] = JSON.parse(readFileSync(new URL('../../viewer/public/data.json', import.meta.url), 'utf8'));
const poly = (name: string) => data.find(p => p.name === name)!;
const crossings = (p: Poly) => p.contacts.flatMap((c, i) => (c.kind === 'cross' ? [i] : []));
const SHEET = { diam: 300, thick: 3 };
const SHEET200 = { diam: 200, thick: 3 };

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

describe.each(['sC-5.1', 'sC-6.1', 'ID-3', 'tI-2.1'])('%s cut outline', name => {
  const ctx = ctxFor(name), piece = buildPiece(ctx), m = mmPerUnit(SHEET), t = SHEET.thick / m;

  test('every slot opens cleanly onto the outline', () => {
    // walk outwards from each slot's mouth along both of its sides (just inside them):
    // any material there is a lip the other piece would catch on
    for (const i of crossings(ctx.p)) {
      const r = slotRing(ctx, i, t, ctx.cfg.clear / m, piece.mp);
      if (!r) continue;
      for (const [mouth, inner, across] of [[r[0], r[1], r[3]], [r[3], r[2], r[0]]]) {
        const L = Math.hypot(mouth[0] - inner[0], mouth[1] - inner[1]), W = Math.hypot(across[0] - mouth[0], across[1] - mouth[1]);
        const out = [(mouth[0] - inner[0]) / L, (mouth[1] - inner[1]) / L], into = [(across[0] - mouth[0]) / W, (across[1] - mouth[1]) / W];
        for (let k = 0; k <= 20; k++) {
          const sDist = (k / 20) * 2 * W, q: [number, number] = [mouth[0] + out[0] * sDist + into[0] * 0.05 * W, mouth[1] + out[1] * sDist + into[1] * 0.05 * W];
          expect(inMP(q, piece.mp), `line ${i + 1}: material ${(sDist * m).toFixed(1)} mm past the mouth`).toBe(false);
        }
      }
    }
  });

  test('has no spikes', () => {
    for (const poly of piece.mp) for (const ring of poly) {
      const pts = ring.slice(0, -1);
      pts.forEach((b, i) => {
        const a = pts[(i + pts.length - 1) % pts.length], c = pts[(i + 1) % pts.length];
        const u = [a[0] - b[0], a[1] - b[1]], v = [c[0] - b[0], c[1] - b[1]], lu = Math.hypot(u[0], u[1]), lv = Math.hypot(v[0], v[1]);
        if (lu * m < 0.3 || lv * m < 0.3) return;
        const angle = Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / (lu * lv)))) * 180 / Math.PI;
        expect(angle, `corner at ${(b[0] * m).toFixed(1)}, ${(b[1] * m).toFixed(1)} mm`).toBeGreaterThan(5);
      });
    }
  });
});

test('every polyhedron cuts without a geometry error', () => {
  // the cut used to fail silently on some shapes and fall back to the plain face
  for (const p of data) {
    const D = p.designs[defaultDesign(p)], ctx: Ctx = { p, D, cfg: defaultConfig(p), gaps: gapsFor(p), sheet: SHEET };
    expect(buildPiece(ctx).error, p.name).toBeUndefined();
  }
}, 120_000);

test('a self-crossing point has at most two gaps, and sD-8.1 pinch 2 has two', () => {
  for (const p of data) for (const X of p.crossings) expect(gapsAt(p.face, X).length, p.name).toBeLessThanOrEqual(2);
  const p = poly('sD-8.1');
  expect(crossingKind(gapsAt(p.face, p.crossings[1]))).toBe('pinch');
});

describe('exact surface', () => {
  // worst overlap beside a shared edge, mm, on a 200 mm model with 3 mm sheet
  const worst = (name: string, exact: ExactSurface) => {
    const p = poly(name), D = p.designs[defaultDesign(p)], ctx: Ctx = { p, D, cfg: defaultConfig(p), gaps: gapsFor(p), sheet: { ...SHEET200, exact } };
    const [zlo, zhi] = sheetSpan(exact, 3 / 100);
    return Math.max(0, ...p.contacts.map((c, i) => (c.kind === 'edge' ? edgeOverlap(ctx, i, zlo, zhi) * 100 : 0)));
  };
  test('convex-edged shapes meet without overlap when the inside face is exact', () => {
    for (const name of ['I-2', 'C-1']) expect(worst(name, 'inside'), name).toBeLessThan(0.01);
  });
  test('matches the independent cross-section measurement for sC-5.1', () => {
    expect(worst('sC-5.1', 'middle')).toBeCloseTo(1.47, 1);
    expect(worst('sC-5.1', 'inside')).toBeCloseTo(2.07, 1);
    expect(worst('sC-5.1', 'outside')).toBeCloseTo(2.93, 1);
  });
  test('slots still open cleanly with the sheet off-centre', () => {
    for (const exact of ['inside', 'outside'] as ExactSurface[]) {
      const p = poly('sC-5.1'), D = p.designs[0], ctx: Ctx = { p, D, cfg: defaultConfig(p), gaps: gapsFor(p), sheet: { ...SHEET, exact } };
      const piece = buildPiece(ctx);
      expect(piece.mp, exact).toHaveLength(1);
      const m = mmPerUnit(SHEET), t = 3 / m;
      for (const i of crossings(p)) {
        const r = slotRing(ctx, i, t, ctx.cfg.clear / m, piece.mp)!;
        const out = [r[0][0] - r[1][0], r[0][1] - r[1][1]], L = Math.hypot(out[0], out[1]);
        const q: [number, number] = [(r[0][0] + r[3][0]) / 2 + out[0] / L * t, (r[0][1] + r[3][1]) / 2 + out[1] / L * t];
        expect(inMP(q, piece.mp), `${exact} line ${i + 1}`).toBe(false);
      }
    }
  });
});

test('I-2 with an open centre: the inner corners become pinches', () => {
  const filled = ctxFor('I-2');
  expect(filled.gaps.map(crossingKind)).toEqual(Array(5).fill('corner'));
  expect(gapsFor(filled.p, 'open').map(crossingKind)).toEqual(Array(5).fill('pinch'));
});

test('I-2 filled: halving slots run out along the arm edges, and the stars pass through each other cleanly', () => {
  const ctx = ctxFor('I-2', { design: 'I' }), piece = buildPiece(ctx), coll = computeCollisions(ctx, piece);
  expect(crossings(ctx.p).every(i => slotOf(ctx, i))).toBe(true);
  expect(piece.mp).toHaveLength(1);
  expect(coll.clash).toBeLessThan(1);
});

// every gap, reach and symmetry group tried so far leaves the points in several parts:
// the notches for the neighbouring stars' bridges cut them apart
test.todo('I-2 with an open centre: bridges that keep the five points in one piece');

describe('edge treatments', () => {
  const withEdges = (name: string, choice: EdgeChoice, exact: ExactSurface = 'middle') => {
    const p = poly(name), D = p.designs[defaultDesign(p)], cfg = defaultConfig(p);
    const reps = [...new Set(p.contacts.flatMap((c, i) => (c.kind === 'edge' ? [edgeOrbit(D, i).rep] : [])))];
    cfg.edges = Object.fromEntries(reps.map(r => [r, choice]));
    const ctx: Ctx = { p, D, cfg, gaps: gapsFor(p), sheet: { ...SHEET200, exact } };
    const piece = buildPiece(ctx);
    return { piece, coll: computeCollisions(ctx, piece) };
  };

  test('finger counts respect the symmetry rule', () => {
    expect(fingerCount(100, 9, true)).toBe(12);    // 11 rounded up to even
    expect(fingerCount(100, 9, false)).toBe(11);   // odd: the same lines own both ends
    expect(fingerCount(100, 10, false)).toBe(11);
    expect(fingerCount(100, 9, true, 5)).toBe(6);
    expect(fingerCount(5, 9, true)).toBe(2);
  });

  for (const [name, choice] of [['C-1', { mode: 'trim' }], ['C-1', { mode: 'fingers' }], ['sC-5.1', { mode: 'trim' }]] as [string, EdgeChoice][]) {
    test(`${choice.mode} on ${name} removes the edge overlap and keeps one piece`, () => {
      const before = withEdges(name, { mode: 'overlap' }).coll, { piece, coll } = withEdges(name, choice);
      expect(before.seam + before.sharp).toBeGreaterThan(300);
      expect(coll.seam + coll.sharp).toBeLessThan(10);
      expect(coll.clash).toBeLessThan(1);
      expect(piece.mp).toHaveLength(1);
    });
  }

  test('butt leaves self-partnered edges alone: neither piece can run past the other', () => {
    // every edge of the cube is swapped onto itself by a half-turn
    expect(withEdges('C-1', { mode: 'butt' }).coll.sharp).toBeCloseTo(withEdges('C-1', { mode: 'overlap' }).coll.sharp, 0);
  });
});

describe('relief around a pinch', () => {
  for (const style of ['curve', 'straight'] as const) {
    test(`the suggested ${style} relief clears the crowding at sC-5.1's pinch and keeps one piece`, () => {
      const ctx = ctxFor('sC-5.1', { style }), base = buildPiece(ctx), coll = computeCollisions(ctx, base), m = mmPerUnit(SHEET);
      const X = ctx.p.crossings[0], crowded = (c: typeof coll) => c.cells.filter(([x, y, k]) => k !== 1 && k !== 3 && Math.hypot(x - X[0], y - X[1]) < 12 / m).length;
      expect(crowded(coll)).toBeGreaterThan(0);
      const r = suggestRelief(ctx, coll, 0);
      expect(r).toBeGreaterThan(0);
      const relieved = { ...ctx, cfg: { ...ctx.cfg, reliefs: [r] } }, piece = buildPiece(relieved);
      expect(piece.mp).toHaveLength(1);
      expect(crowded(computeCollisions(relieved, piece))).toBe(0);
    });
  }
});

describe('slots opening onto an edge', () => {
  // I-2: each line of the star is a shared edge from tip to pinch, then a crossing
  for (const exact of ['inside', 'middle'] as ExactSurface[]) {
    test(`I-2 (${exact}): fingered edges keep their fingers, cut back only where a bridge crosses, with no collisions`, () => {
      const fingered = (runOut?: 'shave' | 'stop') => {
        const ctx = ctxFor('I-2', { edit: c => { c.edges = { 0: { mode: 'fingers' } }; if (runOut) for (let s = 0; s < 20; s++) c.slots[s] = { runOut }; } });
        return { ...ctx, sheet: { ...ctx.sheet, exact } };
      };
      const auto = fingered(), shave = fingered('shave');
      const slots = auto.p.contacts.map((_, i) => slotRunOut(auto, i)).filter(r => r);
      expect(slots.length).toBeGreaterThan(0);
      expect(slots.every(r => r === 'stop')).toBe(true);     // the edges have a joint, so the default keeps them
      const a = buildPiece(auto), b = buildPiece(shave);
      expect(a.mp).toHaveLength(1);
      expect(ringArea(a.mp[0][0])).toBeGreaterThan(ringArea(b.mp[0][0]));
      expect(computeCollisions(auto, a).clash).toBeLessThan(0.5);
    });
  }
});

describe('decoration', () => {
  const area = (mp: { length: number } & Array<Array<Array<[number, number]>>>) =>
    mp.reduce((s, poly) => s + ringArea(poly[0]) - poly.slice(1).reduce((a, h) => a + ringArea(h), 0), 0);

  for (const name of ['C-1', 'sC-5.1', 'I-2']) {
    test(`windows in ${name} keep a full frame round the outline and every joint`, () => {
      const plain = ctxFor(name), before = buildPiece(plain).mp, m = mmPerUnit(SHEET), border = 6;
      const ctx = { ...plain, cfg: { ...plain.cfg, windows: { on: true, border, radius: 6 } } };
      const win = windowRegion(ctx, before);
      expect(win.length).toBeGreaterThan(0);
      // grown by just under the border, every window still lies inside the piece it was cut from
      const spill = differenceRegion(grow(win, (border * 0.98) / m), before);
      expect(area(spill) * m * m).toBeLessThan(0.5);
      const after = buildPiece(ctx).mp;
      expect(after).toHaveLength(1);
      expect(area(after)).toBeLessThan(area(before) * 0.9);
    });
  }

  for (const name of ['C-1', 'sC-5.1', 'I-2']) {
    test(`windows following the original face in ${name} keep the piece whole and every joint framed`, () => {
      const plain = ctxFor(name), before = buildPiece(plain).mp, m = mmPerUnit(SHEET), border = 6;
      const ctx = { ...plain, cfg: { ...plain.cfg, windows: { on: true, border, radius: 6, from: 'face' as const } } };
      const win = windowRegion(ctx, before);
      expect(win.length).toBeGreaterThan(0);
      // the strip left beside any cut is at least the minimum feature, 2 × thickness
      const keep = Math.min(border, 2 * SHEET.thick);
      expect(area(differenceRegion(grow(win, (keep * 0.98) / m), before)) * m * m).toBeLessThan(0.5);
      // and the windows stay inside the face's own inset
      const face = union([[...plain.p.face, plain.p.face[0]]], plain.cfg.fill === 'open');
      expect(area(differenceRegion(grow(win, (border * 0.98) / m), face)) * m * m).toBeLessThan(0.5);
      expect(buildPiece(ctx).mp).toHaveLength(1);
    });
  }

  test('a placed hole cuts its area out of every copy', () => {
    const plain = ctxFor('C-1'), m = mmPerUnit(SHEET);
    const ctx = { ...plain, cfg: { ...plain.cfg, holes: [{ x: 0, y: 0, r: 10 }] } };
    expect(holeRings(ctx)).toHaveLength(1);
    const cut = (area(buildPiece(plain).mp) - area(buildPiece(ctx).mp)) * m * m;
    expect(cut).toBeCloseTo(Math.PI * 100, -1);
  });
});

describe('checks', () => {
  const check = (ctx: Ctx) => { const piece = buildPiece(ctx); return { piece, a: assess(ctx, piece, computeCollisions(ctx, piece)) }; };
  const fixed = (ctx: Ctx, kind: Parameters<typeof applyFix>[3]) => {
    const { piece } = check(ctx), ch = applyFix(ctx, piece, computeCollisions(ctx, piece), kind);
    return { ...ctx, cfg: ch.cfg ?? ctx.cfg, sheet: { ...ctx.sheet, ...(ch.sheet ?? {}) } };
  };

  test('the cube needs its edges fixed, and finger joints make it work', () => {
    const ctx = { ...ctxFor('C-1'), sheet: SHEET200 };
    const before = check(ctx).a;
    expect(before.verdict).toBe('fixes');
    expect(before.issues.find(i => i.id === 'edges')?.fixes?.map(f => f.kind)).toContain('edges-fingers');
    expect(check(fixed(ctx, 'edges-fingers')).a.verdict).toBe('works');
  });

  test('I-2 with finger joints works with flexible sheet', () => {
    const a = check(fixed({ ...ctxFor('I-2', { design: 'I' }), sheet: SHEET200 }, 'edges-fingers')).a;
    expect(a.verdict).toBe('flexible');
    expect(a.issues.find(i => i.id === 'assembly')?.severity).toBe('warn');
  });

  test('too big for the bed: the fix shrinks the model until a piece fits', () => {
    const ctx = { ...ctxFor('C-1'), sheet: { diam: 800, thick: 3 } };
    expect(check(ctx).a.issues.find(i => i.id === 'bed')?.severity).toBe('bad');
    const smaller = fixed(ctx, 'diameter');
    expect(smaller.sheet.diam).toBeLessThan(800);
    expect(check(smaller).a.issues.find(i => i.id === 'bed')?.severity).toBe('ok');
  });

  test('finger tabs and sharp corner tips are not reported as thin', () => {
    const a = check(fixed({ ...ctxFor('C-1'), sheet: SHEET200 }, 'edges-fingers')).a;
    expect(a.issues.find(i => i.id === 'thin')).toBeUndefined();
  });
});

describe('mortises', () => {
  test('a mortise fix joins every crossing that cannot take a halving slot, and clears its collisions', () => {
    const ctx = { ...ctxFor('tD-1.1'), sheet: SHEET200 };
    const before = check(ctx);
    expect(before.metrics.unslotted).toBeGreaterThan(0);
    const piece = buildPiece(ctx), ch = applyFix(ctx, piece, computeCollisions(ctx, piece), 'mortises');
    const after = check({ ...ctx, cfg: ch.cfg! });
    expect(after.metrics.unslotted).toBe(0);
    expect(after.metrics.clash).toBeLessThan(before.metrics.clash);
    expect(after.issues.find(i => i.id === 'assembly')?.detail).toMatch(/mortise/);
  });

  test('the hole ends can be moved: a hole too short for the tenon brings collisions back', () => {
    const ctx = { ...ctxFor('tD-1.1'), sheet: SHEET200 };
    const sealed = ctx.p.contacts.map((_, i) => i).filter(i => needsMortise(ctx, i));
    const reps = [...new Set(sealed.map(i => edgeOrbit(ctx.D, i).rep))];
    const withHoles = (extra: object) => ({ ...ctx, cfg: { ...ctx.cfg, mortises: Object.fromEntries(reps.map(r => [r, { who: 'rep' as const, ...extra }])) } });
    const full = withHoles({}), short = withHoles({ from: 0.3, to: 0.7 });
    const len = (c: Ctx) => mortiseRings(c, 0.03, 0.002).map(r => Math.hypot(r[0][0] - r[1][0], r[0][1] - r[1][1])).reduce((a, b) => a + b, 0);
    expect(len(short)).toBeLessThan(len(full) * 0.6);
    expect(check(short).metrics.clash).toBeGreaterThan(check(full).metrics.clash + 50);
  });

  test('a crossing that is its own partner gets the hole in both pieces; otherwise one side is the tenon', () => {
    const ctx = { ...ctxFor('tD-1.1'), sheet: SHEET200 };
    const sealed = ctx.p.contacts.map((_, i) => i).filter(i => needsMortise(ctx, i));
    const reps = [...new Set(sealed.map(i => edgeOrbit(ctx.D, i).rep))];
    const all = { ...ctx, cfg: { ...ctx.cfg, mortises: Object.fromEntries(reps.map(r => [r, { who: 'rep' as const }])) } };
    const holes = mortiseRings(all, 3 / 100, 0.002).length;
    const expected = sealed.filter(i => { const o = edgeOrbit(ctx.D, i); return o.self || o.isRep; }).length;
    expect(holes).toBe(expected);
  });
});

function check(ctx: Ctx) { const piece = buildPiece(ctx); return assess(ctx, piece, computeCollisions(ctx, piece)); }

test('a chip under 1% of the piece falls out without the piece counting as split', () => {
  const ctx = { ...ctxFor('C-1'), sheet: SHEET200 }, m = mmPerUnit(SHEET200);
  const sq = (x: number, y: number, w: number) => [[x, y], [x + w, y], [x + w, y + w], [x, y + w], [x, y]] as [number, number][];
  const piece = { mp: [[sq(0, 0, 100 / m)], [sq(2, 2, 5 / m)]], t: 3 / m, bbox: [0, 0, 2 + 5 / m, 2 + 5 / m] as [number, number, number, number] };
  const a = assess(ctx, piece, null);
  expect(a.metrics.parts).toBe(1);
  expect(a.issues.find(i => i.id === 'bits')?.title).toMatch(/1 small bit falls out \(25 mm²\)/);
  const split = assess(ctx, { ...piece, mp: [[sq(0, 0, 100 / m)], [sq(2, 2, 60 / m)]] }, null);
  expect(split.metrics.parts).toBe(2);
});

test("a bridge the neighbours' notches cut away is reported (sD-8.1 pinch 2), and a healthy one is not", () => {
  const bad = check({ ...ctxFor('sD-8.1'), sheet: SHEET200 });
  expect(bad.issues.find(i => i.id.startsWith('bridge-1'))?.title).toMatch(/Pinch 2's bridge is mostly cut away/);
  expect(check({ ...ctxFor('sC-5.1'), sheet: SHEET200 }).issues.some(i => i.id.startsWith('bridge-'))).toBe(false);
});
