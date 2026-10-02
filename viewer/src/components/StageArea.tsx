import { useState } from 'react';
import { useColors } from '../colors';
import { fmt } from '../geom/joints';
import { useStore, type SolidShow, type Stage } from '../store';
import { usePiece } from '../usePiece';
import { FaceCanvas } from './FaceCanvas';
import { SolidView } from './Solid';

const STEPS = ['Face', 'Plane traces', 'Contacts', 'Piece', 'Decorate'];
const HINTS = [
  'drag to pan · scroll to zoom · grid 10 mm',
  'drag to pan · scroll to zoom · grid 10 mm',
  'hover a line · click to pin · drag to pan · scroll to zoom',
  'click a pinch, a line or the piece to edit it · drag to pan · scroll to zoom',
  'click the piece or a hole to edit it · drag to pan · scroll to zoom',
];

export function StageArea() {
  const stage = useStore(s => s.stage), setStage = useStore(s => s.setStage);
  const solid = useStore(s => s.solid), setSolid = useStore(s => s.setSolid);
  const tool = useStore(s => s.tool), setTool = useStore(s => s.setTool);
  const [fitSignal, setFit] = useState(0);
  return (
    <main className="stage">
      <div className="toolbar">
        <div className="steps" role="group" aria-label="What to show">
          {STEPS.map((label, i) => (
            <button key={label} id={`s${i}`} aria-pressed={stage === i} onClick={() => setStage(i as Stage)}><span>{i + 1}</span>{label}</button>
          ))}
        </div>
        <button className="ghost toggle" id="solidBtn" aria-pressed={solid.on} onClick={() => setSolid({ on: !solid.on })}>Solid 3D</button>
        <Chips />
      </div>
      <div className="canvas-wrap">
        {solid.on ? <SolidView fitSignal={fitSignal} /> : <FaceCanvas fitSignal={fitSignal} />}
        {solid.on && (
          <div className="solidctl">
            <span className="seg" role="group" aria-label="Pieces to show">
              {([['all', 'All'], ['touch', 'Neighbours'], ['hit', 'Overlapping']] as [SolidShow, string][]).map(([k, label]) => (
                <button key={k} aria-pressed={solid.show === k} onClick={() => setSolid({ show: k })}>{label}</button>
              ))}
            </span>
            <button className="ghost toggle" id="xray" aria-pressed={solid.xray} onClick={() => setSolid({ xray: !solid.xray })}>X-ray</button>
          </div>
        )}
        {stage === 4 && !solid.on && (
          <span className="seg tools" role="group" aria-label="Tool">
            <button id="tool-select" aria-pressed={tool === 'select'} onClick={() => setTool('select')}>Select</button>
            <button id="tool-hole" aria-pressed={tool === 'hole'} onClick={() => setTool('hole')}>Add hole</button>
          </span>
        )}
        <button className="ghost fit" onClick={() => setFit(n => n + 1)}>Fit</button>
        {stage >= 3 && <StatusPills />}
        <div className="hint">{solid.on ? 'drag to orbit · scroll to zoom · right-drag to pan' : stage === 4 && tool === 'hole' ? 'click to place a hole on every copy · drag to pan · scroll to zoom' : HINTS[stage]}</div>
      </div>
    </main>
  );
}

function Chips() {
  const { ctx } = usePiece(), { p } = ctx, C = useColors();
  const k = { cross: 0, edge: 0, rim: 0 };
  for (const c of p.contacts) k[c.kind]++;
  return (
    <div className="chips">
      <span className="chip">{p.sides}-sided face</span>
      <span className="chip">{p.nfaces} pieces</span>
      {p.crossings.length > 0 && <span className="chip">{p.crossings.length} self-crossing{p.crossings.length > 1 ? 's' : ''}</span>}
      <span className="chip"><i style={{ background: C.cut }} />{k.cross} crossing</span>
      <span className="chip"><i style={{ background: C.score }} />{k.edge} edge</span>
      {k.rim > 0 && <span className="chip"><i style={{ background: C.rim }} />{k.rim} rim</span>}
    </div>
  );
}

/** Piece checks sit over the canvas so updating them never moves the controls. */
function StatusPills() {
  const { piece, coll, stale, assessment } = usePiece(), parts = piece.mp.length;
  if (piece.error) return (
    <div className="status" id="pieceStatus" aria-live="polite">
      <span className="bad"><i />Couldn’t cut this piece: {piece.error}. Showing the plain face.</span>
    </div>
  );
  return (
    <div className={`status${stale ? ' stale' : ''}`} id="pieceStatus" aria-live="polite">
      {assessment && <span className={assessment.verdict === 'fixes' ? 'bad' : ''}><i />{assessment.verdict === 'works' ? 'Works' : assessment.verdict === 'flexible' ? 'Works with flexible sheet' : 'Needs fixes'}</span>}
      <span className={parts === 1 ? '' : 'bad'}><i />{parts === 1 ? 'One piece' : `${parts} parts · loose bits shaded`}</span>
      {coll && (
        <>
          <span className={coll.clash > 0.5 ? 'bad' : ''}><i />{coll.clash > 0.5 ? `Hits ${coll.pieces} piece${coll.pieces > 1 ? 's' : ''} · ${fmt(coll.clash, 0)} mm²` : 'No collisions'}</span>
          {coll.sharp > 0.5 && <span className="sharp"><i />Sharp edges overlap · {fmt(coll.sharp, 0)} mm²</span>}
          <span className="note">edge folds {fmt(coll.seam, 0)} mm² · corners {fmt(coll.corner, 0)} mm²</span>
        </>
      )}
    </div>
  );
}
