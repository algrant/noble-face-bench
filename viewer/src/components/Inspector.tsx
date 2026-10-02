import { useEffect, useState } from 'react';
import { endText, fmt, partnerNote, pieceSymText, repeatNote, slotWidth, verdict } from '../geom/joints';
import { crossingKind, gapsFor, mmPerUnit, slotOf } from '../geom/piece';
import { pieceSVG } from '../geom/svg';
import { useStore } from '../store';
import { usePiece } from '../usePiece';
import type { BridgeStyle, ExactSurface, FaceFill } from '../types';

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
      <dl>
        <dt>Piece size</dt><dd>{fmt((Math.max(...xs) - Math.min(...xs)) * m)} × {fmt((Math.max(...ys) - Math.min(...ys)) * m)} mm</dd>
        <dt>Pieces</dt><dd>{p.nfaces}{D.flipped ? `, ${D.flipped} flipped over` : ''}</dd>
        <dt>Vertices</dt><dd>{p.nverts}</dd>
      </dl>
    </section>
  );
}

export function PieceCard() {
  const { ctx, piece, coll, updateConfig, setFill } = usePiece(), { p, cfg, gaps } = ctx;
  const m = mmPerUnit(ctx.sheet);
  const [svgOpen, setSvgOpen] = useState(false), [copied, setCopied] = useState('');
  const svg = svgOpen ? pieceSVG(ctx, piece) : '';
  const copy = () => {
    const text = pieceSVG(ctx, piece);
    navigator.clipboard.writeText(text).then(() => setCopied('Copied'), () => { setSvgOpen(true); setCopied('Select and copy the text below'); });
  };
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
                  <input type="range" id={`reach-${k}-${j}`} min="0" max="1" step="0.01" value={reach}
                    onChange={e => { const v = +e.target.value; updateConfig(c => { c.bridges[k][j] = v; return c; }); }} />
                  <output className={`reach${lim != null && reach > lim + 1e-6 ? ' over' : ''}`} id={`reachOut-${k}-${j}`} htmlFor={`reach-${k}-${j}`}>
                    {reach > 0 ? `reach ${fmt(reach * g.maxL * m)} mm` : 'no bridge'}
                    {lim == null ? '' : lim >= 1 ? ' · clear all the way' : ` · clear to ${fmt(lim * g.maxL * m)} mm`}
                  </output>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <label className="field" htmlFor="clear">Slot clearance, mm
        <input id="clear" type="number" min="0" step="0.05" value={cfg.clear} onChange={e => { const v = +e.target.value || 0; updateConfig(c => ({ ...c, clear: v })); }} />
      </label>
      <div className="row">
        <button className="ghost" id="copySvg" onClick={copy}>Copy SVG</button>
        <button className="ghost" id="showSvg" onClick={() => setSvgOpen(o => !o)}>{svgOpen ? 'Hide SVG' : 'Show SVG'}</button>
        <span className="empty" aria-live="polite">{copied}</span>
      </div>
      {svgOpen && <textarea id="svgOut" readOnly aria-label="SVG of the piece" value={svg} onFocus={e => e.currentTarget.select()} />}
    </section>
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
