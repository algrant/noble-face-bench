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
npm install        # polygon-clipping (vendored into viewer/vendor) and jsdom for tests
npm run setup      # fetches the geometry, creates .venv, builds viewer/data.js
npm run serve      # http://localhost:8000
npm test           # Python data invariants + viewer tests in jsdom
```

`npm run build` regenerates `viewer/data.js` after changing `tools/build_data.py`.

## Layout

| Path | |
|---|---|
| `tools/build_data.py` | Analyses one face of each polyhedron: contacts, partner lines, symmetry designs, slot orbits, placements. Writes `viewer/data.js`. |
| `tools/symmetry.py` | Point groups: subgroup enumeration, conjugacy, Schoenflies names. |
| `viewer/index.html` | Markup and styles. Written without a document skeleton for the claude.ai publisher; `tools/serve.mjs` adds the doctype locally. |
| `viewer/app.js` | The viewer: catalogue, joint reasoning, 2D face, 3D view, piece designer. |
| `tests/` | `test_data.py` (unittest) and `viewer.test.mjs` (node:test + jsdom). |

The geometry library is GPL-3.0; it is fetched by `tools/fetch_geometry.sh` rather
than committed, and `viewer/data.js` is generated from it.
