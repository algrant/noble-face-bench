// The selection-driven editor for the Piece and Decorate steps: click a pinch, a
// line, a hole or the piece on the canvas (or pick it from the list), and only
// that object's controls show. Every choice applies to every copy of the piece.
import { useState } from 'react';
import { suggestRelief } from '../geom/collisions';
import { edgeOverlap, sheetSpan } from '../geom/edges';
import { endText, fmt, partnerNote, repeatNote, slotWidth, verdict } from '../geom/joints';
import { crossingKind, edgeOrbit, fingerCount, mmPerUnit, needsMortise, slotOf, slotRunOut } from '../geom/piece';
import { pieceSVG } from '../geom/svg';
import { useStore, type Selection } from '../store';
import { usePiece } from '../usePiece';
import type { BridgeStyle, EdgeChoice, FaceFill, MortiseChoice } from '../types';

const lineList = (ls: number[]) => ls.map(i => i + 1).join(', ');

/** The lines that share one joint choice with line i: its copies and its partner's. */
function orbitOf(D: ReturnType<typeof usePiece>['ctx']['D'], contacts: ReturnType<typeof usePiece>['ctx']['p']['contacts'], i: number, kind: (j: number) => boolean) {
  const o = edgeOrbit(D, i), lines: number[] = [], repLines: number[] = [];
  contacts.forEach((_, j) => {
    if (!kind(j) || edgeOrbit(D, j).rep !== o.rep) return;
    lines.push(j);
    if (edgeOrbit(D, j).isRep) repLines.push(j);
  });
  return { ...o, lines, repLines, otherLines: lines.filter(j => !repLines.includes(j)) };
}

export function EditorCard() {
  const sel = useStore(s => s.sel), setSel = useStore(s => s.setSel), stage = useStore(s => s.stage);
  const { ctx } = usePiece();
  const title = selTitle(ctx, sel);
  return (
    <section className="card" id="editorCard">
      <div className="bhead">
        <h2>{title ?? (stage === 4 ? 'Decorate' : 'Edit')}</h2>
        {sel && <button className="ghost" id="deselect" aria-label="Back to the list" onClick={() => setSel(null)}>All objects</button>}
      </div>
      {!sel && <ObjectList />}
      {sel?.kind === 'piece' && <PieceEditor />}
      {sel?.kind === 'pinch' && <PinchEditor k={sel.k} />}
      {sel?.kind === 'line' && <LineEditor i={sel.i} />}
      {sel?.kind === 'hole' && <HoleEditor h={sel.h} />}
      <PieceActions />
    </section>
  );
}

function selTitle(ctx: ReturnType<typeof usePiece>['ctx'], sel: Selection): string | null {
  if (!sel) return null;
  if (sel.kind === 'piece') return 'Whole piece';
  if (sel.kind === 'pinch') return `${crossingKind(ctx.gaps[sel.k] ?? []) === 'pinch' ? 'Pinch' : 'Inner corner'} ${sel.k + 1}`;
  if (sel.kind === 'hole') return `Hole ${sel.h + 1}`;
  const c = ctx.p.contacts[sel.i];
  return `${c.kind === 'edge' ? 'Shared edge' : c.kind === 'cross' ? 'Crossing' : 'Rim'} · line ${sel.i + 1}`;
}

