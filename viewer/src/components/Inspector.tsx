import { useEffect, useState } from 'react';
import { endText, fmt, partnerNote, pieceSymText, repeatNote, slotWidth, verdict } from '../geom/joints';
import { edgeOverlap, sheetSpan } from '../geom/edges';
import { crossingKind, edgeOrbit, fingerCount, gapsFor, mmPerUnit, needsMortise, slotOf } from '../geom/piece';
import { applyFix, DEFAULT_BED, type FixKind, type Verdict } from '../geom/assess';
import { suggestRelief } from '../geom/collisions';
import { pieceSVG } from '../geom/svg';
import { useStore } from '../store';
import { usePiece } from '../usePiece';
import type { BridgeStyle, EdgeChoice, ExactSurface, FaceFill, MortiseChoice, PieceConfig as PieceConfigT, Sheet } from '../types';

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

export function PieceCard() {
  const { ctx, coll, updateConfig, setFill } = usePiece(), { p, cfg, gaps } = ctx;
  const m = mmPerUnit(ctx.sheet);
  return (
    <section className="card" id="pieceCard">
      <h2>Piece</h2>
      {p.crossings.length > 0 && (
        <div className="field">
          <span id="fillLabel">Face</span>
          <span className="seg" role="group" aria-labelledby="fillLabel">
            {([['filled', 'Filled'], ['open', 'Open centre']] as [FaceFill, string][]).map(([k, label]) => (
              <button key={k} id={`fill-${k}`} aria-pressed={(cfg.fill ?? 'filled') === k} onClick={() => setFill(k)}>{label}</button>
            ))}
          </span>
          <span className="empty">{(cfg.fill ?? 'filled') === 'filled'
            ? 'Everything the outline goes round is material.'
            : 'Regions the outline goes round twice are left open, such as the middle of a star, where other pieces pass through.'}</span>
        </div>
      )}
      <div>
        {gaps.every(g => g.length === 0) && <p className="empty">{p.crossings.length ? 'Every place this face crosses itself is surrounded by material, so it needs no bridges.' : 'This face does not cross itself, so it needs no bridges.'}</p>}
        {p.crossings.map((_, k) => gaps[k].length > 0 && (
          <div className="bridge" key={k}>
            <div className="bhead">
              <b>{crossingKind(gaps[k]) === 'pinch' ? 'Pinch' : 'Inner corner'} {k + 1}</b>
              <span className="empty">{crossingKind(gaps[k]) === 'pinch' ? 'lobes meet only here: bridge one gap' : 'material on three sides: fill optional'}</span>
            </div>
            <label className="chk" htmlFor={`relief-${k}`}>
              <input type="checkbox" id={`relief-${k}`} checked={(cfg.reliefs?.[k] ?? 0) > 0}
                onChange={e => {
                  // switching on starts at the suggested size: enough to clear the crowding measured around the point
                  const on = e.target.checked, v = on ? Math.max(coll ? suggestRelief(ctx, coll, k) : 0, ctx.sheet.thick) : 0;
                  updateConfig(c => { const r = [...(c.reliefs ?? [])]; r[k] = v; return { ...c, reliefs: r }; });
                }} />
              Relief around the point (lower handle)
            </label>
            {gaps[k].map((g, j) => {
              const reach = cfg.bridges[k][j], lim = coll?.free[k]?.[j];
              const style = cfg.styles[k]?.[j] ?? 'curve';
              return (
                <div key={j} className="gap">
                  <div className="bhead">
                    <label htmlFor={`reach-${k}-${j}`}>Gap {j + 1} · {fmt(g.alpha * 180 / Math.PI, 0)}° wide</label>
                    <span className="seg" role="group" aria-label={`Bridge shape, gap ${j + 1}`}>
                      {(['curve', 'straight'] as BridgeStyle[]).map(st => (
                        <button key={st} id={`style-${k}-${j}-${st}`} aria-pressed={style === st} onClick={() => updateConfig(c => { c.styles[k][j] = st; return c; })}>
                          {st === 'curve' ? 'Curve' : 'Straight'}
                        </button>
                      ))}
                    </span>
                  </div>
                  <div className="range2">
                    {(cfg.reliefs?.[k] ?? 0) > 0 && (
                      <input type="range" id={`relief-${k}-${j}`} aria-label={`Relief around point ${k + 1}`} min="0" max="1" step="0.005"
                        value={Math.min(1, (cfg.reliefs?.[k] ?? 0) / (g.maxL * m))}
                        onChange={e => { const v = Math.max(0.005, +e.target.value) * g.maxL * m; updateConfig(c => { const r = [...(c.reliefs ?? [])]; r[k] = Math.round(v * 10) / 10; return { ...c, reliefs: r }; }); }} />
                    )}
                    <input type="range" id={`reach-${k}-${j}`} aria-label={`Bridge reach, gap ${j + 1}`} min="0" max="1" step="0.01" value={reach}
                      onChange={e => { const v = +e.target.value; updateConfig(c => { c.bridges[k][j] = v; return c; }); }} />
                  </div>
                  <output className={`reach${lim != null && reach > lim + 1e-6 ? ' over' : ''}`} id={`reachOut-${k}-${j}`} htmlFor={`reach-${k}-${j}`}>
                    {(cfg.reliefs?.[k] ?? 0) > 0 ? `relief ${fmt(cfg.reliefs![k], 1)} mm · ` : ''}
                    {reach > 0 ? `reach ${fmt(reach * g.maxL * m)} mm` : 'no bridge'}
                    {lim == null ? '' : lim >= 1 ? ' · clear all the way' : ` · clear to ${fmt(lim * g.maxL * m)} mm`}
                  </output>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <EdgeControls />
      <MortiseControls />
      <label className="field" htmlFor="clear">Slot clearance, mm
        <input id="clear" type="number" min="0" step="0.05" value={cfg.clear} onChange={e => { const v = +e.target.value || 0; updateConfig(c => ({ ...c, clear: v })); }} />
      </label>
      <PieceActions />
    </section>
  );
}

/** The cut file for the finished piece, including any decoration. */
function PieceActions() {
  const { ctx, piece } = usePiece();
  const [svgOpen, setSvgOpen] = useState(false), [copied, setCopied] = useState('');
  const copy = () => {
    navigator.clipboard.writeText(pieceSVG(ctx, piece)).then(() => setCopied('Copied'), () => { setSvgOpen(true); setCopied('Select and copy the text below'); });
  };
  return (
    <>
      <div className="row">
        <button className="ghost" id="copySvg" onClick={copy}>Copy SVG</button>
        <button className="ghost" id="showSvg" onClick={() => setSvgOpen(o => !o)}>{svgOpen ? 'Hide SVG' : 'Show SVG'}</button>
        <span className="empty" aria-live="polite">{copied}</span>
      </div>
      {svgOpen && <textarea id="svgOut" readOnly aria-label="SVG of the piece" value={pieceSVG(ctx, piece)} onFocus={e => e.currentTarget.select()} />}
    </>
  );
}

export function SelectionCard() {
  const { ctx, updateConfig } = usePiece(), { p, D } = ctx;
  const stage = useStore(s => s.stage), hover = useStore(s => s.hover), pin = useStore(s => s.pin);
  // in the Piece step the panel holds slot controls, so it follows clicks, not hover
  const i = stage === 3 ? pin : pin >= 0 ? pin : hover;
  const c = i >= 0 ? p.contacts[i] : undefined;
  let body;
  if (stage < 2) body = <p className="empty">Step to <b>Contacts</b> and hover a line to see how that joint can be cut.</p>;
  else if (!c) body = <p className="empty">{stage === 3 ? 'Click a red line on the piece to edit its slot.' : 'Hover a coloured line on the face. Click to pin it.'}</p>;
  else {
    const m = mmPerUnit(ctx.sheet), len = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]) * m, v = verdict(ctx, i);
    const s = stage === 3 ? slotOf(ctx, i) : null;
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
        {s && (s.conflict ? <p className="empty">No consistent slot under this symmetry; this joint is left uncut.</p> : (
          <div className="slotctl">
            <div className="bhead">
              <span>Cut from</span>
              <span className="seg" role="group" aria-label="Slot start">
                {[0, 1].map(e => (
                  <button key={e} id={`end-${e}`} aria-pressed={s.e === e} disabled={!s.free && s.e !== e}
                    onClick={() => { if (e !== s.e) updateConfig(cf => { const ch = (cf.slots[s.seed] ||= {}); ch.flip = !ch.flip; return cf; }); }}>
                    End {e ? 'B' : 'A'}
                  </button>
                ))}
              </span>
            </div>
            <label htmlFor="split">Split point <output>{fmt((s.e ? 1 - s.u : s.u) * len)} of {fmt(len)} mm cut here</output></label>
            <input type="range" id="split" min="0.05" max="0.95" step="0.01" value={s.u} disabled={s.fixed}
              onChange={e => { const u = +e.target.value; updateConfig(cf => { (cf.slots[s.seed] ||= {}).u = D.srev[i] ? 1 - u : u; return cf; }); }} />
            <p className="empty">
              {s.fixed ? 'A half-turn swaps the two pieces along this line, so the split has to stay in the middle. ' : ''}
              {s.free ? '' : 'Only one end lies on this piece’s edge, so the slot must start there. '}
              Changes apply to every copy of this joint.
            </p>
          </div>
        ))}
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

export function Legend() {
  return (
    <section className="card">
      <h2>Key</h2>
      <div className="legend">
        {KEY.map(([css, text]) => <div key={text}><b style={toStyle(css)} />{text}</div>)}
      </div>
    </section>
  );
}

const MODES: [EdgeChoice['mode'], string][] = [['overlap', 'Overlap'], ['trim', 'Trim'], ['butt', 'Butt'], ['fingers', 'Fingers']];

/** One row per kind of shared edge: how it is joined. */
function EdgeControls() {
  const { ctx, updateConfig } = usePiece(), { p, D, cfg, sheet } = ctx;
  const setHover = useStore(s => s.setHover);
  const m = mmPerUnit(sheet), t = sheet.thick / m, [zlo, zhi] = sheetSpan(sheet.exact ?? 'middle', t);
  // group the shared edges into orbits: an edge, its copies and its partner
  const orbits = new Map<number, { rep: number; self: boolean; lines: number[]; repLines: number[]; overlap: number; fold: number; len: number }>();
  p.contacts.forEach((c, i) => {
    if (c.kind !== 'edge') return;
    const o = edgeOrbit(D, i), row = orbits.get(o.rep) ?? { rep: o.rep, self: o.self, lines: [], repLines: [], overlap: 0, fold: c.fold ?? 0, len: 0 };
    row.lines.push(i);
    if (o.isRep) row.repLines.push(i);
    row.overlap = Math.max(row.overlap, edgeOverlap(ctx, i, zlo, zhi) * m);
    row.len = Math.max(row.len, Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]) * m);
    orbits.set(o.rep, row);
  });
  if (!orbits.size) return null;
  const width = cfg.fingerWidth ?? 3 * sheet.thick;
  const setChoice = (rep: number, change: Partial<EdgeChoice>) =>
    updateConfig(c => { const edges = { ...(c.edges ?? {}) }; edges[rep] = { ...(edges[rep] ?? { mode: 'overlap' }), ...change }; return { ...c, edges }; });
  const lineList = (ls: number[]) => ls.map(i => i + 1).join(', ');
  return (
    <div className="edges">
      <div className="bhead"><b>Edges</b>
        <label className="inline" htmlFor="fingerWidth">finger width, mm
          <input id="fingerWidth" type="number" min="1" step="0.5" value={width}
            onChange={e => { const v = +e.target.value || 3 * sheet.thick; updateConfig(c => ({ ...c, fingerWidth: v })); }} />
        </label>
      </div>
      {[...orbits.values()].map(o => {
        const ch = cfg.edges?.[o.rep] ?? { mode: 'overlap' as const };
        const otherLines = o.lines.filter(i => !o.repLines.includes(i));
        const n = fingerCount(o.len, width, o.self, ch.count);
        return (
          <div className="edge" key={o.rep} onMouseEnter={() => setHover(o.lines[0])} onMouseLeave={() => setHover(-1)}>
            <div className="bhead">
              <span>Lines {lineList(o.lines)}</span>
              <span className="empty">fold {fmt(o.fold, 0)}° · overlap {fmt(o.overlap, 1)} mm</span>
            </div>
            <span className="seg" role="group" aria-label={`Joint for lines ${lineList(o.lines)}`}>
              {MODES.map(([k, label]) => (
                <button key={k} id={`edge-${o.rep}-${k}`} aria-pressed={ch.mode === k} disabled={k === 'butt' && o.self}
                  title={k === 'butt' && o.self ? 'A half-turn swaps the two pieces along this edge, so neither can run past the other' : undefined}
                  onClick={() => setChoice(o.rep, { mode: k })}>{label}</button>
              ))}
            </span>
            {(ch.mode === 'butt' || ch.mode === 'fingers') && (
              <div className="edgeopts">
                {!o.self && (
                  <span className="seg" role="group" aria-label={ch.mode === 'butt' ? 'Which lines run past' : 'Which lines own the end fingers'}>
                    {(['rep', 'partner'] as const).map(r => (
                      <button key={r} aria-pressed={(ch.runner ?? 'rep') === r} onClick={() => setChoice(o.rep, { runner: r })}>
                        {ch.mode === 'butt' ? 'runs: ' : 'ends: '}{lineList(r === 'rep' ? o.repLines : otherLines)}
                      </button>
                    ))}
                  </span>
                )}
                <span className="seg" role="group" aria-label="Tab shape">
                  {(['outside', 'inside'] as const).map(sh => (
                    <button key={sh} aria-pressed={(ch.shape ?? 'outside') === sh} onClick={() => setChoice(o.rep, { shape: sh })}>flush {sh}</button>
                  ))}
                </span>
                {ch.mode === 'fingers' && (
                  <label className="inline" htmlFor={`count-${o.rep}`}>fingers
                    <input id={`count-${o.rep}`} type="number" min={o.self ? 2 : 1} step={2} value={n}
                      onChange={e => setChoice(o.rep, { count: +e.target.value || undefined })} />
                  </label>
                )}
              </div>
            )}
            {ch.mode === 'fingers' && <span className="empty">{o.self ? 'Even count: a half-turn swaps the pieces along this edge.' : 'Odd count: the same lines own both end fingers.'}</span>}
          </div>
        );
      })}
    </div>
  );
}

/** Windows: lighten large faces, keeping a frame of the border width around everything. */
function WindowControls() {
  const { ctx, updateConfig } = usePiece(), w = ctx.cfg.windows ?? { on: false, border: 3 * ctx.sheet.thick, radius: 3 * ctx.sheet.thick };
  const set = (change: Partial<typeof w>) => updateConfig(c => ({ ...c, windows: { ...w, ...change } }));
  return (
    <div className="edges">
      <label className="chk" htmlFor="windowsOn">
        <input type="checkbox" id="windowsOn" checked={w.on} onChange={e => set({ on: e.target.checked })} />
        <b>Windows</b>{' '}
        <span className="empty">open up large areas, keeping a frame round the outline and every joint</span>
      </label>
      {w.on && (
        <div className="edgeopts">
          <label className="inline" htmlFor="windowBorder">frame, mm
            <input id="windowBorder" type="number" min="1" step="0.5" value={w.border} onChange={e => set({ border: Math.max(1, +e.target.value || 1) })} />
          </label>
          <label className="inline" htmlFor="windowRadius">corner radius, mm
            <input id="windowRadius" type="number" min="0" step="0.5" value={w.radius} onChange={e => set({ radius: Math.max(0, +e.target.value || 0) })} />
          </label>
        </div>
      )}
    </div>
  );
}

/** Decorate: windows and hand-placed holes; every copy of the piece gets them. */
export function DecorateCard() {
  const { ctx, updateConfig } = usePiece(), holes = ctx.cfg.holes ?? [], next = ctx.cfg.holeRadius ?? 3 * ctx.sheet.thick;
  return (
    <section className="card" id="decorateCard">
      <h2>Decorate</h2>
      <WindowControls />
      <div className="edges">
        <div className="bhead"><b>Holes</b>
          <label className="inline" htmlFor="holeRadius">next radius, mm
            <input id="holeRadius" type="number" min="0.5" step="0.5" value={next} onChange={e => { const v = Math.max(0.5, +e.target.value || 0.5); updateConfig(c => ({ ...c, holeRadius: v })); }} />
          </label>
        </div>
        {holes.length === 0 && <p className="empty">Click anywhere on the piece to place a hole. Every copy gets it.</p>}
        {holes.map((h, k) => (
          <div className="edgeopts" key={k}>
            <span>Hole {k + 1}</span>
            <label className="inline" htmlFor={`hole-${k}`}>radius, mm
              <input id={`hole-${k}`} type="number" min="0.5" step="0.5" value={h.r}
                onChange={e => { const v = Math.max(0.5, +e.target.value || 0.5); updateConfig(c => ({ ...c, holes: (c.holes ?? []).map((q, i) => (i === k ? { ...q, r: v } : q)) })); }} />
            </label>
            <button className="ghost" onClick={() => updateConfig(c => ({ ...c, holes: (c.holes ?? []).filter((_, i) => i !== k) }))}>Remove</button>
          </div>
        ))}
        {holes.length > 1 && <button className="ghost" onClick={() => updateConfig(c => ({ ...c, holes: [] }))}>Remove all holes</button>}
      </div>
      <PieceActions />
    </section>
  );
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

/** Crossings with no halving slot: join them with a mortise one piece passes through. */
function MortiseControls() {
  const { ctx, updateConfig } = usePiece(), { p, D, cfg, sheet } = ctx;
  const setHover = useStore(s => s.setHover);
  const orbits = new Map<number, { rep: number; self: boolean; lines: number[]; repLines: number[] }>();
  p.contacts.forEach((_, i) => {
    if (!needsMortise(ctx, i)) return;
    const o = edgeOrbit(D, i), row = orbits.get(o.rep) ?? { rep: o.rep, self: o.self, lines: [], repLines: [] };
    row.lines.push(i);
    if (o.isRep) row.repLines.push(i);
    orbits.set(o.rep, row);
  });
  if (!orbits.size) return null;
  const list = (ls: number[]) => ls.map(i => i + 1).join(', ');
  const set = (rep: number, ch: MortiseChoice | null) =>
    updateConfig(c => { const mortises = { ...(c.mortises ?? {}) }; if (ch) mortises[rep] = { ...mortises[rep], ...ch }; else delete mortises[rep]; return { ...c, mortises }; });
  const m = mmPerUnit(sheet), allowMm = cfg.mortiseAllowance ?? sheet.thick;
  return (
    <div className="edges">
      <div className="bhead"><b>Crossings without a slot</b>
        <label className="inline" htmlFor="mortiseAllowance">mortise allowance, mm
          <input id="mortiseAllowance" type="number" min="0" step="0.5" value={cfg.mortiseAllowance ?? sheet.thick}
            onChange={e => { const v = Math.max(0, +e.target.value || 0); updateConfig(c => ({ ...c, mortiseAllowance: v })); }} />
        </label>
      </div>
      {[...orbits.values()].map(o => {
        const ch = cfg.mortises?.[o.rep], others = o.lines.filter(i => !o.repLines.includes(i));
        return (
          <div className="edge" key={o.rep} onMouseEnter={() => setHover(o.lines[0])} onMouseLeave={() => setHover(-1)}>
            <div className="bhead"><span>Lines {list(o.lines)}</span><span className="empty">sealed inside both pieces</span></div>
            <span className="seg" role="group" aria-label={`Mortise for lines ${list(o.lines)}`}>
              <button id={`mortise-${o.rep}-off`} aria-pressed={!ch} onClick={() => set(o.rep, null)}>No mortise</button>
              {o.self
                ? <button id={`mortise-${o.rep}-on`} aria-pressed={!!ch} onClick={() => set(o.rep, { who: 'rep' })}>Mortise both</button>
                : (['rep', 'partner'] as const).map(w => (
                  <button key={w} id={`mortise-${o.rep}-${w}`} aria-pressed={ch?.who === w || (w === 'rep' && !!ch && !ch.who)} onClick={() => set(o.rep, { who: w })}>
                    hole in {list(w === 'rep' ? o.repLines : others)}
                  </button>
                ))}
            </span>
            {ch && (() => {
              // the hole's ends along the seed line, from its end A
              const seed = D.seed[o.lines[0]] ?? o.lines[0], c = p.contacts[seed], L = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]);
              const from = ch.from ?? -allowMm / (L * m), to = ch.to ?? 1 + allowMm / (L * m);
              return (
                <>
                  <div className="range2">
                    <input type="range" id={`mortise-${o.rep}-from`} aria-label="Hole starts" min="-0.5" max="1.5" step="0.01" value={from}
                      onChange={e => set(o.rep, { from: Math.min(+e.target.value, to - 0.02) })} />
                    <input type="range" id={`mortise-${o.rep}-to`} aria-label="Hole ends" min="-0.5" max="1.5" step="0.01" value={to}
                      onChange={e => set(o.rep, { to: Math.max(+e.target.value, from + 0.02) })} />
                  </div>
                  <output className="reach">hole from {fmt(from * L * m)} to {fmt(to * L * m)} mm along a {fmt(L * m)} mm crossing (from end A of line {seed + 1})</output>
                </>
              );
            })()}
          </div>
        );
      })}
    </div>
  );
}
