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
- Create: `src/svg/rings.ts`, `src/svg/import.ts`
- Modify: `package.json` (dependency `polygon-clipping`, exact version)
- Test: `tests/svg/rings.test.ts`, `tests/svg/import.test.ts`

**Interfaces:**
- Produces:
  - `src/svg/rings.ts`: `interface FilledRegion { outer: P[]; holes: P[][]; sources: number[] }`, `function resolveFill(rings: P[][], rule: "nonzero" | "evenodd"): { regions: FilledRegion[]; ignored: number[] }` (`sources` and `ignored` are indices into `rings`).
  - `src/svg/import.ts`: `type HatchOverride = "none" | "all" | readonly number[]`; `interface ImportThresholds { bodyArea: number; dotRadius: number }`, `DEFAULT_THRESHOLDS = { bodyArea: 12, dotRadius: 1.25 }` (provisional; Task 18 tunes them); `interface ImportOptions { lineWidth: number; hatch?: HatchOverride; thresholds?: ImportThresholds }`; `interface SubpathInfo { index: number; element: string; closed: boolean; role: "body" | "line" | "fill" | "dot" | "hole" | "ignored"; centroid: P; pts: P[] }`; `interface ImportResult { art: Art; subpaths: SubpathInfo[] }`; `function importSvg(svgText: string, opts: ImportOptions): ImportResult`.

`resolveFill`: when no two rings cross and none crosses itself, build the
containment tree; the region directly inside ring R (and outside R's
children) has winding = sum of the orientations (±1) of R and its
ancestors; it is filled when the winding is non-zero (`nonzero`) or odd
(`evenodd`). A ring is kept only where filledness changes across it:
filled inside and empty outside → the `outer` of a region; empty inside
and filled outside → a hole of its parent's region; same on both sides →
`ignored`. When rings cross, use `polygon-clipping`: `evenodd` → `xor` of
all rings; `nonzero` → `union` of the rings wound like the largest ring,
`difference` the union of the others; every source ring is listed in some
region's `sources` or in `ignored`.

Classification, per subpath of `collectShapes` (indices count every
subpath of every shape in order, from 0; `pts` and `centroid` are in the
24 box):

- **Line width.** An imported line's `w` is `paint.strokeWidth / 2 * opts.lineWidth`.
- **Dot.** A shape with `circle` set and `r ≤ dotRadius`: filled → `dots` `[cx, cy, r]`; stroked only → `dots` `[cx, cy, r + w / 2]`. Role `dot`.
- **Filled shape** (fill true, stroke ignored): every subpath counts as closed, whatever its `Z`. `resolveFill` on its rings; each region whose outer ring has area ≥ `bodyArea` → `bodies` (`P[][]` when it has holes), else → `fills`. Roles: `body`/`fill` for a region's outer source ring, `hole`, `ignored`.
- **Stroked open subpath** → `lines` `{ pts, w }`, role `line`.
- **Stroked closed subpath**: a body candidate when its absolute shoelace area is ≥ `bodyArea`. Candidates are taken largest first; one whose every point lies inside an accepted body is not a body. Body → `bodies` (the ring); otherwise → `lines` `{ pts, w, closed: true }`.
- **Overrides.** "Eligible" means a stroked closed subpath or a filled region's outer ring. `"none"`: no bodies; eligible stroked subpaths become closed lines, filled regions become `fills`. `"all"`: every eligible subpath is a body, area and nesting ignored. `number[]`: exactly those indices are bodies, the rest as under `"none"`. An index out of range, or not eligible, throws `SvgError` `bad-override` naming the index.

