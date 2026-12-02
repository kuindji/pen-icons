# Section 3: Import, styles, drawing an icon

**Start here.** Read the spec's Importer, Pen style, Determinism, Size
variants, Seeds and Style interface sections, and the plan index. Core only:
no `node:*` imports in `src/` (tests may read `node_modules`), trigonometry
only through `src/math.ts`.

**Consumes:** `Art`, `P`, `Shape`, `Line`, `Dot` (`src/geom/types.ts`);
`Pen`, `ICON_PEN`, `penBody` (`src/styles/pen/render.ts`);
`collectShapes`, `SourceShape`, `Paint` (`src/svg/shapes.ts`); `Subpath`
(`src/svg/path.ts`); `SvgError` (`src/svg/errors.ts`).

**Produces for later sections:** `importSvg`, `bindStyle`, `drawIcon`,
`svgDocument`, `reprefixIds`, `ConfigError`, golden output files.

---

### Task 8: Classify shapes into Art

**Files:**
- Create: `src/svg/fill.ts`, `src/svg/import.ts`
- Modify: `package.json` (dependency `clipper-lib`, dev dependency `@types/clipper-lib`, exact versions)
- Test: `tests/svg/fill.test.ts`, `tests/svg/import.test.ts`

**Interfaces:**
- Produces:
  - `src/svg/fill.ts`: `interface FilledRegion { outer: P[]; holes: P[][]; outerSources: number[]; holeSources: number[] }`, `function resolveFill(rings: P[][], rule: "nonzero" | "evenodd"): FilledRegion[]` (source indices index into `rings`).
  - `src/svg/import.ts`: `type HatchOverride = "none" | "all" | readonly number[]`; `interface ImportThresholds { bodyArea: number; dotRadius: number }`, `DEFAULT_THRESHOLDS = { bodyArea: 12, dotRadius: 1.25 }` (provisional; Task 18 tunes them); `interface ImportOptions { lineWidth: number; hatch?: HatchOverride; thresholds?: ImportThresholds }`; `interface SubpathInfo { index: number; element: string; closed: boolean; role: "body" | "line" | "fill" | "dot" | "hole" | "ignored"; centroid: P; pts: P[] }`; `interface ImportResult { art: Art; subpaths: SubpathInfo[] }`; `function importSvg(svgText: string, opts: ImportOptions): ImportResult`.

`resolveFill` scales coordinates by 2^20 to integers, sets
`StrictlySimple = true` on the `Clipper` instance (so a figure-eight comes
back as two simple contours, never one self-touching one), runs
`Execute(ctUnion, PolyTree, fillType, fillType)` with all rings as subject
paths and `pftNonZero` or `pftEvenOdd`, and turns the `PolyTree` into
regions (each outer contour with its direct holes; islands inside holes are
new regions). This gives SVG's exact filled area for nested, crossing,
opposite-wound and self-crossing rings. A source ring belongs to a
region's `outerSources` when some edge of the region's outer contour
overlaps some segment of that ring with positive length: project the
source segment onto the contour edge's direction; the shared interval of
the two projections must be longer than 2 scaled units, and at both ends of
that shared interval the two segments must be within 2 scaled units of each
other (measured there, not at the segments' far endpoints, so Clipper's
rounding of intersection points does not break the match). Same for
`holeSources` and a hole. A ring that only touches the contour at points
does not count; one source may belong to several
regions. More than 20 000 output vertices for one icon throws `SvgError`
`too-complex`. `clipper-lib` is
CommonJS: import it as `import ClipperLib from "clipper-lib"` and cover that
import in the packed Node and browser tests (Task 16).

Classification, per subpath of `collectShapes` (indices count every
subpath of every shape in order, from 0; `pts` and `centroid` are in the
24 box):

