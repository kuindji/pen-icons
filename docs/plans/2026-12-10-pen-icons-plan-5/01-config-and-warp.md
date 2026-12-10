# Section 1: Config and the warp

**Start here.** Read the animation spec ("Config", "Drawing" → Boil). Code to
read first: `src/config/schema.ts` (`ConfigCommon`, `ResolvedConfig`,
`CONFIG_KEYS`, `resolveConfig`), `src/config/hash.ts`, `src/config/url.ts`,
`src/config/source.ts` (`withTuned`, `fileObject`), `src/styles/validate.ts`
(how ranges are checked), `src/svg/xml.ts` (`parseSvg`), `src/styles/shared/path.ts`
(`f`, path writing), `src/random.ts`, `src/math.ts`.

Core only: browser-safe, exported from `src/index.ts`. No drawing changes.

---

### Task 1: The `animate` config key

**Files:**
- Create: `src/animate/settings.ts`
- Modify: `src/config/schema.ts`, `src/config/hash.ts`, `src/config/url.ts`, `src/config/source.ts`, `src/index.ts`
- Test: `tests/animate/settings.test.ts`, `tests/config.test.ts`, `tests/url.test.ts`, `tests/config/source.test.ts`

**Interfaces:**
- Produces (`src/animate/settings.ts`, all exported from `src/index.ts`):
  - `interface AnimateSettings { strength: number; speed: number }`
  - `type AnimationKind = "boil" | "flicker" | "twinkle" | "flow"`
  - `const ANIMATE_DEFAULTS: AnimateSettings = { strength: 0.25, speed: 1 }` (starting values; Task 10 may retune them with the owner)
  - `const ANIMATE_RANGES: { strength: readonly [0, 1]; speed: readonly [0.25, 4] }` — `speed` multiplies each animation's base rate (1 = the base cycle, 2 = twice as fast).
  - `normalizeAnimate(a: AnimateSettings): AnimateSettings` — both values rounded to three decimals (`Math.round(v * 1000) / 1000`). Every entry point that takes `AnimateSettings` (`drawIcon`, `animationKey`, `animationCss`) normalizes first; `validateAnimate` checks the raw values' type, finiteness and range **before** normalizing (so `1.0004` is rejected, not rounded into range), so the key, the CSS and the frames always come from the same values.
  - `validateAnimate(raw: unknown, path: string): AnimateSettings` — `raw` a plain object with only `strength`/`speed` (each optional, finite number in range) merged over the defaults, each **normalized to three decimals** (`Math.round(v * 1000) / 1000`), so the animation key (Task 3) and the CSS always come from the same values; otherwise `ConfigError` naming `<path>.<key>` (or `<path>` for a non-object).
- `ConfigCommon.animate?: Partial<AnimateSettings>`; `ResolvedConfig.animate: AnimateSettings | undefined` (undefined when the key is absent; `{}` resolves to the defaults).
- `TunePayload.animate?: AnimateSettings` — optional key, complete when present; `tunePayload(c)` sets it only when `c.animate` is defined.
- `configHashInput(c)` adds `animate` only when defined, so existing digests stay the same.
- `withTuned(c, p, custom)` takes `animate` from `p` (absent in `p` → absent in the result); `configSource` writes `animate` (both fields) right after `sizes`, only when defined.

