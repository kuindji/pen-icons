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
- Test: `tests/animate/css.test.ts`, `tests/animate/draw.test.ts`

**Interfaces:**
- Consumes: Task 1's `AnimateSettings`, `AnimationKind`; Task 2's `boilWarp`, `warpMarkup`.
- Produces:
  - `Style.animation: AnimationKind | null` and the same on `BoundStyle`. This task sets `"boil"` for pen, pencil, brush, dry-brush, rough, spatter, stamp, cut-paper; `null` for pixelate, and **temporarily `null`** for neon, constellation, wind (Tasks 4–5 set theirs).
  - `DrawContext.animated?: true` — set only when drawing the animated body of a flicker, twinkle or flow style; renderers that ignore it draw exactly as before.
  - `DrawRequest.animate?: AnimateSettings`; `DrawRequest.onWarning?: (size: number | undefined, message: string) => void`.
  - `Drawing.animated?: string` — the animated inner markup; absent when the request has no `animate`, the style has no animation, or the animated body was dropped for the budget.
  - `DrawnIcon.animation?: { kind: AnimationKind; key: string; css: string }` — present exactly when `req.animate` is set and `style.animation !== null`.
  - `animationKey(kind: AnimationKind, a: AnimateSettings): string` = `` `${kind}-${Math.round(a.strength * 1000)}-${Math.round(a.speed * 1000)}` ``.
  - `animationCss(kind: AnimationKind, a: AnimateSettings): string` — keyframes named `pi-<key>…`, every rule inside `@media (prefers-reduced-motion: no-preference)`, every selector starting `svg[data-pi-a="<key>"][data-pi-animate] ` and targeting `[data-pi-anim="<tag>"]`. Duration = base cycle / `speed`.
  - `BOIL_MAX_PX = 1` (exported from `src/animate/draw.ts`): boil amplitude in units = `strength × BOIL_MAX_PX × 24 / (size ?? 24)`.
  - `drawRequestFor` sets `animate` from `c.animate` when defined.
  - Exported from `src/index.ts`: `animationKey`, `animationCss`, and the new types.

Boil, as on bearingkind.com (`pen-boil`): the animated body is
`<g data-pi-anim="f0">REST</g><g data-pi-anim="f1" visibility="hidden">W1</g><g data-pi-anim="f2" visibility="hidden">W2</g>`,
where `Wk = warpMarkup(REST, boilWarp(seed, k, amplitude), { from: idPrefix, to: `${idPrefix}-f${k}` })`
and `seed` is the icon's seed (`<seed>/<pack>/<name>`). CSS: base cycle 937.5 ms, `step-end infinite`, keyframes
`0% { visibility: visible } 33.333% { visibility: hidden } 100% { visibility: hidden }`, delays `0`,
`-⅔ × duration` (f1) and `-⅓ × duration` (f2), so exactly one frame shows at any time.

Budget: `body` keeps today's checks. If `animated.length > MARKUP_BUDGET`, drop `animated` for that drawing and
call `onWarning(size, "animation dropped: …characters over the budget…")`. `generate` prints each warning as
`warning: <pack>/<name>: <message>` on stderr; the plugin server logs it the way it logs its other messages.

- [ ] **Step 1: Write failing tests:**
  - `animationKey("boil", { strength: 0.25, speed: 1 }) === "boil-250-1000"`.
  - For each kind: `animationCss` contains no `<`, `>` or `&`; every `{` of a rule is inside the one `@media (prefers-reduced-motion: no-preference)` block; every selector starts with `svg[data-pi-a="<key>"][data-pi-animate]`. Two settings give two keys and the first CSS's selectors name only the first key (Review Focus 1). Boil's duration at speed 2 is 468.75 ms.
  - For every style case in `tests/styles/cases.ts` drawn with `animate: ANIMATE_DEFAULTS` and sizes `[16, 24]`: `body` is byte-identical to the drawing without `animate`; for a boil style, `animated` starts with `<g data-pi-anim="f0">` + body, has exactly three `data-pi-anim` groups, groups 1 and 2 carry `visibility="hidden"` (Review Focus 3), and every `id` in `animated` is unique and every `url(#…)` resolves inside it (Review Focus 2); `icon.animation.kind === "boil"`.
  - Pixelate with `animate`: no `animated`, no `animation`.
  - Strength 0: frames' coordinates equal the rest's (re-parsed, within 1e-9).
  - Forcing the budget (draw a heavy case with a style whose animated body exceeds a test-lowered budget; expose the budget as a parameter of the internal `boilBody` helper rather than mutating the constant): `animated` absent, `onWarning` called once with the size, `body` present.
  - Determinism: two draws give identical `animated`.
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
- **flow**, tags `flow0`…`flow2`: `stroke-dasharray: 4 G` with `G = 0.4 + 1.6 × strength` (units), and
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
else. Constellation writes its stars as four paths instead of one, star `i` going to group `tw<n>` by a draw from the
canvas's PRNG **after** everything the rest drawing draws (so the rest of the drawing keeps its random sequence),
each path tagged `data-pi-anim="tw<n>"`, empty groups omitted, every other attribute as on the merged path.

- [ ] **Step 1: Write failing tests:** for each style's cases: without `animated` the body is byte-identical (goldens); with it, Neon's body equals the rest body except for the added tags on exactly the glow paths, and its core tubes and circles carry no tag; Constellation's union of `tw*` paths' subpaths equals the rest star path's subpaths as a set, every star appears once, links and tints are unchanged.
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

With `animated`: each width-and-opacity streak path splits into three paths, streak `i` going to `flow<n>` by a PRNG
draw made after the rest drawing's draws, each tagged `data-pi-anim="flow<n>"`, empty ones omitted, attributes as
on the merged path. The plain icon over the streaks is untouched. No streak geometry changes: the dash pattern only
hides parts of a streak, so its extent never grows (spec anti-goal).

- [ ] **Step 1: Write failing tests:** without `animated`, byte-identical; with it, per original path the union of its `flow*` paths' subpaths equals its subpaths as a set; every `flow*` path carries the original's `stroke-width` and `stroke-opacity`; the plain icon markup is identical.
- [ ] **Step 2: Run** `bun test ./tests/styles/wind`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `bun test ./tests/styles ./tests/golden.test.ts ./tests/animate && bun run typecheck`, then `ALL_ICONS=1 STYLES=wind,neon,constellation,pen bun test ./tests/all-icons.test.ts` with `animate` on if that test takes a config (otherwise a one-off script drawing every Lucide/Tabler icon with `animate: ANIMATE_DEFAULTS` for these four styles, reporting the largest `animated` length per style; record the numbers in the handoff). Expected: no failure; warnings listed.
- [ ] **Step 5: Commit** `feat: Wind flow tags in phase groups`.
