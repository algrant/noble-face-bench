import { useEffect, useState } from 'react';
import { defaultConfig, fitsConfig } from '../geom/piece';
import { decodeLink, encodeLink } from '../urlState';
import { usePoly, useStore } from '../store';
import { PieceContext, usePieceState } from '../usePiece';
import type { Poly } from '../types';
import { Catalogue } from './Catalogue';
import { EditorCard } from './Editor';
import { CheckCard, DesignList, Legend, PolyTitle, SelectionCard, SheetCard } from './Inspector';
import { MiniView } from './Solid';
import { StageArea } from './StageArea';

export function App() {
  const setData = useStore(s => s.setData), applyLink = useStore(s => s.applyLink), setCatalogue = useStore(s => s.setCatalogue);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}data.json`)
      .then(r => { if (!r.ok) throw new Error(`data.json: ${r.status}`); return r.json() as Promise<Poly[]>; })
      .then(data => {
        setData(data);
        // solved designs are optional: without them the catalogue just has no badges
        fetch(`${import.meta.env.BASE_URL}catalogue.json`).then(r => (r.ok ? r.json() : null)).then(c => c && setCatalogue(c.entries)).catch(() => {});
      })
      .catch(() => setError('The polyhedron data did not load. Run `npm run data` to generate viewer/public/data.json, then reload.'));
  }, [setData, setCatalogue]);
  // a pasted or followed link applies its choices
  useEffect(() => {
    const onHash = () => applyLink(decodeLink(location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [applyLink]);
  useLinkSync();
  const p = usePoly();
  if (error) return <p className="empty boot">{error}</p>;
  if (!p) return <p className="empty boot">Loading 148 noble polyhedra…</p>;
  return <Bench p={p} />;
}

function Bench({ p }: { p: Poly }) {
  const pieceState = usePieceState(p);
  const stage = useStore(s => s.stage);
  return (
    <PieceContext.Provider value={pieceState}>
      <div className="app">
        <header>
          <h1>Noble Face Bench</h1>
          <p>
            One piece stands for all of them: every noble polyhedron is face-transitive, so this face, and the lines where the others meet it, is the whole cutting problem. Geometry from{' '}
            <a href="https://github.com/Plasmath/noble-tools-revised" target="_blank" rel="noopener">Hill’s noble-tools library</a>.
          </p>
        </header>
        <Catalogue />
        <StageArea />
        <aside className="side">
          {/* what you are working on first: the name, then the selected object's controls */}
          <PolyTitle />
          {stage >= 3 && <EditorCard />}
          {/* below the editor, so its changing length never moves the controls; the verdict also shows over the canvas */}
          {stage >= 3 && <CheckCard />}
          {stage === 2 && <SelectionCard />}
          {stage >= 3 ? (
            <>
              <details className="card" id="modelSettings">
                <summary>Model settings: symmetry, sheet, 3D</summary>
                <ModelSettings />
              </details>
              <details className="card" id="keyCard"><summary>Key</summary><Legend bare /></details>
            </>
          ) : (
            <>
              <ModelSettings />
              <Legend />
            </>
          )}
        </aside>
      </div>
    </PieceContext.Provider>
  );
}

function ModelSettings() {
  return (
    <>
      <DesignList />
      <section className="card">
        <h2>In the polyhedron</h2>
        <div className="three"><MiniView /></div>
      </section>
      <SheetCard />
    </>
  );
}

/** Keep the address in step with every choice, so the current design can be linked. */
function useLinkSync() {
  const data = useStore(s => s.data), name = useStore(s => s.name), design = useStore(s => s.design), stage = useStore(s => s.stage);
  const sheet = useStore(s => s.sheet), solid = useStore(s => s.solid), configs = useStore(s => s.configs);
  useEffect(() => {
    const p = data.find(q => q.name === name);
    if (!p) return;
    const D = p.designs[design] ?? p.designs[0], saved = configs[`${p.name}.${D.name}`];
    // the piece design goes in only when it differs from the default
    const cfg = fitsConfig(p, saved) && JSON.stringify(saved) !== JSON.stringify(defaultConfig(p, saved.fill)) ? saved : undefined;
    const hash = encodeLink({ name, design: D.name, stage, sheet, solid, cfg });
    if (hash !== location.hash) { try { history.replaceState(null, '', hash); } catch { /* sandboxed */ } }
  }, [data, name, design, stage, sheet, solid, configs]);
}
