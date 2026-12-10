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
