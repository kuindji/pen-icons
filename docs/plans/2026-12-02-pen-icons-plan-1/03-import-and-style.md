# Section 3: Import, styles, drawing an icon

**Start here.** Read the spec's Importer, Pen style, Size variants, Seeds and
Style interface sections, and the plan index. Core only: no `node:*` imports
in `src/` (tests may read `node_modules`).

**Consumes:** `Art`, `P`, `Shape`, `Line`, `Dot` (`src/geom/types.ts`);
`Pen`, `ICON_PEN`, `penBody` (`src/styles/pen/render.ts`);
`collectShapes`, `SourceShape`, `Paint` (`src/svg/shapes.ts`); `Subpath`
(`src/svg/path.ts`); `SvgError` (`src/svg/errors.ts`).

**Produces for later sections:** `importSvg`, `bindStyle`, `drawIcon`,
`svgDocument`, `ConfigError`, golden output files.

---

### Task 7: Classify shapes into Art

**Files:**
- Create: `src/svg/import.ts`
- Modify: `src/svg/errors.ts` (add code `"bad-override"`)
- Test: `tests/svg/import.test.ts`

**Interfaces:**
- Produces:
  - `type HatchOverride = "none" | "all" | readonly number[]`
  - `interface ImportThresholds { bodyArea: number; dotRadius: number }`, `DEFAULT_THRESHOLDS: ImportThresholds = { bodyArea: 12, dotRadius: 1.25 }` (provisional; Task 17 tunes them).
  - `interface ImportOptions { lineWidth: number; hatch?: HatchOverride; thresholds?: ImportThresholds }`
  - `interface SubpathInfo { index: number; element: string; closed: boolean; role: "body" | "line" | "fill" | "dot" | "hole"; centroid: P }`
  - `interface ImportResult { art: Art; subpaths: SubpathInfo[] }`
  - `function importSvg(svgText: string, opts: ImportOptions): ImportResult`

Rules, applied per subpath of `collectShapes` (indices count every subpath
of every shape in order, from 0):

- **Line width.** An imported line's `w` is `paint.strokeWidth / 2 * opts.lineWidth` (source width 2 draws at `lineWidth`).
- **Stroked open subpath** → `lines` entry `{ pts, w }`, role `line`.
- **Dot.** A shape with `circle` set and `r ≤ dotRadius`: filled → `dots` `[cx, cy, r]`; stroked → `dots` `[cx, cy, r + w / 2]`. Role `dot`.
- **Stroked closed subpath** (fill false): a body candidate when its absolute shoelace area is at least `bodyArea`. Candidates are taken largest first; one whose every point lies inside an accepted body is not a body. A body → `bodies` (the ring); anything else → `lines` `{ pts, w, closed: true }`.
- **Filled shape** (fill true, with or without stroke): all its subpaths are treated as closed rings. A ring is a hole when it lies inside another ring of the same shape and, for `evenodd`, its containment depth is odd, or for `nonzero`, its signed area has the opposite sign to its innermost container. Each outer ring with its holes is one `Shape` (`P[][]` when it has holes). Area at least `bodyArea` → `bodies`; otherwise → `fills`. Holes get role `hole`.
- **Overrides.** `"none"`: no bodies; stroked closed subpaths become closed lines, filled shapes become `fills`. `"all"`: every stroked closed subpath and every filled outer ring is a body, nesting and area ignored. `number[]`: exactly those indices are bodies, everything else as under `"none"`. An index that is out of range, open, or a hole throws `SvgError` code `bad-override` naming the index.

