# Plan 5 handoff log

One entry per finished section, newest last. Five lines at most each: what
landed, the last commit, and anything the next section must know that its
own file does not say (a renamed function, a helper's real signature, a
deviation the owner approved).

Starting state (2026-12-10): plan 4 closed; the configurator is hosted at
`pen-icons.bearingkind.com` (redeploy only when the owner asks). The animation
design is approved (`docs/specs/2026-12-10-pen-icons-animation-design.md`).
The npm release waits for other apps; the package stays `"private": true`.
Plan 3's in-advance style sign-offs (Stamp, Pixelate, Wind, Brush) still
await the owner's look; this plan does not touch their drawings.

<!-- Section entries go below. -->

**Section 1 (config and the warp), done 2026-12-10, last code commit `793399b`.** Landed: `src/animate/settings.ts` (`AnimateSettings`, `AnimationKind`, `ANIMATE_DEFAULTS`, `ANIMATE_RANGES`, `normalizeAnimate`, `validateAnimate`), `animate` through schema, hash (only when set), tune URL (optional key), `withTuned`/`configSource` (written after `sizes`); `src/animate/warp.ts` (`boilWarp`, `warpPath`, `warpMarkup`), `src/svg/write.ts` (`writeSvgNode`). Baseline fixture `tests/fixtures/baseline/{pen,stamp}` (excluded from `tsconfig.json`), captured at `43d1a26`.
Deviations: all Task 1 tests live in `tests/animate/settings.test.ts`. The warp writes points on the two-decimal grid and moves an arc's endpoint by the source arc's offset from the written start (discs stay exact); `translate()` only on `path`/`g`, `rotate()` only on `ellipse`, both read with `numberList`.
Formatting: `bun fmt` also reformats eight configurator files from the design session (not ours; it reflows button text in `index.html`), so after each `bun fmt` run `git checkout configurator/` unless a section changed them on purpose.
Sol review: fixed all 5 findings and the test gaps it found by mutation.

**Section 2 (drawing the animations), done 2026-12-10, last code commit `e43b4dc`.** Landed: `Style.animation`/`BoundStyle.animation`/`DrawContext.animated`; `src/animate/{css,draw,warnings}.ts` (`animationKey`, `animationCss`, `BASE_CYCLE_MS`, `BOIL_MAX_PX`, `boilAmplitude`, `boilBody`, `animationWarnings`); `drawIcon` → `drawIconWith(req, { markupBudget })` with `Drawing.animated`/`animationDropped`, `DrawnIcon.animation`; `GenerateReport.warnings` printed by the CLI (stderr), mode B and the plugin server. Neon tags glows, Constellation and Wind keep their merged path (`stars`/`streaks`) plus hidden phase paths from PRNGs of their own.
Selectors: every rule is `svg[data-pi-a="<key>"][data-pi-animate] [data-pi-anim="<tag>"]:not(svg[data-pi-a]:not([data-pi-animate]) *)` (a nested idle icon is left alone). Tests: `tests/animate/{css,draw,tags}.test.ts`; parity cases (pen, stamp, neon, constellation, wind) in `tests/package.test.ts`.
Survey (every Lucide/Tabler icon, sizes 16/24/48, defaults): no drops for pen, neon, constellation, wind. Pen's largest animated drawing is 262 029 characters (tabler-filled/library-photo at 24 px) against the 262 144 budget, so other boil styles may drop some: Task 10 surveys all styles.
Sol review: fixed all 4 findings. Real-browser playback is still unverified: Task 9's browser check covers it, including a nested idle icon.

