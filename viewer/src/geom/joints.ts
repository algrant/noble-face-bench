// Plain-language reasoning about one contact line under the chosen design.
import type { End } from '../types';
import { slotOf, slotRunOut, type Ctx } from './piece';

export type Tone = 'ok' | 'warn' | 'bad';

/** A sheet of thickness t crossing this one at angle θ needs a perpendicular-cut slot of t·cot(θ/2). */
export const slotWidth = (theta: number, thick: number) => thick / Math.tan(theta * Math.PI / 360);

export function verdict(ctx: Ctx, i: number): { tone: Tone; text: string } {
  const { p, D } = ctx, c = p.contacts[i];
  if (c.kind === 'edge') {
    if (c.fold != null && c.fold < 90) return { tone: 'warn', text: `Sharp edge: the pieces fold back over each other at ${Math.round(c.fold)}°, so thick sheets overlap beside it. Trim or bevel one side, or accept a small gap.` };
    return { tone: 'ok', text: 'Shared edge. The two pieces meet along this edge at a dihedral angle; join with a bevel, tab or glue.' };
  }
  if (c.kind === 'rim') return { tone: 'warn', text: 'One piece only grazes the other along an edge. Check clearance at this thickness; a shallow notch may be enough.' };
  const [e0, e1] = c.ends;
  if (D.partner[i] === i && !D.flip[i]) return { tone: 'bad', text: `Clash under ${D.name}. A mirror swaps the two pieces without reversing this line, so both would be slotted from the same end. A rotation-only group avoids this.` };
  const s = slotOf(ctx, i);
  if (s && !s.conflict) {
    const run = slotRunOut(ctx, i);
    const along = run === 'shave' ? ' The slot runs out along this piece’s edge past that end, shaving a strip off it so the other piece slides straight in.'
      : run === 'stop' ? ' Past that end this piece’s edge carries on along the line; it is cut back only where the other piece’s bridge crosses it, so the edge keeps its joint and the other piece flexes in.'
      : (c.ends[s.e].Fe && !c.ends[s.e].F) ? ' The slot runs out along this piece’s edge past that end, shaving a strip off it.' : '';
    return { tone: 'ok', text: `Halving joint. This piece is cut from end ${s.e ? 'B' : 'A'} to the split point; the other piece is cut from end ${s.e ? 'A' : 'B'} to the same point.${along}` };
  }
  if (e0.F && e1.F) return { tone: 'warn', text: 'Runs edge to edge across this piece but stays inside the other. The other piece needs a closed slot and this one has to thread through it, or be split.' };
  if (e0.G && e1.G) return { tone: 'warn', text: 'Stays inside this piece but runs edge to edge across the other. This piece needs a closed slot for the other to thread through, or the other piece is split.' };
  return { tone: 'bad', text: 'Sealed inside both pieces. They cannot slide together here; one of them needs material removed or a split.' };
}

export function partnerNote(ctx: Ctx, i: number): string {
  const { D } = ctx, j = D.partner[i];
  if (j == null) return 'No partner found on this face.';
  if (j === i) return D.flip[i]
    ? 'Its own partner. The symmetry that swaps the two pieces reverses the line, so slots from opposite ends stay consistent.'
    : 'Its own partner, in the same direction. Halving slots would have to come from the same end on both pieces, which conflicts.';
  return `Seen from the other piece this joint is line ${j + 1} (purple)${D.flip[i] ? ', with its ends reversed' : ''}.`;
}

export function repeatNote(ctx: Ctx, i: number): string {
  const n = ctx.D.cls.filter(k => k === ctx.D.cls[i]).length;
  return n > 1 ? `The face’s own rotations repeat this cut ${n} times on every piece (dotted green).` : 'This cut appears once on each piece.';
}

export function endText(e: End): string {
  const mine = e.F ? 'ends here' : e.Fe ? 'carries on as an edge' : 'carries on';
  const theirs = e.G ? 'ends here' : e.Ge ? 'carries on as an edge' : 'carries on';
  return `this piece ${mine}; the other ${theirs}`;
}

export function pieceSymText(s: string): string {
  const n = Number(s.slice(1));
  if (s[0] === 'C') return n === 1 ? 'no symmetry' : `${n}-fold turn`;
  return n === 1 ? 'one mirror line' : `${n}-fold, ${n} mirror lines`;
}

export const fmt = (x: number, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : '–');
