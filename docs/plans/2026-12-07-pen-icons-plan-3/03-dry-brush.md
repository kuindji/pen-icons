# Section 3: Dry brush (`dry-brush`)

**Start here.** Read [every-style.md](every-style.md), the styles spec's
`dry-brush` entry, and the spike's `dryBrush` (`sketches.ts.txt` lines
909–959; `strokesOf` at 815–823). Reuses `strokeOutline` (section 2).

**Look:** fast gestures. Each stroke a tapering brush stroke that splits into
bristle fibres and runs dry toward its end; closed loops left open like an
ensō; dots become dabs.

**Settings** (`DryBrushSettings`; integers: `fibres`):

| Setting | Start | Range | Meaning |
|---|---|---|---|
| `width` | 2.4 | 0.5–4 | stroke width for a source stroke of 2 |
| `fibres` | 5 | 0–9 | bristle fibres per stroke |
| `dryness` | 0.5 | 0–1 | how early fibres start and how broken they get |
| `gap` | 0.1 | 0–0.3 | fraction of a closed loop left open (±0.04 seeded) |
| `wobble` | 0.22 | 0–1 | the gesture's drift |

**Treatments:** every stroke (body ring or line) is a tapering
`strokeOutline` at 0.8 × its width; a closed one first becomes an open run
starting at a seeded point and covering `1 − gap ± 0.04` of the loop. Fibres:
`fibres` thin dashed strokes (`stroke-dasharray`, seeded) offset across the
stroke over its latter part, starting at `0.35 + 0.3 × dryness` of its length
(seeded within ±0.15). Unfilled bodies have no treatment beyond their ensō
rings. Filled bodies and fills: scrubbed in by dense brush strokes along
parallel lines across the region, spaced closer than their width so they
overlap into a solid, clipped to the region (even-odd, so holes stay empty),
with the region's ensō rings on top. Dots: `<ellipse>` dabs (rx 1.35 × r,
ry r, seeded rotation).

**Small** (`dryBrushForSize`): at 16 px and below no fibres and
`gap × 0.6`; wobble × 0.55 and taper shorter (0.6 vs 1.4 units), blended to
the full form at 20 px.

**Helper:** `src/styles/shared/hatch.ts`:
`parallelLines(rings: readonly P[][], angle: number, spacing: number, phase?: number): [P, P][]`
— lines across the rings' bounding box at `angle` degrees, `spacing` apart,
each as its two ends (phase default 0.5, as Pen's hatch). Pencil, Rough and
Spatter reuse it.

---

### Task 9: The Dry brush style

Task A of every-style.md, with these behaviour tests:
- `ensoRun(ring, rnd, gap)` (exported from `render.ts`): for a 64-point circle of radius 8 and `gap` 0.1, the run's arc length is between 0.86 and 0.94 of the circumference for 20 seeds, and its start point varies with the seed.
- `parallelLines` over a 10 × 10 square at angle 0, spacing 2 gives 5 horizontal lines covering x 0–10 at y 1, 3, 5, 7, 9 (within the box ± its margin).
- Lucide `calendar` at no size: `stroke-dasharray` paths present, at most `fibres` per stroke; at 16 px none; with `fibres: 0` none.
- Lucide `ellipsis` (dots) draws three `ellipse` elements with a `rotate(` transform.
- Tabler filled `heart`: a clip of the region (even-odd) holding stroke outlines whose spacing is below their width; `custom/ring`'s clip has both rings.

### Task 10: Tune, check, sign off, close

Task B of every-style.md.

**Watch on the sheet:** small loops (Lucide `circle-dot`, `settings`' inner
ring) must still read as loops with the gap; Tabler filled icons must read
solid at 16 px, not striped; `ellipse` dabs on the iPhone (first style to
emit them).
