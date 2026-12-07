# Section 1: Foundation

**Start here.** Read the styles spec's "Shared foundation", "Filled shapes",
"Sign-off" and "Config, URL, outputs", and the plan index (Review Focus 1–4
are set up here). Code to read first: `src/styles/` (types, index, validate,
`pen/style.ts`, `pen/render.ts`), `src/draw.ts`, `src/svg/import.ts`,
`src/generate/markup.ts`, `tests/golden.test.ts`, `tests/package.test.ts`
(the Node golden test and the browser sandbox), `scripts/sample-sheet.ts`.
The spike's shared helpers (`sketches.ts.txt` lines 13–115, 774–823,
1222–1280) show what the styles will need; do not copy them.

**Produces for later sections:** the shared helpers, `Art.filled`, the
registry and `STYLE_SETTINGS`, `settingsValidator`, `MARKUP_BUDGET`, the
conformance suite and golden table every style passes by being registered,
the sample, spot and comparison sheets, the React Native type check and the
device fixture.

---

### Task 1: Shared drawing helpers, Pen moved onto them

**Files:**
- Create: `src/styles/shared/path.ts`, `src/styles/shared/canvas.ts`, `src/styles/shared/strokes.ts`, `src/styles/shared/size.ts`
- Modify: `src/styles/pen/render.ts` (imports the helpers; no output change)
- Test: `tests/styles/shared.test.ts`

