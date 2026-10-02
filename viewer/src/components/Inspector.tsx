import { useEffect, useState } from 'react';
import { endText, fmt, partnerNote, pieceSymText, repeatNote, slotWidth, verdict } from '../geom/joints';
import { crossingKind, gapsFor, mmPerUnit } from '../geom/piece';
import { applyFix, DEFAULT_BED, type FixKind, type Verdict } from '../geom/assess';
import { useStore } from '../store';
import { usePiece } from '../usePiece';
import type { ExactSurface, FaceFill, PieceConfig as PieceConfigT, Sheet } from '../types';

/** Which polyhedron is open, so it is always visible whatever the list is scrolled to. */
export function PolyTitle() {
  const { ctx } = usePiece(), { p, D } = ctx;
  useEffect(() => { document.title = `${p.name} · Noble Face Bench`; }, [p.name]);
  return (
    <section className="card polytitle" aria-live="polite">
      <h2>Polyhedron</h2>
      <div className="pname" id="polyName">{p.name}</div>
      <div className="pmeta">
        {p.nfaces} {p.sides}-sided pieces · {p.group} symmetry · {p.dof} degree{p.dof === 1 ? '' : 's'} of freedom
        {pinchText(p, ctx.cfg.fill ?? 'filled')}
        {D.name !== p.group ? ` · designing under ${D.name}` : ''}
      </div>
    </section>
  );
}

function pinchText(p: Parameters<typeof gapsFor>[0], fill: FaceFill): string {
  const kinds = gapsFor(p, fill).map(crossingKind), n = kinds.filter(k => k === 'pinch').length, c = kinds.filter(k => k === 'corner').length;
  return (n ? ` · ${n} pinch${n > 1 ? 'es' : ''}` : '') + (c ? ` · ${c} inner corner${c > 1 ? 's' : ''}` : '');
}

export function DesignList() {
  const { ctx } = usePiece(), { p } = ctx;
  const design = useStore(s => s.design), setDesign = useStore(s => s.setDesign);
  return (
    <section className="card">
      <h2>Symmetry used</h2>
      <div className="designs" role="group" aria-label="Symmetry group for identical pieces">
        {p.designs.map((D, k) => (
          <button key={D.name} className="design" id={`design-${k}`} aria-pressed={k === design} onClick={() => setDesign(k)}>
            <span className="gname">{D.name}</span>
            <span className="gmeta">{D.order} symmetries · piece has {pieceSymText(D.pieceSym)}{D.flipped ? ` · ${D.flipped} flipped` : ''}</span>
            <span className="gmeta">{D.cutTypes} cut type{D.cutTypes > 1 ? 's' : ''} to decide{D.clashes ? '' : ' · no clashes'}</span>
            {D.clashes > 0 && <span className="gclash">{D.clashes} clash{D.clashes > 1 ? 'es' : ''}</span>}
          </button>
        ))}
      </div>
      <p className="empty">
        {p.designs.length > 1
          ? 'Each group is a way to make all pieces identical. A smaller group leaves more cuts to decide independently and less symmetry in each piece.'
          : `Only the full group ${p.group} carries every face onto every other, so this is the only design.`}
      </p>
    </section>
  );
}

const EXACT_NOTE: Record<ExactSurface, string> = {
  inside: 'The sheet’s inner face lies on the polyhedron and its thickness builds outward. Corners are exact on the inside; convex edges meet without overlapping.',
  middle: 'The sheet is centred on the polyhedron, half its thickness each side.',
  outside: 'The sheet’s outer face lies on the polyhedron and its thickness builds inward. What you see from outside is exact.',
};

