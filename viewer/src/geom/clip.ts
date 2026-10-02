// Polygon booleans on Clipper2, which snaps to an integer grid internally and so
// does not fail on nearly coincident edges. Rings follow our convention (closed:
// last point repeats the first); results come back as polygons of [outer, ...holes].
import { Clipper, ClipType, EndType, FillRule, JoinType, PolyTreeD, type PathD, type PathsD, type PolyPathD } from '@countertype/clipper2-ts';
import type { MultiPolygon, Ring } from '../types';

/** Decimal places kept, in model units (circumradius 1): 1e-7 is about 0.01 µm on a 200 mm model. */
const PRECISION = 7;

const toPath = (r: Ring): PathD => {
  const pts = r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.slice(0, -1) : r;
  return pts.map(([x, y]) => ({ x, y }));
};
const fromPath = (p: PathD): Ring => { const r: Ring = p.map(q => [q.x, q.y]); r.push(r[0]); return r; };

/** Same orientation for every ring, so overlapping shapes add up under the non-zero rule instead of cancelling. */
const positive = (paths: PathsD) => paths.map(p => (Clipper.areaD(p) < 0 ? [...p].reverse() : p));

function collect(node: PolyPathD, out: MultiPolygon) {
  for (let i = 0; i < node.count; i++) {
    const outer = node.child(i);
    if (!outer.poly) continue;
    const poly = [fromPath(outer.poly)];
    for (let j = 0; j < outer.count; j++) {
      const hole = outer.child(j);
      if (hole.poly) poly.push(fromPath(hole.poly));
      collect(hole, out);   // islands inside a hole
    }
    out.push(poly);
  }
}

function run(type: ClipType, subject: PathsD, clip: PathsD | null, fill = FillRule.NonZero): MultiPolygon {
  const tree = new PolyTreeD();
  Clipper.booleanOpDWithPolyTree(type, subject, clip, tree, fill, PRECISION);
  const out: MultiPolygon = [];
  collect(tree, out);
  return out;
}

/**
 * Union of rings, each filled by the non-zero rule. Each ring first becomes its own
 * region (outers counter-clockwise, holes clockwise), so a self-crossing ring's
 * clockwise lobe cannot cancel another shape that overlaps it.
 */
export function union(rings: Ring[], firstEvenOdd = false): MultiPolygon {
  const regions = rings.flatMap((r, i) => run(ClipType.Union, [toPath(r)], null, i === 0 && firstEvenOdd ? FillRule.EvenOdd : FillRule.NonZero).flat().map(toPath));
  return run(ClipType.Union, regions, null, FillRule.Positive);
}

/** Outers counter-clockwise, holes clockwise: the orientation the Positive rule reads correctly. */
const oriented = (mp: MultiPolygon): PathsD =>
  mp.flatMap(poly => poly.map((r, k) => { const p = toPath(r), a = Clipper.areaD(p); return (k === 0) === (a > 0) ? p : [...p].reverse(); }));

/** Subject minus a region that may have holes (the holes are kept). */
export const differenceRegion = (subject: MultiPolygon, region: MultiPolygon): MultiPolygon =>
  region.length ? run(ClipType.Difference, oriented(subject), oriented(region), FillRule.Positive) : subject;

/** The part of a region inside another. */
export const intersectRegion = (a: MultiPolygon, b: MultiPolygon): MultiPolygon =>
  a.length && b.length ? run(ClipType.Intersection, oriented(a), oriented(b), FillRule.Positive) : [];

/** A region grown outwards by delta (rounded corners). */
export function grow(region: MultiPolygon, delta: number): MultiPolygon {
  if (!region.length) return region;
  const paths = Clipper.inflatePathsD(oriented(region), delta, JoinType.Round, EndType.Polygon, 2, PRECISION);
  return run(ClipType.Union, paths, null, FillRule.Positive);
}

/** Subject (outers and holes as returned by these functions) minus every clip ring. */
export const difference = (subject: MultiPolygon, clips: Ring[]): MultiPolygon =>
  clips.length ? run(ClipType.Difference, subject.flat().map(toPath), positive(clips.map(toPath))) : subject;
