// The canonical face, drawn in its own plane on a 10 mm grid. Steps add plane
// traces, contact lines, and finally the cut piece with its thickness check.
import { useCallback, useEffect, useRef, useState } from 'react';
import { kindColor, useColors, type Colors } from '../colors';
import { filletRing, mmPerUnit, slotOf } from '../geom/piece';
import { useStore, type Selection } from '../store';
import { usePiece } from '../usePiece';
import type { Vec2 } from '../types';

interface View { s: number; ox: number; oy: number }

export function FaceCanvas({ fitSignal }: { fitSignal: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const view = useRef<View | null>(null);
  const C = useColors();
  const { ctx, piece, coll, stale, updateConfig, assessment } = usePiece();
  const { p, D } = ctx;
  const stage = useStore(s => s.stage), hover = useStore(s => s.hover), pin = useStore(s => s.pin);
  const setHover = useStore(s => s.setHover), setPin = useStore(s => s.setPin);
  const selObj = useStore(s => s.sel), setSel = useStore(s => s.setSel), tool = useStore(s => s.tool);
  // in Piece and Decorate, what a click would select: drawn faintly so the target is clear before clicking
  const [hot, setHot] = useState<Selection>(null);
  const same = (a: Selection, b: Selection) => JSON.stringify(a) === JSON.stringify(b);

  // a new polyhedron or a Fit request recentres the face
  useEffect(() => { view.current = null; }, [p, fitSignal]);

  const draw = useCallback(() => {
    const cv = ref.current;
    if (!cv) return;
    const r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    const w = r.width, h = r.height;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const fx = cv.getContext('2d');
    if (!fx || !w || !h) return;
    if (!view.current) view.current = fitView(p.face, w, h);
    const V = view.current, S = (pt: Vec2): Vec2 => [V.ox + pt[0] * V.s, V.oy - pt[1] * V.s];
    fx.setTransform(dpr, 0, 0, dpr, 0, 0);
    fx.clearRect(0, 0, w, h);
    drawGrid(fx, V, w, h, mmPerUnit(ctx.sheet), C);

    const path = (pts: Vec2[], closed = true) => { fx.beginPath(); pts.forEach((q, i) => { const [x, y] = S(q); i ? fx.lineTo(x, y) : fx.moveTo(x, y); }); if (closed) fx.closePath(); };

    // the face, or the cut piece in the Piece step
    if (stage >= 3) {
      fx.save(); fx.setLineDash([3, 3]); fx.strokeStyle = C.trace; fx.lineWidth = 1; path(p.face); fx.stroke(); fx.restore();
      fx.beginPath();
      for (const poly of piece.mp) for (const ring of poly) ring.forEach((q, i) => { const [x, y] = S(q); i ? fx.lineTo(x, y) : fx.moveTo(x, y); });
      fx.fillStyle = C.sheet; fx.fill('evenodd');
      fx.strokeStyle = C.cut; fx.lineWidth = 1.2; fx.lineJoin = 'round'; fx.stroke();
      // loose fragments: everything but the largest part
      if (piece.mp.length > 1) {
        const area = (r: Vec2[]) => Math.abs(r.reduce((s, q, i) => (i ? s + r[i - 1][0] * q[1] - q[0] * r[i - 1][1] : 0), 0));
        const main = piece.mp.reduce((b, poly, i) => (area(poly[0]) > area(piece.mp[b][0]) ? i : b), 0);
        fx.save(); fx.fillStyle = C.cut; fx.globalAlpha = 0.35;
        piece.mp.forEach((poly, i) => {
          if (i === main) return;
          fx.beginPath(); for (const ring of poly) ring.forEach((q, k) => { const [x, y] = S(q); k ? fx.lineTo(x, y) : fx.moveTo(x, y); }); fx.fill('evenodd');
        });
        fx.restore();
      }
      if (coll) {
        const sz = Math.max(1.5, coll.step * V.s);
        for (const [x, y, k] of coll.cells) {
          fx.fillStyle = k === 1 ? C.score : k === 2 ? C.rim : k === 3 ? C['accent-2'] : C.cut;
          fx.globalAlpha = (k === 1 || k === 2 ? 0.45 : 0.75) * (stale ? 0.4 : 1);
          const [sx, sy] = S([x, y]); fx.fillRect(sx - sz / 2, sy - sz / 2, sz, sz);
        }
        fx.globalAlpha = 1;
        // dashed: how far each gap's bridge can reach before touching another piece
        if (stage === 3) {
        fx.save(); fx.setLineDash([4, 3]); fx.strokeStyle = C.accent; fx.lineWidth = 1.5;
        p.crossings.forEach((_, k) => ctx.gaps[k].forEach((_, j) => {
          const ring = filletRing(ctx, k, j, coll.free[k]?.[j] ?? 1);
          if (ring) { path(ring, false); fx.stroke(); }
        }));
        fx.restore();
        }
      }
      // thin spots: likely to snap
      const thin = assessment?.issues.find(i => i.id === 'thin')?.marks ?? [];
      if (thin.length) {
        fx.save(); fx.fillStyle = C.rim; fx.strokeStyle = C.rim; fx.globalAlpha = 0.55; fx.lineWidth = 2;
        for (const r of thin) { path(r); fx.fill(); fx.globalAlpha = 1; fx.stroke(); fx.globalAlpha = 0.55; }
        fx.restore();
      }
      fx.font = '600 11px "IBM Plex Mono", ui-monospace, monospace'; fx.fillStyle = C.fg; fx.textAlign = 'left'; fx.textBaseline = 'middle';
      p.crossings.forEach((X, k) => { if (!ctx.gaps[k].length) return; const [sx, sy] = S(X); fx.fillText(String(k + 1), sx + 8, sy - 8); });
    } else {
      path(p.face); fx.fillStyle = C.sheet; fx.fill(ctx.cfg.fill === 'open' ? 'evenodd' : 'nonzero');
      fx.strokeStyle = C['sheet-edge']; fx.lineWidth = 1.5; fx.lineJoin = 'round'; fx.stroke();
    }

    // plane traces
    if (stage === 1 || stage === 2) {
      fx.save(); fx.setLineDash([5, 4]); fx.strokeStyle = C.trace; fx.lineWidth = 1; fx.globalAlpha = stage === 2 ? 0.45 : 0.9;
      fx.beginPath();
      for (const c of p.chords) { const a = S(c.a), b = S(c.b); fx.moveTo(...a); fx.lineTo(...b); }
      fx.stroke(); fx.restore();
    }

    // contacts, the selected one with its partner and repeats
    const sel = stage === 3 ? (selObj?.kind === 'line' ? selObj.i : hot?.kind === 'line' ? hot.i : hover) : pin >= 0 ? pin : hover;
    // joint lines belong to Contacts and Piece; Decorate shows the piece on its own
    if (stage === 2 || stage === 3) {
      fx.lineCap = 'round';
      p.contacts.forEach((c, i) => {
        fx.strokeStyle = kindColor(C, c.kind); fx.lineWidth = i === sel ? 4 : stage === 3 ? 1 : 2;
        fx.globalAlpha = sel >= 0 && i !== sel && i !== D.partner[sel] ? 0.3 : stage === 3 && i !== sel ? 0.5 : 1;
        fx.beginPath(); fx.moveTo(...S(c.a)); fx.lineTo(...S(c.b)); fx.stroke();
      });
      fx.globalAlpha = 1;
      if (sel >= 0 && p.contacts[sel]) {
        fx.save(); fx.strokeStyle = C.accent; fx.lineWidth = 2; fx.setLineDash([2, 3]);
        p.contacts.forEach((c, i) => { if (i !== sel && D.cls[i] === D.cls[sel]) { fx.beginPath(); fx.moveTo(...S(c.a)); fx.lineTo(...S(c.b)); fx.stroke(); } });
        fx.restore();
        const c = p.contacts[sel], j = D.partner[sel];
        if (j != null && j !== sel) {
          const q = p.contacts[j];
          fx.save(); fx.setLineDash([7, 5]); fx.strokeStyle = C['accent-2']; fx.lineWidth = 4;
          fx.beginPath(); fx.moveTo(...S(q.a)); fx.lineTo(...S(q.b)); fx.stroke(); fx.restore();
          const [qa, qb] = D.flip[sel] ? [q.b, q.a] : [q.a, q.b];
          marker(fx, S(qa), 'A′', C['accent-2'], C); marker(fx, S(qb), 'B′', C['accent-2'], C);
        }
        marker(fx, S(c.a), 'A', C.accent, C); marker(fx, S(c.b), 'B', C.accent, C);
        const s = stage === 3 ? slotOf(ctx, sel) : null;
        if (s) {
          const [sx, sy] = S([c.a[0] + s.u * (c.b[0] - c.a[0]), c.a[1] + s.u * (c.b[1] - c.a[1])]);
          fx.beginPath(); fx.arc(sx, sy, 5, 0, Math.PI * 2); fx.fillStyle = C.fg; fx.fill();
        }
      }
    }

    // pinches and numbered corners
    for (const X of p.crossings) { const [sx, sy] = S(X); fx.beginPath(); fx.arc(sx, sy, 5, 0, Math.PI * 2); fx.strokeStyle = C.fg; fx.lineWidth = 1.5; fx.stroke(); }
    fx.font = '11px "IBM Plex Mono", ui-monospace, monospace'; fx.fillStyle = C.muted; fx.textAlign = 'center'; fx.textBaseline = 'middle';
    const cx = p.face.reduce((s, v) => s + v[0], 0) / p.face.length, cy = p.face.reduce((s, v) => s + v[1], 0) / p.face.length;
    p.face.forEach((v, i) => {
      const [x, y] = S(v);
      fx.beginPath(); fx.arc(x, y, 2.5, 0, Math.PI * 2); fx.fill();
      const dx = v[0] - cx, dy = v[1] - cy, n = Math.hypot(dx, dy) || 1;
      fx.fillText(String(i + 1), x + dx / n * 14, y - dy / n * 14);
    });

    // the selected object, and the one a click would select
    if (stage >= 3) {
      const m = mmPerUnit(ctx.sheet);
      const mark = (o: Selection, strong: boolean) => {
        if (!o || o.kind === 'line') return;
        fx.save(); fx.strokeStyle = C.accent; fx.lineWidth = strong ? 2.5 : 1.5; fx.globalAlpha = strong ? 1 : 0.6;
        if (o.kind === 'piece') {
          fx.beginPath();
          for (const poly of piece.mp) for (const ring of poly) ring.forEach((q, i) => { const [x, y] = S(q); i ? fx.lineTo(x, y) : fx.moveTo(x, y); });
          fx.lineWidth = strong ? 3 : 2; fx.stroke();
        } else if (o.kind === 'pinch' && p.crossings[o.k]) {
          const [sx, sy] = S(p.crossings[o.k]); fx.beginPath(); fx.arc(sx, sy, 10, 0, Math.PI * 2); fx.stroke();
        } else if (o.kind === 'hole') {
          const h = ctx.cfg.holes?.[o.h];
          if (h) { const [sx, sy] = S([h.x, h.y]); fx.beginPath(); fx.arc(sx, sy, h.r / m * V.s + 3, 0, Math.PI * 2); fx.stroke(); }
        }
        fx.restore();
      };
      if (!same(hot, selObj)) mark(hot, false);
      mark(selObj, true);
    }
  }, [C, ctx, piece, coll, stale, stage, hover, pin, p, D, assessment, selObj, hot]);

  useEffect(() => { draw(); }, [draw]);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ro = new ResizeObserver(() => draw());
    ro.observe(cv);
    return () => ro.disconnect();
  }, [draw]);

  // pan, zoom and line picking
  const drag = useRef<{ x: number; y: number; ox: number; oy: number; moved: boolean } | null>(null);
  const pick = (mx: number, my: number) => {
    const V = view.current;
    if (!V) return -1;
    let best = -1, bd = 9;
    p.contacts.forEach((c, i) => {
      const ax = V.ox + c.a[0] * V.s, ay = V.oy - c.a[1] * V.s, bx = V.ox + c.b[0] * V.s, by = V.oy - c.b[1] * V.s;
      const vx = bx - ax, vy = by - ay, L = vx * vx + vy * vy || 1;
      const t = Math.max(0, Math.min(1, ((mx - ax) * vx + (my - ay) * vy) / L));
      const d = Math.hypot(mx - ax - t * vx, my - ay - t * vy);
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  };
  /** Piece and Decorate: the object under the pointer, nearest kind first. */
  const pickObj = (mx: number, my: number): Selection => {
    const V = view.current;
    if (!V) return null;
    const x = (mx - V.ox) / V.s, y = (V.oy - my) / V.s, m = mmPerUnit(ctx.sheet);
    if (stage === 4) {
      const holes = ctx.cfg.holes ?? [];
      for (let h = holes.length - 1; h >= 0; h--) if (Math.hypot(holes[h].x - x, holes[h].y - y) * V.s <= holes[h].r / m * V.s + 6) return { kind: 'hole', h };
    }
    if (stage === 3) {
      let best = -1, bd = 12;
      p.crossings.forEach((X, k) => { if (!ctx.gaps[k].length) return; const d = Math.hypot(X[0] - x, X[1] - y) * V.s; if (d < bd) { bd = d; best = k; } });
      if (best >= 0) return { kind: 'pinch', k: best };
      const i = pick(mx, my);
      if (i >= 0) return { kind: 'line', i };
    }
    return inside(piece.mp, x, y) || inside([[p.face]], x, y) ? { kind: 'piece' } : null;
  };
  useEffect(() => { setHot(null); }, [stage]);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const V = view.current;
      if (!V) return;
      const r = cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top, k = Math.exp(-e.deltaY * 0.0015);
      V.ox = mx - (mx - V.ox) * k; V.oy = my - (my - V.oy) * k; V.s *= k;
      draw();
    };
    cv.addEventListener('wheel', onWheel, { passive: false });
    return () => cv.removeEventListener('wheel', onWheel);
  }, [draw]);

  return (
    <canvas
      ref={ref}
      id="face"
      onPointerDown={e => {
        const V = view.current;
        if (!V) return;
        drag.current = { x: e.clientX, y: e.clientY, ox: V.ox, oy: V.oy, moved: false };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={e => {
        const d = drag.current, V = view.current;
        if (d && V) {
          const dx = e.clientX - d.x, dy = e.clientY - d.y;
          if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
          if (d.moved) { V.ox = d.ox + dx; V.oy = d.oy + dy; draw(); return; }
        }
        if (stage < 2) return;
        const r = e.currentTarget.getBoundingClientRect();
        if (stage >= 3) {
          const o = stage === 4 && tool === 'hole' ? null : pickObj(e.clientX - r.left, e.clientY - r.top);
          if (!same(o, hot)) setHot(o);
          return;
        }
        const i = pick(e.clientX - r.left, e.clientY - r.top);
        if (i !== hover) setHover(i);
      }}
      onPointerUp={e => {
        const wasDrag = drag.current?.moved;
        drag.current = null;
        if (wasDrag || stage < 2) return;
        const r = e.currentTarget.getBoundingClientRect();
        if (stage === 4 && tool === 'hole') {
          // Add hole: a click places one there, on every copy of the piece, and selects it
          const V = view.current;
          if (!V) return;
          const x = (e.clientX - r.left - V.ox) / V.s, y = (V.oy - (e.clientY - r.top)) / V.s;
          setSel({ kind: 'hole', h: ctx.cfg.holes?.length ?? 0 });
          updateConfig(c => ({ ...c, holes: [...(c.holes ?? []), { x, y, r: c.holeRadius ?? 3 * ctx.sheet.thick }] }));
          return;
        }
        if (stage >= 3) { setSel(pickObj(e.clientX - r.left, e.clientY - r.top)); return; }
        const i = pick(e.clientX - r.left, e.clientY - r.top);
        setPin(i === pin ? -1 : i);
      }}
      onPointerLeave={() => { if (hover >= 0) setHover(-1); setHot(null); }}
      style={{ cursor: stage === 4 && tool === 'hole' ? 'crosshair' : stage >= 3 && hot ? 'pointer' : undefined }}
    />
  );
}

/** Even-odd point-in-region test over every ring. */
function inside(mp: Vec2[][][], x: number, y: number) {
  let n = 0;
  for (const poly of mp) for (const r of poly) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > y) !== (yj > y) && x < xj + (y - yj) * (xi - xj) / (yi - yj)) n++;
  }
  return n % 2 === 1;
}

