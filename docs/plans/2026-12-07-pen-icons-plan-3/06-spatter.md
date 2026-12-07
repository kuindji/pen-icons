# Section 6: Spatter (`spatter`)

**Start here.** Read [every-style.md](every-style.md), the styles spec's
`spatter` entry, and the spike's `spatter` (`sketches.ts.txt` lines
1426–1459). Reuses `parallelLines` (section 3) and `bbox`.

**Look:** sprayed on. A firm core line with an airbrush halo of droplets,
denser near the line.

**Settings** (`SpatterSettings`; no integers):

| Setting | Start | Range | Meaning |
|---|---|---|---|
| `width` | 1.6 | 0.3–3 | stroke width for a source stroke of 2 |
| `core` | 0.7 | 0.3–1 | core line width as a fraction of `width` |
| `spread` | 1.4 | 0.3–4 | halo spread as a multiple of the stroke width |
| `density` | 8 | 0–24 | droplets per unit of stroke length |
| `drop` | 0.32 | 0.05–1 | largest droplet radius (sizes skew small) |
| `opacity` | 0.8 | 0–1 | droplet opacity |
| `body.density` | 2.5 | 0–12 | spray inside an unfilled body, droplets per unit² of its shaded part |
| `body.coverage` | 0.55 | 0–1 | sprayed fraction of a body's width, from its right edge |

**Treatments:** each stroke: a core path (`core × w`, lightly wandered) and
droplets along it, offset across and along by a bell-shaped seeded amount
(the mean of three uniform draws) scaled by `spread × w`; all droplets of the
drawing go in one `path` as circles of two arcs each (`fill-opacity`
`opacity`). Unfilled body: core rings plus a spray of droplets inside the
body's right-hand `body.coverage` (`Art.hatch` replaces it), kept by an
even-odd test through the coverage index (put `src/styles/shared/coverage.ts`
with its band index and `coverageWork` here, as section 11 describes it;
Pixelate then adds the stroke cells), no clip; `work` charges every
candidate tried, accepted or not, through `coverageWork`. Filled bodies and fills: solid core
fill of the rings, with the halo's droplets along the rings only (sprayed
solid). Dots: discs.

**Small** (`spatterForSize`): at 16 px and below core × 1.2 (capped at 1),
density × 0.4, drop × 1.4, spread × 0.65, blended to the full form at
20 px.

**Markup:** the heaviest stroke style. Droplets are written in one path with
relative arcs and two decimals; check Task B step 1's medians against Pen's
before tuning density up.

---

### Task 15: The Spatter style

Task A of every-style.md, with these behaviour tests:
- Lucide `chevron-right` at no size: one core path and one droplet path; the droplet count (arcs ÷ 2) is within 20 % of `density × length` for the line's length; with `density: 0` no droplet path.
- Droplets near the line outnumber those far: more than half of them lie within `spread × w × 0.5` of the line.
- Lucide `calendar`: droplets inside the frame body's right-hand part; with `body.density: 0` none inside away from the rings; the same Art with `hatch: 1` sprays across the body's whole width (droplets left of its middle), with the halo settings unchanged.
- Tabler filled `heart`: a solid fill and droplets only within `spread × w` of its rings.

### Task 16: Tune, check, sign off, close

Task B of every-style.md.

**Watch on the sheet:** at 16 px the halo can blur thin icons into a smudge
(Lucide `chevron-right`, `x`); check the core still carries the shape.
