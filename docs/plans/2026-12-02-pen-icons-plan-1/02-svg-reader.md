# Section 2: Reading SVG

**Start here.** Read the spec's Importer section and the plan index's Global
Constraints. Everything in this section is core: no `node:*` imports.

**Produces for later sections:** `collectShapes(svgText)`, which turns any
supported SVG into subpaths in the 24-unit box with their paint resolved.

---

### Task 4: XML to a node tree

**Files:**
- Create: `src/svg/errors.ts`, `src/svg/xml.ts`
- Modify: `package.json` (dependency `fast-xml-parser`, exact version)
- Test: `tests/svg/xml.test.ts`

**Interfaces:**
- Produces:
  - `src/svg/errors.ts`: `class SvgError extends Error { code: SvgErrorCode; element?: string }`, `type SvgErrorCode = "malformed" | "not-svg" | "no-size" | "unsupported-element" | "unsupported-attribute" | "bad-path" | "bad-transform"`.
  - `src/svg/xml.ts`: `interface SvgNode { name: string; attrs: Readonly<Record<string, string>>; children: SvgNode[] }`, `function parseSvg(text: string): SvgNode` returning the root `svg` element with document order preserved, comments, processing instructions and `DOCTYPE` dropped, text nodes dropped.

- [ ] **Step 1: Write failing tests**: Lucide's `calendar.svg` text (inline in the test, with its `<!-- @license -->` comment) parses to root `svg` with children `path, path, rect, path` in order and `rect.attrs.rx === "2"`; `"<svg"` throws `SvgError` code `malformed`; `"<html/>"` throws code `not-svg`; a document with `<?xml ...?>` and `<!DOCTYPE svg ...>` parses.
- [ ] **Step 2: Run** `bun test ./tests/svg/xml.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** with `fast-xml-parser`'s `XMLParser` (`preserveOrder: true`, `ignoreAttributes: false`, `attributeNamePrefix: ""`) and `XMLValidator.validate` for the `malformed` check.
- [ ] **Step 4: Run** the test file. Expected: PASS.
- [ ] **Step 5: Commit** `feat: parse SVG into a node tree`.

### Task 5: Path data and transforms

**Files:**
- Create: `src/svg/path.ts`, `src/svg/transform.ts`
- Test: `tests/svg/path.test.ts`, `tests/svg/transform.test.ts`

**Interfaces:**
- Consumes: `P` (`src/geom/types.ts`), `SvgError`.
- Produces:
  - `src/svg/path.ts`: `interface Subpath { pts: P[]; closed: boolean }`, `function flattenPath(d: string): Subpath[]`.
  - `src/svg/transform.ts`: `type Matrix = readonly [number, number, number, number, number, number]` (SVG `a b c d e f`), `IDENTITY`, `parseTransform(s: string): Matrix`, `multiply(m: Matrix, n: Matrix): Matrix` (m then n applied as `m × n`, SVG order), `applyMatrix(m: Matrix, p: P): P`, `matrixScale(m: Matrix): number` (`sqrt(|det|)`).

Flattening rules: every command `MmLlHhVvCcSsQqTtAaZz`, implicit repeats
(numbers after `M` are `L`), compact numbers (`1.5.5`, `-1-2`, `1e-3`). A
new subpath starts at each `M`; `Z` marks it closed and drops a final point
equal to the first; a command after `Z` without `M` starts a new subpath at
the closed one's start. Cubics in 10 segments, quadratics in 8 (as
BearingKind's `geom.ts` `Path`), arcs converted to centre form (SVG spec
F.6.5, radii scaled up when too small) in `max(2, ceil(|Δθ| / 10°))`
segments. Malformed data throws `SvgError` code `bad-path`.

- [ ] **Step 1: Write failing tests** for `flattenPath`: `"M2 2h4v4h-4z"` → one closed subpath of 4 points `[2,2],[6,2],[6,6],[2,6]`; `"M0 0L1 1M5 5l1 0"` → two open subpaths; `"M1 1 2 2 3 3"` → one subpath of 3 points; Tabler's `"M4 7a2 2 0 0 1 2 -2h12"` → the arc's points lie on the circle centred at `(6,7)` radius 2 (within 1e-9) and the path ends at `(18,5)`; an arc with radii too small for its endpoints still ends exactly at its endpoint; `"M0 0 L"` throws code `bad-path`.
- [ ] **Step 2: Write failing tests** for transforms: `parseTransform("translate(2 3) scale(2)")` maps `[1,1]` to `[4,5]`; `rotate(90 12 12)` maps `[12,2]` to `[22,12]` (within 1e-9); `matrix(1 0 0 1 5 6)`, `skewX(45)` map a point as defined; `"scale(2) foo(1)"` throws `bad-transform`; `matrixScale(parseTransform("scale(2 8)")) === 4`.
- [ ] **Step 3: Run** both files. Expected: FAIL.
- [ ] **Step 4: Implement** `path.ts` and `transform.ts`.
- [ ] **Step 5: Run** both files. Expected: PASS.
- [ ] **Step 6: Commit** `feat: flatten SVG path data and transforms`.

### Task 6: Shapes in the 24 box with resolved paint

**Files:**
- Create: `src/svg/shapes.ts`
- Test: `tests/svg/shapes.test.ts`

**Interfaces:**
- Consumes: `parseSvg`, `SvgNode`, `flattenPath`, `Subpath`, transform functions, `SvgError`.
- Produces: `interface Paint { stroke: boolean; fill: boolean; strokeWidth: number; fillRule: "nonzero" | "evenodd" }`, `interface SourceShape { element: string; subpaths: Subpath[]; paint: Paint; circle?: { cx: number; cy: number; r: number } }`, `function collectShapes(svgText: string): SourceShape[]`.

Rules:
- **Box.** From `viewBox`; else numeric `width`/`height` (a `px` suffix allowed); else `SvgError` `no-size`. Scale `s = 24 / max(w, h)`, centred: the shorter side is offset by half the difference.
- **Elements.** `path`, `circle`, `ellipse`, `rect` (with `rx`/`ry`, corners as arcs), `line`, `polyline`, `polygon`, nested `g` and `svg`; `transform` on any of them, composed with the parents'. `title`, `desc`, `metadata` are skipped. `use`, `symbol`, `defs`, `style`, `text`, `image`, `foreignObject`, `linearGradient`, `radialGradient`, `pattern`, `clipPath`, `mask`, `filter` throw `unsupported-element`; attributes `clip-path`, `mask`, `filter`, and a paint of `url(...)`, throw `unsupported-attribute`.
- **Paint.** `fill`, `stroke`, `stroke-width`, `fill-rule`, `display`, `visibility` from attributes and from the inline `style` attribute (style wins), inherited down the tree. SVG defaults: fill black, stroke none, width 1, `nonzero`. Any colour, `currentColor` included, counts as paint; `none` does not. `display: none` and `visibility: hidden` skip the element. An element with neither fill nor stroke is dropped (Tabler's invisible bounding path).
- **Units.** `strokeWidth` is in 24-box units: source width × `s` × `matrixScale` of the element's full transform.
- **Naming.** `element` is `<tag>#<n>`, `n` the element's index among all elements below the root in depth-first document order (skipped ones counted), e.g. `path#3`; errors carry the same string in `SvgError.element`.
- **`circle`** is set for `circle` elements under a transform with no skew and equal axis scale.

