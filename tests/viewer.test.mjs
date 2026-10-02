// Loads the real viewer (index.html + vendor + data.js + app.js) in jsdom and
// checks the piece designer. Run with `npm run test:js` (needs `npm run build`).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM, ResourceLoader } from 'jsdom';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const viewer = join(dirname(fileURLToPath(import.meta.url)), '..', 'viewer');

// load local scripts only; skip fonts and anything else on the network
class LocalOnly extends ResourceLoader {
  fetch(url, opts) { return url.startsWith('file:') ? super.fetch(url, opts) : null; }
}

let win, nfb;
const errors = [];

before(async () => {
  const dom = await JSDOM.fromFile(join(viewer, 'index.html'), {
    runScripts: 'dangerously', resources: new LocalOnly(), pretendToBeVisual: true,
    beforeParse(w) {
      // canvas drawing is not under test: give it a context that accepts every call
      const noop = new Proxy(function () {}, { get: (t, k) => (k === 'measureText' ? () => ({ width: 1 }) : noop), apply: () => noop, set: () => true });
      w.HTMLCanvasElement.prototype.getContext = () => noop;
      w.ResizeObserver = class { observe() {} };
      w.matchMedia = () => ({ matches: false, addEventListener() {} });
      w.Element.prototype.setPointerCapture = () => {};
      w.addEventListener('error', e => errors.push(e.message));
    },
  });
  win = dom.window;
  await new Promise(resolve => win.addEventListener('load', resolve));
  nfb = win.__nfb;
  assert.ok(nfb, 'app.js exposes window.__nfb');
  win.document.getElementById('thick').value = '3';
  win.document.getElementById('diam').value = '300';
});

const crossings = p => p.contacts.map((c, i) => (c.kind === 'cross' ? i : -1)).filter(i => i >= 0);

// set up a polyhedron's piece with the given bridges and return its checks
function piece(name, { design, style = 'curve', reach } = {}) {
  const p = nfb.DATA.find(q => q.name === name);
  nfb.select(p);
  if (design) { nfb.state.design = p.designs.findIndex(D => D.name === design); nfb.loadCfg(); }
  if (reach) nfb.state.cfg.bridges = reach.map(r => r.slice());
  nfb.state.cfg.styles = nfb.state.cfg.styles.map(s => s.map(() => style));
  nfb.buildPiece();
  return { p, parts: nfb.state.piece.mp.length, coll: nfb.computeCollisions() };
}

test('page loads without script errors and lists every polyhedron', () => {
  assert.deepEqual(errors, []);
  assert.equal(nfb.DATA.length, 148);
  assert.equal(win.document.querySelectorAll('#list .item').length, 148);
});

test('crossing filter narrows the list', () => {
  const d = win.document;
  d.getElementById('xmin').value = '0';
  d.getElementById('xmax').value = '5';
  d.getElementById('xmax').dispatchEvent(new win.Event('input'));
  const names = [...d.querySelectorAll('#list .item')].map(b => b.textContent.trim().split(/\s/)[0]);
  assert.ok(names.includes('sC-5.1') && names.includes('I-2'));
  assert.ok(!names.includes('ID-1'));
  d.getElementById('xmax').value = '';
  d.getElementById('xmax').dispatchEvent(new win.Event('input'));
});

test('sC-5.1 slots start from the ends the halving analysis gives', () => {
  const { p } = piece('sC-5.1');
  const x = crossings(p);
  assert.deepEqual(Array.from(x, i => nfb.slotOf(i).e), [1, 1, 0]);
  assert.equal(nfb.slotOf(x[2]).fixed, true, 'its own partner, so its split stays mid-line');
});

for (const style of ['curve', 'straight']) {
  test(`sC-5.1 with a ${style} bridge is one piece with no collisions`, () => {
    for (const r of [0.2, 0.35, 0.6, 0.9]) {
      const { parts, coll } = piece('sC-5.1', { style, reach: [[r, 0]] });
      assert.equal(parts, 1, `reach ${r}`);
      assert.ok(coll.clash < 1, `reach ${r}: ${coll.clash.toFixed(1)} mm² of collision`);
    }
  });
}