/** Everything editable, so even objects too small to click on the canvas can be picked. */
function ObjectList() {
  const { ctx } = usePiece(), { p, D, cfg } = ctx;
  const stage = useStore(s => s.stage), setSel = useStore(s => s.setSel), setHover = useStore(s => s.setHover);
  const pinches = p.crossings.map((_, k) => k).filter(k => ctx.gaps[k].length);
  // one entry per joint choice: lines that share it are listed together
  const firstOf = (kind: (i: number) => boolean, key = (i: number) => edgeOrbit(D, i).rep) => {
    const seen = new Map<number, number[]>();
    p.contacts.forEach((_, i) => { if (kind(i)) { const r = key(i); seen.set(r, [...(seen.get(r) ?? []), i]); } });
    return [...seen.values()];
  };
  const edges = firstOf(i => p.contacts[i].kind === 'edge');
  const slots = firstOf(i => p.contacts[i].kind === 'cross' && !needsMortise(ctx, i), i => D.seed[i] ?? i);
  const sealed = firstOf(i => needsMortise(ctx, i));
  const holes = cfg.holes ?? [];
  const chip = (id: string, label: string, s: Selection, line?: number) => (
    <button key={id} id={id} className="chipbtn" onClick={() => setSel(s)}
      onMouseEnter={() => line != null && setHover(line)} onMouseLeave={() => line != null && setHover(-1)}>{label}</button>
  );
  return (
    <div className="objlist">
      <p className="empty">{stage === 4 ? 'Click the piece or a hole to edit it, or choose below. Use “Add hole” above to place holes.' : 'Click a pinch, a line or the piece to edit it, or choose below.'}</p>
      {stage === 3 && !pinches.length && <p className="empty">{p.crossings.length ? 'Every place this face crosses itself is surrounded by material, so it needs no bridges.' : 'This face does not cross itself, so it needs no bridges.'}</p>}
      <div className="objrow"><span>Piece</span><div>{chip('nav-piece', stage === 4 ? 'Whole piece · windows' : 'Whole piece', { kind: 'piece' })}</div></div>
      {stage === 3 && pinches.length > 0 && <div className="objrow"><span>Pinches</span><div>{pinches.map(k => chip(`nav-pinch-${k}`, String(k + 1), { kind: 'pinch', k }))}</div></div>}
      {stage === 3 && edges.length > 0 && <div className="objrow"><span>Edges</span><div>{edges.map(ls => chip(`nav-line-${ls[0]}`, `lines ${lineList(ls)}`, { kind: 'line', i: ls[0] }, ls[0]))}</div></div>}
      {stage === 3 && slots.length > 0 && <div className="objrow"><span>Slots</span><div>{slots.map(ls => chip(`nav-line-${ls[0]}`, `lines ${lineList(ls)}`, { kind: 'line', i: ls[0] }, ls[0]))}</div></div>}
      {stage === 3 && sealed.length > 0 && <div className="objrow"><span>Sealed crossings</span><div>{sealed.map(ls => chip(`nav-line-${ls[0]}`, `lines ${lineList(ls)}`, { kind: 'line', i: ls[0] }, ls[0]))}</div></div>}
      {stage === 4 && holes.length > 0 && <div className="objrow"><span>Holes</span><div>{holes.map((_, h) => chip(`nav-hole-${h}`, String(h + 1), { kind: 'hole', h }))}</div></div>}
    </div>
  );
}

/** Settings for the piece as a whole. */
function PieceEditor() {
  const { ctx, updateConfig, setFill } = usePiece(), { p, cfg, sheet } = ctx;
  const stage = useStore(s => s.stage);
  if (stage === 4) return <><WindowsEditor /><HolesEditor /></>;
  return (
    <div className="editor">
      {p.crossings.length > 0 && (
        <div className="field">
          <span id="fillLabel">Face</span>
          <span className="seg" role="group" aria-labelledby="fillLabel">
            {([['filled', 'Filled'], ['open', 'Open centre']] as [FaceFill, string][]).map(([k, label]) => (
              <button key={k} id={`fill-${k}`} aria-pressed={(cfg.fill ?? 'filled') === k} onClick={() => setFill(k)}>{label}</button>
            ))}
          </span>
          <span className="empty">{(cfg.fill ?? 'filled') === 'filled' ? 'Everything the outline goes round is material.' : 'Regions the outline goes round twice are left open, such as the middle of a star, where other pieces pass through.'}</span>
        </div>
      )}
      <div className="params">
        <label htmlFor="clear">Slot clearance, mm<input id="clear" type="number" min="0" step="0.05" value={cfg.clear} onChange={e => { const v = +e.target.value || 0; updateConfig(c => ({ ...c, clear: v })); }} /></label>
        <label htmlFor="fingerWidth">Finger width, mm<input id="fingerWidth" type="number" min="1" step="0.5" value={cfg.fingerWidth ?? 3 * sheet.thick} onChange={e => { const v = +e.target.value || 3 * sheet.thick; updateConfig(c => ({ ...c, fingerWidth: v })); }} /></label>
        <label htmlFor="mortiseAllowance">Mortise allowance, mm<input id="mortiseAllowance" type="number" min="0" step="0.5" value={cfg.mortiseAllowance ?? sheet.thick} onChange={e => { const v = Math.max(0, +e.target.value || 0); updateConfig(c => ({ ...c, mortiseAllowance: v })); }} /></label>
      </div>
    </div>
  );
}

