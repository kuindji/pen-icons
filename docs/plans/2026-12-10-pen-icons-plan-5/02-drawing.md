# Section 2: Drawing the animations

**Start here.** Read the animation spec ("Drawing", "Anti-goals") and
section 1's handoff entry. Code to read first: `src/draw.ts` (`DrawRequest`,
`Drawing`, `DrawnIcon`, `drawIcon`, `reprefixIds`), `src/styles/types.ts`,
`src/styles/index.ts` (`REGISTRY`, `bindStyle`), `src/generate/request.ts`
(`drawRequestFor`), `src/generate/run.ts` (where icons are drawn and messages
printed), `src/styles/shared/canvas.ts`, and for Tasks 4–5 the three
renderers named there.

Without `animate`, nothing here may change a byte of any drawing: run
`bun test ./tests/golden.test.ts ./tests/styles` after every task.

---

### Task 3: Animated drawings, boil, and the CSS

**Files:**
- Create: `src/animate/css.ts`, `src/animate/draw.ts`
- Modify: `src/styles/types.ts` (`Style.animation`, `BoundStyle.animation`, `DrawContext.animated`), every `src/styles/<id>/style.ts` (declare its kind), `src/styles/index.ts` (`bindStyle` copies it), `src/draw.ts`, `src/generate/request.ts`, `src/generate/run.ts`, `src/plugin/server.ts` (warnings), `src/index.ts`
- Test: `tests/animate/css.test.ts`, `tests/animate/draw.test.ts`, `tests/draw.test.ts` (its `BoundStyle` test double gains `animation: null`), `tests/package.test.ts` (parity), `tests/generate/run.test.ts`

**Interfaces:**
- Consumes: Task 1's `AnimateSettings`, `AnimationKind`; Task 2's `boilWarp`, `warpMarkup`.
- Produces:
  - `Style.animation: AnimationKind | null` and the same on `BoundStyle`. This task sets `"boil"` for pen, pencil, brush, dry-brush, rough, spatter, stamp, cut-paper; `null` for pixelate, and **temporarily `null`** for neon, constellation, wind (Tasks 4–5 set theirs).
  - `DrawContext.animated?: true` — set only when drawing the animated body of a flicker, twinkle or flow style; renderers that ignore it draw exactly as before.
  - `DrawRequest.animate?: AnimateSettings`.
  - `Drawing.animated?: string` — the animated inner markup; absent when the request has no `animate`, the style has no animation, or the animated body was dropped for the budget.
  - `Drawing.animationDropped?: string` — the reason, when this drawing's animated body went over `MARKUP_BUDGET` (any kind, checked in `drawIcon`, not in the boil helper).
  - `GenerateReport.warnings: string[]` — one line per dropped animation, `<pack>/<name> at <size> px: animation dropped (<n> characters, over the budget of 262144)`; the CLI prints each as `warning: …` through its `io`, mode B's report formatter (`src/plugin/generate-report.ts`) the same way; the on-demand plugin server logs it with its existing logger.
  - Internal (not exported from `src/index.ts`): `drawIconWith(req: DrawRequest, limits: { markupBudget: number }): DrawnIcon`; `drawIcon(req)` is `drawIconWith(req, { markupBudget: MARKUP_BUDGET })`, so tests can force the fallback.
  - `DrawnIcon.animation?: { kind: AnimationKind; key: string; css: string }` — present exactly when `req.animate` is set and `style.animation !== null`.
  - `animationKey(kind: AnimationKind, a: AnimateSettings): string` = `` `${kind}-${Math.round(a.strength * 1000)}-${Math.round(a.speed * 1000)}` ``.
  - `animationCss(kind: AnimationKind, a: AnimateSettings): string` — keyframes named `pi-<key>…`, every rule inside `@media (prefers-reduced-motion: no-preference)`, every selector starting `svg[data-pi-a="<key>"][data-pi-animate] ` and targeting `[data-pi-anim="<tag>"]`. Duration = base cycle / `speed`.
  - `BOIL_MAX_PX = 1` (exported from `src/animate/draw.ts`): boil amplitude in units = `strength × BOIL_MAX_PX × 24 / (size ?? 24)`. The pixel amplitude holds **at the drawing's authored size** (24 px for an unsized icon); a drawing shown larger or smaller scales with it, like everything else in it.
  - `animationCss` with `strength === 0` returns `""` (no motion at all, for every kind).
  - `drawRequestFor` sets `animate` from `c.animate` when defined.
  - Exported from `src/index.ts`: `animationKey`, `animationCss`, and the new types.