test('without a bridge the sC-5.1 flag comes loose', () => {
  assert.equal(piece('sC-5.1', { reach: [[0, 0]] }).parts, 2);
});

test('flipping a slot flips every copy of that joint', () => {
  const { p } = piece('ID-1', { design: 'I' });
  const D = p.designs[nfb.state.design];
  const seed = D.seed[crossings(p)[3]];
  const orbit = p.contacts.map((_, i) => i).filter(i => D.seed[i] === seed);
  const before = orbit.map(i => nfb.slotOf(i).e);
  nfb.state.cfg.slots[seed] = { flip: true };
  assert.deepEqual(orbit.map(i => nfb.slotOf(i).e), before.map(e => 1 - e));
  nfb.state.cfg.slots[seed] = {};
});

test('slot split point moves the cut along its line', () => {
  const { p } = piece('ID-1', { design: 'I' });
  const D = p.designs[nfb.state.design], i = crossings(p)[0], seed = D.seed[i];
  nfb.state.cfg.slots[seed] = { u: 0.3 };
  assert.equal(nfb.slotOf(i).u, D.srev[i] ? 0.7 : 0.3);
  nfb.state.cfg.slots[seed] = {};
});

test('SVG output is a millimetre-sized cut path', () => {
  piece('sC-5.1', { reach: [[0.35, 0]] });
  const svg = nfb.pieceSVG();
  assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="[\d.]+mm" height="[\d.]+mm"/);
  assert.equal((svg.match(/<path /g) || []).length, 1);
  assert.match(svg, /stroke="#ff0000"/);
});

test('piece checks update in place without moving the controls', async () => {
  const d = win.document;
  piece('sC-5.1', { reach: [[0.35, 0]] });
  nfb.setStage(3);
  await new Promise(r => setTimeout(r, 400));
  const status = d.getElementById('pieceStatus');
  assert.ok(status.closest('.canvas-wrap'), 'status sits over the canvas, not in the side panel');
  const before = status.children.length;
  const slider = d.getElementById('reach-0-0');
  slider.value = '0.6';
  slider.dispatchEvent(new win.Event('input'));
  assert.ok(status.classList.contains('stale'), 'old result stays, dimmed, while the check reruns');
  assert.equal(status.children.length, before);
  assert.doesNotMatch(d.getElementById('pieceCard').textContent, /Checking/);
  await new Promise(r => setTimeout(r, 400));
  assert.ok(!status.classList.contains('stale'));
  assert.match(status.textContent, /One piece/);
  nfb.setStage(0);
});

test('in the piece step, hovering does not replace the slot controls', () => {
  piece('sC-5.1');
  nfb.setStage(3);
  const [a, b] = crossings(nfb.state.poly);
  nfb.state.pin = a;
  nfb.state.hover = b;
  win.document.getElementById('s3').click();
  assert.match(win.document.getElementById('selBody').textContent, new RegExp(`Line\\s*${a + 1} of`));
  nfb.state.pin = -1;
  nfb.setStage(0);
});

test('solid 3D view toggles without script errors', () => {
  const d = win.document;
  piece('sC-6.1');
  nfb.setSolid(true);
  assert.equal(d.getElementById('face').hidden, true);
  assert.equal(d.getElementById('solidCtl').hidden, false);
  nfb.setSolid(false);
  assert.equal(d.getElementById('face').hidden, false);
  assert.deepEqual(errors, []);
});

test('sC-6.1 overlap along its sharp edge is reported as a sharp edge, not a collision', () => {
  const { coll } = piece('sC-6.1', { reach: [[0, 0.35]] });
  assert.ok(coll.sharp > 20, `sharp-edge overlap ${coll.sharp.toFixed(0)} mm²`);
  assert.ok(coll.clash < 1, `${coll.clash.toFixed(0)} mm² still counted as collision`);
});

test.todo('ID-1 bridges and notches keep the piece in one part');
