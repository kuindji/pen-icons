# Section 11: Pixelate (`pixelate`)

**Start here.** Read [every-style.md](every-style.md), the styles spec's
`pixelate` entry, and the spike's `pixelate` (`sketches.ts.txt` lines
1373–1393, `inkTest` and its helpers at 1225–1258).

**Look:** the icon redrawn on a grid of square cells, a cell inked when
enough of it is covered by the plainly drawn icon.

**Settings** (`PixelateSettings`; integers: `grid`):

| Setting | Start | Range | Meaning |
|---|---|---|---|
| `width` | 2.0 | 0.5–4 | the plain icon's stroke width for a source stroke of 2 |
| `grid` | 16 | 8–48 | cells per side |
| `coverage` | 0.4 | 0.1–0.9 | share of a cell's sample points that must be inked |

**Seedless** (the spec leaves it to the builder): the seed varies nothing;
add `pixelate` to the conformance test's `SEEDLESS` set.

**Treatments:** a cell is inked when at least `coverage` of its 5 sample
points (quarter points and centre) are covered. Coverage: strokes (body
rings and lines) at their width, fills and filled bodies as even-odd regions,
unfilled bodies as their rings only, dots as discs, `clear` regions
subtracted, `over` added. All inked cells in one `path`, each row's runs of
inked cells merged into one rectangle (`M x y h w v c h −w Z`). `layered` is
not used: `clear` and `over` are in the coverage.

**Small:** none: the grid is the setting at every size (16 cells is
pixel-exact at 16 px). `pixelateForSize` returns the settings unchanged; its
test says so.

**Helper:** `src/styles/shared/coverage.ts`:
`inkCoverage(art: Art, width: number): (p: P) => boolean` — the plainly
drawn icon's ink as a point test (distance to each stroke segment ≤ w/2,
even-odd inside fills and filled bodies, inside dots, minus `clear`, plus
`over` recursively). Index: stroke segments bucketed in 1-unit cells
(expanded by half their width, insertion clamped to the sampled box
−4…28, so a huge stroke width costs at most 32 × 32 cells), region edges
bucketed in 0.25-unit horizontal bands for the even-odd ray test (the bands
may already exist from Spatter, section 6), so a query visits one cell and
one band. `coverageWork(art: Art, width: number, samples: readonly P[]): number`
builds the index and returns the index entries those samples would visit,
divided by 16 (a distance test is far cheaper than an emitted point; check
the divisor against Task B's every-icon run and record it). A coverage
style's `work` is that plus its emitted points. Wind reuses both.

---

### Task 25: The Pixelate style

Task A of every-style.md (filled bodies and fills are covered regions), with
these behaviour tests:
- `inkCoverage` on Lucide `minus` (one horizontal line at y 12): true at `[12, 12]` and `[12, 12.9]`, false at `[12, 13.2]`; on `custom/ring`: false at its hole's centre, true on the ring.
- A custom SVG of one filled `<rect x="0" y="0" width="24" height="24"/>` inks all 16 rows as one run each (16 rectangles); Lucide `minus` (on a cell boundary at y 12) inks two row runs, rows 7 and 8.
- `custom/ring`: the emitted rectangles do not cover its hole's centre cell and do cover a cell on the ring; `LAYERED_ART`'s `clear` region's cells are not inked.
- The body has exactly one `path` and no defs; the same icon drawn with two seeds is identical (add `pixelate` to the conformance test's `SEEDLESS` set).
- With `grid: 8` cells are 3 units wide; `grid: 12.6` validates to 13.
- Budget regression: Tabler filled `keyboard` at defaults, sizes `[16, 24]`, draws (its `work` is under `WORK_BUDGET`).

### Task 26: Tune, check, sign off, close

Task B of every-style.md.

**Watch on the sheet:** thin diagonal strokes (Lucide `slash`, `x`) breaking
into gaps or blobs at `coverage` 0.4; small enclosed shapes (Tabler `share`'s
circles) closing up. At 24 px the 16-cell grid is not pixel-aligned: the
owner judges whether that is acceptable or the grid should follow the size
(a change to this section's "Small" decision, recorded in the handoff).
