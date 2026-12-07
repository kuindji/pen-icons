# Section 4: Pencil (`pencil`)

**Start here.** Read [every-style.md](every-style.md), the styles spec's
`pencil` entry, and the spike's `pencil` (`sketches.ts.txt` lines 323–366).
Reuses `parallelLines` (section 3).

**Look:** graphite. Two or three light, slightly offset passes per line;
bodies shaded with layered fine strokes on the shaded side.

**Settings** (`PencilSettings`; integers: `passes`, `shading.layers`):

| Setting | Start | Range | Meaning |
|---|---|---|---|
| `width` | 1.1 | 0.3–3 | pass width for a source stroke of 2 |
| `passes` | 3 | 1–4 | passes per line |
| `wobble` | 0.28 | 0–1 | each pass's drift |
| `shading.angle` | 65 | 0–180 | first layer's angle; each further layer turns 30° |
| `shading.spacing` | 0.9 | 0.4–4 | between shading strokes |
| `shading.layers` | 2 | 1–3 | layers of shading |
| `shading.width` | 0.45 | 0.1–1.5 | shading stroke width |
| `shading.opacity` | 0.32 | 0–1 | shading opacity |
| `shading.coverage` | 0.6 | 0–1 | shaded fraction of a body's width, from its right edge |

**Treatments:** each line and body ring drawn `passes` times, each pass its
own `wander` (the first at opacity 0.85, the others 0.5). Unfilled body:
`shading.layers` layers of `parallelLines` strokes (wandered), clipped to the
body (even-odd) and to its right-hand `coverage` (`Art.hatch` replaces it),
under the passes. Filled bodies and fills: solid graphite (fill, no opacity)
of the wandered rings under the passes. Dots: discs.

**Small** (`pencilForSize`): at 16 px and below two passes and one shading
layer; wobble × 0.6, shading spacing × 1.8, blended to the full form at
20 px.

---

### Task 11: The Pencil style

Task A of every-style.md, with these behaviour tests:
- Lucide `chevron-right` at no size draws 3 stroked paths (opacities 0.85, 0.5, 0.5); at 16 px 2; with `passes: 1` one.
- Lucide `calendar`'s body: shading under a body clip and a right-hand clip (`rect` starting at `x0 + (1 − 0.6) × width`); with `Art.hatch: 1` on the same Art the rect starts at the body's left edge; at 16 px one shading layer.
- Tabler filled `heart`: a solid fill and no shading clip.

### Task 12: Tune, check, sign off, close

Task B of every-style.md.

**Watch on the sheet:** at 16 px three faint passes can read grey and thin:
check Lucide's thin icons (`chevron-right`, `x`) against the dark band, and
that shading does not swallow detail inside bodies (Lucide `bot`, Tabler
`calendar`).
