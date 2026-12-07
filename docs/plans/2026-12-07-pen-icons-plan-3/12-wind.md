# Section 12: Wind (`wind`)

**Start here.** Read [every-style.md](every-style.md), the styles spec's
`wind` entry, and the spike's `wind` (`sketches.ts.txt` lines 1460–1486,
`plain` and `shrink` at 1259–1280). Reuses `inkCoverage` (section 11).

**Look:** a gust. The icon drawn plainly and scaled down a little to leave
room, with streaks trailing off every edge that faces away from the wind.

**Settings** (`WindSettings`; no integers):

| Setting | Start | Range | Meaning |
|---|---|---|---|
| `width` | 1.8 | 0.5–4 | stroke width for a source stroke of 2 |
| `direction` | 0 | 0–360 | where the wind blows toward, degrees (0: left to right, 90: downward) |
| `scale` | 0.84 | 0.6–1 | the icon's scale about the box centre |
| `streaks.spacing` | 0.45 | 0.2–2 | between scan rows across the wind |
| `streaks.density` | 0.65 | 0–1 | chance of a streak at each trailing edge |
| `streaks.length` | 7 | 0–12 | longest streak, units (seeded, skewed short) |
| `streaks.opacity` | 0.6 | 0–1 | mean streak opacity (seeded ±0.25) |

**Treatments:** the Art scaled by `scale` about (12, 12) and moved 1.5 units
upwind (`scaleArt(art, k, offset)`, which scales line widths and dot radii
too). The plain icon: strokes stroked at their width, fills and filled
bodies solid (even-odd), unfilled bodies as their rings, dots as discs,
`clear`/`over` through `layered`. Streaks: scan rows `streaks.spacing` apart
across the wind direction over the box (rotated by `direction` with the
portable `cos`/`sin`); along each row, sample `inkCoverage` every 0.2 units
downwind; at each ink-to-no-ink step, with chance `density`, a streak from
that point downwind, butt caps, a seeded width level (`spacing` × 0.55,
0.7 or 0.9) and a seeded opacity rounded to 0.1. Streaks with the same width
level and opacity share one `path` (at most 3 × 11 paths).

**Small** (`windForSize`): at 16 px and below spacing × 2, density × 0.75,
length × 0.6, scale nearer 1 (0.9), blended to the full form at 20 px.

**Helper:** `src/styles/shared/plain.ts`: `plainBody(c: Canvas, art: Art, width: number): string`
(the plain icon) and `scaleArt(art: Art, k: number, offset: P): Art`.

---

### Task 27: The Wind style

Task A of every-style.md (filled bodies are drawn solid and streak like any
ink), with these behaviour tests:
- Lucide `minus` at `direction` 0: every streak starts at x ≥ the line's right end − 0.3 and runs right (positive `h`/`l` x component); at 180 every streak runs left; at 90 every streak runs down.
- With `streaks.density: 0` no streak path; with `scale: 1` the plain icon's points match the unscaled Art (moved 1.5 units upwind).
- `scaleArt` scales a line's `w` and a dot's radius by `k`.
- Tabler filled `heart`: a solid even-odd fill, and streaks.
- Budget regression: Tabler filled `keyboard` at defaults, sizes `[16, 24]`, draws (`coverageWork` over Wind's scan samples keeps `work` under `WORK_BUDGET`).

### Task 28: Tune, check, sign off, close

Task B of every-style.md.

**Watch on the sheet:** at 16 px the scaled-down icon plus streaks can read
smaller than its neighbours in other styles; streaks crossing back over
other parts of the icon (Lucide `settings`' teeth) must not hide them.