- [ ] **Step 1: Write failing tests**:
  - Lucide `calendar` (read from `node_modules/lucide-static/icons/calendar.svg`), `lineWidth 1.75`: the `rect` is the only body; the three paths are lines with `w` 1.75; `subpaths` has 4 entries with roles `line, line, body, line` in document order.
  - A stroked square of side 2 (area 4) → closed line, not a body.
  - Two stroked concentric squares (sides 16 and 8) → the outer is a body, the inner a closed line.
  - Tabler filled `heart` → one body, no lines.
  - A filled `evenodd` square with a square hole → one body whose `Shape` has 2 rings; subpath roles `body, hole`.
  - A filled `nonzero` ring drawn as outer clockwise + inner counter-clockwise → one body with a hole; same with both clockwise → one body without a hole and the inner ring not reported as a hole.
  - Lucide `ellipsis` (three `circle r=1`, stroke 2) → three `dots` of radius `1 + 1.75 / 2`.
  - Overrides on `calendar`: `"none"` → no bodies; `"all"` → `rect` is a body; `[2]` → `rect` is a body; `[0]` throws `bad-override` (index 0 is open); `[9]` throws `bad-override`.
- [ ] **Step 2: Run** `bun test ./tests/svg/import.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `importSvg`. Point-in-polygon by even-odd ray casting; centroid as the mean of the ring's points.
- [ ] **Step 4: Run** the file. Expected: PASS.
- [ ] **Step 5: Commit** `feat: classify SVG shapes into bodies, lines, fills and dots`.

### Task 8: Style interface and the Pen style

**Files:**
- Create: `src/config/errors.ts`, `src/styles/types.ts`, `src/styles/pen/style.ts`, `src/styles/index.ts`
- Test: `tests/styles/pen/style.test.ts`

**Interfaces:**
- Produces:
  - `src/config/errors.ts`: `class ConfigError extends Error { path: string }` (`path` like `settings.hatch.angle`; message names it).
  - `src/styles/types.ts`: `interface DrawContext { seed: string; size: number | undefined; idPrefix: string }`, `interface Style<S> { name: string; defaults: S; validate(raw: unknown, path: string): S; lineWidth(settings: S): number; draw(art: Art, settings: S, ctx: DrawContext): string }`, `interface BoundStyle { name: StyleName; settings: unknown; lineWidth: number; draw(art: Art, ctx: DrawContext): string }`.
  - `src/styles/pen/style.ts`: `interface PenSettings { wobble: number; outlineWidth: number; lineWidth: number; secondPass: number; hatch: { angle: number; spacing: number; width: number; opacity: number; coverage: number } }`, `PEN_DEFAULTS: PenSettings` (spec table: 0.2, 1.6, 1.75, 0.7, hatch 60, 1.5, 0.5, 0.7, 0.55), `penForSize(s: PenSettings, size: number | undefined): Pen`, `penStyle: Style<PenSettings>`.
  - `src/styles/index.ts`: `type StyleName = "pen"`, `STYLE_NAMES: readonly StyleName[]`, `bindStyle(name: string, rawSettings: unknown): BoundStyle` (unknown name → `ConfigError` path `style`).

`validate` deep-merges a partial object over the defaults. Unknown keys and
non-numbers throw `ConfigError` with the full path; numbers outside these
ranges throw too: `wobble` [0, 1], `outlineWidth` [0.2, 4], `lineWidth`
[0.2, 4], `secondPass` [0, 4], `hatch.angle` [0, 180], `hatch.spacing`
[0.5, 8], `hatch.width` [0.1, 2], `hatch.opacity` [0, 1], `hatch.coverage`
[0, 1].

`penForSize` maps settings to `Pen` (`amp = wobble`, `outline`, `lineW`,
`second`, `hatch { angle, sp, w, o, frac }`, `lineScale 1`). For `size`
undefined or ≥ 20 that is the result. At ≤ 14 it multiplies by the light-a
ratios to BearingKind's icon pen: `amp × 0.8`, `outline × 1.15/1.6`,
`lineW × 1.3/1.75`, `lineScale = 1.3/1.75`, `second × 0.45/0.7`,
`hatch.sp × 2.3/1.5`, `hatch.w × 0.42/0.5`, `hatch.o × 0.6/0.7`,
`hatch.frac × 0.5/0.55`. Between 14 and 20 each factor is interpolated
linearly. These values are provisional; Task 17 tunes them on the sample
sheet.

- [ ] **Step 1: Write failing tests**: `validate({})` equals `PEN_DEFAULTS`; `validate({ hatch: { angle: 45 } })` keeps other hatch defaults; `validate({ wobbel: 1 })` throws `ConfigError` with `path` `settings.wobbel`; `validate({ hatch: { angle: 200 } })` throws path `settings.hatch.angle`; `penForSize(PEN_DEFAULTS, undefined)` deep-equals `{ ...ICON_PEN, lineScale: 1 }`; `penForSize(PEN_DEFAULTS, 14).outline` is `1.15` (within 1e-9) and `.lineScale` is `1.3/1.75`; `penForSize(PEN_DEFAULTS, 17)` lies strictly between; `bindStyle("pen", {}).draw(art, ctx)` equals `penBody(art, { seed: ctx.seed, idPrefix: ctx.idPrefix, pen: penForSize(PEN_DEFAULTS, ctx.size) })`; `bindStyle("ink", {})` throws path `style`.
- [ ] **Step 2: Run** `bun test ./tests/styles/pen/style.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the four files.
- [ ] **Step 4: Run** the file. Expected: PASS.
- [ ] **Step 5: Commit** `feat: style interface and Pen style settings`.