- [ ] **Step 1: Write failing tests** for `resolveFill`: an `evenodd` square with a square hole → one region with one hole; the same rings under `nonzero` drawn same-direction → one region, inner ring `ignored`; opposite direction → one hole; three concentric rings oriented `+,+,−` under `nonzero` → one region, no holes, rings 1 and 2 `ignored`; a square, a hole, and an island inside the hole (`evenodd`) → two regions; two overlapping squares (`nonzero`, same direction) → one region whose outer ring covers both (area = union area within 1e-6).
- [ ] **Step 2: Write failing tests** for `importSvg`:
  - Lucide `calendar` (from `node_modules`), `lineWidth 1.75`: the `rect` is the only body; the three paths are lines with `w` 1.75; roles in document order `line, line, body, line`.
  - A stroked square of side 2 → closed line; two stroked concentric squares (16 and 8) → outer body, inner closed line.
  - Tabler filled `heart` → one body, no lines; Tabler filled `plus` (no `Z`) → treated as closed, its outer ring eligible for `[0]`.
  - Lucide `ellipsis` (three `circle r=1`, stroke 2) → three `dots` of radius `1 + 1.75 / 2`.
  - Overrides on `calendar`: `"none"` → no bodies; `"all"` → `rect` body; `[2]` → `rect` body; `[0]` → `bad-override` (open); `[9]` → `bad-override`.
- [ ] **Step 3: Run** both files. Expected: FAIL.
- [ ] **Step 4: Implement** `rings.ts` and `import.ts`. Point-in-polygon by even-odd ray casting; centroid as the mean of the ring's points.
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
- Modify: `src/index.ts` (export the core API: `drawIcon`, `svgDocument`, `reprefixIds`, `pickDrawing` later, `importSvg`, `bindStyle`, `PEN_DEFAULTS`, `PEN_RANGES`, `STYLE_NAMES`, `SvgError`, `ConfigError`, and the types)
- Test: `tests/draw.test.ts`, `tests/golden.test.ts`

**Interfaces:**
- Consumes: `importSvg`, `HatchOverride`, `ImportThresholds`, `BoundStyle`.
- Produces:
  - `interface DrawRequest { svg: string; pack: string; name: string; style: BoundStyle; seed: string; sizes?: readonly number[]; idPrefix: string; hatch?: HatchOverride; thresholds?: ImportThresholds }` (`pack` is a plain string in the core; the CLI passes a `PackId`).
  - `interface Drawing { size: number | undefined; idPrefix: string; body: string }`, `interface DrawnIcon { pack: string; name: string; drawings: Drawing[] }`.
  - `function drawIcon(req: DrawRequest): DrawnIcon`: imports once with `lineWidth: style.lineWidth`, then draws once per size (ascending) with seed `` `${seed}/${pack}/${name}` `` and id prefix `idPrefix` (no sizes) or `` `${idPrefix}-${size}` ``. Without sizes, one drawing with `size: undefined`.
  - `function svgDocument(body: string): string` → `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">${body}</svg>`.
  - `function reprefixIds(body: string, from: string, to: string): string`: rewrites every `id="<from>-…"` and `url(#<from>-…)` to use `to`; nothing else changes.

- [ ] **Step 1: Write failing tests** in `tests/draw.test.ts`: same request twice → identical; different `seed` → different bodies; `sizes: [24, 16]` → drawings ordered `16, 24`, ids prefixed `p-16-` and `p-24-`; `hatch: "none"` → no `<clipPath`; `reprefixIds(body, "p", "q")` leaves no `p-` id or reference and the same number of ids.
- [ ] **Step 2: Write `tests/golden.test.ts`**: draws, at defaults with seed `"golden"` and `idPrefix` `pi-<pack>-<name>`, Lucide `calendar`, `settings`, `ellipsis`, `chevron-right`, Tabler `calendar`, Tabler filled `heart`, and compares each `svgDocument` to `tests/fixtures/golden/<pack>-<name>.svg`. With `UPDATE_GOLDEN=1` it writes the files instead.
- [ ] **Step 3: Run** both. Expected: FAIL.
- [ ] **Step 4: Implement** `src/draw.ts` and the exports.
- [ ] **Step 5: Run** `UPDATE_GOLDEN=1 bun test ./tests/golden.test.ts`, open two or three of the written SVGs to check they look like pen-drawn versions of their sources, then `bun run test && bun run typecheck`. Expected: PASS.
- [ ] **Step 6: Commit** `feat: draw one icon from SVG text`. Run the section's Codex review, fix confirmed findings, append the handoff entry, push.