/** Windows: lighten large faces, keeping a frame of the border width around everything. */
function WindowsEditor() {
  const { ctx, updateConfig } = usePiece(), w = ctx.cfg.windows ?? { on: false, border: 3 * ctx.sheet.thick, radius: 3 * ctx.sheet.thick };
  const set = (change: Partial<typeof w>) => updateConfig(c => ({ ...c, windows: { ...w, ...change } }));
  return (
    <div className="editor">
      <label className="chk" htmlFor="windowsOn">
        <input type="checkbox" id="windowsOn" checked={w.on} onChange={e => set({ on: e.target.checked })} />
        <b>Windows</b>{' '}<span className="empty">open up large areas, keeping a frame round the outline and every joint</span>
      </label>
      {w.on && (
        <div className="field">
          <span id="windowFromLabel">Follow</span>
          <span className="seg" role="group" aria-labelledby="windowFromLabel">
            {([['piece', 'Cut piece'], ['face', 'Original face']] as const).map(([k, label]) => (
              <button key={k} id={`windowFrom-${k}`} aria-pressed={(w.from ?? 'piece') === k} onClick={() => set({ from: k })}>{label}</button>
            ))}
          </span>
          <span className="empty">{(w.from ?? 'piece') === 'piece'
            ? 'Windows trace the piece as cut, following every slot, bridge and finger.'
            : 'Windows trace the polyhedron’s face, so its shape reads through; joints keep a strip of at least twice the sheet thickness.'}</span>
        </div>
      )}
      {w.on && (
        <div className="params">
          <label htmlFor="windowBorder">Frame, mm<input id="windowBorder" type="number" min="1" step="0.5" value={w.border} onChange={e => set({ border: Math.max(1, +e.target.value || 1) })} /></label>
          <label htmlFor="windowRadius">Corner radius, mm<input id="windowRadius" type="number" min="0" step="0.5" value={w.radius} onChange={e => set({ radius: Math.max(0, +e.target.value || 0) })} /></label>
        </div>
      )}
    </div>
  );
}

/** Holes as a group: the size of the next one placed, and clearing them all. */
function HolesEditor() {
  const { ctx, updateConfig } = usePiece(), holes = ctx.cfg.holes ?? [], next = ctx.cfg.holeRadius ?? 3 * ctx.sheet.thick;
  return (
    <div className="editor">
      <div className="params">
        <label htmlFor="holeRadius">New hole radius, mm<input id="holeRadius" type="number" min="0.5" step="0.5" value={next} onChange={e => { const v = Math.max(0.5, +e.target.value || 0.5); updateConfig(c => ({ ...c, holeRadius: v })); }} /></label>
      </div>
      <p className="empty">{holes.length ? `${holes.length} hole${holes.length > 1 ? 's' : ''}: click one to edit it. ` : ''}Choose “Add hole” above the piece, then click where it goes. Every copy gets it.</p>
      {holes.length > 1 && <button className="ghost" id="removeHoles" onClick={() => updateConfig(c => ({ ...c, holes: [] }))}>Remove all holes</button>}
    </div>
  );
}

