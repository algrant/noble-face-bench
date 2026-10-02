// 3D views built on react-three-fiber. SolidView: every copy of the cut piece as
// a slab of the real sheet thickness, in millimetres; WebGL depth testing shows
// where slabs pass through each other. MiniView: the polyhedron at a glance.
import { Line, OrbitControls } from '@react-three/drei';
import { Canvas, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useColors } from '../colors';
import { mul } from '../geom/math';
import { sheetSpan } from '../geom/edges';
import { union } from '../geom/clip';
import { mmPerUnit, placement } from '../geom/piece';
import { useStore } from '../store';
import { usePiece } from '../usePiece';
import type { Design, Frame, MultiPolygon, Vec2, Vec3 } from '../types';

const PLYWOOD = '#d8c6a0';

/** Outline (with holes) in model units → geometry in millimetres, extruded from z = zlo through the sheet when t > 0. */
function pieceGeometry(mp: MultiPolygon, m: number, t: number, zlo = -t / 2) {
  const shapes = mp.map(poly => {
    const sh = new THREE.Shape(poly[0].slice(0, -1).map(q => new THREE.Vector2(q[0] * m, q[1] * m)));
    for (const h of poly.slice(1)) sh.holes.push(new THREE.Path(h.slice(0, -1).map(q => new THREE.Vector2(q[0] * m, q[1] * m))));
    return sh;
  });
  const geo = t > 0 ? new THREE.ExtrudeGeometry(shapes, { depth: t, bevelEnabled: false, curveSegments: 1 }) : new THREE.ShapeGeometry(shapes);
  if (t > 0) geo.translate(0, 0, zlo);
  return { geo, edges: new THREE.EdgesGeometry(geo, 25) };
}

/** Matrix placing the canonical piece (in its own frame, mm) at face g. */
function placeMatrix(D: Design, fr: Frame, g: number, m: number) {
  const R = placement(D, g), U = mul(R, fr.u), V = mul(R, fr.v), N = mul(R, fr.n), O = mul(R, fr.c).map(x => x * m);
  return new THREE.Matrix4().set(U[0], V[0], N[0], O[0], U[1], V[1], N[1], O[1], U[2], V[2], N[2], O[2], 0, 0, 0, 1);
}

const lift = (fr: Frame, q: Vec2, z = 0): Vec3 => [0, 1, 2].map(i => fr.c[i] + q[0] * fr.u[i] + q[1] * fr.v[i] + z * fr.n[i]) as Vec3;

/** Points in the piece's own frame (mm), drawn on every copy. */
interface Marks { key: string; pts: Float32Array; color: string; size: number }

function PieceSet({ mp, m, t, zlo, colorOf, xray, opacity = 1, edgeColor, marks = [] }: {
  mp: MultiPolygon; m: number; t: number; zlo?: number; colorOf: (g: number) => string | null; xray: boolean; opacity?: number; edgeColor: string; marks?: Marks[];
}) {
  const { ctx } = usePiece(), { p, D } = ctx;
  const { geo, edges } = useMemo(() => pieceGeometry(mp, m, t, zlo), [mp, m, t, zlo]);
  useEffect(() => () => { geo.dispose(); edges.dispose(); }, [geo, edges]);
  const items = useMemo(() => D.place.map((_, g) => ({ g, color: colorOf(g), M: placeMatrix(D, p.frame, g, m) })).filter(x => x.color), [D, p, m, colorOf]);
  const transparent = xray || opacity < 1;
  return (
    <>
      {items.map(({ g, color, M }) => (
        <group key={g} matrixAutoUpdate={false} matrix={M}>
          <mesh geometry={geo}>
            <meshStandardMaterial color={color!} roughness={0.8} side={THREE.DoubleSide} transparent={transparent} opacity={xray ? 0.28 : opacity} depthWrite={!transparent} />
          </mesh>
          <lineSegments geometry={edges}>
            <lineBasicMaterial color={edgeColor} transparent opacity={0.45} />
          </lineSegments>
          {marks.map(mk => (
            <points key={mk.key}>
              <bufferGeometry><bufferAttribute attach="attributes-position" args={[mk.pts, 3]} /></bufferGeometry>
              <pointsMaterial color={mk.color} size={mk.size} sizeAttenuation depthTest={!xray} />
            </points>
          ))}
        </group>
      ))}
    </>
  );
}

/** A light that moves with the camera, so the side you look at is always lit. */
function CameraLight() {
  const camera = useThree(s => s.camera), scene = useThree(s => s.scene);
  useEffect(() => {
    const key = new THREE.DirectionalLight(0xffffff, 1.5);
    key.position.set(0.6, 0.8, 1);
    camera.add(key);
    scene.add(camera);
    return () => { camera.remove(key); };
  }, [camera, scene]);
  return null;
}

/** Look straight at the canonical piece from outside, framing the whole model. */
function FrameCamera({ normal, target, dist, signal }: { normal: Vec3; target: Vec3; dist: number; signal: number }) {
  const camera = useThree(s => s.camera), controls = useThree(s => s.controls) as unknown as { target: THREE.Vector3; update(): void } | null;
  useEffect(() => {
    const up = new THREE.Vector3(0, 1, 0), n = new THREE.Vector3(...normal).normalize();
    const pos = n.clone().multiplyScalar(dist).add(up.clone().multiplyScalar(dist * 0.25)).add(new THREE.Vector3(...target));
    camera.position.copy(pos);
    camera.near = dist / 100; camera.far = dist * 20;
    camera.updateProjectionMatrix();
    camera.lookAt(...target);
    if (controls) { controls.target.set(...target); controls.update(); }
  }, [camera, controls, normal, target, dist, signal]);
  return null;
}

