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

**Section 3 (Dry brush), signed off 2026-12-08 at `fd52a11`.** Settings as planned (width 2.4, fibres 5, dryness 0.5, gap 0.1, wobble 0.22). Owner-approved deviations: more dryness starts fibres earlier (`0.65 − 0.3 × dryness ± 0.15`); solids' ensō edge on the outer ring only, no fibres, clipped off holes; holes keep their shape in the clip (only the outer ring drifts); scrub strokes are untapered polygons reaching one stroke width past the shape.
Markup (`ALL_ICONS=1 STYLES=dry-brush`): lucide median 11775, max 35622 (hop); tabler median 10985, max 37205 (laurel-wreath-3); tabler-filled median 30078, max 151469 (brand-signal).
Helpers: `shared/hatch.ts` `parallelLines(rings, angle, spacing, phase = 0.5, margin = 1)` (extra `margin`; Pen keeps its own hatch); `shared/outline.ts` gained `normals`, `offsetLine(pts, closed, off)`, `taperedHalfWidths(pts, closed, width, pressure, taper, rnd)` (Brush uses it, output unchanged).
Codex review (gpt-6.2-sol): 7 bugs confirmed and fixed in `fd52a11` (fibres placed by length, not point count; scrub drift capped below the strokes' overlap; gap-0 loops close; empty rings, still open strokes, lone fibre). Not fixed: `wk: 0` erases a solid (importer never makes it).
Screenshots: Taskflow tab CDP hangs, so check sheets with `rsvg-convert`; serve review pages over HTTP. Fixture build needs `DEVELOPMENT_TEAM=9SX8S58CA8` on `xcodebuild`. Next: section 4 (Pencil).

**Section 4 (Pencil), signed off 2026-12-08 at `7668ff7`.** Settings as planned but width 0.85 (1.1 read like a marker); passes resampled at 0.9 units. Owner-approved: filled shapes solid (no opacity), passes round the outer ring only, the solid and its passes clipped out of the holes, holes not drifted; shading strokes straight segments over the shaded box only (grown by the pass drift), clipped to the body as its first pass drew it (as Pen) and to the right-hand rect.
Markup (`ALL_ICONS=1 STYLES=pencil`): lucide median 13017, max 44693 (puzzle); tabler median 11085, max 51047 (dice-6); tabler-filled median 20975, max 182478 (brand-signal).
No new shared helpers. Codex review (gpt-6.2-sol): 2 bugs fixed in `7668ff7`; the same hole fix went into Dry brush's scrub (owner re-confirmed it). Not fixed, pre-existing for every style: the importer drops a closed stroke's source width when it makes it a body (`src/svg/import.ts` ~295), so bodies draw at the style's width.
`tests/config.test.ts` now uses `crayon` as its unknown style name. The iPhone locks between runs: ask the owner to unlock before `agent-device open`. Next: section 5 (Rough).
