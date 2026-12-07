# Section 7: Neon (`neon`)

**Start here.** Read [every-style.md](every-style.md), the styles spec's
`neon` entry and "Filled shapes" (Neon is the exception), and the spike's
`neon` (`sketches.ts.txt` lines 1130–1183). Reuses `strokeOutline`
(section 2).

**Look:** a bent glass tube. Strokes drawn hollow, broken where the tube
bends sharply and once on each closed loop, with a faint glow.

**Settings** (`NeonSettings`; no integers):

| Setting | Start | Range | Meaning |
|---|---|---|---|
| `width` | 2.1 | 0.8–4 | tube diameter for a source stroke of 2 |
| `wall` | 0.5 | 0.15–1.5 | the tube's wall (outline stroke width) |
| `bend` | 52 | 15–150 | break the tube where it turns more than this, degrees |
| `glow.width` | 2.6 | 1–5 | glow width as a multiple of the tube's |
| `glow.opacity` | 0.13 | 0–0.5 | glow opacity |

**Treatments:** every stroke (body ring or line) is split into runs at each
point where the direction turns by more than `bend` (turning angle from
`atan2(cross, dot)` of the portable math); a closed stroke with no such
point is opened once at a seeded point; each run's ends pulled back 0.4
units, or 20 % of the run's length when that is less (the gap between
tubes). Each run: a glow (its centreline stroked at `glow.width × w`,
`stroke-opacity` `glow.opacity`) under the tube (the `strokeOutline` of the
run at constant half width `w/2`, stroked at the effective wall
`min(wall, 0.4 × w)`, not filled, so the hollow is at least a fifth of the
tube at any settings). No masks of its own (an `Art.clear` still goes through `layered`'s mask). Fills and filled bodies: tube outlines of
their rings with a stronger glow inside (the region filled at `fill-opacity`
`min(2 × glow.opacity, 0.6)`, even-odd: never opaque). Dots: small rings
(`circle` stroked at the effective wall, r 0.8 × radius).

**Small** (`neonForSize`): at 16 px and below the wall × 1.3 (still capped
at 0.4 × the tube's width, so the hollow narrows but stays), the glow kept,
bend unchanged; blended to the full form at 20 px.

---

### Task 17: The Neon style

Task A of every-style.md (Neon's filled treatment is the exception: the
ring's glow fill is even-odd with both rings), with these behaviour tests:
- `tubeRuns(pts, closed, bendDegrees, rnd)` (exported): an L of two 5-unit legs splits into 2 runs at bend 52 and stays 1 run at bend 120; a 32-point circle gives exactly one run with a gap.
- Lucide `chevron-right` (one sharp bend): no `fill="currentColor"` without opacity anywhere (hollow); the glow's path data has two subpaths (`M` count, however paths are batched); tube paths stroked at `wall`.
- `width: 0.8, wall: 1.5` draws tubes stroked at 0.32; `glow.opacity: 0.5` fills a filled body at 0.6; a 0.5-unit run keeps a visible middle after its ends are pulled back.
- Tabler filled `heart`: an even-odd fill at `fill-opacity` 0.26 and tube outlines; no solid fill.
- Lucide `ellipsis`: three stroked `circle` rings.

### Task 18: Tune, check, sign off, close

Task B of every-style.md.

**Watch on the sheet:** at 16 px a 2-unit hollow tube is under two pixels:
check that dense icons (Tabler `calendar`, Lucide `settings`) do not fill in,
and that the glow is visible on the light band, not only the dark one.