### Task 9: Drawing one icon

**Files:**
- Create: `src/draw.ts`, `tests/fixtures/golden/` (generated)
- Modify: `src/index.ts` (export the public core API: `drawIcon`, `svgDocument`, `importSvg`, `bindStyle`, `PEN_DEFAULTS`, `STYLE_NAMES`, `SvgError`, `ConfigError`, and the types)
- Test: `tests/draw.test.ts`, `tests/golden.test.ts`

**Interfaces:**
- Consumes: `importSvg`, `HatchOverride`, `ImportThresholds`, `BoundStyle`.
- Produces:
  - `interface DrawRequest { svg: string; pack: string; name: string; style: BoundStyle; seed: string; sizes?: readonly number[]; idPrefix: string; hatch?: HatchOverride; thresholds?: ImportThresholds }`
  - `interface Drawing { size: number | undefined; body: string }`, `interface DrawnIcon { pack: string; name: string; drawings: Drawing[] }`
  - `function drawIcon(req: DrawRequest): DrawnIcon`: imports once with `lineWidth: style.lineWidth`, then draws once per size (ascending) with seed `` `${seed}/${pack}/${name}` `` and id prefix `idPrefix` (no sizes) or `` `${idPrefix}-${size}` ``. Without sizes, one drawing with `size: undefined`.
  - `function svgDocument(body: string): string` → `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">${body}</svg>`.

- [ ] **Step 1: Write failing tests** in `tests/draw.test.ts`: same request twice → identical; different `seed` → different bodies; `sizes: [24, 16]` → drawings ordered `16, 24`, ids prefixed `p-16-` and `p-24-`; `hatch: "none"` → no `<clipPath`.
- [ ] **Step 2: Write `tests/golden.test.ts`**: draws, at defaults with seed `"golden"` and `idPrefix` `pi-<pack>-<name>`, Lucide `calendar`, `settings`, `ellipsis`, `chevron-right`, Tabler `calendar`, Tabler filled `heart`, and compares each `svgDocument` to `tests/fixtures/golden/<pack>-<name>.svg`. With `UPDATE_GOLDEN=1` it writes the files instead of comparing.
- [ ] **Step 3: Run** both. Expected: FAIL.
- [ ] **Step 4: Implement** `src/draw.ts` and the exports.
- [ ] **Step 5: Run** `UPDATE_GOLDEN=1 bun test ./tests/golden.test.ts`, open two or three of the written SVGs to check they look like pen-drawn versions of their sources, then `bun run test && bun run typecheck`. Expected: PASS.
- [ ] **Step 6: Commit** `feat: draw one icon from SVG text`. Run the section's Codex review, fix confirmed findings, append the handoff entry, push.
