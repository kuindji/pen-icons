# Section 5: Rough (`rough`)

**Start here.** Read [every-style.md](every-style.md), the styles spec's
`rough` entry, and the spike's `rough` (`sketches.ts.txt` lines 367–431).
Reuses `parallelLines` (section 3).

**Look:** a loose sketch. Strokes doubled, missing each other and
overshooting their ends; closed loops overlap instead of closing; bodies
filled with a zig-zag scribble.

**Settings** (`RoughSettings`; integers: `passes`):

| Setting | Start | Range | Meaning |
|---|---|---|---|
| `width` | 1.4 | 0.3–3 | first pass's width for a source stroke of 2 |
| `passes` | 2 | 1–3 | passes per stroke (each later one at 0.7 × width) |
| `roughness` | 0.38 | 0–1 | jitter (`wander` amplitude, inertia 0.6) |
| `overshoot` | 0.55 | 0–2 | mean overshoot of open ends, units (seeded 0.55–1.45 ×) |
| `scribble.angle` | 139 | 0–180 | zig-zag direction |
| `scribble.spacing` | 1.6 | 0.5–5 | between zig-zag turns |
| `scribble.width` | 0.55 | 0.1–1.5 | scribble width |
| `scribble.opacity` | 0.75 | 0–1 | scribble opacity |

**Treatments:** each stroke resampled at 1 unit and jittered per pass; open
ends pushed outward along their end direction by a seeded overshoot; a
closed loop does not close: it runs on past its start by 12 % of its points
(each jittered by up to 0.25). Unfilled body: one zig-zag polyline through
the ends of `parallelLines` (alternating ends), wandered, clipped to the body
(even-odd), under the passes. Filled bodies and fills: solid fill of the
wandered rings under the passes (no scribble). Dots: discs.

**Small** (`roughForSize`): at 16 px and below one pass and scribble spacing
× 1.4; roughness × 0.6, overshoot × 0.6, blended to the full form at 20 px.

---

### Task 13: The Rough style

Task A of every-style.md, with these behaviour tests:
- Lucide `chevron-right` at no size: 2 stroked paths, the second at 0.7 × the first's width; at 16 px one.
- `roughLine` (exported from `render.ts`) on an open two-point line `[[0,0],[10,0]]` with roughness 0: the first point is left of x 0 and the last right of x 10 by 0.3–0.8 units each; on a closed 10 × 10 square, the run's last point is past its first along the ring (it covers more than the ring's perimeter).
- Lucide `calendar`'s body: one scribble path inside a body clip; Tabler filled `heart`: a solid fill and no scribble.

### Task 14: Tune, check, sign off, close

Task B of every-style.md.

**Watch on the sheet:** overshoots crossing into neighbours on dense icons
(Tabler `calendar`'s grid, Lucide `table`), and the scribble's grey at 16 px
inside small bodies.
