# Section 2: Reading SVG

**Start here.** Read the spec's Importer and Determinism sections and the
plan index's Global Constraints. Everything in this section is core: no
`node:*` imports, and trigonometry only through `src/math.ts`.

**Consumes:** `P` (`src/geom/types.ts`); `hypot`, `sin`, `cos`, `atan2`,
`PI` (`src/math.ts`).

**Produces for later sections:** `collectShapes(svgText)`, which turns any
supported SVG into subpaths in the 24-unit box with their paint resolved.

---

### Task 5: XML to a node tree

**Files:**
- Create: `src/svg/errors.ts`, `src/svg/xml.ts`
- Modify: `package.json` (dependency `fast-xml-parser`, exact version)
- Test: `tests/svg/xml.test.ts`

**Interfaces:**
- Produces:
  - `src/svg/errors.ts`: `class SvgError extends Error { code: SvgErrorCode; element?: string }`, `type SvgErrorCode = "malformed" | "not-svg" | "no-size" | "unsupported-element" | "unsupported-attribute" | "bad-path" | "bad-transform" | "bad-override" | "out-of-range" | "too-complex"`.
  - `src/svg/xml.ts`: `interface SvgNode { name: string; attrs: Readonly<Record<string, string>>; children: SvgNode[] }`, `function parseSvg(text: string): SvgNode`: the single root `svg` element, document order preserved; comments, processing instructions and text nodes dropped.

Policy: `XMLValidator.validate` for well-formedness; exactly one top-level
element, else `malformed`; a `DOCTYPE` with an internal subset (`[`) is
`malformed`; the parser runs with `processEntities: false`,
`preserveOrder: true`, `ignoreAttributes: false`, `attributeNamePrefix: ""`.
Because entities are off, `parseSvg` decodes attribute values itself, once:
numeric character references (`&#32;`, `&#x20;`) and the five predefined
entities (`&lt; &gt; &amp; &quot; &apos;`); any other `&name;` is
`malformed`.