function fitView(face: Vec2[], w: number, h: number): View {
  const xs = face.map(v => v[0]), ys = face.map(v => v[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const s = Math.min(w / (x1 - x0), h / (y1 - y0)) * 0.84;
  return { s, ox: w / 2 - s * (x0 + x1) / 2, oy: h / 2 + s * (y0 + y1) / 2 };
}

/** 10 mm grid, heavier every 50 mm. */
function drawGrid(fx: CanvasRenderingContext2D, V: View, w: number, h: number, mm: number, C: Colors) {
  const step = V.s * 10 / mm;
  if (step <= 5) return;
  for (let k = 0; k < 2; k++) {
    fx.strokeStyle = k ? C['grid-major'] : C.grid; fx.lineWidth = 1; fx.beginPath();
    for (let i = Math.floor(-V.ox / step); i <= Math.ceil((w - V.ox) / step); i++) if (!k || i % 5 === 0) { const x = Math.round(V.ox + i * step) + 0.5; fx.moveTo(x, 0); fx.lineTo(x, h); }
    for (let j = Math.floor(-V.oy / step); j <= Math.ceil((h - V.oy) / step); j++) if (!k || j % 5 === 0) { const y = Math.round(V.oy + j * step) + 0.5; fx.moveTo(0, y); fx.lineTo(w, y); }
    fx.stroke();
  }
}

function marker(fx: CanvasRenderingContext2D, [x, y]: Vec2, label: string, color: string, C: Colors) {
  fx.beginPath(); fx.arc(x, y, 8, 0, Math.PI * 2); fx.fillStyle = color; fx.fill();
  fx.fillStyle = C.panel; fx.font = '600 10px "IBM Plex Mono", ui-monospace, monospace'; fx.textAlign = 'center'; fx.textBaseline = 'middle';
  fx.fillText(label, x, y + 0.5);
}
