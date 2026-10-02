// Noble Face Bench viewer. Loaded by index.html after vendor/polygon-clipping and data.js.
// Sections: catalogue · joint reasoning · 2D face · 3D context · piece designer · wiring.
(() => {
const DATA = window.NOBLE || [];
const $ = id => document.getElementById(id);
const state = { poly: null, design: 0, stage: 0, hover: -1, pin: -1, view: null, yaw: 0.6, pitch: -0.35 };
const store = {
  get(k, d) { try { const v = localStorage.getItem('nfb.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('nfb.' + k, JSON.stringify(v)); } catch {} }
};
let C = {};
const readColors = () => {
  const cs = getComputedStyle(document.documentElement);
  for (const k of ['bg','panel','sheet','sheet-edge','grid','grid-major','fg','muted','line','cut','score','rim','trace','accent','accent-2','face3d','face3d-edge'])
    C[k] = cs.getPropertyValue('--' + k).trim();
};
const KIND_COLOR = k => k === 'cross' ? C.cut : k === 'edge' ? C.score : C.rim;
const mmPerUnit = () => Math.max(1, +$('diam').value || 200) / 2;
const fmt = (x, d = 1) => Number.isFinite(x) ? x.toFixed(d) : '–';

/* ---------- catalogue ---------- */
const FAMILY_NAMES = { T:'Tetrahedral', O:'Octahedral', I:'Icosahedral', C:'Cubic', D:'Dodecahedral', ID:'Icosidodecahedral' };
const nCross = p => p.nCross ??= p.contacts.filter(c => c.kind === 'cross').length;
function renderList() {
  const q = $('q').value.trim().toLowerCase();
  const onlyX = $('onlyX').checked, sortX = $('sortX').checked;
  const lo = $('xmin').value === '' ? 0 : +$('xmin').value;
  const hi = $('xmax').value === '' ? Infinity : +$('xmax').value;
  const list = $('list'); list.innerHTML = '';
  let lastHead = '';
  const shown = DATA.filter(p => {
    const text = `${p.name} ${p.sides} sides ${p.family}`.toLowerCase();
    if (q && !text.includes(q)) return false;
    if (onlyX && !p.crossings.length) return false;
    return nCross(p) >= lo && nCross(p) <= hi;
  });
  if (sortX) shown.sort((a, b) => nCross(a) - nCross(b) || a.nfaces - b.nfaces);
  $('count').textContent = `${shown.length} of ${DATA.length} shown`;
  for (const p of shown) {
    const head = sortX ? '' : `${p.dof} degree${p.dof === 1 ? '' : 's'} of freedom`;
    if (head && head !== lastHead) {
      const h = document.createElement('div'); h.className = 'fam'; h.textContent = head; list.appendChild(h); lastHead = head;
    }
    const b = document.createElement('button');
    b.className = 'item'; b.setAttribute('role', 'listitem');
    b.setAttribute('aria-current', state.poly === p ? 'true' : 'false');
    b.innerHTML = `<span>${p.name}${p.crossings.length ? ' <span class="x" title="self-intersecting face">✕</span>' : ''}</span><span class="xc" title="crossing lines on each piece">${nCross(p)}</span><small>${p.sides}-gon ×${p.nfaces}</small>`;
    b.onclick = () => select(p);
    list.appendChild(b);
  }
  if (!list.children.length) list.innerHTML = '<p class="empty" style="padding:8px 6px">No polyhedra match. Widen the crossing range or clear the filter.</p>';
}

function select(p) {
  // default to the largest group without slot clashes
  state.poly = p; state.design = Math.max(0, p.designs.findIndex(D => !D.clashes)); state.hover = -1; state.pin = -1; state.view = null;
  applyDesign(); loadCfg(); $('bridges').dataset.for = ''; $('clear').value = state.cfg.clear; buildPiece();
  try { history.replaceState(null, '', '#' + p.name); } catch {}
  store.set('poly', p.name);
  renderList(); renderDesigns(); renderChips(); renderPiece(); renderPieceCard(); renderSel(); drawFace(); draw3D();
  if (solid.on) setSolid(true);
}

// copy the chosen symmetry's joint bookkeeping onto the contacts
function applyDesign() {
  const p = state.poly, D = p.designs[state.design];
  p.contacts.forEach((c, i) => { c.cls = D.cls[i]; c.partner = D.partner[i]; c.flip = D.flip[i]; c.mirror = D.mirror[i]; });
}
const PIECE_SYM = s => {
  const n = +s.slice(1);
  if (s[0] === 'C') return n === 1 ? 'no symmetry' : `${n}-fold turn`;
  return n === 1 ? 'one mirror line' : `${n}-fold, ${n} mirror lines`;
};
function renderDesigns() {
  const p = state.poly, box = $('designs');
  box.innerHTML = '';
  p.designs.forEach((D, k) => {
    const b = document.createElement('button');
    b.className = 'design'; b.id = 'design-' + k;
    b.setAttribute('aria-pressed', String(k === state.design));
    b.innerHTML = `<span class="gname">${D.name}</span>
      <span class="gmeta">${D.order} symmetries · piece has ${PIECE_SYM(D.pieceSym)}${D.flipped ? ` · ${D.flipped} flipped` : ''}</span>
      <span class="gmeta">${D.cutTypes} cut type${D.cutTypes > 1 ? 's' : ''} to decide${D.clashes ? '' : ' · no clashes'}</span>
      ${D.clashes ? `<span class="gclash">${D.clashes} clash${D.clashes > 1 ? 'es' : ''}</span>` : ''}`;
    b.onclick = () => { state.design = k; applyDesign(); loadCfg(); $('bridges').dataset.for = ''; $('clear').value = state.cfg.clear; buildPiece(); renderDesigns(); renderPiece(); renderPieceCard(); renderSel(); drawFace(); draw3D(); };
    box.appendChild(b);
  });
  $('designNote').textContent = p.designs.length > 1
    ? 'Each group is a way to make all pieces identical. A smaller group leaves more cuts to decide independently and less symmetry in each piece.'
    : `Only the full group ${p.group} carries every face onto every other, so this is the only design.`;
}

function renderChips() {
  const p = state.poly, k = { cross: 0, edge: 0, rim: 0 };
  p.contacts.forEach(c => k[c.kind]++);
  $('chips').innerHTML = [
    `<span class="chip">${p.sides}-sided face</span>`,
    `<span class="chip">${p.nfaces} pieces</span>`,
    p.crossings.length ? `<span class="chip">${p.crossings.length} self-crossing${p.crossings.length > 1 ? 's' : ''}</span>` : '',
    `<span class="chip"><i style="background:${C.cut}"></i>${k.cross} crossing</span>`,
    `<span class="chip"><i style="background:${C.score}"></i>${k.edge} edge</span>`,
    k.rim ? `<span class="chip"><i style="background:${C.rim}"></i>${k.rim} rim</span>` : '',
  ].join('');
}

function renderPiece() {
  const p = state.poly, m = mmPerUnit();
  const xs = p.face.map(v => v[0]), ys = p.face.map(v => v[1]);
  const w = (Math.max(...xs) - Math.min(...xs)) * m, h = (Math.max(...ys) - Math.min(...ys)) * m;
  $('pieceInfo').innerHTML = `
    <dt>Piece size</dt><dd>${fmt(w)} × ${fmt(h)} mm</dd>
    <dt>Pieces</dt><dd>${p.nfaces}${p.designs[state.design].flipped ? `, ${p.designs[state.design].flipped} flipped over` : ''}</dd>
    <dt>Vertices</dt><dd>${p.nverts}</dd>`;
}

/* ---------- joint reasoning ---------- */
function slotWidth(theta) {
  // a sheet of thickness t crossing this one at angle θ needs a perpendicular-cut slot of t·cot(θ/2)
  const t = +$('thick').value || 3, r = theta * Math.PI / 180;
  return t / Math.tan(r / 2);
}
function verdict(c, i) {
  if (c.kind === 'edge') return { cls: 'ok', text: 'Shared edge. The two pieces meet along this edge at a dihedral angle; join with a bevel, tab or glue.' };
  if (c.kind === 'rim') return { cls: 'warn', text: 'One piece only grazes the other along an edge. Check clearance at this thickness; a shallow notch may be enough.' };
  const [e0, e1] = c.ends;
  if (c.partner === i && !c.flip) return { cls: 'bad', text: `Clash under ${state.poly.designs[state.design].name}. A mirror swaps the two pieces without reversing this line, so both would be slotted from the same end. A rotation-only group avoids this.` };
  const s = slotOf(i);
  if (s && !s.conflict) return { cls: 'ok', text: `Halving joint. This piece is cut from end ${s.e ? 'B' : 'A'} to the split point; the other piece is cut from end ${s.e ? 'A' : 'B'} to the same point.` };
  if ((e0.F && e1.G) || (e0.G && e1.F)) {
    const fromA = e0.F && e1.G;
    return { cls: 'ok', text: `Halving joint works. Slot this piece from end ${fromA ? 'A' : 'B'} (on its own edge) to the midpoint; the other piece is slotted from end ${fromA ? 'B' : 'A'}.` };
  }
  if (e0.F && e1.F) return { cls: 'warn', text: 'Runs edge to edge across this piece but stays inside the other. The other piece needs a closed slot and this one has to thread through it, or be split.' };
  if (e0.G && e1.G) return { cls: 'warn', text: 'Stays inside this piece but runs edge to edge across the other. This piece needs a closed slot for the other to thread through, or the other piece is split.' };
  return { cls: 'bad', text: 'Sealed inside both pieces. They cannot slide together here; one of them needs material removed or a split.' };
}
function partnerNote(c, i) {
  if (c.partner == null) return 'No partner found on this face.';
  if (c.partner === i) return c.flip
    ? 'Its own partner. The symmetry that swaps the two pieces reverses the line, so slots from opposite ends stay consistent.'
    : 'Its own partner, in the same direction. Halving slots would have to come from the same end on both pieces, which conflicts.';
  return `Seen from the other piece this joint is line ${c.partner + 1} (purple)${c.flip ? ', with its ends reversed' : ''}.`;
}
function repeatNote(c, i) {
  const n = state.poly.contacts.filter(d => d.cls === c.cls).length;
  return n > 1 ? `The face’s own rotations repeat this cut ${n} times on every piece (dotted green).` : 'This cut appears once on each piece.';
}
const endText = e => e.F && e.G ? 'on both edges' : e.F ? 'on this piece’s edge' : e.G ? 'on the other piece’s edge' : 'inside both';

function renderSel() {
  const p = state.poly, body = $('selBody');
  // in the Piece step the panel holds slot controls, so it follows clicks, not hover
  const i = state.stage === 3 ? state.pin : state.pin >= 0 ? state.pin : state.hover;
  if (state.stage < 2) { body.innerHTML = '<p class="empty">Step to <b>Contacts</b> and hover a line to see how that joint can be cut.</p>'; return; }
  if (i < 0) { body.innerHTML = state.stage === 3 ? '<p class="empty">Click a red line on the piece to edit its slot.</p>' : '<p class="empty">Hover a coloured line on the face. Click to pin it.</p>'; return; }
  const c = p.contacts[i], m = mmPerUnit();
  const len = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]) * m;
  const v = verdict(c, i);
  body.innerHTML = `
    <dl>
      <dt>Line</dt><dd>${i + 1} of ${p.contacts.length}</dd>
      <dt>Meets piece</dt><dd>#${c.g}${c.mirror ? ' (flipped)' : ''}</dd>
      <dt>Angle</dt><dd>${fmt(c.theta)}°</dd>
      <dt>Length</dt><dd>${fmt(len)} mm</dd>
      ${c.kind === 'cross' ? `<dt>Slot width</dt><dd>${fmt(slotWidth(c.theta), 2)} mm</dd>` : ''}
      <dt>End A</dt><dd>${endText(c.ends[0])}</dd>
      <dt>End B</dt><dd>${endText(c.ends[1])}</dd>
    </dl>
    <div class="verdict ${v.cls}">${v.text}</div>
    ${state.stage === 3 ? slotControls(i) : ''}
    <p class="empty">${partnerNote(c, i)} ${repeatNote(c, i)}</p>`;
  if (state.stage === 3) wireSlotControls(i);
}

/* ---------- 2D face ---------- */
const fc = $('face'), fx = fc.getContext('2d');
function sizeCanvas(cv) {
  const r = cv.getBoundingClientRect(), d = window.devicePixelRatio || 1;
  const w = Math.max(1, Math.round(r.width * d)), h = Math.max(1, Math.round(r.height * d));
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  return { w: r.width, h: r.height, d };
}
function fit() {
  const p = state.poly, { w, h } = sizeCanvas(fc);
  const xs = p.face.map(v => v[0]), ys = p.face.map(v => v[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const s = Math.min(w / (x1 - x0), h / (y1 - y0)) * 0.84;
  state.view = { s, ox: w / 2 - s * (x0 + x1) / 2, oy: h / 2 + s * (y0 + y1) / 2 };
}
const S = (pt) => [state.view.ox + pt[0] * state.view.s, state.view.oy - pt[1] * state.view.s];

function drawFace() {
  const p = state.poly; if (!p) return;
  const { w, h, d } = sizeCanvas(fc);
  if (!state.view) fit();
  fx.setTransform(d, 0, 0, d, 0, 0);
  fx.clearRect(0, 0, w, h);

  // 10 mm grid, heavier every 50 mm
  const step = state.view.s * 10 / mmPerUnit();
  if (step > 5) {
    for (let k = 0; k < 2; k++) {
      fx.strokeStyle = k ? C['grid-major'] : C.grid; fx.lineWidth = 1; fx.beginPath();
      const every = k ? 5 : 1;
      const i0 = Math.floor(-state.view.ox / step), i1 = Math.ceil((w - state.view.ox) / step);
      for (let i = i0; i <= i1; i++) if (!k || i % every === 0) { const x = Math.round(state.view.ox + i * step) + .5; fx.moveTo(x, 0); fx.lineTo(x, h); }
      const j0 = Math.floor(-state.view.oy / step), j1 = Math.ceil((h - state.view.oy) / step);
      for (let j = j0; j <= j1; j++) if (!k || j % every === 0) { const y = Math.round(state.view.oy + j * step) + .5; fx.moveTo(0, y); fx.lineTo(w, y); }
      fx.stroke();
    }
  }

  // the piece
  if (state.stage === 3) drawPieceLayer();
  else {
    fx.beginPath();
    p.face.forEach((v, i) => { const [x, y] = S(v); i ? fx.lineTo(x, y) : fx.moveTo(x, y); });
    fx.closePath();
    fx.fillStyle = C.sheet; fx.fill('nonzero');
    fx.strokeStyle = C['sheet-edge']; fx.lineWidth = 1.5; fx.lineJoin = 'round'; fx.stroke();
  }

  // plane traces
  if (state.stage === 1 || state.stage === 2) {
    fx.save(); fx.setLineDash([5, 4]); fx.strokeStyle = C.trace; fx.lineWidth = 1; fx.globalAlpha = state.stage >= 2 ? .45 : .9;
    fx.beginPath();
    for (const c of p.chords) { const a = S(c.a), b = S(c.b); fx.moveTo(...a); fx.lineTo(...b); }
    fx.stroke(); fx.restore();
  }

  // contacts
  const sel = state.pin >= 0 ? state.pin : state.hover;
  if (state.stage >= 2) {
    fx.lineCap = 'round';
    const selCls = sel >= 0 ? p.contacts[sel].cls : -1;
    p.contacts.forEach((c, i) => {
      fx.strokeStyle = KIND_COLOR(c.kind); fx.lineWidth = i === sel ? 4 : state.stage === 3 ? 1 : 2;
      fx.globalAlpha = sel >= 0 && i !== sel && i !== p.contacts[sel].partner ? .3 : state.stage === 3 && i !== sel ? .5 : 1;
      fx.beginPath(); fx.moveTo(...S(c.a)); fx.lineTo(...S(c.b)); fx.stroke();
    });
    fx.globalAlpha = 1;
    if (sel >= 0) {
      // the same cut repeated by the face's own rotations
      fx.save(); fx.strokeStyle = C.accent; fx.lineWidth = 2; fx.setLineDash([2, 3]);
      p.contacts.forEach((c, i) => {
        if (i === sel || c.cls !== selCls) return;
        fx.beginPath(); fx.moveTo(...S(c.a)); fx.lineTo(...S(c.b)); fx.stroke();
      });
      fx.restore();
      const c = p.contacts[sel];
      if (c.partner != null && c.partner !== sel) {
        const q = p.contacts[c.partner];
        fx.save(); fx.setLineDash([7, 5]); fx.strokeStyle = C['accent-2']; fx.lineWidth = 4;
        fx.beginPath(); fx.moveTo(...S(q.a)); fx.lineTo(...S(q.b)); fx.stroke(); fx.restore();
        const qa = c.flip ? q.b : q.a, qb = c.flip ? q.a : q.b;
        marker(qa, "A′", C['accent-2']); marker(qb, "B′", C['accent-2']);
      }
      marker(c.a, 'A', C.accent); marker(c.b, 'B', C.accent);
      const s = state.stage === 3 && slotOf(sel);
      if (s) {
        const [sx, sy] = S([c.a[0] + s.u * (c.b[0] - c.a[0]), c.a[1] + s.u * (c.b[1] - c.a[1])]);
        fx.beginPath(); fx.arc(sx, sy, 5, 0, Math.PI * 2); fx.fillStyle = C.fg; fx.fill();
      }
    }
  }

  // self-crossings
  for (const x of p.crossings) {
    const [sx, sy] = S(x);
    fx.beginPath(); fx.arc(sx, sy, 5, 0, Math.PI * 2);
    fx.strokeStyle = C.fg; fx.lineWidth = 1.5; fx.stroke();
  }
  // vertices
  fx.font = '11px "IBM Plex Mono", ui-monospace, monospace'; fx.fillStyle = C.muted; fx.textAlign = 'center'; fx.textBaseline = 'middle';
  const cx = p.face.reduce((s, v) => s + v[0], 0) / p.face.length, cy = p.face.reduce((s, v) => s + v[1], 0) / p.face.length;
  p.face.forEach((v, i) => {
    const [x, y] = S(v);
    fx.beginPath(); fx.arc(x, y, 2.5, 0, Math.PI * 2); fx.fill();
    const dx = v[0] - cx, dy = v[1] - cy, n = Math.hypot(dx, dy) || 1;
    fx.fillText(String(i + 1), x + dx / n * 14, y - dy / n * 14);
  });
}
function marker(pt, label, color) {
  const [x, y] = S(pt);
  fx.beginPath(); fx.arc(x, y, 8, 0, Math.PI * 2); fx.fillStyle = color; fx.fill();
  fx.fillStyle = C.panel; fx.font = '600 10px "IBM Plex Mono", ui-monospace, monospace'; fx.textAlign = 'center'; fx.textBaseline = 'middle';
  fx.fillText(label, x, y + .5);
}

function hit(mx, my) {
  const p = state.poly; let best = -1, bd = 9;
  p.contacts.forEach((c, i) => {
    const [ax, ay] = S(c.a), [bx, by] = S(c.b);
    const vx = bx - ax, vy = by - ay, L = vx * vx + vy * vy || 1;
    const t = Math.max(0, Math.min(1, ((mx - ax) * vx + (my - ay) * vy) / L));
    const dd = Math.hypot(mx - ax - t * vx, my - ay - t * vy);
    if (dd < bd) { bd = dd; best = i; }
  });
  return best;
}

let drag = null;
fc.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, ox: state.view.ox, oy: state.view.oy, moved: false }; fc.setPointerCapture(e.pointerId); });
fc.addEventListener('pointermove', e => {
  const r = fc.getBoundingClientRect();
  if (drag) {
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
    if (drag.moved) { state.view.ox = drag.ox + dx; state.view.oy = drag.oy + dy; drawFace(); return; }
  }
  if (state.stage < 2) return;
  const i = hit(e.clientX - r.left, e.clientY - r.top);
  if (i !== state.hover) { state.hover = i; if (state.pin < 0) { if (state.stage !== 3) renderSel(); drawFace(); draw3D(); } }
});
fc.addEventListener('pointerup', e => {
  const wasDrag = drag && drag.moved; drag = null;
  if (wasDrag || state.stage < 2) return;
  const r = fc.getBoundingClientRect(), i = hit(e.clientX - r.left, e.clientY - r.top);
  state.pin = i === state.pin ? -1 : i;
  renderSel(); drawFace(); draw3D();
});
fc.addEventListener('pointerleave', () => { if (state.hover >= 0 && state.pin < 0) { state.hover = -1; if (state.stage !== 3) renderSel(); drawFace(); draw3D(); } });
fc.addEventListener('wheel', e => {
  e.preventDefault();
  const r = fc.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
  const k = Math.exp(-e.deltaY * 0.0015), v = state.view;
  v.ox = mx - (mx - v.ox) * k; v.oy = my - (my - v.oy) * k; v.s *= k;
  drawFace();
}, { passive: false });
$('fit').onclick = () => { if (solid.on) { solid.zoom = 1; solid.pan = [0, 0, 0]; solidRender(); } else { state.view = null; drawFace(); } };

/* ---------- 3D context ---------- */
const tc = $('three'), tx = tc.getContext('2d');
function faceFrame(p) {
  // recover the affine map 2D face coords -> 3D from the face's own vertices
  const P3 = p.F[0].map(i => p.V[i]), P2 = p.face;
  const A = [[0,0,0],[0,0,0],[0,0,0]], B = [[0,0,0],[0,0,0],[0,0,0]];
  P2.forEach((q, k) => {
    const r = [q[0], q[1], 1];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { A[i][j] += r[i] * r[j]; B[i][j] += r[i] * P3[k][j]; }
  });
  const M = solve3(A, B);
  return q => [0, 1, 2].map(j => q[0] * M[0][j] + q[1] * M[1][j] + M[2][j]);
}
function solve3(A, B) {
  const m = A.map((r, i) => [...r, ...B[i]]);
  for (let i = 0; i < 3; i++) {
    let piv = i; for (let k = i + 1; k < 3; k++) if (Math.abs(m[k][i]) > Math.abs(m[piv][i])) piv = k;
    [m[i], m[piv]] = [m[piv], m[i]];
    for (let k = 0; k < 3; k++) if (k !== i) { const f = m[k][i] / m[i][i]; for (let j = i; j < 6; j++) m[k][j] -= f * m[i][j]; }
  }
  return m.map((r, i) => r.slice(3).map(x => x / m[i][i]));
}
function draw3D() {
  const p = state.poly; if (!p) return;
  const { w, h, d } = sizeCanvas(tc);
  tx.setTransform(d, 0, 0, d, 0, 0); tx.clearRect(0, 0, w, h);
  const cy = Math.cos(state.yaw), sy = Math.sin(state.yaw), cp = Math.cos(state.pitch), sp = Math.sin(state.pitch);
  const R = v => { const x = cy * v[0] + sy * v[2], z0 = -sy * v[0] + cy * v[2]; return [x, cp * v[1] - sp * z0, sp * v[1] + cp * z0]; };
  const s = Math.min(w, h) * 0.46, P = v => { const r = R(v); return [w / 2 + r[0] * s, h / 2 - r[1] * s, r[2]]; };
  const PV = p.V.map(P);
  const sel = state.stage >= 2 ? (state.pin >= 0 ? state.pin : state.hover) : -1;
  const hiFace = sel >= 0 ? p.contacts[sel].g : -1;
  const order = p.F.map((f, i) => [i, f.reduce((a, j) => a + PV[j][2], 0) / f.length]).sort((a, b) => a[1] - b[1]);
  // in the Piece step, draw the cut piece itself at every placement
  const cut = state.stage === 3 && state.piece, D = p.designs[state.design], fr = p.frame;
  const lift = q => [fr.c[0] + q[0] * fr.u[0] + q[1] * fr.v[0], fr.c[1] + q[0] * fr.u[1] + q[1] * fr.v[1], fr.c[2] + q[0] * fr.u[2] + q[1] * fr.v[2]];
  const flat = cut ? state.piece.mp.map(poly => poly.map(r => r.map(lift))) : null;
  for (const [i] of order) {
    tx.beginPath();
    if (cut) {
      for (const poly of flat) for (const r of poly) r.forEach((q, k) => { const s = P(i ? mul(D.place[i], q) : q); k ? tx.lineTo(s[0], s[1]) : tx.moveTo(s[0], s[1]); });
    } else {
      const f = p.F[i];
      f.forEach((j, k) => k ? tx.lineTo(PV[j][0], PV[j][1]) : tx.moveTo(PV[j][0], PV[j][1])); tx.closePath();
    }
    const rule = cut ? 'evenodd' : 'nonzero';
    if (i === 0 || i === hiFace) {
      tx.globalAlpha = .55; tx.fillStyle = i === 0 ? C.accent : C['accent-2']; tx.fill(rule); tx.globalAlpha = 1;
      tx.strokeStyle = i === 0 ? C.accent : C['accent-2']; tx.lineWidth = 1.5; tx.stroke();
    } else {
      tx.fillStyle = cut ? C.sheet : C.face3d; if (cut) tx.globalAlpha = .55;
      tx.fill(rule); tx.globalAlpha = 1; tx.strokeStyle = C['face3d-edge']; tx.lineWidth = .7; tx.stroke();
    }
  }
  if (sel >= 0) {
    const to3 = faceFrame(p), c = p.contacts[sel], a = P(to3(c.a)), b = P(to3(c.b));
    tx.strokeStyle = KIND_COLOR(c.kind); tx.lineWidth = 3; tx.lineCap = 'round';
    tx.beginPath(); tx.moveTo(a[0], a[1]); tx.lineTo(b[0], b[1]); tx.stroke();
  }
}
let rot = null;
tc.addEventListener('pointerdown', e => { rot = { x: e.clientX, y: e.clientY, yaw: state.yaw, pitch: state.pitch }; tc.setPointerCapture(e.pointerId); });
tc.addEventListener('pointermove', e => {
  if (!rot) return;
  state.yaw = rot.yaw + (e.clientX - rot.x) * 0.01;
  state.pitch = Math.max(-1.5, Math.min(1.5, rot.pitch + (e.clientY - rot.y) * 0.01));
  draw3D();
});
tc.addEventListener('pointerup', () => { rot = null; });

/* ---------- piece designer ---------- */
// The cut piece = face (non-zero fill) + a fillet bridge in a gap at each pinch
// − halving slots. Every copy is placed by the chosen symmetry group, so checking
// this one piece against the others covers the whole model.
const PC = window.polygonClipping;
const isLeft = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (p[0] - a[0]) * (b[1] - a[1]);
function wn(p, Q) {
  let w = 0;
  for (let i = 0, n = Q.length; i < n; i++) {
    const a = Q[i], b = Q[(i + 1) % n];
    if (a[1] <= p[1]) { if (b[1] > p[1] && isLeft(a, b, p) > 0) w++; }
    else if (b[1] <= p[1] && isLeft(a, b, p) < 0) w--;
  }
  return w;
}
function inRing(p, R) {
  let inside = false;
  for (let i = 0, j = R.length - 1; i < R.length; j = i++) {
    const a = R[i], b = R[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
const inMP = (p, mp) => mp.some(poly => inRing(p, poly[0]) && !poly.slice(1).some(h => inRing(p, h)));
const segDist = (p, a, b) => {
  const vx = b[0] - a[0], vy = b[1] - a[1], L = vx * vx + vy * vy || 1;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / L));
  return Math.hypot(p[0] - a[0] - t * vx, p[1] - a[1] - t * vy);
};
const mul = (R, v) => [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]];
const mulT = (R, v) => [R[0] * v[0] + R[3] * v[1] + R[6] * v[2], R[1] * v[0] + R[4] * v[1] + R[7] * v[2], R[2] * v[0] + R[5] * v[1] + R[8] * v[2]];

// empty wedges beside a pinch, between the edges that pass through it
function gapsAt(p, X) {
  const Q = p.face, rays = [];
  for (let i = 0; i < Q.length; i++) {
    const a = Q[i], b = Q[(i + 1) % Q.length], L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
    if (Math.abs(isLeft(a, b, X)) / Math.sqrt(L2) > 1e-4) continue;
    const t = ((X[0] - a[0]) * (b[0] - a[0]) + (X[1] - a[1]) * (b[1] - a[1])) / L2;
    for (const [q, ok] of [[a, t > 1e-6], [b, t < 1 - 1e-6]])
      if (ok) rays.push({ ang: Math.atan2(q[1] - X[1], q[0] - X[0]), len: Math.hypot(q[0] - X[0], q[1] - X[1]) });
  }
  rays.sort((r, s) => r.ang - s.ang);
  const gaps = [];
  rays.forEach((r1, i) => {
    const r2 = rays[(i + 1) % rays.length];
    const a2 = r2.ang + (i === rays.length - 1 ? 2 * Math.PI : 0), alpha = a2 - r1.ang;
    if (alpha < 1e-4 || alpha > Math.PI - 1e-4) return;
    const mid = (r1.ang + a2) / 2;
    if (wn([X[0] + 1e-5 * Math.cos(mid), X[1] + 1e-5 * Math.sin(mid)], Q) !== 0) return;
    gaps.push({ a1: r1.ang, a2, alpha, mid, maxL: Math.min(r1.len, r2.len) });
  });
  return gaps;
}

const cfgKey = () => `piece.${state.poly.name}.${state.poly.designs[state.design].name}`;
function loadCfg() {
  const p = state.poly;
  state.gaps = p.crossings.map(X => gapsAt(p, X));
  // reach per gap (fraction of the shorter edge beside it); start by bridging the widest gap
  const cfg = { bridges: state.gaps.map(g => {
    let best = -1; g.forEach((q, j) => { if (best < 0 || q.alpha > g[best].alpha) best = j; });
    return g.map((_, j) => (j === best ? 0.35 : 0));
  }), styles: state.gaps.map(g => g.map(() => 'curve')), slots: {}, clear: 0.2 };
  const saved = store.get(cfgKey(), null);
  if (saved && Array.isArray(saved.bridges) && saved.bridges.length === cfg.bridges.length && saved.bridges.every((b, k) => Array.isArray(b) && b.length === cfg.bridges[k].length)) Object.assign(cfg, saved, { styles: saved.styles || cfg.styles });
  state.cfg = cfg;
}
const saveCfg = () => store.set(cfgKey(), state.cfg);

const bridgeRings = () => state.cfg.bridges.flatMap((b, k) => b.map((reach, j) => filletRing(k, j, reach))).filter(Boolean);
// either bridge shape scales about the pinch as reach grows, so reach 1 bounds every smaller one
function filletRing(k, j, reach) {
  const g = state.gaps[k][j];
  if (!g || reach <= 0) return null;
  if ((state.cfg.styles?.[k]?.[j] || 'curve') === 'straight') {
    // straight edge across the gap between the two points at distance L along the edges
    const X = state.poly.crossings[k], L = reach * g.maxL, tuck = 0.5 * Math.PI / 180;
    const out = (a, r) => [X[0] + r * Math.cos(a), X[1] + r * Math.sin(a)];
    return [X, out(g.a1 - tuck, L * 0.98), out(g.a1, L), out(g.a2, L), out(g.a2 + tuck, L * 0.98), X];
  }
  const X = state.poly.crossings[k], L = reach * g.maxL, h = g.alpha / 2;
  const rho = L * Math.tan(h), d = rho / Math.sin(h);
  const C = [X[0] + d * Math.cos(g.mid), X[1] + d * Math.sin(g.mid)];
  const T1 = [X[0] + L * Math.cos(g.a1), X[1] + L * Math.sin(g.a1)];
  const T2 = [X[0] + L * Math.cos(g.a2), X[1] + L * Math.sin(g.a2)];
  const s = Math.atan2(T1[1] - C[1], T1[0] - C[0]);
  let de = Math.atan2(T2[1] - C[1], T2[0] - C[0]) - s;
  while (de <= -Math.PI) de += 2 * Math.PI;
  while (de > Math.PI) de -= 2 * Math.PI;
  // the sides run along the lobe edges; tuck them 0.5° into the lobes so the union fuses
  const tuck = 0.5 * Math.PI / 180, out = (a, r) => [X[0] + r * Math.cos(a), X[1] + r * Math.sin(a)];
  const ring = [X, out(g.a1 - tuck, L * 0.98), T1];
  for (let j = 1; j < 32; j++) { const a = s + de * j / 32; ring.push([C[0] + rho * Math.cos(a), C[1] + rho * Math.sin(a)]); }
  ring.push(T2, out(g.a2 + tuck, L * 0.98), X);
  return ring;
}

// which end line i is cut from, and where the two halves meet (fraction from end A)
function slotOf(i) {
  const p = state.poly, D = p.designs[state.design], c = p.contacts[i];
  if (c.kind !== 'cross' || D.slot[i] == null) return null;
  const seed = D.seed[i], cf = state.cfg.slots[seed] || {}, fixed = D.splitFixed.includes(seed);
  const e = D.slot[i] ^ (cf.flip && D.slotFree[seed] ? 1 : 0);
  let u = fixed ? 0.5 : (cf.u ?? 0.5);
  if (D.srev[i]) u = 1 - u;
  return { e, u, fixed, seed, free: D.slotFree[seed], conflict: D.conflictSeeds.includes(seed) };
}
function slotRing(i, t, clear, solid) {
  const s = slotOf(i); if (!s || s.conflict) return null;
  const c = state.poly.contacts[i], A = c.a, B = c.b, E = s.e ? B : A;
  const P = [A[0] + s.u * (B[0] - A[0]), A[1] + s.u * (B[1] - A[1])];
  let dx = P[0] - E[0], dy = P[1] - E[1];
  const L = Math.hypot(dx, dy); if (L < 1e-9) return null;
  dx /= L; dy /= L;
  const W = t / Math.tan(c.theta * Math.PI / 360) + clear;
  // a bridge can add material past the face's edge: carry the slot on until it
  // leaves the actual outline, so it stays open and can slide onto the other piece
  let run = 0;
  if (solid) {
    const stepL = Math.max(t / 8, 1e-4);
    for (let s = stepL; s < 2; s += stepL) {
      if (!inMP([E[0] - dx * s, E[1] - dy * s], solid)) break;
      run = s;
    }
  }
  const ext = run + W * 0.25 + clear;
  const f = [E[0] - dx * ext, E[1] - dy * ext], to = [P[0] + dx * clear / 2, P[1] + dy * clear / 2];
  const nx = -dy * W / 2, ny = dx * W / 2;
  return [[f[0] + nx, f[1] + ny], [to[0] + nx, to[1] + ny], [to[0] - nx, to[1] - ny], [f[0] - nx, f[1] - ny], [f[0] + nx, f[1] + ny]];
}

// Make room for every other piece's bridges. Another piece G meets this piece's
// plane along a line; at height z inside this sheet, the points that are also
// inside G's sheet form a strip along that line, and a point there belongs to G's
// bridge when its projection onto G's plane lands in the bridge. Sampling z
// through the thickness and taking the union gives the region to cut. Every piece
// gets the same cut, so each bridge always finds its notch.
function notchRings(t, clear) {
  const p = state.poly, D = p.designs[state.design], { c, u, v, n } = p.frame, out = [];
  const bridges = bridgeRings();
  if (!bridges.length) return out;
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const lift = q => [c[0] + q[0] * u[0] + q[1] * v[0], c[1] + q[0] * u[1] + q[1] * v[1], c[2] + q[0] * u[2] + q[1] * v[2]];
  const flat = P => { const w = [P[0] - c[0], P[1] - c[1], P[2] - c[2]]; return [dot(w, u), dot(w, v)]; };
  const zs = [-0.5, -0.33, -0.17, 0, 0.17, 0.33, 0.5].map(f => f * t);
  D.place.forEach((R, g) => {
    if (!g) return;
    const nG = mul(R, n), cG = mul(R, c);
    let dir = cross(n, nG); const sn = Math.hypot(...dir);
    if (sn < 1e-6) return;
    dir = dir.map(x => x / sn);
    // a point on both planes: in this plane, step from c towards G's plane
    const wF = cross(dir, n), hF = dot([cG[0] - c[0], cG[1] - c[1], cG[2] - c[2]], nG) / dot(wF, nG);
    const a3 = [c[0] + hF * wF[0], c[1] + hF * wF[1], c[2] + hF * wF[2]];
    const wG = cross(dir, nG), alpha = dot(wF, wG), beta = dot(n, wG), delta = dot(wF, nG), gamma = dot(n, nG);
    const al = Math.abs(alpha) < 1e-3 ? Math.sign(alpha || 1) * 1e-3 : alpha;
    for (const br of bridges) {
      const P3 = br.map(q => mul(R, lift(q)));
      const h = P3.map(P => dot([P[0] - c[0], P[1] - c[1], P[2] - c[2]], n));
      if (Math.min(...h) > t / 2 + clear || Math.max(...h) < -t / 2 - clear) continue;
      const se = P3.map(P => { const w = [P[0] - a3[0], P[1] - a3[1], P[2] - a3[2]]; return [dot(w, dir), dot(w, wG)]; });
      const s0 = Math.min(...se.map(q => q[0])) - clear, s1 = Math.max(...se.map(q => q[0])) + clear;
      const toF = (s, d) => flat([a3[0] + s * dir[0] + d * wF[0], a3[1] + s * dir[1] + d * wF[1], a3[2] + s * dir[2] + d * wF[2]]);
      for (const z of zs) {
        // inside G's sheet: |d·delta + z·gamma| <= t/2 (+ clearance)
        if (Math.abs(delta) < 1e-9) continue;
        const da = (-(t / 2 + clear) - z * gamma) / delta, db = ((t / 2 + clear) - z * gamma) / delta;
        const lo = Math.min(da, db), hi = Math.max(da, db);
        const strip = [toF(s0, lo), toF(s1, lo), toF(s1, hi), toF(s0, hi), toF(s0, lo)];
        const ring = se.map(([s, e]) => toF(s, (e - z * beta) / al));
        try {
          const cut = PC.intersection([ring], [strip]);
          for (const poly of cut) out.push(poly[0]);
        } catch (err) { /* degenerate sliver */ }
      }
    }
  });
  return out;
}

function buildPiece() {
  const p = state.poly, m = mmPerUnit();
  const t = (+$('thick').value || 3) / m, clear = (+state.cfg.clear || 0) / m;
  const ring = r => [...r, r[0]];
  let mp;
  try {
    mp = PC.union([ring(p.face)], ...bridgeRings().map(r => [r]));
    const solid = mp;
    const cuts = [...p.contacts.map((_, i) => slotRing(i, t, clear, solid)).filter(Boolean), ...notchRings(t, clear)].map(r => [r]);
    if (cuts.length) mp = PC.difference(mp, ...cuts);
  } catch (err) {
    mp = [[ring(p.face)]];
  }
  const xs = mp.flatMap(poly => poly[0].map(q => q[0])), ys = mp.flatMap(poly => poly[0].map(q => q[1]));
  state.piece = { mp, t, bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
  state.collStale = true;
  scheduleCollisions();
}

let collTimer = 0;
function scheduleCollisions() {
  clearTimeout(collTimer);
  collTimer = setTimeout(() => { state.coll = computeCollisions(); state.collStale = false; renderPieceCard(); drawFace(); draw3D(); solidBuild(); }, 150);
}
function computeCollisions() {
  const p = state.poly, D = p.designs[state.design], pc = state.piece;
  if (!pc) return null;
  const { c, u, v, n } = p.frame, t = pc.t, [x0, y0, x1, y1] = pc.bbox, m = mmPerUnit();
  const step = Math.max(x1 - x0, y1 - y0) / 150;
  const others = D.place.map((R, g) => g ? { g, R, cg: mul(R, c), ng: mul(R, n) } : null).filter(Boolean);
  // overlap hugging a shared edge is the fold itself: at most (t/2)·tan(θ/2) wide
  const seams = {};
  // two sheets meeting at an edge with an angle φ between them overlap up to
  // (t/2)/tan(φ/2) from it: a sliver when they open out, several mm when they fold back
  p.contacts.forEach(k => { if (k.kind === 'edge') (seams[k.g] ||= []).push({ a: k.a, b: k.b, sharp: k.fold < 90, w: t / 2 / Math.tan(k.fold * Math.PI / 360) + step, notch: t / 2 / Math.tan(k.theta * Math.PI / 360) + step }); });
  // corners and pinches are where several pieces meet at one point: crowded by nature
  const near = (q, r) => p.face.some(V => Math.hypot(q[0] - V[0], q[1] - V[1]) < r) || p.crossings.some(X => Math.hypot(q[0] - X[0], q[1] - X[1]) < 0.75 * r);
  // which other piece (if any) occupies the point (x, y) of this piece's slab
  const probe = (x, y) => {
    for (const z of [-0.45 * t, 0, 0.45 * t]) {
      const P = [c[0] + x * u[0] + y * v[0] + z * n[0], c[1] + x * u[1] + y * v[1] + z * n[1], c[2] + x * u[2] + y * v[2] + z * n[2]];
      for (const o of others) {
        const dz = (P[0] - o.cg[0]) * o.ng[0] + (P[1] - o.cg[1]) * o.ng[1] + (P[2] - o.cg[2]) * o.ng[2];
        if (Math.abs(dz) >= t / 2) continue;
        const Q = mulT(o.R, P), d = [Q[0] - c[0], Q[1] - c[1], Q[2] - c[2]];
        if (inMP([d[0] * u[0] + d[1] * u[1] + d[2] * u[2], d[0] * v[0] + d[1] * v[1] + d[2] * v[2]], pc.mp)) return o.g;
      }
    }
    return -1;
  };
  const seamAt = (q, g) => { const s = (seams[g] || []).find(s => segDist(q, s.a, s.b) < s.w); return s ? (s.sharp ? 3 : 1) : 0; };
  const notchable = (q, g) => (seams[g] || []).some(s => segDist(q, s.a, s.b) < s.notch);
  // kinds: 0 collision · 1 edge fold · 2 crowded corner or pinch · 3 sharp edge
  const cells = [], touched = new Set(), count = [0, 0, 0, 0];
  for (let y = y0 + step / 2; y < y1; y += step) for (let x = x0 + step / 2; x < x1; x += step) {
    if (!inMP([x, y], pc.mp)) continue;
    const hit = probe(x, y);
    if (hit < 0) continue;
    const kind = seamAt([x, y], hit) || (near([x, y], 2 * t) ? 2 : 0);
    cells.push([x, y, kind, hit]); count[kind]++;
    if (kind === 0) touched.add(hit);
  }
  // how far each gap's bridge can reach before it runs into another piece:
  // sample the largest fillet; a point at distance r along a ray whose fillet
  // boundary is at R is first covered at reach r / R
  const free = p.crossings.map((X, k) => state.gaps[k].map((g, j) => {
    const ring = filletRing(k, j, 1);
    let lim = 1;
    for (let ri = 0; ri <= 40; ri++) {
      const phi = g.a1 + 0.02 * g.alpha + 0.96 * g.alpha * ri / 40, dir = [Math.cos(phi), Math.sin(phi)];
      let R = 0;  // boundary of the largest fillet along this ray
      for (let s = 0; s <= 1.0001; s += 0.01) if (inRing([X[0] + dir[0] * s * g.maxL * 1.5, X[1] + dir[1] * s * g.maxL * 1.5], ring)) R = s * g.maxL * 1.5;
      for (let si = 1; si <= 30; si++) {
        const r = R * si / 30;
        if (r < 1.5 * t || r / R >= lim) continue;
        const q = [X[0] + dir[0] * r, X[1] + dir[1] * r], hit = probe(q[0], q[1]);
        if (hit >= 0 && !notchable(q, hit)) { lim = r / R; break; }
      }
    }
    return lim;
  }));
  const a = (step * m) ** 2;
  return { cells, step, clash: count[0] * a, seam: count[1] * a, corner: count[2] * a, sharp: count[3] * a, pieces: touched.size, free };
}

function pieceSVG() {
  const p = state.poly, D = p.designs[state.design], m = mmPerUnit(), { mp, bbox } = state.piece, pad = 2;
  const [x0, , , y1] = bbox, W = (bbox[2] - bbox[0]) * m + 2 * pad, H = (bbox[3] - bbox[1]) * m + 2 * pad;
  const P = q => `${((q[0] - x0) * m + pad).toFixed(3)} ${((y1 - q[1]) * m + pad).toFixed(3)}`;
  const d = mp.map(poly => poly.map(r => 'M' + r.slice(0, -1).map(P).join(' L') + ' Z').join(' ')).join(' ');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W.toFixed(2)}mm" height="${H.toFixed(2)}mm" viewBox="0 0 ${W.toFixed(3)} ${H.toFixed(3)}">
<!-- ${p.name}, ${D.name} design: cut ${p.nfaces} copies. Sheet ${$('thick').value} mm, model diameter ${$('diam').value} mm, slot clearance ${state.cfg.clear} mm -->
<path d="${d}" fill="none" stroke="#ff0000" stroke-width="0.1" fill-rule="evenodd"/>
</svg>`;
}

function renderPieceCard() {
  const p = state.poly, card = $('pieceCard'), status = $('pieceStatus');
  card.hidden = status.hidden = state.stage !== 3;
  if (card.hidden || !state.piece) return;
  const m = mmPerUnit(), parts = state.piece.mp.length, co = state.coll;
  status.classList.toggle('stale', !!state.collStale);
  status.innerHTML = `
    <span class="${parts === 1 ? '' : 'bad'}"><i></i>${parts === 1 ? 'One piece' : `${parts} parts · loose bits shaded`}</span>
    ${co ? `<span class="${co.clash > 0.5 ? 'bad' : ''}"><i></i>${co.clash > 0.5 ? `Hits ${co.pieces} piece${co.pieces > 1 ? 's' : ''} · ${fmt(co.clash, 0)} mm²` : 'No collisions'}</span>
    ${co.sharp > 0.5 ? `<span class="sharp"><i></i>Sharp edges overlap · ${fmt(co.sharp, 0)} mm²</span>` : ''}
    <span class="note">edge folds ${fmt(co.seam, 0)} mm² · corners ${fmt(co.corner, 0)} mm²</span>` : ''}`;
  const box = $('bridges');
  if (!p.crossings.length) { box.innerHTML = '<p class="empty">This face does not cross itself, so it needs no bridges.</p>'; return; }
  if (box.dataset.for !== p.name + state.design) {
    box.dataset.for = p.name + state.design;
    box.innerHTML = p.crossings.map((X, k) => {
      const g = state.gaps[k];
      return `<div class="bridge"><div class="bhead"><b>Pinch ${k + 1}</b></div>
        ${g.length ? g.map((q, j) => `<div class="bhead"><label for="reach-${k}-${j}">Gap ${j + 1} · ${fmt(q.alpha * 180 / Math.PI, 0)}° wide</label>
        <span class="seg" role="group" aria-label="Bridge shape, gap ${j + 1}">${['curve', 'straight'].map(st => `<button id="style-${k}-${j}-${st}" data-k="${k}" data-j="${j}" data-style="${st}" aria-pressed="${(state.cfg.styles[k][j] || 'curve') === st}">${st === 'curve' ? 'Curve' : 'Straight'}</button>`).join('')}</span></div>
        <input type="range" id="reach-${k}-${j}" data-k="${k}" data-j="${j}" min="0" max="1" step="0.01" value="${state.cfg.bridges[k][j]}">
        <output class="reach" id="reachOut-${k}-${j}" for="reach-${k}-${j}"></output>`).join('')
        : '<p class="empty">No open gap here to bridge.</p>'}</div>`;
    }).join('');
    box.querySelectorAll('input[type=range]').forEach(r => r.oninput = () => {
      state.cfg.bridges[+r.dataset.k][+r.dataset.j] = +r.value; saveCfg(); buildPiece(); renderPieceCard(); drawFace(); draw3D();
    });
    box.querySelectorAll('button[data-style]').forEach(b => b.onclick = () => {
      state.cfg.styles[+b.dataset.k][+b.dataset.j] = b.dataset.style;
      box.dataset.for = ''; saveCfg(); buildPiece(); renderPieceCard(); drawFace(); draw3D();
    });
  }
  p.crossings.forEach((X, k) => state.gaps[k].forEach((g, j) => {
    const o = $(`reachOut-${k}-${j}`); if (!o) return;
    const reach = state.cfg.bridges[k][j], lim = co && co.free ? co.free[k][j] : null;
    o.textContent = (reach > 0 ? `reach ${fmt(reach * g.maxL * m)} mm` : 'no bridge')
      + (lim == null ? '' : lim >= 1 ? ' · clear all the way' : ` · clear to ${fmt(lim * g.maxL * m)} mm`);
    o.classList.toggle('over', lim != null && reach > lim + 1e-6);
  }));
}

function slotControls(i) {
  const s = slotOf(i), c = state.poly.contacts[i], m = mmPerUnit();
  if (!s) return '';
  if (s.conflict) return '<p class="empty">No consistent slot under this symmetry; this joint is left uncut.</p>';
  const L = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]) * m, mine = (s.e ? 1 - s.u : s.u) * L;
  return `<div class="slotctl">
    <div class="bhead"><span>Cut from</span><span class="seg" role="group" aria-label="Slot start">
      <button id="end-0" data-e="0" aria-pressed="${s.e === 0}" ${s.free || s.e === 0 ? '' : 'disabled'}>End A</button>
      <button id="end-1" data-e="1" aria-pressed="${s.e === 1}" ${s.free || s.e === 1 ? '' : 'disabled'}>End B</button></span></div>
    <label for="split">Split point <output>${fmt(mine)} of ${fmt(L)} mm cut here</output></label>
    <input type="range" id="split" min="0.05" max="0.95" step="0.01" value="${s.u}" ${s.fixed ? 'disabled' : ''}>
    <p class="empty">${s.fixed ? 'A half-turn swaps the two pieces along this line, so the split has to stay in the middle. '
      : ''}${s.free ? '' : 'Only one end lies on this piece’s edge, so the slot must start there. '}Changes apply to every copy of this joint.</p></div>`;
}
function wireSlotControls(i) {
  const s = slotOf(i); if (!s) return;
  const D = state.poly.designs[state.design], cf = (state.cfg.slots[s.seed] ||= {});
  document.querySelectorAll('.slotctl .seg button').forEach(b => b.onclick = () => {
    if (+b.dataset.e !== s.e) cf.flip = !cf.flip;
    saveCfg(); buildPiece(); renderSel(); renderPieceCard(); drawFace(); draw3D();
  });
  const r = $('split');
  if (r) r.oninput = () => {
    cf.u = D.srev[i] ? 1 - +r.value : +r.value;
    saveCfg(); buildPiece(); renderPieceCard(); drawFace(); draw3D();
    const c = state.poly.contacts[i], m = mmPerUnit(), ss = slotOf(i), L = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]) * m;
    r.previousElementSibling.querySelector('output').textContent = `${fmt((ss.e ? 1 - ss.u : ss.u) * L)} of ${fmt(L)} mm cut here`;
  };
}

function drawPieceLayer() {
  const p = state.poly, pc = state.piece; if (!pc) return;
  // original outline, so the exact corners stay visible
  fx.save(); fx.setLineDash([3, 3]); fx.strokeStyle = C.trace; fx.lineWidth = 1;
  fx.beginPath(); p.face.forEach((v, i) => { const [x, y] = S(v); i ? fx.lineTo(x, y) : fx.moveTo(x, y); }); fx.closePath(); fx.stroke(); fx.restore();
  fx.beginPath();
  for (const poly of pc.mp) for (const r of poly) r.forEach((q, i) => { const [x, y] = S(q); i ? fx.lineTo(x, y) : fx.moveTo(x, y); });
  fx.fillStyle = C.sheet; fx.fill('evenodd');
  fx.strokeStyle = C.cut; fx.lineWidth = 1.2; fx.lineJoin = 'round'; fx.stroke();
  if (pc.mp.length > 1) {
    const area = r => Math.abs(r.reduce((s, q, i) => i ? s + r[i - 1][0] * q[1] - q[0] * r[i - 1][1] : 0, 0));
    const main = pc.mp.reduce((b, poly, i) => area(poly[0]) > area(pc.mp[b][0]) ? i : b, 0);
    fx.save(); fx.fillStyle = C.cut; fx.globalAlpha = .35;
    pc.mp.forEach((poly, i) => {
      if (i === main) return;
      fx.beginPath(); for (const r of poly) r.forEach((q, k) => { const [x, y] = S(q); k ? fx.lineTo(x, y) : fx.moveTo(x, y); }); fx.fill('evenodd');
    });
    fx.restore();
  }
  const co = state.coll;
  if (co) {
    const sz = Math.max(1.5, co.step * state.view.s);
    for (const [x, y, k] of co.cells) {
      fx.fillStyle = k === 1 ? C.score : k === 2 ? C.rim : k === 3 ? C['accent-2'] : C.cut; fx.globalAlpha = (k === 1 || k === 2 ? .45 : .75) * (state.collStale ? .4 : 1);
      const [sx, sy] = S([x, y]); fx.fillRect(sx - sz / 2, sy - sz / 2, sz, sz);
    }
    fx.globalAlpha = 1;
  }
  // dashed outline: how far each gap's bridge can go before touching another piece
  if (co && co.free) {
    fx.save(); fx.setLineDash([4, 3]); fx.strokeStyle = C.accent; fx.lineWidth = 1.5;
    p.crossings.forEach((X, k) => state.gaps[k].forEach((g, j) => {
      const r = filletRing(k, j, co.free[k][j]); if (!r) return;
      fx.beginPath(); r.forEach((q, i) => { const [x, y] = S(q); i ? fx.lineTo(x, y) : fx.moveTo(x, y); }); fx.stroke();
    }));
    fx.restore();
  }
  // pinch labels
  fx.font = '600 11px "IBM Plex Mono", ui-monospace, monospace'; fx.fillStyle = C.fg; fx.textAlign = 'left'; fx.textBaseline = 'middle';
  p.crossings.forEach((X, k) => { const [sx, sy] = S(X); fx.fillText(String(k + 1), sx + 8, sy - 8); });
}

/* ---------- solid 3D view ---------- */
// Every copy of the cut piece as a slab of the real sheet thickness, in millimetres,
// placed by the chosen symmetry group. WebGL depth testing shows exactly where slabs
// pass through each other; the collision marks from the thickness check sit on this
// piece's two faces.
const solid = { on: false, ok: null, yaw: 0.7, pitch: 0.35, zoom: 1, pan: [0, 0, 0], show: 'all', xray: false };
const placement = (D, g) => (g ? D.place[g] : [1, 0, 0, 0, 1, 0, 0, 0, 1]);
function solidInit() {
  if (solid.ok !== null) return solid.ok;
  try {
    solid.renderer = new THREE.WebGLRenderer({ canvas: $('solid'), antialias: true, alpha: true });
    solid.renderer.setPixelRatio(window.devicePixelRatio || 1);
  } catch (err) {
    solid.ok = false;
    $('solidMsg').hidden = false;
    return false;
  }
  solid.scene = new THREE.Scene();
  solid.camera = new THREE.PerspectiveCamera(30, 1, 1, 100000);
  solid.scene.add(new THREE.HemisphereLight(0xffffff, 0x404840, 1.2));
  const key = new THREE.DirectionalLight(0xffffff, 1.5);
  key.position.set(0.6, 0.8, 1);
  solid.camera.add(key);
  solid.scene.add(solid.camera);
  solid.group = new THREE.Group();
  solid.scene.add(solid.group);
  const cv = $('solid');
  let drag = null;
  cv.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, yaw: solid.yaw, pitch: solid.pitch, pan: solid.pan.slice(), panning: e.shiftKey || e.button === 2 }; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', e => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (drag.panning) {
      // move the target in the camera's screen plane
      const cam = solid.camera, k = solid.radius * 2.2 * solid.zoom / cv.clientHeight;
      const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
      solid.pan = [0, 1, 2].map(i => drag.pan[i] - (right.getComponent(i) * dx - up.getComponent(i) * dy) * k);
    } else {
      solid.yaw = drag.yaw - dx * 0.008;
      solid.pitch = Math.max(-1.5, Math.min(1.5, drag.pitch + dy * 0.008));
    }
    solidRender();
  });
  cv.addEventListener('pointerup', () => { drag = null; });
  cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('wheel', e => { e.preventDefault(); solid.zoom = Math.max(0.05, Math.min(4, solid.zoom * Math.exp(e.deltaY * 0.0012))); solidRender(); }, { passive: false });
  cv.addEventListener('dblclick', () => { solid.zoom = 1; solid.pan = [0, 0, 0]; solidRender(); });
  solid.ok = true;
  return true;
}

function solidBuild() {
  if (!solid.on || !solidInit() || !state.piece) return;
  const p = state.poly, D = p.designs[state.design], m = mmPerUnit(), t = state.piece.t * m, fr = p.frame, co = state.coll;
  for (const o of [...solid.group.children]) { solid.group.remove(o); }
  for (const r of solid.disposables || []) r.dispose();
  // the piece outline (with holes) in millimetres, extruded through the sheet
  const shapes = state.piece.mp.map(poly => {
    const sh = new THREE.Shape(poly[0].slice(0, -1).map(q => new THREE.Vector2(q[0] * m, q[1] * m)));
    for (const h of poly.slice(1)) sh.holes.push(new THREE.Path(h.slice(0, -1).map(q => new THREE.Vector2(q[0] * m, q[1] * m))));
    return sh;
  });
  const geo = new THREE.ExtrudeGeometry(shapes, { depth: t, bevelEnabled: false, curveSegments: 1 });
  geo.translate(0, 0, -t / 2);
  const edges = new THREE.EdgesGeometry(geo, 25);
  // pieces this one collides with, and pieces it meets at all
  // red: pieces this one collides with; purple: neighbours overlapping it along a sharp edge
  const cells = co ? co.cells : [];
  const hits = new Set(cells.filter(c => c[2] === 0).map(c => c[3]));
  const sharp = new Set(cells.filter(c => c[2] === 3).map(c => c[3]));
  const touch = new Set([...hits, ...sharp, ...p.contacts.map(c => c.g)]);
  const keep = g => g === 0 || solid.show === 'all' || (solid.show === 'touch' ? touch.has(g) : hits.has(g) || sharp.has(g));
  const op = solid.xray ? { transparent: true, opacity: 0.28, depthWrite: false } : {};
  const mat = color => new THREE.MeshStandardMaterial({ color: new THREE.Color(color), roughness: 0.8, metalness: 0, side: THREE.DoubleSide, ...op });
  // plywood in both themes: the solids are a physical preview, not UI chrome
  const mats = { base: mat('#d8c6a0'), self: mat(C.accent), hit: mat(C.cut), sharp: mat(C['accent-2']) };
  if (!solid.xray) mats.self.transparent = mats.self.depthWrite = true;
  const lineMat = new THREE.LineBasicMaterial({ color: new THREE.Color('#2a2418'), transparent: true, opacity: 0.45 });
  solid.disposables = [geo, edges, ...Object.values(mats), lineMat];
  D.place.forEach((_, g) => {
    if (!keep(g)) return;
    const R = placement(D, g), U = mul(R, fr.u), V = mul(R, fr.v), N = mul(R, fr.n), O = mul(R, fr.c).map(x => x * m);
    const M = new THREE.Matrix4().set(U[0], V[0], N[0], O[0], U[1], V[1], N[1], O[1], U[2], V[2], N[2], O[2], 0, 0, 0, 1);
    const material = g === 0 ? mats.self : hits.has(g) ? mats.hit : sharp.has(g) ? mats.sharp : mats.base;
    for (const obj of [new THREE.Mesh(geo, material), new THREE.LineSegments(edges, lineMat)]) {
      obj.matrixAutoUpdate = false;
      obj.matrix.copy(M);
      solid.group.add(obj);
    }
  });
  // collision marks on both faces of this piece: red collisions, purple sharp edges
  if (co) for (const [kind, color] of [[0, C.cut], [3, C['accent-2']]]) {
    const pts = [];
    for (const c of co.cells) if (c[2] === kind) for (const z of [t / 2 + 0.05, -t / 2 - 0.05]) {
      const P = [fr.c[0] * m + c[0] * m * fr.u[0] + c[1] * m * fr.v[0] + z * fr.n[0], fr.c[1] * m + c[0] * m * fr.u[1] + c[1] * m * fr.v[1] + z * fr.n[1], fr.c[2] * m + c[0] * m * fr.u[2] + c[1] * m * fr.v[2] + z * fr.n[2]];
      pts.push(...P);
    }
    if (!pts.length) continue;
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const pm = new THREE.PointsMaterial({ color: new THREE.Color(color), size: co.step * m * 1.1, sizeAttenuation: true, depthTest: !solid.xray });
    solid.disposables.push(pg, pm);
    solid.group.add(new THREE.Points(pg, pm));
  }
  solid.radius = m * 1.05;
  // centre on the canonical piece so its details fill the view
  solid.center = fr.c.map(x => x * m * 0.6);
  $('solidNote').textContent = `${solid.group.children.filter(o => o.isMesh).length} of ${p.nfaces} pieces · ${fmt(t, 1)} mm sheet`;
  solidRender();
}

function solidRender() {
  if (!solid.on || !solid.ok) return;
  const cv = $('solid'), w = cv.clientWidth, h = cv.clientHeight;
  if (!w || !h) return;
  solid.renderer.setSize(w, h, false);
  const cam = solid.camera, d = solid.radius * 4.2 * solid.zoom, ctr = solid.center.map((x, i) => x + solid.pan[i]);
  cam.aspect = w / h;
  cam.near = d / 100; cam.far = d * 10;
  cam.updateProjectionMatrix();
  cam.position.set(ctr[0] + d * Math.cos(solid.pitch) * Math.sin(solid.yaw), ctr[1] + d * Math.sin(solid.pitch), ctr[2] + d * Math.cos(solid.pitch) * Math.cos(solid.yaw));
  cam.lookAt(ctr[0], ctr[1], ctr[2]);
  solid.renderer.render(solid.scene, cam);
}

function setSolid(on) {
  solid.on = on;
  $('solidBtn').setAttribute('aria-pressed', String(on));
  $('face').hidden = on;
  $('solid').hidden = !on;
  $('solidCtl').hidden = !on;
  $('hint').textContent = on ? 'drag to orbit · scroll to zoom · shift-drag to pan · double-click to reset' : hintFor(state.stage);
  if (on) {
    // look straight at this piece first
    const n = state.poly.frame.n;
    solid.yaw = Math.atan2(n[0], n[2]); solid.pitch = Math.asin(Math.max(-1, Math.min(1, n[1]))) * 0.8; solid.zoom = 1; solid.pan = [0, 0, 0];
    solidBuild();
  } else drawFace();
}

/* ---------- wiring ---------- */
const hintFor = n => (n < 2 ? 'drag to pan · scroll to zoom · grid 10 mm' : n === 3 ? 'click a red line to edit its slot · drag to pan · scroll to zoom' : 'hover a line · click to pin · drag to pan · scroll to zoom');
function setStage(n) {
  state.stage = n; store.set('stage', n);
  document.querySelectorAll('.steps button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.stage === n)));
  if (!solid.on) $('hint').textContent = hintFor(n);
  if (n === 3 && !state.piece) buildPiece();
  renderPieceCard(); renderSel(); drawFace(); draw3D();
}
document.querySelectorAll('.steps button').forEach(b => b.onclick = () => setStage(+b.dataset.stage));
$('q').addEventListener('input', renderList);
$('onlyX').addEventListener('change', () => { store.set('onlyX', $('onlyX').checked); renderList(); });
$('sortX').addEventListener('change', () => { store.set('sortX', $('sortX').checked); renderList(); });
for (const id of ['xmin', 'xmax']) $(id).addEventListener('input', () => { store.set(id, $(id).value); renderList(); });
for (const id of ['diam', 'thick']) $(id).addEventListener('input', () => { store.set(id, $(id).value); buildPiece(); renderPiece(); renderPieceCard(); renderSel(); drawFace(); });
$('clear').addEventListener('input', () => { state.cfg.clear = +$('clear').value || 0; saveCfg(); buildPiece(); renderPieceCard(); drawFace(); });
$('copySvg').onclick = () => {
  const svg = pieceSVG(), out = $('svgOut');
  out.value = svg;
  navigator.clipboard.writeText(svg).then(() => { $('copied').textContent = 'Copied'; }, () => { out.hidden = false; out.select(); $('copied').textContent = 'Select and copy the text below'; });
};
$('showSvg').onclick = () => { const out = $('svgOut'); out.value = pieceSVG(); out.hidden = !out.hidden; $('showSvg').textContent = out.hidden ? 'Show SVG' : 'Hide SVG'; };

const repaint = () => { readColors(); if (state.poly) { renderChips(); drawFace(); draw3D(); solidBuild(); } };
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', repaint);
new MutationObserver(repaint).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
new ResizeObserver(() => { if (state.poly) { drawFace(); draw3D(); solidRender(); } }).observe(document.querySelector('.canvas-wrap'));
$('solidBtn').onclick = () => setSolid(!solid.on);
document.querySelectorAll('#solidShow button').forEach(b => b.onclick = () => {
  solid.show = b.dataset.show;
  document.querySelectorAll('#solidShow button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  solidBuild();
});
$('xray').onclick = () => { solid.xray = !solid.xray; $('xray').setAttribute('aria-pressed', String(solid.xray)); solidBuild(); };
window.addEventListener('hashchange', () => { const p = DATA.find(q => q.name === location.hash.slice(1)); if (p && p !== state.poly) select(p); });

readColors();
$('diam').value = store.get('diam', 200); $('thick').value = store.get('thick', 3);
$('onlyX').checked = store.get('onlyX', false);
$('sortX').checked = store.get('sortX', false);
$('xmin').value = store.get('xmin', ''); $('xmax').value = store.get('xmax', '');
if (!DATA.length) { $('list').innerHTML = '<p class="empty">The geometry file did not load. Run tools/build_data.py to create viewer/data.js.</p>'; return; }
const want = location.hash.slice(1) || store.get('poly', 'D-4');
select(DATA.find(q => q.name === want) || DATA.find(q => q.name === 'D-4') || DATA[0]);
setStage(store.get('stage', 0));

// handles for the test suite (tests/viewer.test.mjs)
window.__nfb = { DATA, state, select, setStage, loadCfg, buildPiece, computeCollisions, pieceSVG, slotOf, notchRings, gapsAt, setSolid, solid };
})();
