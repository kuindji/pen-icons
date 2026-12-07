# Section 2: Brush (`brush`)

**Start here.** Read [every-style.md](every-style.md), the styles spec's
`brush` entry, and the spike's `brush` (`sketches.ts.txt` lines 156–230).
This section also owns Review Focus 5 (switching style in a running build).

**Look:** an ink brush. Strokes swell and taper under drifting pressure;
bodies get a pale wash under a brushed outline; fills and filled bodies are
solid under a brushed edge.

**Settings** (`BrushSettings`; no integers):

| Setting | Start | Range | Meaning |
|---|---|---|---|
| `width` | 2.2 | 0.5–4 | stroke width for a source stroke of 2 |
| `pressure` | 0.55 | 0–1 | how far the width drifts (0: even) |
| `taper` | 1.6 | 0–4 | length of each open stroke's tapers, units |
| `wobble` | 0.14 | 0–1 | the brush's drift (Pen's `wander` amplitude) |
| `wash` | 0.22 | 0–1 | a body's wash opacity (0: none) |

**Treatments:** lines and body rings become filled stroke outlines (no
`stroke` attribute): width `w × pressure curve`, open ends tapered over
`taper` (the end taper 1.6 × the start's), closed loops untapered. Body: wash
(`fill-opacity` = `wash`, even-odd over its rings) under its brushed rings.
Filled body and fills: solid fill (no opacity) of the wandered rings under
the brushed rings, no wash. Dots: discs at 1.15 × radius.

**Small** (`brushForSize`): at 16 px and below pressure × 0.4, taper × 0.4,
wobble × 0.6, and `widthScale` 0.9 (internal: multiplies every stroke's
width, the imported `l.w` included); blended to the full form at 20 px.

**Helper:** `src/styles/shared/outline.ts`:
`outlineRings(pts: readonly P[], closed: boolean, halfWidths: readonly number[]): P[][]`
— the polygon(s) of a stroke of varying width (left and right offsets along
each point's averaged normal, on the portable math; an open stroke gives one
ring round its ends, a closed one two rings, drawn nonzero), and
`strokeOutline(…same…): string`, their path data. Dry brush, Neon and Cut
paper reuse them.

---

### Task 7: The Brush style

Task A of every-style.md, with these behaviour tests:
- `outlineRings`/`strokeOutline`: a straight two-point stroke `[[0,0],[10,0]]` with half widths `[1,1]` gives a closed path whose points all lie at |y| ≤ 1 and that spans x 0–10; a closed square with constant half width gives two rings.
- Lucide `chevron-right` (one open line) draws one filled `path` with no `stroke` attribute; with `pressure: 0` and `taper: 0` its outline's width is constant (every left/right pair 2 × half width apart, within 0.02).
- Lucide `calendar`'s body draws a wash path with `fill-opacity="0.22"`; with `wash: 0` none.
- Tabler filled `heart` draws a solid fill (no `fill-opacity`) and no wash.
- `brushForSize` values at no size, 16 and 18 px.
- A config override reaches the body treatment: Lucide `calendar` drawn through `drawRequestFor` with `overrides: { "lucide/calendar": { hatch: "none" } }` has no wash.
- Review Focus 5: in `tests/plugin/server.test.ts`, one server over a workspace whose config is `{ seed: "server" }` serves Lucide `calendar` (keep the code); the config edited to `{ seed: "server", style: "brush" }`, the same server's next load differs from the kept code and equals `iconModule` of `drawIcon` with `bindStyle("brush", {})` built in the test (not through the server's config path). In `tests/cli.test.ts`, `generate` with Pen, the config edited to `style: "brush"`, then `generate --check` exits 1 and prints `  differs: <path>` for every generated icon file.

### Task 8: Tune, check, sign off, close

Task B of every-style.md.

**Watch on the sheet:** Tabler filled `keyboard` and `circle-x` (detail
inside a filled body must not merge into the solid at 16 px); Lucide `bot`'s
eyes inside the wash; short strokes (Lucide `ellipsis`, `minus`) must not
taper to nothing.
