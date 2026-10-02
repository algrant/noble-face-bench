# Roadmap

From an expert workbench to something anyone can go from "oh, pretty" to a pile
of identical laser-cut pieces that go together.

## Decisions (October 2026)

- **"Works" means works with flexible sheet.** Rigid assembly (every joint
  sliding together in order) is reported, not required. Constructability can be
  revisited later.
- **Minimum feature width: 2 × sheet thickness** (bridges, frames, fingers,
  struts left between cuts).
- **Laser bed: 9 × 11 in (228.6 × 279.4 mm)** by default.
- **Wizard: Choose → Make → Style → Check → Decorate → Cut**, general to
  fine-grained; today's technical steps stay available as an Expert view on the
  same state and link.
- **The pen tool is essential.** Decoration is step-wise: generate (windows,
  patterns), then convert to editable paths and edit or simplify by hand, with
  live 3D feedback.

## Phases

1. ✅ **Checks.** One `assess(design)` giving a verdict (Works / Works with
   flexible sheet / Needs fixes / Not buildable) and plain-language issues, each
   with a fix where one is obvious: one piece, collisions, slots, edge overlap,
   pinch crowding, thinnest feature, fit on the bed, assembly directions.
2. ✅ **Solver and catalogue** (gallery front door still to come with the wizard). Search symmetry, exact surface, bridges, reliefs
   and edge presets for the best design; precompute verdicts, best settings and
   thumbnails for all 148 into `catalogue.json` in CI; gallery front door with
   badges and filters.
3. **Wizard.** Material presets (thickness, clearance, kerf, flex), size, bed,
   style knobs (joints / look / exact surface); the solver fills in details.
4. **Editor.** Protected band (outline, slots, fingers, notches, bridges) vs.
   free interior; pen with curves, shapes, select/move/scale/rotate, offset and
   rounding, cut or add back; symmetric repeats using the piece's own symmetry;
   "convert generated windows to paths" then edit and simplify; live checks;
   later SVG import and an engrave layer.
5. **Cut.** Nesting onto the bed, kerf compensation, DXF and SVG, part marks,
   assembly guide.
6. **Publish and measure.** Name (working: face-lacer), GPL-3.0, GitHub Pages
   via Actions, share button, privacy-friendly analytics (Umami) with design
   events.