- **Line width.** An imported line's `w` is `paint.strokeWidth / 2 * opts.lineWidth`.
- **Dot.** Checked first. A shape with `circle` set and `r ≤ dotRadius`: filled → `dots` `[cx, cy, r]`; stroked only → `dots` `[cx, cy, r + w / 2]`. Role `dot`; dots are never body candidates or override-eligible.
- **Filled shape** (fill true): every subpath counts as closed, whatever its `Z`. `resolveFill` on its rings; each region whose filled area (outer contour minus its holes) is ≥ `bodyArea` → `bodies` (`P[][]` when it has holes), else → `fills`. If the regions' total area is below 1e-6 (a two-point path, a degenerate shape), the shape is treated as stroked-only when it has a stroke, and dropped otherwise. A stroke on a filled shape is otherwise ignored, except on a subpath that adds no filled area: `resolveFill` on that subpath's ring alone (with the shape's fill rule) yields no region of area ≥ 1e-6, e.g. the `M16 20H22` in `M4 4H14V14H4Z M16 20H22`. When the shape has a stroke, such a subpath is drawn as a stroked line at its own index, keeping its own `closed`. Roles: a subpath in some region's `outerSources` → `body` or `fill` (body wins); only in `holeSources` → `hole`; in neither → `ignored`.
- **Stroked open subpath** → `lines` `{ pts, w }`, role `line`. A subpath with `drawn: false` (a bare `M`) paints nothing in SVG and gets role `ignored`. A drawn subpath of zero length (all points within 1e-9 of the first, e.g. Lucide's `<line x1="12" x2="12" y1="8" y2="8"/>`) follows its cap: `round` or `square` → `dots` `[x, y, w / 2]`, role `dot`; `butt` → no ink, role `ignored`.
- **Stroked closed subpath** (fill false): a body candidate when its absolute shoelace area is ≥ `bodyArea`. All filled shapes are classified before any stroked candidate, and their bodies count as accepted bodies. Candidates are taken largest first; one lying wholly inside the ink of an accepted body (every vertex inside its outer contour and outside its holes, and no edge crossing any of its contours) is not a body. Body → `bodies` (the ring); otherwise → `lines` `{ pts, w, closed: true }`.
- **Overrides.** Eligible indices: stroked closed subpaths that are not dots, and subpaths in some filled region's `outerSources`. `"none"`: no bodies; stroked ones become closed lines, filled regions become `fills`. `"all"`: every stroked closed subpath and every filled region is a body, area and nesting ignored. `number[]`: a stroked subpath is a body when listed; a filled region is a body when any of its `outerSources` is listed (one index may select several regions); everything else as under `"none"`. An index out of range or not eligible throws `SvgError` `bad-override` naming the index.

- [ ] **Step 1: Write failing tests** for `resolveFill` (compare areas within 1e-6 and region/hole counts): `evenodd` square with a square hole → one region, one hole; same rings `nonzero` same-direction → one region, no hole; opposite direction → one hole; three concentric rings `+,+,−` under `nonzero` → one region, no holes; square, hole, island (`evenodd`) → two regions; two partly overlapping squares of opposite orientation under `nonzero` → the overlap is empty (filled area = sum of the exclusive parts) and both are in `outerSources`; two overlapping same-direction squares → one region, area = union, both sources in its `outerSources`; a ring traced twice under `evenodd` → no region; a self-crossing figure-eight `[[2,2],[22,22],[2,22],[22,2]]` under both rules → two simple regions of area 100 each (no contour visits a point twice); a horizontal and a vertical rectangle crossing through their middles with opposite winding under `nonzero` → the centre is empty, the result splits into four arms, and the horizontal ring is in the `outerSources` of all four arms (it contributes edges to the vertical arms too); a square touching another square only at a corner is not in the other's `outerSources`; a triangle `(0,12)`, `(20,5+2⁻²⁰)`, `(20,19−2⁻²⁰)` minus a vertical strip `x = 1…2` (`evenodd` with the strip as a second ring crossing it) → the triangle's index is in the `outerSources` of the left fragment; two same-direction squares sharing part of one side, merged, both appear in the merged region's `outerSources` even where one contributes only the middle of a merged edge.
- [ ] **Step 2: Write failing tests** for `importSvg`:
  - Lucide `calendar` (from `node_modules`), `lineWidth 1.75`: the `rect` is the only body; the three paths are lines with `w` 1.75; roles in document order `line, line, body, line`.
  - A stroked square of side 2 → closed line; two stroked concentric squares (16 and 8) → outer body, inner closed line; the triangle `(4,5)`, `(20,5)`, `(12,20)` beside the U outline `M2 2H7V17H17V2H22V22H2Z` (its vertices inside the U, its top edge crossing the opening) → both bodies.
  - A filled `evenodd` 8 × 8 square with a 7.5 × 7.5 hole (filled area 7.75) → `fills`, not a body.
  - A filled 20 × 20 square with a stroked closed 6 × 6 square inside its ink → one body and one closed line; the same stroked square inside a 10 × 10 hole of the filled square → two bodies.
  - Tabler filled `heart` → one body, no lines; Tabler filled `plus` (no `Z`) → treated as closed, eligible for `[0]`.
  - `<line … stroke="#000"/>` and `<path d="M0 0L12 0" stroke="#000"/>` with default fill → one line each, no fill or body.
  - `M2 2H10M20 20` stroked → one `lines` entry, index 1 role `ignored`.
  - `<path d="M4 4H14V14H4Z M16 20H22" fill="#000" stroke="#000"/>` → index 0 a `body` (area 100), index 1 a `line`; the figure-eight filled and stroked → two bodies, no lines.
  - Lucide `circle-divide` → one body (the circle), one line, two `dots` of radius `1.75 / 2`; `<path d="M8 8L8 8" stroke="#000"/>` (butt cap) → no ink, role `ignored`.
  - Lucide `ellipsis` (three `circle r=1`, stroke 2) → three `dots` of radius `1 + 1.75 / 2`; with `"all"` still three dots and no bodies; with `[0]` → `bad-override`.
  - Overrides on `calendar`: `"none"` → no bodies; `"all"` → `rect` body; `[2]` → `rect` body; `[0]` → `bad-override` (open); `[9]` → `bad-override`. On two overlapping filled squares merged into one region: `[0]` and `[1]` each make that region a body.
- [ ] **Step 3: Run** both files. Expected: FAIL.
- [ ] **Step 4: Implement** `fill.ts` and `import.ts`. Point-in-polygon by even-odd ray casting; centroid as the mean of the ring's points.
- [ ] **Step 5: Run** both files. Expected: PASS.
- [ ] **Step 6: Commit** `feat: classify SVG shapes into bodies, lines, fills and dots`.

### Task 9: Style interface and the Pen style

**Files:**
- Create: `src/config/errors.ts`, `src/styles/types.ts`, `src/styles/pen/style.ts`, `src/styles/index.ts`
- Test: `tests/styles/pen/style.test.ts`

**Interfaces:**
- Produces:
  - `src/config/errors.ts`: `class ConfigError extends Error { path: string }` (`path` like `settings.hatch.angle`; the message names it).
  - `src/styles/types.ts`: `interface DrawContext { seed: string; size: number | undefined; idPrefix: string }`, `interface Style<S> { name: string; defaults: S; validate(raw: unknown, path: string): S; lineWidth(settings: S): number; draw(art: Art, settings: S, ctx: DrawContext): string }` (the spec's interface), `interface BoundStyle { name: StyleName; settings: unknown; lineWidth: number; draw(art: Art, ctx: DrawContext): string }`.
  - `src/styles/pen/style.ts`: `interface PenSettings { wobble: number; outlineWidth: number; lineWidth: number; secondPass: number; hatch: { angle: number; spacing: number; width: number; opacity: number; coverage: number } }`, `PEN_DEFAULTS` (spec table: 0.2, 1.6, 1.75, 0.7, hatch 60, 1.5, 0.5, 0.7, 0.55), `PEN_RANGES` (below), `penForSize(s: PenSettings, size: number | undefined): Pen`, `penStyle: Style<PenSettings>`.
  - `src/styles/index.ts`: `type StyleName = "pen"`, `STYLE_NAMES: readonly StyleName[]`, `bindStyle(name: string, rawSettings: unknown, path?: string): BoundStyle` (unknown name → `ConfigError` path `style`; settings errors carry `path` prefix, default `settings`).

`validate` deep-merges a partial object over the defaults. Unknown keys and
non-numbers throw `ConfigError` with the full path; numbers outside
`PEN_RANGES` throw too: `wobble` [0, 1], `outlineWidth` [0.2, 4],
`lineWidth` [0.2, 4], `secondPass` [0, 4], `hatch.angle` [0, 180],
`hatch.spacing` [0.5, 8], `hatch.width` [0.1, 2], `hatch.opacity` [0, 1],
`hatch.coverage` [0, 1].

`penForSize` maps settings to `Pen` (`amp = wobble`, `outline`, `lineW`,
`second`, `hatch { angle, sp, w, o, frac }`, `lineScale 1`). For `size`
undefined or ≥ 20 that is the result. At ≤ 14 it applies BearingKind's
light-b ratios to the icon pen: `amp × 0.8`, `outline × 1.15/1.6`,
`lineW × 1.3/1.75`, `lineScale = 1.3/1.75`, `second = 0`,
`hatch.sp × 2.4/1.5`, `hatch.w × 0.42/0.5`, `hatch.o × 0.6/0.7`,
`hatch.frac × 0.5/0.55`. Between 14 and 20 each factor is interpolated
linearly, except `second`, which is the settings' value above 14 and 0 at
14 and below. Provisional; Task 18 tunes them.

- [ ] **Step 1: Write failing tests**: `validate({}, "settings")` equals `PEN_DEFAULTS`; `{ hatch: { angle: 45 } }` keeps other hatch defaults; `{ wobbel: 1 }` → `ConfigError` path `settings.wobbel`; `{ hatch: { angle: 200 } }` → path `settings.hatch.angle`; `penForSize(PEN_DEFAULTS, undefined)` deep-equals `{ ...ICON_PEN, lineScale: 1 }`; at 14: `outline` 1.15 (within 1e-9), `lineScale` 1.3/1.75, `second` 0; at 17: `outline` strictly between and `second` 0.7; `bindStyle("pen", {}).draw(art, ctx)` equals `penBody(art, { seed: ctx.seed, idPrefix: ctx.idPrefix, pen: penForSize(PEN_DEFAULTS, ctx.size) })`; `bindStyle("ink", {})` → path `style`.
- [ ] **Step 2: Run** `bun test ./tests/styles/pen/style.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the four files.
- [ ] **Step 4: Run** the file. Expected: PASS.
- [ ] **Step 5: Commit** `feat: style interface and Pen style settings`.

### Task 10: Drawing one icon

**Files:**
- Create: `src/draw.ts`, `tests/fixtures/golden/` (generated)
- Create: `tests/fixtures/golden/NOTICE.md` (the full `LICENSE` texts of `lucide-static@1.86.0`, Feather notice included, and `@tabler/icons@3.55.0`, for the committed pack-derived goldens)
- Modify: `src/index.ts` (export the core API: `drawIcon`, `svgDocument`, `reprefixIds`, `validateSizes`, `importSvg`, `bindStyle`, `PEN_DEFAULTS`, `PEN_RANGES`, `STYLE_NAMES`, `SvgError`, `ConfigError`, and the types)
- Test: `tests/draw.test.ts`, `tests/golden.test.ts`

**Interfaces:**
- Consumes: `importSvg`, `HatchOverride`, `ImportThresholds`, `BoundStyle`.
- Produces:
  - `interface DrawRequest { svg: string; pack: string; name: string; style: BoundStyle; seed: string; sizes?: readonly number[]; idPrefix: string; hatch?: HatchOverride; thresholds?: ImportThresholds }` (`pack` is a plain string in the core; the CLI passes a `PackId`).
  - `interface Drawing { size: number | undefined; idPrefix: string; body: string }`, `interface DrawnIcon { pack: string; name: string; drawings: Drawing[] }`.
  - `function validateSizes(raw: unknown): number[] | undefined`: `undefined` stays `undefined`; otherwise a non-empty array of integers in [8, 256], de-duplicated and sorted; anything else throws `ConfigError` with path `sizes` or `sizes.<i>`. Task 12's `resolveSizes` delegates to it.
  - `src/styles/pen/render.ts` gains `function penWork(art: Art, pen: Pen): number` (outside the parity-tested code): an estimate of the points the renderer will produce: for every ring and line, the per-edge `max(1, round(length / 0.55))` sums with closing edges counted, plus one per contour for its `M`, doubled for body rings when `pen.second > 0`; plus, for each body when `pen.hatch.frac > 0`, the hatch work over the same loop bounds `hatchFor` uses (lines from `lo` to `hi` step `sp`, each `round(lineLength / 1.4) + 1` points). It is a budget, not an exact count. `Style` gains `work(art: Art, settings: S, size: number | undefined): number` (the spec's Style interface is updated to match: every style must estimate its work) and `BoundStyle` `work(art: Art, size: number | undefined): number`.
  - `function drawIcon(req: DrawRequest): DrawnIcon`: validates `sizes` with `validateSizes`, imports once, and before drawing each size throws `SvgError` `too-complex` when `style.work(art, size)` exceeds 200 000; with `lineWidth: style.lineWidth`, then draws once per size (ascending) with seed `` `${seed}/${pack}/${name}` `` and id prefix `idPrefix` (no sizes) or `` `${idPrefix}-${size}` ``. Without sizes, one drawing with `size: undefined`.
  - `function svgDocument(body: string): string` → `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">${body}</svg>`.
  - `function reprefixIds(body: string, from: string, to: string): string`: rewrites every `id="<from>-…"` and `url(#<from>-…)` to use `to`; nothing else changes.

- [ ] **Step 1: Write failing tests** in `tests/draw.test.ts`: same request twice → identical; different `seed` → different bodies; `sizes: [24, 16]` → drawings ordered `16, 24`, ids prefixed `p-16-` and `p-24-`; `hatch: "none"` → no `<clipPath`; `sizes: []` → `ConfigError` path `sizes`; a custom SVG of 20 zig-zag polylines of 900 in-range points each (under the 20 000-point limit, over the outline work) → `too-complex`; 60 separate filled 48 × 48 squares at positions inside [−48, 72] in a 24 box with `hatch.spacing: 0.5` (outline work about 42 000, hatch work far over the budget) → `too-complex`, and the same with `hatch.coverage: 0` → drawn; `penWork` of Lucide `calendar` at defaults is within 10 % of the number of drawn points in its rendered markup (one per `M` and one per `C` command, outside `<clipPath>` elements); `reprefixIds(body, "p", "q")` leaves no `p-` id or reference and the same number of ids.
- [ ] **Step 2: Write `tests/golden.test.ts`**: draws, at defaults with seed `"golden"` and `idPrefix` `pi-<pack>-<name>`, Lucide `calendar`, `settings`, `ellipsis`, `chevron-right`, Tabler `calendar`, Tabler filled `heart`, and three custom SVGs kept in `tests/fixtures/custom/` (`boundary`: `<path d="M0 0L0.275 0.7778174593052023" stroke="#000"/>` in a 24 box; `crossing`: two overlapping filled squares of opposite orientation; `ring`: a filled `evenodd` circle with a circular hole, the React Native device-gate fixture), and compares each `svgDocument` to `tests/fixtures/golden/<pack>-<name>.svg`. With `UPDATE_GOLDEN=1` it writes the files instead.
- [ ] **Step 3: Run** both. Expected: FAIL.
- [ ] **Step 4: Implement** `src/draw.ts` and the exports.
- [ ] **Step 5: Run** `UPDATE_GOLDEN=1 bun test ./tests/golden.test.ts`, open two or three of the written SVGs to check they look like pen-drawn versions of their sources, then `bun run test && bun run typecheck`. Expected: PASS.
- [ ] **Step 6: Commit** `feat: draw one icon from SVG text`. Run the section's Codex review, fix confirmed findings, append the handoff entry, push.