export function SolidView({ fitSignal }: { fitSignal: number }) {
  const C = useColors();
  const { ctx, piece, coll } = usePiece(), { p } = ctx;
  const { show, xray } = useStore(s => s.solid);
  const m = mmPerUnit(ctx.sheet), t = piece.t * m, fr = p.frame;
  const [zlo, zhi] = sheetSpan(ctx.sheet.exact ?? 'middle', t);

  // Every piece is identical, so every piece has the same overlaps: draw the marks
  // on every copy. Colouring a neighbour only means something relative to one
  // chosen piece, so it is used only when isolating the green piece's neighbours:
  // red, it collides with the green piece; purple, it overlaps along a sharp edge.
  const { hits, sharp, touch } = useMemo(() => {
    const cells = coll?.cells ?? [];
    const hits = new Set(cells.filter(c => c[2] === 0).map(c => c[3]));
    const sharp = new Set(cells.filter(c => c[2] === 3).map(c => c[3]));
    return { hits, sharp, touch: new Set([...hits, ...sharp, ...p.contacts.map(c => c.g)]) };
  }, [coll, p]);
  const colorOf = useMemo(() => (g: number) => {
    if (g === 0) return C.accent;
    if (show === 'all') return PLYWOOD;
    if (!(show === 'touch' ? touch.has(g) : hits.has(g) || sharp.has(g))) return null;
    return hits.has(g) ? C.cut : sharp.has(g) ? C['accent-2'] : PLYWOOD;
  }, [C, show, touch, hits, sharp]);

  // collision (red) and sharp-edge (purple) marks on both faces, in the piece's own frame
  const marks = useMemo<Marks[]>(() => [[0, C.cut], [3, C['accent-2']]].flatMap(([kind, color]) => {
    const pts: number[] = [];
    for (const c of coll?.cells ?? []) if (c[2] === kind) for (const z of [zhi + 0.05, zlo - 0.05]) pts.push(c[0] * m, c[1] * m, z);
    return pts.length ? [{ key: `${kind}-${pts.length}`, pts: new Float32Array(pts), color: color as string, size: (coll?.step ?? 0.01) * m * 1.1 }] : [];
  }), [coll, m, C, zlo, zhi]);

  const shown = show === 'all' ? p.nfaces : [...Array(p.nfaces).keys()].filter(g => colorOf(g)).length;
  const target = useMemo(() => fr.c.map(x => x * m * 0.6) as Vec3, [fr, m]);
  return (
    <>
      <Canvas id="solid" gl={{ antialias: true, preserveDrawingBuffer: true }} camera={{ fov: 30 }} onContextMenu={e => e.preventDefault()}>
        <hemisphereLight args={[0xffffff, 0x404840, 1.2]} />
        <CameraLight />
        <PieceSet mp={piece.mp} m={m} t={t} zlo={zlo} colorOf={colorOf} xray={xray} edgeColor="#2a2418" marks={marks} />
        <OrbitControls makeDefault enableDamping={false} />
        <FrameCamera normal={fr.n} target={target} dist={m * 4.2} signal={fitSignal} />
      </Canvas>
      <span className="solidnote">
        {show === 'all'
          ? `${p.nfaces} identical pieces · same marks on every copy · ${t.toFixed(1)} mm sheet`
          : `green piece and ${shown - 1} neighbours · colours relative to the green piece`}
      </span>
    </>
  );
}

export function MiniView() {
  const C = useColors();
  const { ctx, piece } = usePiece(), { p } = ctx;
  const stage = useStore(s => s.stage), hover = useStore(s => s.hover), pin = useStore(s => s.pin);
  const sel = stage >= 2 ? (pin >= 0 ? pin : hover) : -1, hiFace = sel >= 0 ? p.contacts[sel]?.g ?? -1 : -1;
  // the raw face as simple polygons (non-zero fill), or the cut piece in the Piece step
  const fill = ctx.cfg.fill ?? 'filled';
  const faceMP = useMemo<MultiPolygon>(() => union([[...p.face, p.face[0]]], fill === 'open'), [p, fill]);
  const mp = stage === 3 ? piece.mp : faceMP;
  const colorOf = useMemo(() => (g: number) => (g === 0 ? C.accent : g === hiFace ? C['accent-2'] : C.sheet), [C, hiFace]);
  const line = sel >= 0 && p.contacts[sel] ? [lift(p.frame, p.contacts[sel].a), lift(p.frame, p.contacts[sel].b)] : null;
  return (
    <Canvas gl={{ antialias: true }} camera={{ fov: 30 }}>
      <hemisphereLight args={[0xffffff, 0x404840, 1.4]} />
      <CameraLight />
      <PieceSet key={stage === 3 ? 'cut' : 'face'} mp={mp} m={1} t={0} colorOf={colorOf} xray={false} opacity={0.6} edgeColor={C.fg} />
      {line && <Line points={line} color={C.cut} lineWidth={3} />}
      <OrbitControls makeDefault enablePan={false} enableZoom={false} />
      <FrameCamera normal={p.frame.n} target={[0, 0, 0]} dist={4.2} signal={0} />
    </Canvas>
  );
}
