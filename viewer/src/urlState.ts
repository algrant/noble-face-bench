// Every choice in the address, so a design can be linked. Readable parts first,
// then the piece design (bridges, reliefs, slots, edges, windows, holes) as one
// compact base64url-encoded JSON parameter. A bare "#name" still opens a polyhedron.
import type { PieceConfig, Sheet } from './types';
import type { SolidShow, Stage } from './store';

export interface LinkState {
  name?: string;
  design?: string;
  stage?: Stage;
  sheet?: Partial<Sheet>;
  solid?: { on: boolean; show: SolidShow; xray: boolean };
  cfg?: PieceConfig;
  /** a full link describes the whole design; a bare name only picks the polyhedron */
  full?: boolean;
}

const round = (v: unknown): unknown =>
  typeof v === 'number' ? Math.round(v * 1e5) / 1e5 : Array.isArray(v) ? v.map(round) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, round(x)])) : v;

const toB64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64 = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), ch => ch.charCodeAt(0)));

export function encodeLink(s: LinkState): string {
  const q = new URLSearchParams();
  if (s.name) q.set('p', s.name);
  if (s.design) q.set('d', s.design);
  if (s.stage) q.set('step', String(s.stage + 1));
  if (s.sheet) q.set('sheet', [s.sheet.diam, s.sheet.thick, s.sheet.exact ?? 'middle', ...(s.sheet.bed ?? [])].join(','));
  if (s.solid?.on) q.set('view', ['solid', s.solid.show, s.solid.xray ? 'xray' : ''].filter(Boolean).join(','));
  if (s.cfg) q.set('cfg', toB64(JSON.stringify(round(s.cfg))));
  return '#' + q.toString().replace(/%2C/g, ',');
}

export function decodeLink(hash: string): LinkState {
  let h = hash.replace(/^#/, '');
  try { h = decodeURIComponent(h); } catch { /* a malformed address: read it as it is */ }
  if (!h) return {};
  if (!h.includes('=')) return { name: h };   // older links: just the polyhedron
  const q = new URLSearchParams(hash.replace(/^#/, '')), out: LinkState = { full: true };
  if (q.get('p')) out.name = q.get('p')!;
  if (q.get('d')) out.design = q.get('d')!;
  const step = Number(q.get('step'));
  if (step >= 1 && step <= 5) out.stage = (step - 1) as Stage;
  const sheet = q.get('sheet')?.split(',');
  if (sheet && sheet.length >= 2) {
    const [diam, thick, exact, bw, bh] = sheet;
    out.sheet = { diam: +diam || 200, thick: +thick || 3, exact: exact === 'inside' || exact === 'outside' ? exact : 'middle' };
    if (+bw > 0 && +bh > 0) out.sheet.bed = [+bw, +bh];
  }
  const view = q.get('view')?.split(',');
  if (view?.[0] === 'solid') out.solid = { on: true, show: (['all', 'touch', 'hit'].includes(view[1]) ? view[1] : 'all') as SolidShow, xray: view.includes('xray') };
  const cfg = q.get('cfg');
  if (cfg) { try { out.cfg = JSON.parse(fromB64(cfg)); } catch { /* a damaged link: ignore the design */ } }
  return out;
}