- [ ] **Step 0: Capture the compatibility baseline** before any code change (at `e319acb` or the section's starting commit, which must not yet contain plan 5 code): generate the `tests/projects/shared` config (no `animate`) with targets `svg`, `react`, `react-native` into `tests/fixtures/baseline/` (full files, headers included), plus one Pen and one Stamp custom icon at sizes `[16, 24]`. Commit it as `test: pre-animation output baseline`. Task 6 compares SVG files byte for byte with it; Task 7 allows only the prop changes in the component files.
- [ ] **Step 1: Write failing tests:**
  - `validateAnimate({}, "animate")` equals the defaults; `{ strength: 0.6 }` keeps the default speed; `{ strength: 2 }` throws with path `animate.strength`; `{ speed: 0.1 }` throws `animate.speed`; `{ wobble: 1 }` throws `animate.wobble`; `"yes"` throws `animate`.
  - `resolveConfig({})`: `animate === undefined`. `resolveConfig({ animate: {} })`: `animate` deep-equals the defaults.
  - The pinned digest in `tests/config.test.ts` still passes; `configHash` differs between `{}` and `{ animate: {} }`, and between two strengths.
  - `validateAnimate({ strength: 0.2504 }, "animate").strength === 0.25`.
  - **Before changing any code**, encode today's fragment for a fixed payload (style `stamp`, a seed, sizes, icons) and paste the literal string into the test: it decodes with `animate` absent and re-encodes to the identical string after the change. The URL round trip with `animate` keeps it. `validateTunePayload` with `animate: { strength: 9, speed: 1 }` throws naming `animate.strength` (the tune request wrapper adds `payload.` itself).
  - `configSource(withTuned(c, pWithAnimate, []), "ts")` contains `animate: {` after `sizes` and loads back to the same `animate`; `withTuned(cWithAnimate, pWithout, [])` drops it.
- [ ] **Step 2: Run** `bun test ./tests/animate ./tests/config.test.ts ./tests/url.test.ts ./tests/config`. Expected: FAIL.
- [ ] **Step 3: Implement** the module and the four config changes. Reuse `src/styles/validate.ts`'s range check if it fits two flat keys; otherwise a direct check (no new generic validator).
- [ ] **Step 4: Run** the same tests plus `./tests/package.test.ts` and `bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: animate config key (strength, speed) through config, hash, tune URL and config writer`.

### Task 2: The warp

**Files:**
- Create: `src/animate/warp.ts`, `src/svg/write.ts` (an `SvgNode` tree back to markup; none exists today)
- Test: `tests/animate/warp.test.ts`

**Interfaces:**
- Consumes: `parseSvg`, `SvgNode`, `P` (`src/geom/types.ts`), `mulberry32`/`seedOf`, `sin`/`cos`.
- Produces:
  - `type Warp = (x: number, y: number) => P`
  - `boilWarp(seed: string, frame: number, amplitude: number): Warp` — a smooth displacement field over the 24-unit box, at most `amplitude` units at any point, seeded by `` `${seed}/boil/${frame}` ``. Built as a sum of a few seeded sinusoids in x and y (wavelengths between roughly 8 and 30 units), normalized so the peak displacement is `amplitude`. `amplitude` 0 gives the identity.
  - `warpMarkup(body: string, warp: Warp, ids: { prefix: string; suffix: string }): string` — the style body (inner markup, may start with `<defs>`; parse it as `parseSvg(`<svg>${body}</svg>`)`, since `parseSvg` needs one root) with every coordinate moved by `warp`, and every `id="<prefix>-<local>"` and `url(#<prefix>-<local>)` rewritten to `<prefix>-<local>-<suffix>`. The suffix goes **after** the local id, so frames of icon `foo` (`pi-custom-foo-h0-f1`) can't collide with icon `foo-f1` (`pi-custom-foo-f1-h0`), and React's prefix swap and the configurator's `reprefixIds` still cover every frame id.

Geometry rules (the markup styles emit, per the spec):
- `path d`: the commands styles emit (`M m L l H h V v C c A a Z z`, implicit repeats, compact numbers such as `1.5.5`) parsed with the number scanner in `src/svg/path.ts` (reuse it; not `flattenPath`, which samples curves) and written back absolute, curves kept as curves; `H`/`V` become `L`. `S s Q q T t` throw (no style emits them). Numbers written with `f()` from `src/styles/shared/path.ts`.
- Arcs: every arc the styles emit is half of a disc from `discs()` (`src/styles/shared/path.ts`). An arc's endpoint moves by the **same displacement as the point the arc starts from**, radii and flags kept, so each disc is translated whole and stays a true disc (warping endpoints separately would bulge it).
- `circle`, `ellipse`: the centre moves; an ellipse's `transform="rotate(a x y)"` takes the moved centre as its pivot.
- `rect`: one covering the whole 24-unit box or more (mask backgrounds) is left alone; any other becomes a closed `path` along its edges, each edge split into pieces of at most 1 unit before warping, so the clip boundary bends with the field (other attributes kept; `x`, `y`, `width`, `height` dropped; `rx`/`ry`, if any, ignored).
- `transform="translate(tx ty)"` on a `path` or `g` (Cut paper writes it on a `path`): the element's points are warped at their translated position, then translated back.
- Any other `transform`, or an element outside `markupTree`'s list, throws.

- [ ] **Step 1: Write failing tests:**
  - `boilWarp(s, 1, 0)` returns its input for 100 points; `boilWarp(s, 1, 0.3)` never moves a point on a 0.5-unit grid over −4…28 by more than 0.3 + 1e-9, and moves some by more than 0.15; two frames' fields differ; the same arguments give the same field.
  - The field is smooth: two points 0.1 apart move by vectors differing by less than 0.05 at amplitude 0.3.
  - `warpMarkup` with the identity warp: every number in the output matches the input's absolute coordinates within 1e-9 (compare by re-parsing, not text), for a body using every path command above, a `discs()` path, a `circle`, a rotated `ellipse`, a small clip `rect`, a full mask `rect`, a translated `path` and a translated `g`.
  - With `boilWarp(…, 0.3)`: the full mask `rect` is unchanged; the small `rect` became a `path` with more than four points; each `discs()` disc keeps its radius and its two arc endpoints stay exactly `2r` apart; every id is `<prefix>-<local>-<suffix>`, every `url(#…)` points at an id present in the output, none at an unsuffixed id.
  - Ids: the warped body of icon prefix `pi-custom-foo` and the rest body of `pi-custom-foo-f1` (the ring fixture drawn under both names) share no id.
  - `S`, a `transform="scale(2)"`, and a `<text>` each throw.
  - The output of `warpMarkup` passes through `markupTree` in both modes without error.
- [ ] **Step 2: Run** `bun test ./tests/animate/warp.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `boilWarp`, `warpMarkup` (and the serializer if needed). Not exported from `src/index.ts` (internal to drawing).
- [ ] **Step 4: Run** the test plus `bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: seeded geometric warp of a style body (boil frames)`.
