import { mmPerUnit, type Ctx, type Piece } from './piece';

/** The piece outline as a laser-cutter file: one red hairline path, in millimetres. */
export function pieceSVG(ctx: Ctx, piece: Piece): string {
  const { p, D, sheet, cfg } = ctx, m = mmPerUnit(sheet), { mp, bbox } = piece, pad = 2;
  const [x0, , , y1] = bbox, W = (bbox[2] - bbox[0]) * m + 2 * pad, H = (bbox[3] - bbox[1]) * m + 2 * pad;
  const P = (q: [number, number]) => `${((q[0] - x0) * m + pad).toFixed(3)} ${((y1 - q[1]) * m + pad).toFixed(3)}`;
  const d = mp.map(poly => poly.map(r => 'M' + r.slice(0, -1).map(P).join(' L') + ' Z').join(' ')).join(' ');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W.toFixed(2)}mm" height="${H.toFixed(2)}mm" viewBox="0 0 ${W.toFixed(3)} ${H.toFixed(3)}">
<!-- ${p.name}, ${D.name} design: cut ${p.nfaces} copies. Sheet ${sheet.thick} mm, model diameter ${sheet.diam} mm, slot clearance ${cfg.clear} mm -->
<path d="${d}" fill="none" stroke="#ff0000" stroke-width="0.1" fill-rule="evenodd"/>
</svg>`;
}
