# Section 9: Cut paper (`cut-paper`)

**Start here.** Read [every-style.md](every-style.md), the styles spec's
`cut-paper` entry, and the spike's `cutPaper` (`sketches.ts.txt` lines
1012–1069, `outsideBodies` at 434–441). Reuses `strokeOutline` (section 2).

**Look:** shapes torn from paper. Bodies solid with torn edges, each turned a
few degrees and shifted, over a soft shadow; lines inside a body cut out of
it; lines outside are torn paper strips.

**Settings** (`CutPaperSettings`; no integers):

| Setting | Start | Range | Meaning |
|---|---|---|---|
| `width` | 2.0 | 0.5–4 | strip width for a source stroke of 2 |
| `tear` | 0.4 | 0–1.5 | torn-edge jag, units |
| `tilt` | 6 | 0–20 | largest turn of a piece, degrees (seeded ±) |
| `shift` | 0.6 | 0–2 | largest shift of a piece, units (seeded ±) |
| `shadow.x` | 0.7 | −3–3 | shadow offset |
| `shadow.y` | 0.9 | −3–3 | shadow offset |
| `shadow.opacity` | 0.25 | 0–1 | shadow opacity |

**Treatments:** each body (filled or not: paper is solid) becomes a piece:
its rings resampled at 0.35, each point jittered by `tear` (fine noise, not
a drift), turned about the outer ring's centroid by a seeded angle within
±`tilt/2` and shifted within ±`shift/2`. All pieces: a shadow path
(`fill-opacity` `shadow.opacity`, translated by the shadow offset) under the
paper path (even-odd), both inside a mask that cuts every line out of the
paper (black strokes at 0.6 × the line's width, square caps). Every line is
also a torn strip (`strokeOutline` at constant width, edges jittered by
`tear × 0.4`), clipped to outside the pieces: the clip is the 24 box plus
the rings of the union of the pieces (each piece first resolved under
even-odd on its own, then all pieces unioned under nonzero:
`Execute(ctUnion, out, pftNonZero, pftNonZero)`, not the two-argument form,
which is even-odd), drawn even-odd, so overlapping pieces do not cancel and a line crossing a piece's edge (Lucide
`calendar`'s two tabs) is cut inside and a strip outside. Strips are not
turned (a turned strip would part from its cut). Fills: torn solid pieces
without shadow. Dots: torn discs (a 10-point circle at 1.2 × radius). The
mask is the style's main React Native risk: if the iPhone draws it wrong,
drop the mask and subtract the same cutter (each line's square-capped
`outlineRings` at 0.6 × its width) from the paper and from the shadow with
Clipper's difference, and change the cut test below to: a point on a line
inside the frame is outside the paper and shadow polygons. Before any Clipper
call, apply the importer's crossing-count guard (`src/svg/fill.ts`) to the
pieces; over it, the icon fails with `too-complex`.

**Small** (`cutPaperForSize`): at 16 px and below tilt × 0.5, tear × 0.6,
shift × 0.6, shadow offset × 0.7, blended to the full form at 20 px.

---

### Task 21: The Cut paper style

Task A of every-style.md (paper is the solid treatment for every body: add
`cut-paper` to the conformance test's `SAME_WHEN_FILLED` set), with these
behaviour tests:
- Lucide `calendar`: one paper path and one shadow path (with `transform="translate(0.7 0.9)"`), a mask with one black stroke per line, and strips for every line inside a clip; with `tilt: 0, shift: 0, tear: 0` the paper's points lie on the frame's resampled ring (within 0.01), and a point on each tab above the frame (y 2.5) lies inside the clip region and inside a strip.
- Two overlapping filled squares (custom SVG): a point in their overlap is outside the strips' clip region and inside the paper's region (nonzero union, not parity).
- Lucide `chevron-right` (no body): strip paths only, no mask, no clip.
- `custom/ring`: the paper path has both rings, even-odd (the hole stays a hole).

### Task 22: Tune, check, sign off, close

Task B of every-style.md.

**Watch on the sheet:** icons whose detail is all inner lines on a big body
(Tabler filled `keyboard`, Lucide `calendar`) must keep the cut-outs readable
at 16 px; a large tilt on wide bodies pushes paper out of the 24 box.
