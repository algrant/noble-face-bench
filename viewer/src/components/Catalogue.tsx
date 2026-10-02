import { useEffect, useMemo, useRef } from 'react';
import { useStore } from '../store';
import type { Poly } from '../types';

const crossCount = new WeakMap<Poly, number>();
export const nCross = (p: Poly) => {
  let n = crossCount.get(p);
  if (n === undefined) { n = p.contacts.filter(c => c.kind === 'cross').length; crossCount.set(p, n); }
  return n;
};

export function Catalogue() {
  const data = useStore(s => s.data), name = useStore(s => s.name), select = useStore(s => s.select), cat = useStore(s => s.catalogue);
  const f = useStore(s => s.filter), setFilter = useStore(s => s.setFilter);
  const shown = useMemo(() => {
    const q = f.q.trim().toLowerCase(), lo = f.xmin === '' ? 0 : +f.xmin, hi = f.xmax === '' ? Infinity : +f.xmax;
    const list = data.filter(p => {
      if (q && !`${p.name} ${p.sides} sides ${p.family}`.toLowerCase().includes(q)) return false;
      if (f.onlyX && !p.crossings.length) return false;
      if (f.works && !(cat[p.name] && cat[p.name].verdict !== 'fixes')) return false;
      return nCross(p) >= lo && nCross(p) <= hi;
    });
    if (f.sortX) list.sort((a, b) => nCross(a) - nCross(b) || a.nfaces - b.nfaces);
    return list;
  }, [data, f, cat]);
  const working = Object.values(cat).filter(e => e.verdict !== 'fixes').length;

  // keep the open polyhedron in view, e.g. when the page reopens on it
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    listRef.current?.querySelector('.item[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [name, shown]);

  let lastHead = '';
  return (
    <aside className="rail">
      <input type="search" id="q" placeholder="Filter, e.g. tI-2 or 6 sides" aria-label="Filter polyhedra" value={f.q} onChange={e => setFilter({ q: e.target.value })} />
      {working > 0 && <label className="chk"><input type="checkbox" id="onlyWorks" checked={!!f.works} onChange={e => setFilter({ works: e.target.checked })} /> Only ones that work ({working})</label>}
      <label className="chk"><input type="checkbox" id="onlyX" checked={f.onlyX} onChange={e => setFilter({ onlyX: e.target.checked })} /> Self-intersecting faces only</label>
      <fieldset className="range">
        <legend>Crossing lines per piece</legend>
        <label htmlFor="xmin">from<input id="xmin" type="number" min="0" step="1" placeholder="0" value={f.xmin} onChange={e => setFilter({ xmin: e.target.value })} /></label>
        <label htmlFor="xmax">to<input id="xmax" type="number" min="0" step="1" placeholder="max" value={f.xmax} onChange={e => setFilter({ xmax: e.target.value })} /></label>
      </fieldset>
      <label className="chk"><input type="checkbox" id="sortX" checked={f.sortX} onChange={e => setFilter({ sortX: e.target.checked })} /> Sort by crossings, fewest first</label>
      <div className="count">{shown.length} of {data.length} shown</div>
      <div className="list" role="list" ref={listRef}>
        {shown.length === 0 && <p className="empty" style={{ padding: '8px 6px' }}>No polyhedra match. Widen the crossing range or clear the filter.</p>}
        {shown.map(p => {
          const head = f.sortX ? '' : `${p.dof} degree${p.dof === 1 ? '' : 's'} of freedom`;
          const showHead = head && head !== lastHead;
          lastHead = head;
          return (
            <div key={p.name} role="presentation">
              {showHead && <div className="fam">{head}</div>}
              <button className={`item${cat[p.name] ? ' solved' : ''}`} role="listitem" aria-current={p.name === name} onClick={() => select(p.name)}>
                {cat[p.name] && <svg className="thumb" viewBox="0 0 100 100" aria-hidden="true"><path d={cat[p.name].thumb} fillRule="evenodd" /></svg>}
                <span>{p.name}{p.crossings.length > 0 && <> <span className="x" title="self-intersecting face">✕</span></>}</span>
                <span className="xc" title="crossing lines on each piece">{nCross(p)}</span>
                <small>
                  {cat[p.name] && <span className={`badge ${cat[p.name].verdict}`}>{cat[p.name].verdict === 'works' ? 'works' : cat[p.name].verdict === 'flexible' ? 'flexible sheet' : 'needs work'}</span>}
                  {p.sides}-gon ×{p.nfaces}
                </small>
              </button>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