/** Bridges and relief at one self-crossing point. */
function PinchEditor({ k }: { k: number }) {
  const { ctx, coll, updateConfig } = usePiece(), { cfg, gaps } = ctx, m = mmPerUnit(ctx.sheet), g = gaps[k] ?? [];
  if (!g.length) return <p className="empty">Surrounded by material: nothing to bridge.</p>;
  return (
    <div className="editor">
      <p className="empty">{crossingKind(g) === 'pinch' ? 'The lobes meet only here: bridge one gap to join them.' : 'Material on three sides: a fill is optional.'}</p>
      <label className="chk" htmlFor={`relief-${k}`}>
        <input type="checkbox" id={`relief-${k}`} checked={(cfg.reliefs?.[k] ?? 0) > 0}
          onChange={e => {
            // switching on starts at the suggested size: enough to clear the crowding measured around the point
            const on = e.target.checked, v = on ? Math.max(coll ? suggestRelief(ctx, coll, k) : 0, ctx.sheet.thick) : 0;
            updateConfig(c => { const r = [...(c.reliefs ?? [])]; r[k] = v; return { ...c, reliefs: r }; });
          }} />
        Relief around the point (lower handle)
      </label>
      {g.map((gap, j) => {
        const reach = cfg.bridges[k][j], lim = coll?.free[k]?.[j], style = cfg.styles[k]?.[j] ?? 'curve';
        return (
          <div key={j} className="gap">
            <div className="bhead">
              <label htmlFor={`reach-${k}-${j}`}>Gap {j + 1} · {fmt(gap.alpha * 180 / Math.PI, 0)}° wide</label>
              <span className="seg" role="group" aria-label={`Bridge shape, gap ${j + 1}`}>
                {(['curve', 'straight'] as BridgeStyle[]).map(st => (
                  <button key={st} id={`style-${k}-${j}-${st}`} aria-pressed={style === st} onClick={() => updateConfig(c => { c.styles[k][j] = st; return c; })}>{st === 'curve' ? 'Curve' : 'Straight'}</button>
                ))}
              </span>
            </div>
            <div className="range2">
              {(cfg.reliefs?.[k] ?? 0) > 0 && (
                <input type="range" id={`relief-${k}-${j}`} aria-label={`Relief around point ${k + 1}`} min="0" max="1" step="0.005"
                  value={Math.min(1, (cfg.reliefs?.[k] ?? 0) / (gap.maxL * m))}
                  onChange={e => { const v = Math.max(0.005, +e.target.value) * gap.maxL * m; updateConfig(c => { const r = [...(c.reliefs ?? [])]; r[k] = Math.round(v * 10) / 10; return { ...c, reliefs: r }; }); }} />
              )}
              <input type="range" id={`reach-${k}-${j}`} aria-label={`Bridge reach, gap ${j + 1}`} min="0" max="1" step="0.01" value={reach}
                onChange={e => { const v = +e.target.value; updateConfig(c => { c.bridges[k][j] = v; return c; }); }} />
            </div>
            <output className={`reach${lim != null && reach > lim + 1e-6 ? ' over' : ''}`} id={`reachOut-${k}-${j}`} htmlFor={`reach-${k}-${j}`}>
              {(cfg.reliefs?.[k] ?? 0) > 0 ? `relief ${fmt(cfg.reliefs![k], 1)} mm · ` : ''}
              {reach > 0 ? `reach ${fmt(reach * gap.maxL * m)} mm` : 'no bridge'}
              {lim == null ? '' : lim >= 1 ? ' · clear all the way' : ` · clear to ${fmt(lim * gap.maxL * m)} mm`}
            </output>
          </div>
        );
      })}
    </div>
  );
}

const MODES: [EdgeChoice['mode'], string][] = [['overlap', 'Overlap'], ['trim', 'Trim'], ['butt', 'Butt'], ['fingers', 'Fingers']];

/** One line: its facts, and the joint it takes (edge treatment, slot or mortise). */
function LineEditor({ i }: { i: number }) {
  const { ctx } = usePiece(), { p, D } = ctx, c = p.contacts[i];
  const [more, setMore] = useState(false);
  if (!c) return null;
  const m = mmPerUnit(ctx.sheet), len = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]) * m, v = verdict(ctx, i);
  return (
    <div className="editor" id="selBody">
      <div className={`verdict ${v.tone}`}>{v.text}</div>
      {c.kind === 'edge' && <EdgeEditor i={i} />}
      {c.kind === 'cross' && !needsMortise(ctx, i) && <SlotEditor i={i} len={len} />}
      {c.kind === 'cross' && needsMortise(ctx, i) && <MortiseEditor i={i} />}
      <button className="linkbtn" onClick={() => setMore(o => !o)} aria-expanded={more}>{more ? 'Hide details' : 'Details'}</button>
      {more && (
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
          <p className="empty">{partnerNote(ctx, i)} {repeatNote(ctx, i)}</p>
        </>
      )}
    </div>
  );
}

