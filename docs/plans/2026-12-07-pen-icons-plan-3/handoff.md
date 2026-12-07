# Plan 3 handoff log

One entry per finished section, newest last. Five lines at most each: what
landed, the last commit, and anything the next section must know that its
own file does not say (settings renamed in tuning, a helper's real
signature, a deviation the owner approved, a style dropped).

<!-- Section entries go below. -->

**Section 1 (Foundation), done 2026-12-07, last code commit `8e19ec4`.** Shared helpers, `Art.filled`, registry/`STYLE_SETTINGS`/`settingsValidator` (rounds via `mergeNumbers`' new `integers` arg), `MARKUP_BUDGET`, conformance + golden table (`styles.json`, empty), sheets, RN type check, device fixture; Pen unchanged. Work factor stays 4.
Pen yardstick (`ALL_ICONS=1 STYLES=pen`): `pen lucide: 2491 icons, markup median 12542, p95 26919, max 42478 (package-open)`; `pen tabler: 5525 icons, median 6524, p95 24519, max 45153 (percentage-90)`; `pen tabler-filled: 1373 icons, median 32956, p95 47569, max 86692 (email-stamp)`.
Conformance's `bodyProblems` requires ids `<idPrefix>-<one letter><n>`, an explicit or inherited `fill` on every drawn shape, and treats `clipPath`/`mask`/`defs` content as not drawn; extremes run each size alone (60 s per style subprocess, 2 s per draw).
Device: `pod install` ~10 min once; Release `xcodebuild` ~80 s; install + open per `tests/device/README.md`. The iPhone must be unlocked (launch fails "Locked" otherwise). Pen + ring seen on device 2026-12-07.
Codex review (gpt-6.2-sol): 9 findings, all confirmed and fixed in `8e19ec4`. Next: section 2 (Brush).

**Section 2 (Brush), signed off 2026-12-07 at `5b9b59e`.** Settings as planned (width 2.2, pressure 0.55, taper 1.6, wobble 0.14, wash 0.22). Owner-approved tuning: solids drift 0.6 × wobble with a 0.45 × width edge on the outer ring only, clipped when a hole is near it; tapers take ≤ 80 % of a short stroke; a closed loop no wider than the brush is a blot.
Markup (`ALL_ICONS=1 STYLES=brush`): lucide median 14751, max 31815 (fence); tabler median 12585, max 36616 (dice-6); tabler-filled median 20025, max 138185 (brand-signal).
Helpers: `shared/outline.ts` `outlineRings`/`strokeOutline` as planned; `shared/path.ts` gained `resampleCount(pts, closed, step)` (Pen's work uses it). `rings()` now reads a leading empty ring; the importer refuses stroke widths over 48 box units.
Not fixed (pre-existing, Pen too): ~20 000 nested `over` levels in a hand-built `Art` overflow the stack (the importer never nests). agent-device 0.21: scroll with `gesture pan 200 760 0 -560 500` (README updated); `taskflow-cli log` needs a task scope.