- [ ] **Step 1: Write failing tests**: Lucide's `calendar.svg` text (read from `node_modules/lucide-static/icons/calendar.svg`, which starts with a `<!-- @license -->` comment) parses to root `svg` with children `path, path, rect, path` in order and `rect.attrs.rx === "2"`; `"<svg"` → `malformed`; `"<svg/><svg/>"` → `malformed`; `<!DOCTYPE svg [<!ENTITY a "b">]><svg/>` → `malformed`; `"<html/>"` → `not-svg`; a document with `<?xml ...?>` and a plain `<!DOCTYPE svg PUBLIC ...>` parses; `d="M0&#32;0L12&#x20;0"` decodes to `M0 0L12 0`; `d="M0 0&foo;"` → `malformed`.
- [ ] **Step 2: Run** `bun test ./tests/svg/xml.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** both files.
- [ ] **Step 4: Run** the test file. Expected: PASS.
- [ ] **Step 5: Commit** `feat: parse SVG into a node tree`.

### Task 6: Path data and transforms

**Files:**
- Create: `src/svg/path.ts`, `src/svg/transform.ts`
- Test: `tests/svg/path.test.ts`, `tests/svg/transform.test.ts`

**Interfaces:**
- Consumes: `P`, `SvgError`, `src/math.ts`.
- Produces:
  - `src/svg/path.ts`: `interface Subpath { pts: P[]; closed: boolean; drawn: boolean }` (`drawn` false only for a bare `M` with no drawing command after it), `function flattenPath(d: string): Subpath[]`.
  - `src/svg/transform.ts`: `type Matrix = readonly [number, number, number, number, number, number]` (SVG `a b c d e f`, column vectors: `x' = a·x + c·y + e`, `y' = b·x + d·y + f`), `IDENTITY`, `parseTransform(s: string): Matrix`, `compose(outer: Matrix, inner: Matrix): Matrix` (the matrix that applies `inner` first, then `outer`), `applyMatrix(m: Matrix, p: P): P`, `matrixScale(m: Matrix): number` (`sqrt(|det|)`, used to scale stroke widths; an approximation under non-uniform scale).

A transform list `"t1 t2"` composes as `compose(t1, t2)`: `t2` applies to
the point first. Flattening rules:

- Commands `MmLlHhVvCcSsQqTtAaZz`; numbers after `M` are implicit `L`;
  compact numbers (`1.5.5`, `-1-2`, `1e-3`); arc flags are single
  characters `0`/`1` and may touch the next number (`a1 1 0 017 7`).
- A new subpath starts at each `M`; `Z` marks it closed and drops a final
  point equal to the first; a command after `Z` without `M` starts a new
  subpath at the closed one's start.
- `S` and `T` reflect the previous control point when the previous command
  was `C`/`S` or `Q`/`T`, otherwise use the current point.
- Cubics in 10 segments, quadratics in 8 (as BearingKind's `geom.ts`
  `Path`).
- Arcs per SVG 2 implementation notes: zero radius → a straight line;
  coincident endpoints → no segment; radii scaled up when too small;
  centre form with both flags honoured; `max(2, ceil(|Δθ| / 10°))`
  segments.
- Any non-finite number, in the data or after flattening, throws `bad-path`;
  malformed data throws `bad-path`.

- [ ] **Step 1: Write failing tests** for `flattenPath`:
  - `"M2 2h4v4h-4z"` → one closed subpath `[2,2],[6,2],[6,6],[2,6]`.
  - `"M0 0L1 1M5 5l1 0"` → two open subpaths; `"M1 1 2 2 3 3"` → one subpath of 3 points.
  - Tabler's `"M4 7a2 2 0 0 1 2 -2h12"` → every arc point (not just the end) lies on the circle centred `(6,7)` radius 2 within 1e-9, the path ends at `(18,5)`.
  - `"M0 0A5 5 0 0 1 10 0"` and the same with sweep `0` → arc midpoints at `(5,-5)` and `(5,5)` within 1e-9; large-arc `1` with radius 6 → the midpoint on the far side.
  - `"M0 0a1 1 0 017 7"` parses (flags touching); `"M0 0A0 5 0 0 1 4 0"` → the straight segment `[0,0]…[4,0]`; an arc with radii too small still ends exactly at its endpoint.
  - `"M0 0C1 1 2 1 3 0S5 -1 6 0"` → the `S` segment's first interior point mirrors the reflected control point (check against a direct cubic evaluation).
  - `"M0 0 L"`, `"M0 0L1e999 0"` → `bad-path`.
- [ ] **Step 2: Write failing tests** for transforms: `parseTransform("translate(2 3) scale(2)")` maps `[1,1]` to `[4,5]`; `rotate(90 12 12)` maps `[12,2]` to `[22,12]` within 1e-9; `matrix(1 0 0 1 5 6)` and `skewX(45)` map a point as defined; `"scale(2) foo(1)"` throws `bad-transform`; `matrixScale(parseTransform("scale(2 8)")) === 4`.
- [ ] **Step 3: Run** both files. Expected: FAIL.
- [ ] **Step 4: Implement** `path.ts` and `transform.ts`.
- [ ] **Step 5: Run** both files. Expected: PASS.
- [ ] **Step 6: Commit** `feat: flatten SVG path data and transforms`.

### Task 7: Shapes in the 24 box with resolved paint

**Files:**
- Create: `src/svg/shapes.ts`
- Test: `tests/svg/shapes.test.ts`

**Interfaces:**
- Consumes: `parseSvg`, `SvgNode`, `flattenPath`, `Subpath`, transform functions, `SvgError`.
- Produces: `interface Paint { stroke: boolean; fill: boolean; strokeWidth: number; fillRule: "nonzero" | "evenodd"; lineCap: "butt" | "round" | "square" }`, `interface SourceShape { element: string; subpaths: Subpath[]; paint: Paint; circle?: { cx: number; cy: number; r: number } }`, `function collectShapes(svgText: string): SourceShape[]`.

Rules:
- **Box.** `viewBox="minX minY w h"` (w, h finite and > 0, else `no-size`);
  without it, numeric `width`/`height` (a `px` suffix allowed) with origin
  0,0; neither → `no-size`. Normalisation: translate by `(−minX, −minY)`,
  scale by `s = 24 / max(w, h)`, then centre the shorter side. Each
  element's full matrix is `compose(normalisation, compose(ancestors…, own))`.
- **Elements.** `path`, `circle`, `ellipse`, `rect` (with `rx`/`ry`
  corners as arcs, under SVG's used-radius rules: a sole radius copies to
  the other axis, then each is clamped to half its own side; a zero radius
  gives square corners), `line`, `polyline`, `polygon`, and `g`; `transform` on
  any of them. `title`, `desc`, `metadata` are skipped. Every other element,
  nested `svg` included (`use`, `symbol`, `defs`, `style`, `text`, `image`,
  `foreignObject`, gradients, `pattern`, `clipPath`, `mask`, `filter`, …)
  throws `unsupported-element`. `clip-path`, `mask`, `filter`, or a paint of
  `url(...)`, given as an attribute or in the inline `style`, throws
  `unsupported-attribute`; so do `transform`, `transform-origin` and
  `transform-box` in the inline `style` (only the `transform` attribute is
  read, so CSS that would move the glyph is refused, never ignored).
- **Paint.** `fill`, `stroke`, `stroke-width`, `fill-rule`, `stroke-linecap` (default `butt`), `visibility`,
  `fill-opacity`, `stroke-opacity`, `stroke-dasharray` from attributes and from the inline `style` (style wins), inherited down
  the tree. The keywords `inherit` (and `unset`, which is `inherit` for
  these properties) take the parent's resolved value; `initial` takes the
  SVG default. SVG defaults: fill black, stroke none, width 1, `nonzero`,
  `visible`. Any colour, `currentColor` included, counts as paint; `none`
  does not, and neither does a fully transparent paint: `transparent`, a
  colour with alpha 0 (`#0000`, `#00000000`, `rgba(…, 0)`, `hsla(…, 0)`),
  an inherited or own `fill-opacity`/`stroke-opacity` of 0 for that paint, or `opacity` 0 on the
  element or an ancestor (each removes only the paint it applies to); a stroke width of 0 means no stroke. `display` and `opacity` are read
  from the attribute and the inline `style` with the same precedence
  (style wins). `display: none` on an
  element skips it and its whole subtree; `visibility: hidden` is inherited
  but a descendant with `visibility: visible` is drawn. An element with
  neither fill nor stroke is dropped (Tabler's invisible bounding path).
- **Units.** `strokeWidth` is in 24-box units: source width × `matrixScale`
  of the element's full matrix. The source width is a number, optionally
  with `px`, or a percentage of the source viewport's normalised diagonal
  `sqrt((w² + h²) / 2)`; any other unit, or a negative value, throws
  `unsupported-attribute` naming the element. Shape geometry goes through
  the same unit parser: positions (`x`, `y`, `cx`, `cy`, `x1`…`y2`) may be
  negative; sizes (`width`, `height`, `r`, `rx`, `ry`) may not, and zero
  sizes follow the zero-size rule. Percentages use percentages of the viewport width for x-axis values, height
  for y-axis values and the normalised diagonal for `r`.
- **Dashes.** A visible stroke whose resolved `stroke-dasharray` is
  anything but `none` (or all zeros) throws `unsupported-attribute` naming
  the element: the pen draws continuous lines, and a dashed outline drawn
  solid would change the icon.
- **Naming.** `element` is `<tag>#<n>`, `n` the element's index among all
  elements below the root in depth-first document order (skipped ones
  counted), e.g. `path#3`; errors carry the same string in
  `SvgError.element`.
- **`circle`** is set for `circle` elements whose full matrix has no skew
  and equal axis scale.
- **Zero size.** A `rect` with a zero `width` or `height`, a `circle` with
  a zero `r`, or an `ellipse` with a zero used `rx` or `ry` is skipped, as
  SVG does not render it. A `rect`'s corner radii never cause a skip: zero
  radii give square corners. (Negative sizes are already rejected by the
  units rule.)
- **`line` elements** get `paint.fill = false` whatever their `fill` (SVG
  never fills a `line`).
- **Limits.** After the full matrix, any non-finite coordinate or one
  outside [−48, 72] throws `out-of-range`. The point budget is counted while
  paths are expanded, not after: passing 20 000 points in the whole
  document throws `too-complex` at once. Both name the element.

- [ ] **Step 1: Write failing tests**:
  - Lucide `calendar` → 4 shapes, every `paint` `{ stroke: true, fill: false, strokeWidth: 2 }`; the `rect` is one closed subpath within `[3,21]` on both axes.
  - `<svg width="48" height="48">` with `<path d="M0 0H48" stroke="#000"/>` → points `[0,0]…[24,0]`, `strokeWidth 0.5`.
  - `viewBox="0 0 48 24"` with a path to `(48,24)` → `(24,18)`; `viewBox="10 10 24 24"` with a path at `(10,10)` → `(0,0)`.
  - `<g transform="translate(10 0)"><g transform="scale(2)"><path d="M1 1h1" stroke="#000"/></g></g>` in a 24 box → `[12,2]` to `[14,2]`.
  - `<g stroke="currentColor" fill="none"><path d="M0 0h1"/></g>` → stroke true, fill false; `<path style="fill:none;stroke:red;stroke-width:3" d="M0 0h1"/>` → width 3; `stroke-width="0"` with no fill → dropped.
  - `<g fill="none" stroke="currentColor"><path d="M2 2h8v8h-8z" fill="inherit"/></g>` → fill false; the same with `style="fill:inherit"` → fill false; `fill="initial"` under that `g` → fill true.
  - `<g display="none"><path d="M0 0h1" stroke="#000" display="inline"/></g>` → no shapes; `<g display="inline" style="display:none">` around a path → no shapes; `<g style="opacity:0">` around a filled path → no shapes; `<rect width="6" height="4" rx="0" fill="#000"/>` → one shape with four corners; `<g visibility="hidden"><path … visibility="visible"/></g>` → one shape.
  - Tabler filled `heart` → one shape, fill true, stroke false; the invisible `M0 0h24v24H0z` path is dropped.
  - `<line x1="0" y1="0" x2="12" y2="0" stroke="#000"/>` (default fill black) → `fill: false`.
  - `<rect width="24" height="24" fill="transparent"/>` → dropped; `<path d="M2 2h8v8h-8z" fill="#000" fill-opacity="0" stroke="#000"/>` → stroke true, fill false.
  - `<g fill-opacity="0"><rect width="10" height="10" fill="#000" stroke="#000"/></g>` → fill false, stroke true; the same rect with its own `fill-opacity="1"` → fill true.
  - `<g stroke-dasharray="3 3"><circle cx="12" cy="12" r="8" fill="none" stroke="#000"/></g>` → `unsupported-attribute` naming `circle#1` (the `g` is `#0`); `stroke-dasharray="none"` → accepted.
  - `<rect width="50%" height="50%" fill="#000"/>` in a 24 box → 12 × 12; `width="2em"` → `unsupported-attribute`; `width="-2"` → `unsupported-attribute`.
  - `<svg viewBox="-12 -12 24 24"><circle cx="-4" cy="0" r="3" fill="#000"/></svg>` → centre `(8, 12)`, radius 3.
  - `<g transform="translate(2 0)" style="transform:translateX(12px)">` around a path → `unsupported-attribute` naming the `g`.
  - `<path d="M2 2H10M20 20" stroke="#000" fill="none"/>` → two subpaths, the second a single point with `drawn: false` (kept so indices stay stable; the importer marks it `ignored`); `M8 8L8 8` → one subpath, a single point with `drawn: true`.
  - `stroke-width="2px"` → 2; `stroke-width="10%"` in a 24 box → 2.4; `style="stroke-width:1em"` → `unsupported-attribute`.
  - `<rect width="6" height="10" rx="8" stroke="#000"/>` → every point inside `[0,6]×[0,10]`, corner radii 3 (x) and 5 (y); `<rect … rx="2"/>` alone → `ry` 2; `<circle r="0" stroke="#000"/>` → no shape.
  - `<g transform="scale(1e155)"><path d="M0 0L1 1" stroke="#000"/></g>` → `out-of-range`; a path to `(500, 0)` in a 24 box → `out-of-range`; a path of 20 001 `L` points → `too-complex`.
  - `<text>a</text>` → `unsupported-element` with `element` `text#0`; nested `<svg>` → `unsupported-element`; `fill="url(#g)"` → `unsupported-attribute`; `style="filter:url(#f)"` → `unsupported-attribute`; no size, or `viewBox="0 0 0 24"` → `no-size`.
- [ ] **Step 2: Run** `bun test ./tests/svg/shapes.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `collectShapes`.
- [ ] **Step 4: Run** `bun run test && bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: collect SVG shapes into the 24 box`. Run the section's Codex review, fix confirmed findings, append the handoff entry, push.