**Interfaces:**
- Produces:
  - `path.ts`: `f(n: number): string` (two decimals, Pen's); `STEP = 0.55`; `resample(pts: readonly P[], closed: boolean, step?: number): P[]`; `wander(pts: P[], rnd: () => number, amp: number, inertia?: number): P[]` (`inertia` default 0.82, Pen's); `curve(pts: readonly P[], closed: boolean): string` (Catmull-Rom to cubic Béziers, Pen's); `poly(pts: readonly P[], closed: boolean): string` (`M…L…`, `Z` when closed); `bbox(rings: readonly P[][]): [x0: number, y0: number, x1: number, y1: number]`.
  - `canvas.ts`: `interface Canvas { rnd: () => number; uid: string; n: number; defs: string[] }`; `newCanvas(seed: string, idPrefix: string): Canvas` (`mulberry32(seedOf(seed))`); `nextId(c: Canvas, kind: string): string` → `${uid}-${kind}${n++}` (one counter for every kind, as Pen's); `clipDef(c: Canvas, d: string, kind?: string): string` (pushes `<clipPath id><path clip-rule="evenodd" d/></clipPath>`, returns the id; `kind` default `"c"`); `maskDef(c: Canvas, content: string, kind?: string): string` (pushes `<mask id maskUnits="userSpaceOnUse" x="-4" y="-4" width="32" height="32"><rect … fill="#fff"/>content</mask>`, returns the id; `kind` default `"m"`); `layered(c: Canvas, art: Art, body: string, recurse: (a: Art) => string): string` (Pen's `clear` mask, kind `"k"`, then `over` drawn by `recurse`); `finish(c: Canvas, body: string): string` (`<defs>…</defs>` first when any).
  - `strokes.ts`: `interface Stroke { pts: P[]; closed: boolean; w: number; body: boolean; filled: boolean }`; `strokesOf(art: Art, width: number): Stroke[]` — one level (not `over`): each body ring (closed, `w = width * wk`, `body: true`, `filled` from `Art.filled` after Task 2, `false` until then), then each line (`w = (l.w ?? width) * wk`).
  - `size.ts`: `smallness(size: number | undefined): number` (1 at ≤16, 0 at ≥20 and for `undefined`, linear between); `isSmall(size: number | undefined): boolean` (`size !== undefined && size <= 16`); `lerp(full: number, small: number, t: number): number`.

- [ ] **Step 1: Write failing tests** in `tests/styles/shared.test.ts`: `smallness` of `undefined`, 12, 16, 18, 20, 48 → 0, 1, 1, 0.5, 0, 0; `isSmall(16)` true, `isSmall(17)` and `isSmall(undefined)` false; `nextId` on a canvas with prefix `p` gives `p-c0` then `p-k1`; `finish` with no defs is the body, with one clip is `<defs><clipPath id="p-c0">…</clipPath></defs>` + body; `layered` of an Art with `clear: [[[0,0],[1,0],[1,1]]]` and `over: { dots: [[20.5, 3.5, 1]] }` wraps the body in `<g mask="url(#p-k0)">` and appends the recursed `over` markup; `strokesOf({ bodies: [[ring1, ring2]], lines: [{ pts, w: 3 }, { pts }], wk: 0.5 }, 2)` gives two closed body strokes of width 1 and lines of widths 1.5 and 1; `poly([[0,0],[1,2]], true)` is `M0 0L1 2Z`; `bbox` of two rings.
- [ ] **Step 2: Run** `bun test ./tests/styles/shared.test.ts`. Expected: FAIL (modules missing).
- [ ] **Step 3: Implement** the four modules; move `f`, `STEP`, `resample`, `wander`, `curve` out of `src/styles/pen/render.ts` and import them there; Pen's `clear`/`over` handling and its clip ids may use `canvas.ts` only if the output stays byte-identical.
- [ ] **Step 4: Run** `bun run test && bun run typecheck`. Expected: PASS; Pen goldens and parity tests untouched.
- [ ] **Step 5: Commit** `refactor: shared drawing helpers for styles; Pen draws through them unchanged`.

### Task 2: Filled bodies on `Art`

**Files:**
- Modify: `src/geom/types.ts`, `src/svg/import.ts`, `src/styles/shared/strokes.ts`
- Test: `tests/svg/import.test.ts`, `tests/styles/shared.test.ts`

**Interfaces:**
- Produces: `Art.filled?: number[]` — indices into `bodies` (ascending) of the bodies that came from a filled region; absent when none. Doc comment: "Solid in every style but Pen (which hatches them as before) and Neon." Pen ignores it. `strokesOf` sets `Stroke.filled` from it.

Rules: the importer marks a body filled exactly when it is a filled region accepted as a body (`regionBody`), under every `hatch` override; stroked candidates are never filled. Indices refer to the final, key-sorted `bodies`.

- [ ] **Step 1: Write failing tests:** Tabler filled `heart` → `bodies.length === 1`, `filled` `[0]`; `custom/ring` → `filled` `[0]`; Lucide `calendar` → `filled` undefined; an inline SVG with a stroked `<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor"/>` before a filled `<rect x="2" y="2" width="8" height="8" fill="currentColor"/>` → two bodies, `filled` `[1]`; Tabler filled `heart` with `hatch: "none"` → no bodies, no `filled`, one fill; Lucide `calendar` with `hatch: "all"` → `filled` undefined; the stroked-circle-plus-filled-rect SVG with `hatch: [1]` (the rect's index) → bodies `[rect]`, `filled` `[0]`, and with `hatch: [0]` (the circle) → bodies `[circle]`, no `filled`, the rect a fill; `strokesOf` on the heart's Art marks its strokes `filled: true`.
- [ ] **Step 2: Run** `bun test ./tests/svg/import.test.ts ./tests/styles/shared.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the field, the importer's marking and `strokesOf`.
- [ ] **Step 4: Run** `bun run test && bun run typecheck`. Expected: PASS, Pen goldens unchanged.
- [ ] **Step 5: Commit** `feat: the importer marks bodies that came from a fill`.

### Task 3: Registry, settings metadata, conformance and golden table

**Files:**
- Modify: `src/styles/types.ts`, `src/styles/index.ts`, `src/styles/validate.ts`, `src/styles/pen/style.ts`, `src/config/schema.ts`, `src/index.ts`, `tests/golden.test.ts`, `tests/package.test.ts`, `tests/generate/targets.test.ts`, `tests/entries.test.ts`
- Create: `tests/styles/cases.ts`, `tests/styles/helpers.ts`, `tests/styles/conformance.test.ts`, `tests/styles/extremes.ts`, `tests/fixtures/golden/styles.json`
- Test: those, plus `tests/styles/pen/style.test.ts`

**Interfaces:**
- Produces:
  - `Style<S>` gains `ranges: RangeTree<S>` and `integers: readonly string[]` (dotted key paths of count settings). `function settingsValidator<S extends object>(defaults: S, ranges: RangeTree<S>, integers: readonly string[]): (raw: unknown, path: string) => S` in `validate.ts`: `mergeNumbers`, with each integer path rounded (`Math.round`) before its range check. Pen: `ranges: PEN_RANGES`, `integers: []`, `validate` from `settingsValidator`.
  - `src/styles/index.ts`: one registry object keyed by id in display order; `type StyleName` is the union of its keys; `STYLE_NAMES: readonly StyleName[]` in registry order; `bindStyle` unchanged in signature and errors; `interface StyleSettingsInfo { defaults: unknown; ranges: unknown; integers: readonly string[] }`; `const STYLE_SETTINGS: { readonly [K in StyleName]: StyleSettingsInfo }` (for the web configurator). Adding a style is: its `style.ts`/`render.ts`, one registry line, and its exports in `src/index.ts` (`<ID>_DEFAULTS`, `<ID>_RANGES`, `<Id>Settings`, like `PEN_DEFAULTS`). Export `STYLE_SETTINGS`, `StyleSettingsInfo`, `settingsValidator` from `src/index.ts`.
  - `src/config/schema.ts`: `PenIconsConfig` becomes a union discriminated by `style`, derived from the registry (`type StyleSettingsMap = { [K in StyleName]: <K's settings type> }`): the Pen branch has `style?: "pen"` (omitted style means Pen), every other branch `style: K` with `settings?: DeepPartial<StyleSettingsMap[K]>`, the rest of the config shared. `defineConfig` keeps its signature over the union. A style section's registry line is what adds its branch.
  - `tests/styles/cases.ts`: `interface StyleCase { pack: string; name: string; file: string }`; `GOLDEN_CASES` (today's nine, moved from `tests/golden.test.ts`); `STYLE_GOLDEN_CASES` = Lucide `calendar`, Lucide `ellipsis`, Tabler filled `heart`, `custom/ring`, `custom/crossing`; `LAYERED_ART: Art`: bodies the square ring (4,4)–(20,20) and the filled square (9,9)–(15,15) (`filled: [1]`), a line without `w` from (2,22) to (22,22), a dot `[12, 2, 1]`, `wk: 0.8`, `clear` the square (2,2)–(7,7) (it erases the first body's top-left corner), and `over: { dots: [[18.75, 6.75, 1]] }` (the centre of an otherwise empty cell of Pixelate's default grid, so every style's drawing changes with it).
  - `tests/styles/helpers.ts`: `drawCase(style: StyleName, c: StyleCase, opts?: { size?: number; settings?: unknown; seed?: string; sizes?: number[] }): DrawnIcon` (through `drawIcon`, seed `"golden"`, `idPrefix` `pi-<pack>-<name>`); `parseBody(body: string): SvgNode`; `all(node: SvgNode, name?: string): SvgNode[]` (depth-first); `goldenKey(style, c, size): string` → `<style>/<pack>-<name>` or `…@16`; `sha256(body: string): string`.

Conformance (`tests/styles/conformance.test.ts`), for every id in `STYLE_NAMES`, over `GOLDEN_CASES` at no size and at 16 px, and `LAYERED_ART` drawn with the bound style's `draw`:
- the same inputs draw the same string; at least one case draws differently under a different seed (skipped for ids in the test's `SEEDLESS` set, today empty; Pixelate adds itself and asserts the opposite: every case identical across seeds). Each style's own tests cover what its seed changes;
- every `id` starts with `${idPrefix}-` and is unique; every `url(#…)` names an id in the same body;
- elements and attributes within the Global Constraints' lists; `fill`/`stroke` values are `none`, `currentColor`, or `#fff`/`#000` inside a `<mask>`; `markupTree` succeeds in `react` and `react-native` modes;
- no `NaN`, `Infinity` or `undefined` in the body;
- the work estimate is not an underestimate: the count of numbers in the body, halved, is at most `4 * work + 64` (check Pen passes; if not, use the smallest factor Pen passes, and record it in the handoff);
- extreme settings, run in a `bun` subprocess per style (`tests/styles/extremes.ts`, killed after 60 s, which fails the test as a hang): for every leaf setting its minimum and its maximum (others default), every pair of settings at opposite extremes (one at its minimum, the other at its maximum), and all minimums and all maximums together, on Lucide `calendar` and Tabler filled `heart` with sizes `[16, 24]`: `drawIcon` returns, or throws `SvgError` with code `too-complex`; nothing else is thrown; every returned drawing passes the id, reference, element, attribute and `NaN` checks above, has at least one drawn element, and every `d` parses with `src/svg/path.ts`'s parser. The subprocess times each draw (`performance.now()`) and prints one JSON line per style listing each case, size, outcome and time; the test fails any case over 2 s or any non-budget error, and a subprocess still running at 60 s is killed and fails the test (test timeout 120 s);
- `bindStyle(id, { nope: 1 })` throws a ConfigError at `settings.nope`; each `integers` path given its minimum plus 0.4 validates to its minimum; the tune URL round-trips a whole payload: `tunePayload(resolveConfig({ style: id, seed: "s", icons: { lucide: ["calendar"] } }))` through `encodeTuneUrl` and `decodeTuneFragment` (`canonicalJson` equal), with the defaults and with one setting changed;
- Tabler filled `heart` draws differently from the same Art with `filled` removed (skipped for ids in the test's `SAME_WHEN_FILLED` set: `pen` now, `cut-paper` when it lands, since its paper is solid either way); `LAYERED_ART` draws differently from the same Art without `clear`, and differently from it without `over`;
- two instances of the React component of Lucide `calendar`, Tabler filled `heart` and `LAYERED_ART` (its drawings made with the bound style's `draw`, wrapped as a `DrawnIcon`) have disjoint ids: extend the two-instance render test in `tests/generate/targets.test.ts` to every registered style, asserting that each instance has as many ids and `url(#…)` references as the source drawing (zero is allowed only when the source has none), that its ids are unique, and that each reference resolves inside its own instance (Review Focus 4).

Golden table: `tests/fixtures/golden/styles.json` maps `goldenKey` → `sha256` of the body for every style but Pen and every `STYLE_GOLDEN_CASES` case at no size and at 16 (`sizes: [16, 24]`, the 16 drawing). `tests/golden.test.ts` checks it; `UPDATE_GOLDEN_STYLE=<id>` rewrites only that style's entries (and adds them); `UPDATE_GOLDEN=1` keeps rewriting only Pen's files. A registered style with no entries fails the test. `tests/package.test.ts`: under Node, one script imports the packed `pen-icons`, draws every table entry and prints `{ key: sha256 }` (hashed with `node:crypto` in the script, so output stays small); the test checks the exit status, then compares. In the browser sandbox, the entry also draws every table entry (the cases' SVG inputs passed in `inputs.json`) and returns the bodies to `sandbox.mjs`, which hashes them before printing. Math traps: before `core.js` runs, every function member of the context's `Math` outside the allowlist (`sqrt`, `abs`, `floor`, `ceil`, `round`, `min`, `max`, `imul`) is replaced with one that throws `Math.<name> is not portable`, from the bundle's start, so module initialisation is checked too. One exemption: `Math.pow(2, 52)`, which `clipper-lib` computes while loading (`node_modules/clipper-lib/clipper.js:235`; exact on every engine), returns 2^52; any other `pow` call throws. If a trap fires inside `clipper-lib`'s boolean operations during a draw, exempt only that member with integer arguments and record it in the handoff. The `**` operator is not trappable: reviews check for it. With only Pen registered the table is empty and the sandbox runs Pen's goldens under the armed traps.

- [ ] **Step 1: Write failing tests:** the conformance file (runs for `pen`); a type check (in `tests/entries.test.ts`'s typed-config project, or a new one beside it) that `defineConfig({ style: "pen", settings: { wobble: 0.3 } })` and `defineConfig({ settings: { hatch: { angle: 30 } } })` compile and `defineConfig({ style: "pen", settings: { pressure: 1 } })` is a type error (`@ts-expect-error`); `STYLE_NAMES` equals `["pen"]` and `STYLE_SETTINGS.pen` is `{ defaults: PEN_DEFAULTS, ranges: PEN_RANGES, integers: [] }`; `settingsValidator` rounds an integer path and rejects a rounded value out of range (`{ a: 4.6 }` against `[1, 4]` → ConfigError at `settings.a`); the sandbox's Math traps (a probe in the entry calls `Math.sin(1)` inside `try` and reports the message); the golden table test with an empty table.
- [ ] **Step 2: Run** `bun test ./tests/styles ./tests/golden.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the registry, `settingsValidator`, Pen's metadata, the exports, the helpers, the golden table and the package-test changes.
- [ ] **Step 4: Run** `bun run test && bun run typecheck`. Expected: PASS, Pen goldens and `configHash` digest unchanged.
- [ ] **Step 5: Commit** `feat: style registry, settings metadata, conformance suite and golden table`.

### Task 4: Markup budget and every icon in every style

**Files:**
- Modify: `src/draw.ts`, `src/index.ts`, `tests/all-icons.test.ts`
- Test: `tests/draw.test.ts`

**Interfaces:**
- Produces: `MARKUP_BUDGET = 262_144` (`src/draw.ts`, exported from `src/index.ts`): after each drawing, a body longer than it throws `SvgError("too-complex", "its drawing takes <n> characters[ at <size> px], over the budget of 262144")`. `ALL_ICONS=1 STYLES=<id>[,<id>…] bun test ./tests/all-icons.test.ts` draws every icon of the three packs in-process in each listed style (all registered styles when `STYLES` is unset) at default settings, seed `"all"`, sizes `[16, 24]`, and prints one line per style and pack: `<style> <pack>: <n> icons, markup median <m>, p95 <p>, max <x> (<name>)`.

- [ ] **Step 1: Write failing tests** in `tests/draw.test.ts` with a hand-made `BoundStyle` (`work` 1, `draw` returning `"x".repeat(k)`): `k = MARKUP_BUDGET` draws; `k = MARKUP_BUDGET + 1` throws `SvgError` code `too-complex` whose message contains `262144`; with `sizes: [16, 24]` the message names the size.
- [ ] **Step 2: Run** `bun test ./tests/draw.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the check and the all-icons block.
- [ ] **Step 4: Run** `bun test ./tests/draw.test.ts`, then `ALL_ICONS=1 STYLES=pen bun test ./tests/all-icons.test.ts -t "every style"`. Expected: PASS; Pen's maxima near 42 000 (Lucide), 45 000 (Tabler), 87 000 (Tabler filled). Put Pen's three lines in the handoff entry: they are the yardstick each style's sizes are compared with.
- [ ] **Step 5: Commit** `feat: a markup budget per drawing; every icon in every style`.

### Task 5: Sample, spot and comparison sheets

**Files:**
- Modify: `scripts/sample-sheet.ts`, `.gitignore`
- Create: `scripts/style-sheet.ts`, `scripts/fixture.ts`
- Test: `tests/scripts.test.ts`

**Interfaces:**
- Produces:
  - `bun scripts/sample-sheet.ts [--style <id>] [--spot <n>] [out.html]`: the legibility sample (as today: seed `samples`, sizes `[16, 24]`, indices) in the given style (default `pen`). Default output `sample-sheet.html` for Pen, `sample-sheet-<id>.html` otherwise. `--spot <n>` also writes `spot-sheet-<id>.html`: `n` icons per pack outside the sample, picked by `mulberry32(seedOf("spot"))` from the sorted remaining names (the same picks for every style). Prints each failure and a markup line per sheet (`markup: median <m>, max <x> (<pack>/<name>)` over every drawing), exits 1 on any failure: an item fails when its `error` or its `baseError` (the unsized drawing, `src/preview/sheet.ts`) is set.
  - `bun scripts/style-sheet.ts [--styles <id>,…] [--icons <pack>/<name>,…] [--seed <s>] [out.html]`: the comparison sheet, one table per theme (light, then dark), a row per style (the source icon first, then each style in `STYLE_NAMES` order or as listed), a column per icon, each cell the drawing at 16, 24 and 48 px (sizes `[16, 24]` drawn, `pickDrawing` for 48; every rendered `<svg>` gets its own id prefix through `reprefixIds`, naming style, icon, theme and displayed size, so the 24 and 48 px copies of one drawing never share ids). Defaults: every registered style; the fixture icons and seed of `scripts/fixture.ts`; output `style-sheet.html`.
  - `scripts/fixture.ts`: `FIXTURE_SEED = "fixture"`, `FIXTURE_SIZES = [16, 24]`, `FIXTURE_ICONS: { pack: string; name: string }[]` (Lucide `calendar`, `bell`, `settings`, `bot`, `ellipsis`, `shopping-cart`, Tabler `calendar`, Tabler filled `heart`, `keyboard`, `star`, `custom/ring`, `custom/crossing`), and `fixtureSvg(pack, name): string` (reads the pack file or `tests/fixtures/custom/`). The comparison sheet's defaults and the device fixture (Task 6) both come from it, so the iPhone shows exactly the sheet's drawings. A cell whose icon fails shows the error.
  - `.gitignore`: `sample-sheet-*.html`, `spot-sheet-*.html`, `style-sheet.html`.

Whether `pen-icons preview` gets a `--style` flag (the spec leaves it to the builder): no. A project previews the style its config names; the scripts cover tuning. Section 13 records this in the spec.

- [ ] **Step 1: Write failing tests** in `tests/scripts.test.ts` (spawn `bun`, temp output paths): `style-sheet.ts --styles pen --icons lucide/calendar,custom/ring <tmp>` exits 0 and the file holds two tables with `<svg` cells, no duplicate `id="…"`, and every `url(#…)` naming an id inside its own `<svg>`; `sample-sheet.ts --style pen --spot 2 <tmp>` exits 0, writes the sample sheet and a spot sheet whose rows name 2 icons per pack, none from `samples/*.json`, the same on a second run; `--style nope` exits non-zero naming the style.
- [ ] **Step 2: Run** `bun test ./tests/scripts.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** both scripts (the sample sheet keeps using `previewItems`/`previewHtml`; the comparison sheet is its own small HTML writer in the script).
- [ ] **Step 4: Run** the test file. Expected: PASS. Open `style-sheet.html` once with `taskflow-cli browser open "file://<abs path>" --label "style sheet"` and check it renders in both themes.
- [ ] **Step 5: Commit** `feat: sample sheet per style, spot sheet, style comparison sheet`.

### Task 6: React Native: ellipses, type check, device fixture

**Files:**
- Modify: `src/generate/markup.ts` (element map), `.gitignore`, `tsconfig.json` (exclude `tests/device` if `tsc` would pick it up)
- Create: `tests/styles/react-native.test.ts`, `scripts/device-fixture.ts`, `tests/device/` (`package.json`, `bun.lock`, `app.json`, `index.js`, `App.tsx`, `README.md`)
- Test: `tests/generate/targets.test.ts` (it holds the markup conversion tests), `tests/styles/react-native.test.ts`

**Interfaces:**
- Produces:
  - `markup.ts`'s element map gains `ellipse` → `Ellipse`.
  - `tests/styles/react-native.test.ts`: for every id in `STYLE_NAMES`, every `FIXTURE_ICONS` icon drawn as `generate` lays it out: `<id>/react-native/<pack>/<name>.tsx` from `reactNativeFile` plus the target's `supportFiles` (its `types.ts`, which the components import as `../types`), all in one temp project, then one `tsc --noEmit` with `react-native-svg`'s types and `include: ["**/*.tsx", "**/*.ts"]` (the compiler options of `tests/entries.test.ts`'s React Native test). The test also runs `tsc --listFilesOnly` and asserts every written path is in its list, so a glob that misses files fails. New styles are covered by registering.
  - `bun scripts/device-fixture.ts --styles <id>,…`: writes the same layout under `tests/device/icons/<id>/` (`FIXTURE_ICONS`, `FIXTURE_SEED`, `FIXTURE_SIZES`, default settings) and `tests/device/icons/index.ts` exporting `FIXTURE: { style: string; icons: { name: string; Icon: ComponentType<PenIconProps> }[] }[]` in the order given.
  - `tests/device/`: an Expo app (`expo` 58.1.1, `react-native` 0.88.1, `react-native-svg` 15.16.0, `react` 19.3.0, exact, as `tests/projects/metro`), bundle id `com.kuindji.penicons.fixture`, display name `Pen Icons fixture`, iOS only. `App.tsx` renders, per fixture style, its name and two bands (light `#fff` with ink `#1c1c1c`, dark `#17181b` with ink `#ececec`), each icon at 16, 24 and 48. `tests/device/README.md` holds the exact commands that worked: install, `expo prebuild --platform ios`, `pod install`, a Release `xcodebuild` for the iPhone with `DEVELOPMENT_TEAM=9SX8S58CA8` and `-allowProvisioningUpdates`, `xcrun devicectl device install app`, `agent-device open com.kuindji.penicons.fixture --platform ios --udid 00008130-001E1D611ABA001C --session fixture`, `screenshot`, `swipe` to scroll, `close`. Release builds embed the bundle, so no Metro server is needed. Git-ignore `tests/device/node_modules/`, `tests/device/ios/`, `tests/device/icons/`.

- [ ] **Step 1: Write the failing test:** `markupTree` in `react-native` mode turns `<ellipse cx="1" cy="2" rx="3" ry="1" transform="rotate(30 1 2)" fill="currentColor"/>` into an `Ellipse` element and lists `Ellipse` in `elements`; the same body through `reactNativeFile`'s output type-checks (add it as a probe case to `tests/styles/react-native.test.ts`, written now).
- [ ] **Step 2: Run** `bun test ./tests/generate ./tests/styles/react-native.test.ts`. Expected: FAIL on the ellipse (`unexpected element <ellipse>`); Pen's cases pass.
- [ ] **Step 3: Implement** the map entry, the type-check test, the fixture script and the app.
- [ ] **Step 4: Run** `bun run test && bun run typecheck`. Expected: PASS. Then on the iPhone: `bun scripts/device-fixture.ts --styles pen`, build, install and open as the README says, screenshot both bands. The Pen drawings must match the comparison sheet's cells (`bun scripts/style-sheet.ts --styles pen`, same icons, seed and sizes), and `custom/ring` must show its hole empty with hatching only on the ring: this is the main spec's release check for the React Native target (Roadmap, "First npm release"). Send the screenshot to the owner (`SendUserFile`), close the session.
- [ ] **Step 5: Commit** `feat: React Native ellipses, type check per style, device fixture` and, in the main spec's Roadmap paragraph on the first release, note that the ring was seen on an iPhone 15 Pro on <date> (commit `docs: ring fixture seen on a device`).

### Section close

- [ ] Codex review (gpt-6.2-sol, Mode B, background) of the section's commits, with the styles spec, this file and the index as requirements; brief it to check that Pen's output cannot have changed, that the conformance suite would catch an unprefixed id, a `Math.sin` call and a missing `filled` treatment, and that `settingsValidator` keeps `mergeNumbers`' errors. Verify, fix, commit `fix: section 1 review: …`.
- [ ] Append the handoff entry (Pen's markup yardstick lines, the work factor if it changed, the device build time), push.
