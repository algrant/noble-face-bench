import { describe, expect, test } from 'vitest';
import { decodeLink, encodeLink } from '../../viewer/src/urlState';
import type { PieceConfig } from '../../viewer/src/types';

describe('links', () => {
  const cfg: PieceConfig = {
    fill: 'open', bridges: [[0.35, 0]], styles: [['straight', 'curve']], slots: { 7: { flip: true, u: 0.3 } }, clear: 0.2,
    edges: { 2: { mode: 'fingers', runner: 'partner', shape: 'inside', count: 7 } }, fingerWidth: 8.5, reliefs: [11],
    windows: { on: true, border: 9, radius: 6 }, holes: [{ x: 0.123456789, y: -0.2, r: 4 }], holeRadius: 4,
  };

  test('every choice survives a round trip', () => {
    const link = { name: 'sC-5.1', design: 'O', stage: 4 as const, sheet: { diam: 250, thick: 4, exact: 'inside' as const, bed: [228.6, 279.4] as [number, number] }, solid: { on: true, show: 'hit' as const, xray: true }, cfg };
    const back = decodeLink(encodeLink(link));
    expect(back).toEqual({ ...link, full: true, cfg: { ...cfg, holes: [{ x: 0.12346, y: -0.2, r: 4 }] } });
  });

  test('readable parts stay readable', () => {
    const hash = encodeLink({ name: 'ID-1', design: 'I', stage: 3, sheet: { diam: 200, thick: 3, exact: 'middle' } });
    expect(hash).toBe('#p=ID-1&d=I&step=4&sheet=200,3,middle');
  });

  test('a bare name still opens a polyhedron, and a damaged design is ignored', () => {
    expect(decodeLink('#sC-5.1')).toEqual({ name: 'sC-5.1' });
    expect(decodeLink('#p=I-2&cfg=%%%')).toEqual({ name: 'I-2', full: true });
  });
});