function EdgeEditor({ i }: { i: number }) {
  const { ctx, updateConfig } = usePiece(), { p, D, cfg, sheet } = ctx;
  const o = orbitOf(D, p.contacts, i, j => p.contacts[j].kind === 'edge');
  const m = mmPerUnit(sheet), t = sheet.thick / m, [zlo, zhi] = sheetSpan(sheet.exact ?? 'middle', t);
  const overlap = Math.max(...o.lines.map(j => edgeOverlap(ctx, j, zlo, zhi) * m)), Lmm = Math.max(...o.lines.map(j => Math.hypot(p.contacts[j].b[0] - p.contacts[j].a[0], p.contacts[j].b[1] - p.contacts[j].a[1]) * m));
  const ch = cfg.edges?.[o.rep] ?? { mode: 'overlap' as const }, width = cfg.fingerWidth ?? 3 * sheet.thick;
  const set = (change: Partial<EdgeChoice>) => updateConfig(c => { const edges = { ...(c.edges ?? {}) }; edges[o.rep] = { ...(edges[o.rep] ?? { mode: 'overlap' }), ...change }; return { ...c, edges }; });
  return (
    <div className="edge">
      <span className="empty">Lines {lineList(o.lines)} · fold {fmt(p.contacts[i].fold ?? 0, 0)}° · overlap {fmt(overlap, 1)} mm</span>
      <span className="seg" role="group" aria-label="Joint">
        {MODES.map(([k, label]) => (
          <button key={k} id={`edge-${o.rep}-${k}`} aria-pressed={ch.mode === k} disabled={k === 'butt' && o.self}
            title={k === 'butt' && o.self ? 'A half-turn swaps the two pieces along this edge, so neither can run past the other' : undefined}
            onClick={() => set({ mode: k })}>{label}</button>
        ))}
      </span>
      {(ch.mode === 'butt' || ch.mode === 'fingers') && (
        <div className="edgeopts">
          {!o.self && (
            <span className="seg" role="group" aria-label={ch.mode === 'butt' ? 'Which lines run past' : 'Which lines own the end fingers'}>
              {(['rep', 'partner'] as const).map(r => (
                <button key={r} aria-pressed={(ch.runner ?? 'rep') === r} onClick={() => set({ runner: r })}>
                  {ch.mode === 'butt' ? 'runs: ' : 'ends: '}{lineList(r === 'rep' ? o.repLines : o.otherLines)}
                </button>
              ))}
            </span>
          )}
          <span className="seg" role="group" aria-label="Tab shape">
            {(['outside', 'inside'] as const).map(sh => (
              <button key={sh} aria-pressed={(ch.shape ?? 'outside') === sh} onClick={() => set({ shape: sh })}>flush {sh}</button>
            ))}
          </span>
          {ch.mode === 'fingers' && (
            <label className="inline" htmlFor={`count-${o.rep}`}>fingers
              <input id={`count-${o.rep}`} type="number" min={o.self ? 2 : 1} step={2} value={fingerCount(Lmm, width, o.self, ch.count)}
                onChange={e => set({ count: +e.target.value || undefined })} />
            </label>
          )}
        </div>
      )}
      {ch.mode === 'fingers' && <span className="empty">{o.self ? 'Even count: a half-turn swaps the pieces along this edge.' : 'Odd count: the same lines own both end fingers.'}</span>}
    </div>
  );
}

function SlotEditor({ i, len }: { i: number; len: number }) {
  const { ctx, updateConfig } = usePiece(), { D } = ctx, s = slotOf(ctx, i), run = slotRunOut(ctx, i);
  if (!s) return null;
  if (s.conflict) return <p className="empty">No consistent slot under this symmetry; this joint is left uncut.</p>;
  return (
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
      {run && (
        <div className="bhead">
          <span>Past the end</span>
          <span className="seg" role="group" aria-label="Where the slot meets the edge carrying on past its end">
            {([['shave', 'Shave the edge'], ['stop', 'Only where needed']] as const).map(([k, label]) => (
              <button key={k} id={`runOut-${k}`} aria-pressed={run === k}
                onClick={() => updateConfig(cf => { (cf.slots[s.seed] ||= {}).runOut = k; return cf; })}>{label}</button>
            ))}
          </span>
          <span className="empty">{run === 'shave'
            ? 'A strip of the edge beyond is cut away, along with any fingers or tabs on it, so the other piece slides straight in.'
            : 'The edge beyond keeps its full width and joint, cut back only where the other piece’s bridge crosses it; the other piece flexes past to go in.'}</span>
        </div>
      )}
      <label htmlFor="split">Split point <output>{fmt((s.e ? 1 - s.u : s.u) * len)} of {fmt(len)} mm cut here</output></label>
      <input type="range" id="split" min="0.05" max="0.95" step="0.01" value={s.u} disabled={s.fixed}
        onChange={e => { const u = +e.target.value; updateConfig(cf => { (cf.slots[s.seed] ||= {}).u = D.srev[i] ? 1 - u : u; return cf; }); }} />
      <p className="empty">
        {s.fixed ? 'A half-turn swaps the two pieces along this line, so the split has to stay in the middle. ' : ''}
        {s.free ? '' : 'Only one end lies on this piece’s edge, so the slot must start there. '}
        Changes apply to every copy of this joint.
      </p>
    </div>
  );
}