**Section 3 (outputs), done 2026-12-10, last code commit `62f61b0`.** SVG files and plugin svg modules/`?url` assets carry the animated document; React components take `animate` (`data-pi-a` and `data-pi-animate={animate ? "" : undefined}` after the props spread, `<style>` child); React Native accepts `animate` and draws the rest frame. `markupTree` keeps `data-pi-anim` (React) or drops it (RN); any other `data-*` throws. The bundler test projects render `<Cal animate />` (`calendarAnimated`) and `expected.ts` asserts the markers and that the served SVG asset is the animated document. Run them with `PROJECTS=1 bun test ./tests/projects.test.ts` (without `PROJECTS=1` it runs nothing).
CSS scoping (changed after Sol's review): every icon root sets every part's `--pi-<tag>` to `none`, every part is `animation:var(--pi-<tag>)`, and a playing root `svg[data-pi-a="<key>"][data-pi-animate]` sets its parts' animations. Custom properties inherit, so a part follows its nearest icon root (all four nested playing/idle combinations checked in Chromium). Everything a playing part shows (opacity, dashes) is in keyframes. `ANIMATION_TAGS`, `TWINKLE_GROUPS`, `FLOW_GROUPS` live in `src/animate/css.ts`; the renderers import the group counts.
For the owner: strict TS with `exactOptionalPropertyTypes` rejects the React Native components' `accessibilityLabel={title}`. This predates plan 5; the strict test applies that flag to React only.

**Section 4 (configurator), done 2026-12-10, last code commit `fe466dc`.** The page's job, the compare column (`compareSignature` in `stats.ts`), downloads (`rawConfig`, `runBundle`) and the config file carry `animate`; the zip equals a real `generate` run. Markup figures count the animated body; a drawing whose animation was dropped is at least "high", with the reason in the cell's title and in the drawer. The panel's Animation section: On/Off (turning on restores the last values), Strength, Speed, Play all; Pixelate shows "Pixelate doesn't animate." Playback (`grid.ts` `wirePlayback`, `setPlayAll`) reads the live `:hover`/`:focus-within` state of `.cell` and `.focus-col`, synced on the next frame after pointer/focus events and after animated drawings are inserted.
Browser check (Playwright, Chromium, `bun run configurator`): boil shows one frame at a time; hover plays only that cell, also after a redraw under the pointer; leaving stops it; play all covers every drawing; flicker, twinkle (rest stars hidden) and flow (dashes moving, rest streaks hidden) play; reduced motion stays still; the strength slider changes the key and the link; the number fields end on the value in effect; no console warnings. The panel's wiring has no DOM unit tests (the repo has no DOM library; adding one is the owner's call).
Sol review of sections 3 and 4: all findings fixed.
Bundler projects at `1f193cb`: all 11 pass. Don't run them while `bun run configurator` is running: its `bun --hot` reacts to the harness rebuilding `dist/` in the repo, and webpack's watch check "l" then counts one extra build (failed 3 of 3 with the dev server running, passed 2 of 2 without; pre-plan-5 code passed when built outside the repo).

**Section 5 and plan 5 closed, 2026-12-10, last code commit `7197009`.**
- Task 10, survey (`animate` defaults, every Lucide/Tabler icon at 16/24/48, each style's default settings), median / largest animated drawing in characters, and drops: pen 35 990 / 262 029, 0; pencil 42 130 / 246 269, 5 (brand-signal ×3, email-stamp ×2); brush 42 328 / 200 521, 3 (brand-signal); dry-brush 40 616 / 224 828, 3 (brand-signal); rough 26 543 / 227 753, 3 (brand-signal); spatter 65 650 / 218 498, 2 (brand-signal); stamp 37 501 / 161 035, 0; cut-paper 17 517 / 168 214, 0; neon max 63 403, constellation max 22 549, wind max 17 133, all 0. Denser settings drop more (Sol: Pen with hatch spacing 0.5, coverage 1 drops four icons).
- The owner's decisions (spec, "Decided by the owner"): defaults, ranges, `BOIL_MAX_PX` and the 262 144 budget stay; the on/off control became a switch (`488e5e5`).
- Also after the bench: the configurator no longer shimmers while a slider is dragged (an out-of-date drawing dims only after 0.4 s, `0e02dea`).
- Whole-plan Sol review: hidden animated parts now also carry `style="opacity:0"` (React `style={{ opacity: 0 }}`, React Native keeps the attribute), so page CSS can't show them while idle; README corrected on `<img>` and on the drop count. Not changed: two inline SVGs of one icon from two different configs share frame ids (`<prefix>-f1`); this predates plan 5 for every id in a drawing, and within one config the copies are identical.
- Left: React Native animation; redeploying the hosted configurator (`bun run site:deploy`) only when the owner asks; a DOM test library for the configurator panel is the owner's call.