export function SheetCard() {
  const { ctx } = usePiece(), { p, D } = ctx;
  const sheet = useStore(s => s.sheet), setSheet = useStore(s => s.setSheet);
  const m = mmPerUnit(sheet), xs = p.face.map(v => v[0]), ys = p.face.map(v => v[1]);
  return (
    <section className="card">
      <h2>Sheet</h2>
      <div className="params">
        <label htmlFor="diam">Model diameter, mm<input id="diam" type="number" min="20" step="10" value={sheet.diam} onChange={e => setSheet({ diam: +e.target.value || 200 })} /></label>
        <label htmlFor="thick">Thickness, mm<input id="thick" type="number" min="0.5" step="0.5" value={sheet.thick} onChange={e => setSheet({ thick: +e.target.value || 3 })} /></label>
      </div>
      <div className="field">
        <span id="exactLabel">Exact on the polyhedron</span>
        <span className="seg" role="group" aria-labelledby="exactLabel">
          {([['inside', 'Inside face'], ['middle', 'Middle'], ['outside', 'Outside face']] as [ExactSurface, string][]).map(([k, label]) => (
            <button key={k} id={`exact-${k}`} aria-pressed={(sheet.exact ?? 'middle') === k} onClick={() => setSheet({ exact: k })}>{label}</button>
          ))}
        </span>
        <span className="empty">{EXACT_NOTE[sheet.exact ?? 'middle']}</span>
      </div>
      <div className="params">
        <label htmlFor="bedW">Laser bed width, mm<input id="bedW" type="number" min="50" step="10" value={(sheet.bed ?? DEFAULT_BED)[0]} onChange={e => setSheet({ bed: [+e.target.value || DEFAULT_BED[0], (sheet.bed ?? DEFAULT_BED)[1]] })} /></label>
        <label htmlFor="bedH">Laser bed height, mm<input id="bedH" type="number" min="50" step="10" value={(sheet.bed ?? DEFAULT_BED)[1]} onChange={e => setSheet({ bed: [(sheet.bed ?? DEFAULT_BED)[0], +e.target.value || DEFAULT_BED[1]] })} /></label>
      </div>
      <dl>
        <dt>Piece size</dt><dd>{fmt((Math.max(...xs) - Math.min(...xs)) * m)} × {fmt((Math.max(...ys) - Math.min(...ys)) * m)} mm</dd>
        <dt>Pieces</dt><dd>{p.nfaces}{D.flipped ? `, ${D.flipped} flipped over` : ''}</dd>
        <dt>Vertices</dt><dd>{p.nverts}</dd>
      </dl>
    </section>
  );
}

export function SelectionCard() {
  const { ctx } = usePiece(), { p, D } = ctx;
  const hover = useStore(s => s.hover), pin = useStore(s => s.pin);
  const i = pin >= 0 ? pin : hover, c = i >= 0 ? p.contacts[i] : undefined;
  let body;
  if (!c) body = <p className="empty">Hover a coloured line on the face. Click to pin it.</p>;
  else {
    const m = mmPerUnit(ctx.sheet), len = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]) * m, v = verdict(ctx, i);
    body = (
      <>
        <dl>
          <dt>Line</dt><dd>{i + 1} of {p.contacts.length}</dd>
          <dt>Meets piece</dt><dd>#{c.g}{D.mirror[i] ? ' (flipped)' : ''}</dd>
          <dt>Angle</dt><dd>{fmt(c.theta)}°{c.fold != null ? ` · fold ${fmt(c.fold)}°` : ''}</dd>
          <dt>Length</dt><dd>{fmt(len)} mm</dd>
          {c.kind === 'cross' && <><dt>Slot width</dt><dd>{fmt(slotWidth(c.theta, ctx.sheet.thick), 2)} mm</dd></>}
          <dt>End A</dt><dd>{endText(c.ends[0])}</dd>
          <dt>End B</dt><dd>{endText(c.ends[1])}</dd>
        </dl>
        <div className={`verdict ${v.tone}`}>{v.text}</div>
        <p className="empty">{partnerNote(ctx, i)} {repeatNote(ctx, i)}</p>
      </>
    );
  }
  return (
    <section className="card" id="sel">
      <h2>Selected line</h2>
      <div id="selBody">{body}</div>
    </section>
  );
}

const KEY: [string, string][] = [
  ['border-color:var(--cut)', 'Crossing: pieces pass through each other, needs a slot'],
  ['border-color:var(--score)', 'Shared edge with a neighbour'],
  ['border-color:var(--rim)', 'Rim: touches along one piece’s edge'],
  ['border-color:var(--trace);border-top-style:dashed', 'Plane trace: where another face’s plane crosses this piece'],
  ['border-color:var(--accent-2);border-top-style:dashed', 'Partner: the same joint seen from the other piece'],
  ['border-color:var(--accent);border-top-style:dotted', 'Repeats: the same cut, moved by the face’s own rotations'],
  ['border-color:var(--accent);border-top-style:dashed', 'Piece step: how far a bridge can reach before touching another piece'],
  ['border-color:var(--cut);border-top-width:6px', 'Collision with another piece'],
  ['border-color:var(--accent-2);border-top-width:6px', 'Sharp edge: neighbours fold back over each other and thick sheets overlap'],
  ['border-color:var(--score);border-top-width:6px', 'Edge fold: thin overlap where sheets meet at an open angle'],
  ['border-color:var(--rim);border-top-width:6px', 'Crowded corner or pinch'],
];
const toStyle = (css: string) => Object.fromEntries(css.split(';').map(d => d.split(':')).map(([k, v]) => [k.replace(/-(\w)/g, (_, ch: string) => ch.toUpperCase()), v]));

export function Legend({ bare = false }: { bare?: boolean }) {
  const list = <div className="legend">{KEY.map(([css, text]) => <div key={text}><b style={toStyle(css)} />{text}</div>)}</div>;
  return bare ? list : <section className="card"><h2>Key</h2>{list}</section>;
}