- [ ] **Step 1: Write failing tests**:
  - Lucide `calendar.svg` → 4 shapes, every `paint` `{ stroke: true, fill: false, strokeWidth: 2 }`; the `rect` is one closed subpath within `[3,21]` on both axes.
  - `<svg width="48" height="48">` with `<path d="M0 0H48" stroke="#000"/>` → points `[0,0]…[24,0]`, `strokeWidth 0.5`.
  - `viewBox="0 0 48 24"` with a path to `(48,24)` → that point lands at `(24,18)` (scale 0.5, y offset 6).
  - `<g transform="translate(10 0)"><g transform="scale(2)"><path d="M1 1h1"/></g></g>` in a 24 box → `[12,2]` to `[14,2]`.
  - `<g stroke="currentColor" fill="none"><path d="M0 0h1"/></g>` → stroke true, fill false.
  - `<path style="fill:none;stroke:red;stroke-width:3" d="M0 0h1"/>` → stroke true, fill false, width 3.
  - Tabler `heart.svg` filled (inline text) → one shape, fill true, stroke false; the invisible `M0 0h24v24H0z` path is dropped.
  - `<svg viewBox="0 0 24 24"><text>a</text></svg>` → throws `unsupported-element` with `element` `text#0`; `<path fill="url(#g)" d="M0 0h1"/>` → `unsupported-attribute`; no size → `no-size`.
- [ ] **Step 2: Run** `bun test ./tests/svg/shapes.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `collectShapes`.
- [ ] **Step 4: Run** `bun run test && bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: collect SVG shapes into the 24 box`. Run the section's Codex review, fix confirmed findings, append the handoff entry, push.
