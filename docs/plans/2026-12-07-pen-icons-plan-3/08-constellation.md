# Section 8: Constellation (`constellation`)

**Start here.** Read [every-style.md](every-style.md), the styles spec's
`constellation` entry, and the spike's `constellation` (`sketches.ts.txt`
lines 1184–1221, `simplify`/`simplifyRing` at 776–812).

**Look:** each stroke reduced to its key points, drawn as small stars joined
by fine lines; fills and filled bodies a faint tint with stars at their
corners; dots larger stars.

**Settings** (`ConstellationSettings`; no integers):

| Setting | Start | Range | Meaning |
|---|---|---|---|
| `width` | 1.0 | 0.3–3 | importer's line width; a stroke's link is `link.width × its width` |
| `detail` | 0.85 | 0.2–3 | simplification tolerance, units (larger: fewer stars) |
| `star` | 1.0 | 0.3–3 | star radius (seeded 0.75–1.25 ×) |
| `link.width` | 0.5 | 0.1–1.5 | joining line width as a fraction of the stroke's width |
| `link.opacity` | 0.7 | 0–1 | joining line opacity |
| `tint` | 0.18 | 0–0.6 | tint of fills and filled bodies |

**Treatments:** each stroke (body ring or line) simplified (Ramer–Douglas–
Peucker; a ring split at its farthest point from its first); its key points
joined by a `poly` at `link.width`, `link.opacity`; a four-pointed star (an
8-point polygon, inner radius 0.28) at each key point, all stars in one
filled `path`. Unfilled bodies: their rings like any stroke. Fills and filled
bodies: the original (unsimplified) rings filled at `fill-opacity` `tint`
(even-odd, so small holes such as a keyboard's keys survive any `detail`),
outlined by links between their key points, stars at those points. Dots: stars of radius
1.8 × the dot's.

**Small** (`constellationForSize`): at 16 px and below detail × 1.3,
star × 1.25, link width × 1.5 and opacity raised to 0.85, blended to the
full form at 20 px.

**Helper:** `src/styles/shared/simplify.ts`: `simplify(pts: readonly P[], tol: number): P[]`
and `simplifyRing(ring: readonly P[], tol: number): P[]`, iterative (an
explicit stack, no recursion depth limit on 20 000-point icons), with an
operation cap: once it has measured `16 × n × bits(n)` point distances
(`bits(n)`: the number of doublings from 1 to reach `n + 1`, by an integer
loop, not `Math.log2`) it finishes by keeping every 4th remaining point
(deterministic), so its worst case is bounded. `work` charges that cap per
stroke.

---

### Task 19: The Constellation style

Task A of every-style.md (its filled treatment is the tint), with these
behaviour tests:
- `simplify` of a straight 50-point line is its two ends; of an L with 20 points per leg, the three corners; `simplifyRing` of a 64-point circle at tolerance 0.85 and radius 8 has between 6 and 16 points; a 20 000-point zig-zag does not throw.
- Lucide `chevron-right`: one star path with 3 stars (24 points) and one link path with 3 points; with `width: 2` the link's `stroke-width` doubles.
- A 2 000-point zig-zag at `detail: 0.2` stays within its operation cap (the cap reached is reported by a test-only counter, or the result is the decimated fallback).
- Tabler filled `heart`: a tint fill at `fill-opacity` 0.18 with both even-odd rings for `custom/ring`.
- Tabler filled `keyboard` at 16 px: the tint's path holds as many rings as the imported region (every key hole kept).

### Task 20: Tune, check, sign off, close

Task B of every-style.md.

**Watch on the sheet:** curves (Lucide `circle`, `clock`) must keep enough
stars to read round; at 16 px, links under half a pixel vanish on the light
band.