const VERDICT: Record<Verdict, { text: string; tone: 'ok' | 'warn' | 'bad' }> = {
  works: { text: 'Works: ready to cut', tone: 'ok' },
  flexible: { text: 'Works with flexible sheet', tone: 'ok' },
  fixes: { text: 'Needs fixes', tone: 'bad' },
};
const RANK: Record<Verdict, number> = { works: 0, flexible: 1, fixes: 2 };

/** Does this design work? Verdict, plain-language issues and one-click fixes (with undo). */
export function CheckCard() {
  const { ctx, piece, coll, assessment, configKey } = usePiece();
  const setConfig = useStore(s => s.setConfig), setSheet = useStore(s => s.setSheet), setDesign = useStore(s => s.setDesign);
  const configs = useStore(s => s.configs), sheet = useStore(s => s.sheet), design = useStore(s => s.design);
  const [undo, setUndo] = useState<{ key: string; cfg: (typeof configs)[string] | undefined; sheet: typeof sheet; design: number; before: Verdict; label: string } | null>(null);
  const [searching, setSearching] = useState<number | null>(null);
  const solved = useStore(s => s.catalogue[ctx.p.name]), useSolved = useStore(s => s.useSolved);
  if (!assessment) return <section className="card" id="checkCard"><h2>Check</h2><p className="empty">Checking…</p></section>;
  const remember = (label: string) => setUndo({ key: configKey, cfg: configs[configKey], sheet, design, before: assessment.verdict, label });
  // search the design choices in a worker, then apply the best one found
  const makeItWork = () => {
    const worker = new Worker(new URL('../solveWorker.ts', import.meta.url), { type: 'module' });
    setSearching(0);
    worker.onmessage = (e: MessageEvent<{ progress?: number; done?: { design: number; exact: Sheet['exact']; cfg: PieceConfigT } }>) => {
      if (e.data.progress != null) { setSearching(e.data.progress); return; }
      const d = e.data.done!;
      worker.terminate(); setSearching(null);
      remember('Make it work');
      const D = ctx.p.designs[d.design];
      setDesign(d.design); setSheet({ exact: d.exact }); setConfig(`${ctx.p.name}.${D.name}`, d.cfg);
    };
    worker.postMessage({ p: ctx.p, sheet });
  };
  const v = VERDICT[assessment.verdict], worse = undo && undo.key.split('.')[0] === ctx.p.name && RANK[assessment.verdict] > RANK[undo.before];
  const fix = (kind: FixKind, label: string) => {
    remember(label);
    const ch = applyFix(ctx, piece, coll, kind);
    if (ch.design != null && ch.design >= 0) setDesign(ch.design);
    if (ch.cfg) setConfig(configKey, ch.cfg);
    if (ch.sheet) setSheet(ch.sheet);
  };
  const revert = () => {
    if (!undo) return;
    setDesign(undo.design); setSheet(undo.sheet);
    // drop any design saved for this polyhedron since, then restore the one we had
    const rest = Object.fromEntries(Object.entries(useStore.getState().configs).filter(([k]) => !k.startsWith(ctx.p.name + '.') || k === undo.key));
    delete rest[undo.key];
    useStore.setState({ configs: undo.cfg ? { ...rest, [undo.key]: undo.cfg } : rest });
    setUndo(null);
  };
  return (
    <section className="card" id="checkCard">
      <h2>Check</h2>
      <div className={`verdict ${v.tone}`} id="verdict">{v.text}</div>
      {assessment.verdict !== 'works' && (
        <div className="row">
          <button className="ghost" id="makeItWork" disabled={searching != null} onClick={makeItWork}>
            {searching != null ? `Searching… ${searching} tried` : 'Make it work'}
          </button>
          {solved && RANK[solved.verdict] < RANK[assessment.verdict] && (
            <button className="ghost" id="useSolved" onClick={() => { remember('Use the solved design'); useSolved(ctx.p.name, true); }}>
              Use the solved design ({solved.verdict === 'works' ? 'works' : 'flexible sheet'})
            </button>
          )}
        </div>
      )}
      {undo && undo.key.split('.')[0] === ctx.p.name && (
        <div className="row">
          <span className="empty">{worse ? `“${undo.label}” made it worse.` : `Applied “${undo.label}”.`}</span>
          <button className="ghost" id="undoFix" onClick={revert}>Undo</button>
        </div>
      )}
      <ul className="issues">
        {assessment.issues.map(i => (
          <li key={i.id} className={`issue ${i.severity}`}>
            <span className="dot" aria-hidden="true" />
            <div>
              <div>{i.title}</div>
              {i.detail && <div className="empty">{i.detail}</div>}
              {i.fixes && <div className="row">{i.fixes.map(f => <button key={f.kind} className="ghost" onClick={() => fix(f.kind, f.label)}>{f.label}</button>)}</div>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
