import { useEffect, useState } from 'react';
import { usePoly, useStore } from '../store';
import { PieceContext, usePieceState } from '../usePiece';
import type { Poly } from '../types';
import { Catalogue } from './Catalogue';
import { DecorateCard, DesignList, Legend, PieceCard, PolyTitle, SelectionCard, SheetCard } from './Inspector';
import { MiniView } from './Solid';
import { StageArea } from './StageArea';

export function App() {
  const setData = useStore(s => s.setData), select = useStore(s => s.select);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}data.json`)
      .then(r => { if (!r.ok) throw new Error(`data.json: ${r.status}`); return r.json() as Promise<Poly[]>; })
      .then(setData)
      .catch(() => setError('The polyhedron data did not load. Run `npm run data` to generate viewer/public/data.json, then reload.'));
  }, [setData]);
  useEffect(() => {
    const onHash = () => select(decodeURIComponent(location.hash.slice(1)));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [select]);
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
          {/* what you are working on first: the name, then the step's own controls */}
          <PolyTitle />
          {stage === 3 && <PieceCard />}
          {stage === 4 && <DecorateCard />}
          {stage < 4 && <SelectionCard />}
          <DesignList />
          <section className="card">
            <h2>In the polyhedron</h2>
            <div className="three"><MiniView /></div>
          </section>
          <SheetCard />
          <Legend />
        </aside>
      </div>
    </PieceContext.Provider>
  );
}
