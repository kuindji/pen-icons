# Section 10: Stamp (`stamp`)

**Start here.** Read [every-style.md](every-style.md), the styles spec's
`stamp` entry, and the spike's `stamp` (`sketches.ts.txt` lines 1394–1425).

**Look:** a rubber stamp. Heavy, slightly rough strokes, masked by speckles
where the ink missed and one pale patch where the stamp pressed lightly.

**Settings** (`StampSettings`; integers: `speckles`):

| Setting | Start | Range | Meaning |
|---|---|---|---|
| `width` | 2.4 | 0.5–4 | stroke width for a source stroke of 2 |
| `wear` | 0.22 | 0–1 | roughness of the stroke edges, units |
| `speckles` | 140 | 0–400 | speckles over the box |
| `speck` | 0.4 | 0.1–1.5 | largest speckle radius (seeded 0.55–1 ×) |
| `patch` | 0.35 | 0–1 | the pale patch's strength (0: none) |

**Treatments:** strokes (body rings and lines) resampled at 0.5, each point
jittered by `wear`, stroked at full width with square caps and miter joins.
Unfilled bodies: their rings only (the approved sketch has no body
treatment). Filled bodies and fills: solid fill of the jittered rings
(stamped solid, speckles and all). Dots: discs at 1.15 × radius. Everything
inside one mask (kind `"m"`): white box, one black ellipse patch (rx 5, ry
3.5, seeded centre within 4–20 and rotation, `fill-opacity` `patch`), and
`speckles` black circles at seeded positions over the 24 box, written as one
`path` of arcs.

**Small** (`stampForSize`): at 16 px and below speckles × 0.3 (rounded),
speck × 1.5, patch × 0.55, wear × 0.55, blended to the full form at 20 px.

---

### Task 23: The Stamp style

Task A of every-style.md, with these behaviour tests:
- Lucide `calendar`: everything inside one `g` masked by one `mask` whose content is a white rect, one ellipse with `fill-opacity="0.35"` and one speckle path of 140 circles (280 arcs); at 16 px 42 circles; with `speckles: 0, patch: 0` the mask holds only the rect (or no mask at all: say which in the test).
- Strokes have `stroke-linecap="square"`.
- Tabler filled `heart`: a solid fill inside the masked group.

### Task 24: Tune, check, sign off, close

Task B of every-style.md.

**Watch on the sheet:** at 16 px a speckle over a thin stroke cuts it in two
(Lucide `x`, `chevron-right`); the patch over a small icon can make it look
broken. On the iPhone: the mask with a partly transparent ellipse.