Boil, as on bearingkind.com (`pen-boil`), but with opacity instead of visibility, so an `<svg>` the app hides stays
hidden (an animated `visibility: visible` on a child would show through a hidden root): the animated body is
`<g data-pi-anim="f0">REST</g><g data-pi-anim="f1" opacity="0">W1</g><g data-pi-anim="f2" opacity="0">W2</g>`,
where `Wk = warpMarkup(REST, boilWarp(seed, k, amplitude), { prefix: idPrefix, suffix: `f${k}` })`
and `seed` is the icon's seed (`<seed>/<pack>/<name>`). CSS: base cycle 937.5 ms, `step-end infinite`, keyframes
`0% { opacity: 1 } 33.3334% { opacity: 0 } 100% { opacity: 0 }`, delays `0`, `-⅔ × duration` (f1) and
`-⅓ × duration` (f2). The visible window ends a hair after the next frame's starts, so no instant shows no frame.

Budget: `body` keeps today's checks. If `animated.length > markupBudget`, drop `animated` for that drawing, set
`animationDropped`, and carry on; `generate` collects the reasons into `GenerateReport.warnings`.

- [ ] **Step 1: Write failing tests:**
  - `animationKey("boil", { strength: 0.25, speed: 1 }) === "boil-250-1000"`.
  - For each kind: `animationCss` contains no `<`, `>` or `&`; every `{` of a rule is inside the one `@media (prefers-reduced-motion: no-preference)` block; every selector starts with `svg[data-pi-a="<key>"][data-pi-animate]`. Two settings give two keys and the first CSS's selectors name only the first key (Review Focus 1). Boil's duration at speed 2 is 468.75 ms.
  - For every style case in `tests/styles/cases.ts` drawn with `animate: ANIMATE_DEFAULTS` and sizes `[16, 24]`: `body` is byte-identical to the drawing without `animate`; for a boil style, `animated` starts with `<g data-pi-anim="f0">` + body, has exactly three `data-pi-anim` groups, groups 1 and 2 carry `opacity="0"` (Review Focus 3), and every `id` in `animated` is unique and every `url(#…)` resolves inside it (Review Focus 2); `icon.animation.kind === "boil"`.
  - Boil keyframes: the visible window (`33.3334%`) is at least one third, so with delays of exact thirds every instant of a cycle has a frame at opacity 1.
  - `animationCss(kind, { strength: 0, speed: 1 })` is `""` for every kind.
  - Pixelate with `animate`: no `animated`, no `animation`.
  - Strength 0: frames' coordinates equal the rest's (re-parsed, within 1e-9).
  - Forcing the budget with `drawIconWith` and a budget between the 16 px and the 24 px animated lengths of one case: the 16 px drawing keeps `animated`, the 24 px one has `animationDropped` and no `animated`, both keep `body`. Through `generate` (a temp project and a test-lowered budget reached the same way), the report's `warnings` has one line naming the size.
  - Determinism: two draws give identical `animated`; the browser-sandbox and packed-Node parity checks in `tests/package.test.ts` gain one animated case per animation kind (so runtime math drift in the warp shows up).
- [ ] **Step 2: Run** `bun test ./tests/animate`. Expected: FAIL.
- [ ] **Step 3: Implement** `css.ts` (all four kinds' CSS; flicker, twinkle and flow per Tasks 4–5's notes below, so their tests there only add the renderers), `draw.ts` (`boilBody(rest, seed, idPrefix, amplitude)`), the style declarations, `drawIcon`, `drawRequestFor`, the warning printing.
- [ ] **Step 4: Run** `bun test ./tests/animate ./tests/golden.test.ts ./tests/styles ./tests/draw.test.ts ./tests/generate ./tests/package.test.ts && bun run typecheck`. Expected: PASS, goldens untouched.
- [ ] **Step 5: Commit** `feat: animated drawings: boil frames and the animation CSS`.

CSS for the other kinds (written in this task; tags come from Tasks 4–5). Base cycles and depths are starting values
for Task 10:
- **flicker**, tag `glow`: opacity keyframes, base cycle 2400 ms, `linear infinite`, at least two dips of
  unequal depth and width per cycle, the deepest reaching `1 − strength`, otherwise 1.
- **twinkle**, tags `tw0`…`tw3`: opacity from 1 down to `1 − 0.8 × strength` and back, base cycle 1800 ms,
  `ease-in-out infinite`, delays `-k/4 × duration` for `twk`.
