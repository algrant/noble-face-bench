// Shapes of viewer/public/data.json, written by tools/build_data.py.
// All 2D coordinates are in the canonical face's own frame, in model units
// (circumradius 1); multiply by mmPerUnit(sheet) for millimetres.

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];
export type Ring = Vec2[];
export type Polygon = Ring[];
export type MultiPolygon = Polygon[];

/**
 * At one end of a contact line: whether each piece's material stops there (F, G),
 * or carries on along the line only as an edge (Fe, Ge), so a slot can run out
 * along that edge.
 */
export interface End { F: boolean; G: boolean; Fe?: boolean; Ge?: boolean }

export type ContactKind = 'cross' | 'edge' | 'rim';

/** Where another piece (face g) meets the canonical piece. */
export interface Contact {
  g: number;
  a: Vec2;
  b: Vec2;
  /** acute angle between the two planes, degrees */
  theta: number;
  kind: ContactKind;
  /** for shared edges: angle between the two pieces' material, degrees (< 90 folds back) */
  fold: number | null;
  ends: [End, End];
}

/** Where another face's plane crosses the canonical face. */
export interface Chord { g: number; a: Vec2; b: Vec2 }

/** Joint bookkeeping when the cut pattern only has to respect one symmetry subgroup. */
export interface Design {
  name: string;
  order: number;
  pieceSym: string;
  flipped: number;
  cutTypes: number;
  crossTypes: number;
  clashes: number;
  cls: number[];
  partner: (number | null)[];
  flip: (boolean | null)[];
  mirror: boolean[];
  /** default slot start per contact: 0 = end A, 1 = end B */
  slot: (0 | 1 | null)[];
  slotConflicts: number;
  seed: (number | null)[];
  srev: (0 | 1 | null)[];
  splitFixed: number[];
  conflictSeeds: number[];
  slotFree: boolean[];
  /** row-major 3x3 placing the canonical piece at each face */
  place: number[][];
}

export interface Frame { c: Vec3; u: Vec3; v: Vec3; n: Vec3 }

export interface Poly {
  name: string;
  dof: number;
  family: string;
  sides: number;
  nfaces: number;
  nverts: number;
  group: string;
  frame: Frame;
  designs: Design[];
  face: Vec2[];
  crossings: Vec2[];
  chords: Chord[];
  contacts: Contact[];
  V: Vec3[];
  F: number[][];
}

/**
 * A mortise on one kind of crossing. from/to are the hole's ends as fractions of
 * the crossing line, measured from end A of the orbit's seed line (they may run
 * past 0 and 1); default: the whole crossing plus the allowance at each end.
 */
export interface MortiseChoice { who?: 'rep' | 'partner'; from?: number; to?: number }

/** One polyhedron's solved design, from viewer/public/catalogue.json (npm run catalogue). */
export interface CatalogueEntry {
  name: string;
  verdict: 'works' | 'flexible' | 'fixes';
  design: string;
  exact: ExactSurface;
  cfg: PieceConfig;
  issues: { id: string; severity: string; title: string }[];
  parts: number;
  perSheet: number;
  /** piece outline as an SVG path in a 100 × 100 box */
  thumb: string;
  evals: number;
  ms: number;
}

/** Which surface of the sheet lies exactly on the polyhedron's planes. */
export type ExactSurface = 'inside' | 'middle' | 'outside';

export interface Sheet {
  diam: number;
  thick: number;
  exact?: ExactSurface;
  /** laser bed, mm (default 9 × 11 in) */
  bed?: [number, number];
}

export type BridgeStyle = 'curve' | 'straight';

/**
 * flip: cut from the other end; u: split point. runOut: where the slot's start
 * end opens onto a shared edge running on along the same line, either shave a
 * strip off that edge so the other piece slides straight in, or stop at the end
 * and keep the edge (and its joint) whole, flexing the other piece in.
 */
export interface SlotChoice { flip?: boolean; u?: number; runOut?: 'shave' | 'stop' }

/**
 * How one kind of shared edge is joined. An edge, its copies around the piece and
 * its partner on the neighbouring piece all follow one choice, keyed by the lower
 * of the two classes ("rep"); "runner" says which class runs past or owns the end
 * fingers: the rep class or its partner.
 */
export interface EdgeChoice {
  mode: 'overlap' | 'trim' | 'butt' | 'fingers';
  runner?: 'rep' | 'partner';
  shape?: 'outside' | 'inside';
  /** finger count; omit to derive from the target finger width */
  count?: number;
}

/**
 * Which parts of a self-crossing face are material: filled (non-zero: everything
 * the outline goes round) or open centre (even-odd: leaves out regions it goes
 * round twice, such as the middle of a star, where other pieces pass through).
 */
export type FaceFill = 'filled' | 'open';

/** Everything the user decides about a piece; stored per polyhedron and design. */
export interface PieceConfig {
  fill?: FaceFill;
  /** reach per pinch per gap, as a fraction of the shorter edge beside the gap */
  bridges: number[][];
  styles: BridgeStyle[][];
  /** per slot orbit (keyed by seed contact) */
  slots: Record<number, SlotChoice>;
  /** slot clearance, mm */
  clear: number;
  /** per edge orbit, keyed by its rep class */
  edges?: Record<number, EdgeChoice>;
  /** target finger width, mm (default 3 × sheet thickness) */
  fingerWidth?: number;
  /**
   * Crossings that can't take a halving slot, joined by a mortise instead: a
   * closed hole round the whole crossing in one piece, which the other passes
   * through. Keyed by orbit rep; "who" is the class that gets the hole (both do
   * when the crossing is its own partner).
   */
  mortises?: Record<number, MortiseChoice>;
  /** extra room round a mortise on every side, mm (default one sheet thickness) */
  mortiseAllowance?: number;
  /** relief hole radius at each self-crossing point, mm (0 or missing: none) */
  reliefs?: number[];
  /** holes placed by hand: centre in face coordinates (model units), radius in mm */
  holes?: { x: number; y: number; r: number }[];
  /** radius for the next hole placed, mm */
  holeRadius?: number;
  /** windows cut out of the piece's interior, leaving a frame */
  windows?: { on: boolean; border: number; radius: number; /** inset the cut piece (default) or the original face outline */ from?: 'piece' | 'face' };
}
