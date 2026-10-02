// The current piece and its thickness check, shared by the canvas, the solid
// view and the inspector. The check is debounced: while it reruns, the last
// result stays available (marked stale) so nothing on screen jumps.
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { assess, type Assessment } from './geom/assess';
import { computeCollisions, type Collisions } from './geom/collisions';
import { buildPiece, defaultConfig, fitsConfig, gapsFor, type Ctx, type Piece } from './geom/piece';
import { useStore } from './store';
import type { FaceFill, PieceConfig, Poly } from './types';

export interface PieceState {
  /** switch filled / open centre: the pinches change, so bridges start afresh; slots and clearance are kept */
  setFill(fill: FaceFill): void;
  ctx: Ctx;
  piece: Piece;
  coll: Collisions | null;
  /** the verdict and issues, once the thickness check has run */
  assessment: Assessment | null;
  stale: boolean;
  configKey: string;
  updateConfig(change: (cfg: PieceConfig) => PieceConfig): void;
}

export function usePieceState(p: Poly): PieceState {
  const designIdx = useStore(s => s.design), sheet = useStore(s => s.sheet);
  const saved = useStore(s => s.configs), setConfig = useStore(s => s.setConfig);
  const D = p.designs[designIdx] ?? p.designs[0];
  const configKey = `${p.name}.${D.name}`;
  const cfg = useMemo(() => (fitsConfig(p, saved[configKey]) ? saved[configKey] : defaultConfig(p)), [p, saved, configKey]);
  const gaps = useMemo(() => gapsFor(p, cfg.fill), [p, cfg.fill]);
  const ctx = useMemo<Ctx>(() => ({ p, D, cfg, gaps, sheet }), [p, D, cfg, gaps, sheet]);
  const piece = useMemo(() => buildPiece(ctx), [ctx]);

  const [check, setCheck] = useState<{ coll: Collisions; piece: Piece; key: string } | null>(null);
  useEffect(() => {
    const id = setTimeout(() => setCheck({ coll: computeCollisions(ctx, piece), piece, key: configKey }), 150);
    return () => clearTimeout(id);
  }, [ctx, piece, configKey]);
  // a result for another polyhedron or design is useless; for this one it is a fine placeholder
  const coll = check && check.key === configKey ? check.coll : null;
  const assessment = useMemo(() => (check && check.key === configKey ? assess(ctx, check.piece, check.coll) : null), [check, configKey, ctx]);

  return {
    ctx, piece, coll, assessment, stale: !check || check.piece !== piece, configKey,
    updateConfig: change => setConfig(configKey, change(structuredClone(cfg))),
    setFill: fill => setConfig(configKey, { ...defaultConfig(p, fill), slots: cfg.slots, clear: cfg.clear }),
  };
}

export const PieceContext = createContext<PieceState | null>(null);
export function usePiece(): PieceState {
  const v = useContext(PieceContext);
  if (!v) throw new Error('usePiece outside PieceContext');
  return v;
}