- **flow**, tags `flow0`…`flow2`: `stroke-dasharray: 4 G` with `G = 1.6 × strength` (units; streaks shorter than a gap may blink out for a moment, which reads as gusting), and
  `stroke-dashoffset` animated from `4 + G` to `0`, base cycle 1200 ms, `linear infinite`, delays
  `-k/3 × duration` for `flowk`.

### Task 4: Neon flicker, Constellation twinkle

**Files:**
- Modify: `src/styles/neon/render.ts`, `src/styles/neon/style.ts`, `src/styles/constellation/render.ts`, `src/styles/constellation/style.ts`
- Test: `tests/styles/neon/render.test.ts`, `tests/styles/constellation/render.test.ts`

**Interfaces:**
- Consumes: `DrawContext.animated` (Task 3).
- Produces: `neonStyle.animation = "flicker"`; `constellationStyle.animation = "twinkle"`.

With `animated`: Neon adds `data-pi-anim="glow"` to each glow path (the per-width `stroke-opacity` paths), nothing
else. Constellation emits one merged star path **per art layer** (it recurses into `art.over` after each layer's
stars, drawing from the same PRNG). With `animated`, each layer's star path becomes up to four paths, in the same
place in the markup, star `i` going to group `tw<n>` by a draw from a **separate** PRNG
(`mulberry32(seedOf(`${seed}/twinkle`))`, advanced in star emission order), never the canvas's own, so the drawing's
random sequence is untouched. Each path is tagged `data-pi-anim="tw<n>"`, empty groups omitted, every other
attribute as on the merged path.

- [ ] **Step 1: Write failing tests:** for each style's cases: without `animated` the body is byte-identical (goldens); with it, Neon's body equals the rest body except for the added tags on exactly the glow paths, and its core tubes and circles carry no tag; for Constellation, using the layered fixture (two star paths today): per layer, the `tw*` paths' subpaths equal that layer's rest star subpaths as a multiset, links, tints and masks are unchanged and in the same order; `drawIcon(…).drawings[i].body` is identical with `animate` absent and present.
- [ ] **Step 2: Run** `bun test ./tests/styles/neon ./tests/styles/constellation`. Expected: FAIL.
- [ ] **Step 3: Implement** both.
- [ ] **Step 4: Run** `bun test ./tests/styles ./tests/golden.test.ts ./tests/animate && bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: Neon flicker and Constellation twinkle tags`.

### Task 5: Wind flow

**Files:**
- Modify: `src/styles/wind/render.ts`, `src/styles/wind/style.ts`
- Test: `tests/styles/wind/render.test.ts`

**Interfaces:**
- Produces: `windStyle.animation = "flow"`.

With `animated`: each width-and-opacity streak path splits into three paths, streak `i` going to `flow<n>` by a draw
from a separate PRNG (`mulberry32(seedOf(`${seed}/flow`))`, advanced in streak emission order, outside the
streak-generation loop's own draws), each tagged `data-pi-anim="flow<n>"`, empty ones omitted, attributes as on the
merged path. The dash CSS targets only these tagged streak paths. The plain icon over the streaks is untouched. No streak geometry changes: the dash pattern only
hides parts of a streak, so its extent never grows (spec anti-goal).

- [ ] **Step 1: Write failing tests:** without `animated`, byte-identical, and `Drawing.body` identical with `animate` absent and present; with it, per original path the `flow*` paths' subpaths equal its subpaths as a multiset; every `flow*` path carries the original's `stroke-width` and `stroke-opacity`; the plain icon markup is identical. Extent: for a short (≤ 0.5 unit) and a long streak, at dash offsets across a whole cycle (0, ¼, ½, ¾ of `4 + G`, and each group's delay), every painted dash interval lies inside the streak's own `[0, length]` (compute the dash intervals in the test from the CSS values `animationCss` writes).
- [ ] **Step 2: Run** `bun test ./tests/styles/wind`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `bun test ./tests/styles ./tests/golden.test.ts ./tests/animate && bun run typecheck`, then `ALL_ICONS=1 STYLES=wind,neon,constellation,pen bun test ./tests/all-icons.test.ts` with `animate` on if that test takes a config (otherwise a one-off script drawing every Lucide/Tabler icon with `animate: ANIMATE_DEFAULTS` for these four styles, reporting the largest `animated` length per style; record the numbers in the handoff). Expected: no failure; warnings listed.
- [ ] **Step 5: Commit** `feat: Wind flow tags in phase groups`.