function MortiseEditor({ i }: { i: number }) {
  const { ctx, updateConfig } = usePiece(), { p, D, cfg, sheet } = ctx;
  const o = orbitOf(D, p.contacts, i, j => needsMortise(ctx, j)), ch = cfg.mortises?.[o.rep];
  const set = (c2: MortiseChoice | null) =>
    updateConfig(c => { const mortises = { ...(c.mortises ?? {}) }; if (c2) mortises[o.rep] = { ...mortises[o.rep], ...c2 }; else delete mortises[o.rep]; return { ...c, mortises }; });
  const m = mmPerUnit(sheet), allowMm = cfg.mortiseAllowance ?? sheet.thick;
  const seed = D.seed[o.lines[0]] ?? o.lines[0], sc = p.contacts[seed], L = Math.hypot(sc.b[0] - sc.a[0], sc.b[1] - sc.a[1]);
  const from = ch?.from ?? -allowMm / (L * m), to = ch?.to ?? 1 + allowMm / (L * m);
  return (
    <div className="edge">
      <span className="empty">Sealed inside both pieces: a mortise lets one pass through the other. Lines {lineList(o.lines)}.</span>
      <span className="seg" role="group" aria-label="Mortise">
        <button id={`mortise-${o.rep}-off`} aria-pressed={!ch} onClick={() => set(null)}>No mortise</button>
        {o.self
          ? <button id={`mortise-${o.rep}-on`} aria-pressed={!!ch} onClick={() => set({ who: 'rep' })}>Mortise both</button>
          : (['rep', 'partner'] as const).map(w => (
            <button key={w} id={`mortise-${o.rep}-${w}`} aria-pressed={ch?.who === w || (w === 'rep' && !!ch && !ch.who)} onClick={() => set({ who: w })}>
              hole in {lineList(w === 'rep' ? o.repLines : o.otherLines)}
            </button>
          ))}
      </span>
      {ch && (
        <>
          <div className="range2">
            <input type="range" id={`mortise-${o.rep}-from`} aria-label="Hole starts" min="-0.5" max="1.5" step="0.01" value={from} onChange={e => set({ from: Math.min(+e.target.value, to - 0.02) })} />
            <input type="range" id={`mortise-${o.rep}-to`} aria-label="Hole ends" min="-0.5" max="1.5" step="0.01" value={to} onChange={e => set({ to: Math.max(+e.target.value, from + 0.02) })} />
          </div>
          <output className="reach">hole from {fmt(from * L * m)} to {fmt(to * L * m)} mm along a {fmt(L * m)} mm crossing (from end A of line {seed + 1})</output>
        </>
      )}
    </div>
  );
}

function HoleEditor({ h }: { h: number }) {
  const { ctx, updateConfig } = usePiece(), setSel = useStore(s => s.setSel), hole = ctx.cfg.holes?.[h], m = mmPerUnit(ctx.sheet);
  if (!hole) return <p className="empty">That hole has been removed.</p>;
  const set = (change: Partial<typeof hole>) => updateConfig(c => ({ ...c, holes: (c.holes ?? []).map((q, i) => (i === h ? { ...q, ...change } : q)) }));
  return (
    <div className="editor">
      <div className="params">
        <label htmlFor={`hole-${h}`}>Radius, mm<input id={`hole-${h}`} type="number" min="0.5" step="0.5" value={hole.r} onChange={e => set({ r: Math.max(0.5, +e.target.value || 0.5) })} /></label>
        <label htmlFor={`hole-${h}-x`}>Across, mm<input id={`hole-${h}-x`} type="number" step="0.5" value={+(hole.x * m).toFixed(1)} onChange={e => set({ x: (+e.target.value || 0) / m })} /></label>
        <label htmlFor={`hole-${h}-y`}>Up, mm<input id={`hole-${h}-y`} type="number" step="0.5" value={+(hole.y * m).toFixed(1)} onChange={e => set({ y: (+e.target.value || 0) / m })} /></label>
      </div>
      <button className="ghost" id={`hole-${h}-remove`} onClick={() => { updateConfig(c => ({ ...c, holes: (c.holes ?? []).filter((_, i) => i !== h) })); setSel(null); }}>Remove hole</button>
    </div>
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
    <div className="actions">
      <div className="row">
        <button className="ghost" id="copySvg" onClick={copy}>Copy SVG</button>
        <button className="ghost" id="showSvg" onClick={() => setSvgOpen(o => !o)}>{svgOpen ? 'Hide SVG' : 'Show SVG'}</button>
        <span className="empty" aria-live="polite">{copied}</span>
      </div>
      {svgOpen && <textarea id="svgOut" readOnly aria-label="SVG of the piece" value={pieceSVG(ctx, piece)} onFocus={e => e.currentTarget.select()} />}
    </div>
  );
}
