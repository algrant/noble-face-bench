# Noble Face Bench

Laser-cut constructions of the noble polyhedra in which every piece is identical.
The geometry comes from Connor Hill's complete enumeration
([arXiv 2607.28711](https://arxiv.org/abs/2607.28711),
[noble-tools-revised](https://github.com/Plasmath/noble-tools-revised)); the idea
follows George Hart's
[Sculpture from Symmetrically Arranged Planar Components](https://georgehart.com/planar/PlanarComponents.html).

Every noble polyhedron is face-transitive, so one face stands for every piece. The
viewer shows that face, the lines where other pieces meet it, and lets you design
the cut piece: bridges across self-intersection pinches, halving slots, and the
notches other pieces' bridges need. It checks the piece at a real sheet thickness
against every copy and exports an SVG for the laser cutter.

## Setup

```sh
npm install        # Vite, React, three.js / react-three-fiber, Vitest, Playwright
npm run setup      # fetches the geometry, creates .venv, writes viewer/public/data.json
npm run dev        # http://localhost:5173
npm test           # Python data checks + Vitest geometry tests + Playwright in Chrome
```

`npm run data` regenerates `viewer/public/data.json` after changing `tools/build_data.py`.
`npm run catalogue` solves every polyhedron (verdict, best settings, outline thumbnail) into
`viewer/public/catalogue.json`; pass names to solve only those, e.g. `npm run catalogue -- C-1 I-2`.
`npm run build` type-checks and writes a static site to `dist/`.
The browser tests use your installed Google Chrome (real WebGL), so no browser download is needed.

## Layout

| Path | |
|---|---|
| `tools/build_data.py` | Analyses one face of each polyhedron: contacts (split where the fold between pieces changes), partner lines, symmetry designs, slot orbits, placements. |
| `tools/symmetry.py` | Point groups: subgroup enumeration, conjugacy, Schoenflies names. |
| `viewer/src/types.ts` | The shape of `data.json` and of a piece design. |
| `viewer/src/geom/` | Pure geometry, no DOM: bridges, slots, notches and the cut piece (`piece.ts`), the thickness check (`collisions.ts`), the verdict and fixes (`assess.ts`), the solver (`solve.ts`), SVG export, joint reasoning. |
| `viewer/src/store.ts` | App state (zustand); sheet, filters and per-piece designs persist to localStorage. |
| `viewer/src/components/` | React UI: catalogue, 2D face canvas, solid 3D view (react-three-fiber), inspector cards. |
| `tools/catalogue.ts` | Solves all polyhedra in parallel worker threads. |
| `docs/roadmap.md` | Decisions and phases. |
| `tests/` | `test_data.py` (unittest), `unit/` (Vitest), `e2e/` (Playwright). |

The geometry library is GPL-3.0; it is fetched by `tools/fetch_geometry.sh` rather
than committed, and `viewer/public/data.json` is generated from it.
