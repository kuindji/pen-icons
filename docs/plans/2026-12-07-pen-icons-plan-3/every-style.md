# Every style section: shared requirements and closing procedure

Each style section (2–12) has two tasks: **Task A** builds the style,
**Task B** tunes it, checks it on the iPhone, gets the owner's sign-off and
closes the section. The style's own file gives what differs: its look, its
settings, how it treats each kind of geometry, its small form, its helpers
and its own tests. Everything below applies to every style.

## What a style is

- **Files:** `src/styles/<id>/style.ts` (settings interface, `<ID>_DEFAULTS`, `<ID>_RANGES`, `integers`, `<camelId>ForSize(s, size): <Internal>` and the `Style` object `<camelId>Style`) and `src/styles/<id>/render.ts` (`<camelId>Body(art, opts: { seed: string; idPrefix: string; p: <Internal> }): string` and `<camelId>Work(art, p): number`). Tests in `tests/styles/<id>/`. Shared helpers in `src/styles/shared/`, with their tests in `tests/styles/shared.test.ts`.
- **Registering:** one registry line in `src/styles/index.ts` (in the index's display order), and `<ID>_DEFAULTS`, `<ID>_RANGES`, `<Id>Settings` exported from `src/index.ts`. Registering alone puts the style under the conformance suite, the golden table, the Node and browser-sandbox checks and the React Native type check (section 1).
- **Settings:** the section's table gives names, starting defaults and ranges. Names and ranges are fixed once the owner signs the style off; defaults move during tuning (Task B). `width` is `Style.lineWidth`.
- **Small form:** `<camelId>ForSize` turns the public settings and the size into the renderer's internal parameters, blended with `smallness(size)` and switched with `isSmall(size)`, like `penForSize`. Its tests pin the values at no size, 16 and 18 px.
- **Geometry:** every style draws all of an `Art`: `bodies` (unfilled and `filled`), `fills`, `lines` (open and closed), `dots`, `wk`, and `clear`/`over` through `layered`. A body that is not filled gets the style's body treatment where the style has one (Brush wash, Pencil shading, Rough scribble, Spatter spray, Cut paper paper); a filled body gets the style's solid treatment (styles spec, "Filled shapes"). `Art.hatch`, when set, replaces the shaded fraction in styles that shade one side (Pencil, Spatter).
- **Work:** `work` counts the points the drawing will emit (resampled points, droplets, speckles, cells, sample points tested), cheaply, without drawing; the conformance bound (numbers ÷ 2 ≤ factor × work + 64) must hold, so a circle written as `M` plus two arcs counts as 8 points and a cubic segment as 3. Work also charges what the drawing computes but does not emit: a coverage style charges `coverageWork` (section 11: the index entries its samples actually visit), a simplifying style its operation cap (section 8), a style that runs Clipper first applies the importer's crossing-count guard (section 9), so a dense custom icon fails the budget instead of stalling. Every renderer loop has a bound the work estimate covers, and every icon of the three packs must still pass at defaults (Task B step 3).
- **Ids:** only through `nextId`, `clipDef`, `maskDef`, `layered`.

## Task A: Build the style

**Files:** as above, plus `tests/fixtures/golden/styles.json` (new entries) and the shared helpers the section names.

- [ ] **Step 1: Write failing tests** in `tests/styles/<id>/style.test.ts` and `render.test.ts`:
  - `validate`: `{}` gives the defaults; a nested key misspelt (`{ <group>: { nope: 1 } }` or `{ nope: 1 }`) → ConfigError at its path; each `integers` path rounds.
  - `<camelId>ForSize` at no size, 16 and 18 px: the values the section's "Small" line gives.
  - The section's own behaviour tests (its file lists them), asserting on the parsed body (`parseBody`, `all`).
  - Filled: Tabler filled `heart` draws the section's solid treatment; `custom/ring`'s solid element (or region) keeps its hole: two rings in one `fill-rule="evenodd"` path or clip (or the section's stated equivalent).
- [ ] **Step 2: Run** `bun test ./tests/styles/<id>`. Expected: FAIL.
- [ ] **Step 3: Implement** `style.ts`, `render.ts`, the helpers, the registry line and the exports. Start from the spike's look (the sketch's line range is in the section file) but write it on the shared helpers and the portable math, with `work`, the small form and the filled treatment the sketch lacks.
- [ ] **Step 4: Write the golden entries** with `UPDATE_GOLDEN_STYLE=<id> bun test ./tests/golden.test.ts`, then run `bun run test && bun run typecheck`. Expected: PASS (conformance, golden table, package tests on Node and in the sandbox, React Native type check, Pen untouched).
- [ ] **Step 5: Commit** `feat: the <name> style`.

## Task B: Tune, check, sign off, close

- [ ] **Step 1: Tune on the sheets.** `bun scripts/sample-sheet.ts --style <id> --spot 100` (exit 0: every sample and spot icon draws, sized and unsized) and `bun scripts/style-sheet.ts --styles pen,<signed-off ids>,<id>`. Look at the sample sheet yourself at 16 px, light and dark, base and sized: the section file's "Watch on the sheet" line names the icons most likely to fail. Tune defaults and the small form (`<camelId>ForSize`) until they read; each round that changes drawings rewrites the golden entries (`UPDATE_GOLDEN_STYLE=<id>`) and commits `feat: tune <name> on the sample`.
- [ ] **Step 2: The owner's review.** Open the sample, spot and comparison sheets in tabs (`taskflow-cli browser open "file://<abs path>" --label "<id> sample"`), send the three files with `SendUserFile`, log the paths with `taskflow-cli log info`, and ask the owner to review the sample at 16 and 24 px, light and dark, base and sized, and the spot sheet. Tune and re-show as they ask, until they are content with a commit's drawings.
- [ ] **Step 3: Gates on that commit.** `ALL_ICONS=1 STYLES=<id> bun test ./tests/all-icons.test.ts -t "every style"`: no failures; compare the markup lines with Pen's (handoff, section 1). If the style's median is over twice Pen's in a pack, thin it (merged elements: one `path` per kind of mark) and go back to step 2, or show the owner the numbers and let them accept. Then the iPhone: `bun scripts/device-fixture.ts --styles pen,<id>`, build, install and open as `tests/device/README.md` says, screenshot both bands (scroll with `swipe`), and compare with the comparison sheet's cells (same icons, seed, sizes and settings): masks, clips, holes, dashes, ellipses and opacities must look the same. A difference is fixed in the style (avoid the construct react-native-svg draws wrong), not accepted, and sends you back to step 2. Close the `agent-device` session.
- [ ] **Step 4: Sign-off.** Send the iPhone screenshots and ask the owner to sign off the style at that commit. Then add a line under the styles spec's "Decided by the owner": `- <Name> signed off by the owner (<date>) at commit <sha>: defaults <short list>.` and commit `docs: <name> signed off`.
- [ ] **Step 5: Codex review** (gpt-6.2-sol, Mode B, background) of the section's commits, with the styles spec, this file, the section file and the index as requirements; brief it on determinism (no forbidden `Math`, no `**`, a fixed random order), ids, the filled treatment, `work` against the drawing and the loops it bounds, the small form, and settings errors. Verify each finding yourself; fix confirmed ones with tests (`fix: <name> review: …`). If a fix changes any drawing: rewrite the golden entries, regenerate the sample, spot and comparison sheets, and repeat steps 2–4 on the new commit (the owner's look, every-icon gate, iPhone, sign-off), then update the spec line.
- [ ] **Step 6: Close.** `bun run test && bun run typecheck && bun fmt`, append the handoff entry (settings as signed off, markup median and max per pack from step 3's final run, helpers added and their signatures if they differ from the plan), push.

## Dropping a style

If the owner rejects the style after tuning: remove its directory, registry line, exports, golden entries and tests (commit `revert: drop the <name> style`), keep any shared helper a later section needs (the index's "Depends on" column says which) with its tests, and move any test the section owned that is not about the style itself (Brush's style-switch test) to the next style section's Task A. Run step 5's Codex review on the drop (does everything still build, is every kept helper tested), record it in the styles spec ("Decided by the owner": `- <Name> dropped (<date>): <owner's reason>.`) and in the handoff entry, and push.
