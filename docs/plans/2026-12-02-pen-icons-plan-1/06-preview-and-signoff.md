# Section 6: Preview, samples, tuning, sign-off

**Start here.** Read the spec's CLI (`preview`), Importer, Size variants and
"Decided by the owner" (legibility bar) sections, and the plan index. This
section ends on the owner's sign-off, so it spans at least two sessions:
one to build and tune, one to apply the owner's feedback.

**Consumes:** `drawIcon`, `pickDrawing`, `reprefixIds`, `svgDocument`,
`DrawnIcon` (`src/draw.ts`); `importSvg`, `SubpathInfo`,
`DEFAULT_THRESHOLDS` (`src/svg/import.ts`); `penForSize`
(`src/styles/pen/style.ts`); `openPack`, `PackId`; `loadConfig`;
`generate`, `drawRequestFor` (`src/generate/request.ts`); `utf8ToBase64`, `base64ToUtf8` (`src/base64.ts`); `main` (`src/cli/main.ts`).

**Produces:** `previewHtml`, the `preview` command, the sample lists, an
all-icons check, tuned thresholds and size factors, and the owner's sign-off.

---

### Task 17: Preview sheet and `preview` command

> Changed after review (owner, 2026-12-06): each row defines each distinct drawing once and shows it with
> `<use href="#…">` instead of inlining a reprefixed copy per size and band; in-page `#` references are allowed
> beside `data:` images and the website link. See the spec's "Decided by the owner".

**Files:**
- Create: `src/preview/sheet.ts` (core)
- Modify: `src/cli/main.ts` (add `preview`), `src/index.ts` (export `previewHtml`), `.gitignore` (`pen-icons-preview.html`, `sample-sheet.html`)
- Test: `tests/preview.test.ts`

**Interfaces:**
- Produces: `interface PreviewItem { pack: string; name: string; source: string | null; base: DrawnIcon | null; sized: DrawnIcon | null; subpaths: SubpathInfo[]; error: string | null }` (both from `drawRequestFor`; `base` with `sizes` removed, `sized` unchanged when the config has `sizes`; `subpaths` from `importSvg` with the same override), `PREVIEW_SIZES = [16, 20, 24, 32]`, `function previewHtml(items: PreviewItem[], opts: { title: string; indices: boolean }): string` (pure, one self-contained HTML document).

Sheet layout, one row per icon: the source at 24 px, then the base drawing
at each `PREVIEW_SIZES` size, then (when `sized` is set) the sized drawing
picked with `pickDrawing` at each size, on a light and a dark band
(`#fafaf7` ink `#1d1d1b`; `#1b1c1e` ink `#ecebe6`). Every inlined copy of a
drawing gets its own id prefix through `reprefixIds` (`<row>-<band>-<base|sized>-<size>`).
With `indices`, a 96 px panel per row draws the imported subpaths
(`SubpathInfo.pts`, already in the 24 box) as plain polylines (closed back to the first point when
`SubpathInfo.closed`) with each index at its centroid, coloured by role. The source SVG is never inlined:
it is shown as `<img src="data:image/svg+xml;base64,…">` (the source's UTF-8
bytes from `TextEncoder`, base64-encoded with `utf8ToBase64` from `src/base64.ts`, never `btoa` on the string), which browsers
render without scripts or external loads. Names, titles and errors are
HTML-escaped. Failed icons show their error in the row. A header names Pen
Icons and links the website.

CLI: `pen-icons preview [--config <file>] [--out <file>] [--indices]`,
default `--out pen-icons-preview.html` beside the config. It always writes
the full sheet and prints its path. A pack that fails to open or list gets
one row of its own with the error (for a missing package, the install
command); the other packs' rows stay. It returns 1 when any icon or pack
failed, 0 otherwise, 2 on a config error.

- [ ] **Step 1: Write failing tests**: two items → two rows, each with 4 base drawings per band (8 more when `sized` is set); with `indices` a row contains the labels `0`…`n-1`, a closed square's polyline ends at its first point and an open path's does not, positioned from the subpaths' centroids scaled ×4; with a hatched icon that has both `base` and `sized`, every `id="…"` in the document is unique and every `url(#…)` resolves to an id inside its own `<svg>`; a source with `<title>星 é</title>` round-trips: the emitted image URL's base64, decoded as UTF-8, equals the source; a source containing `<script>alert(1)</script>` and `onload="x()"` does not appear as markup (no `<script`, no `onload=` in the document; the source is only in the base64 `img`); an item named `<b>` and an error `a & b` appear escaped; the document has no `src=` or `href=` to anything but `data:` URLs and the website link, and no `url(` outside `#` references; `main(["preview", …])` on Task 16's temp project writes the file and returns 0; with a custom icon containing `<text>` beside a valid one, it writes both rows (the failed one with its error) and returns 1; with `tabler: "*"` in a project without `@tabler/icons` beside an installed `lucide`, it writes the Lucide rows and a Tabler pack row naming `npm i -D @tabler/icons`, and returns 1; with an override `lucide/calendar: { hatch: "none" }`, both the preview's drawings of `calendar` and the generated `svg/lucide/calendar.svg` have no `<clipPath`, and the preview's index roles show no `body`.
- [ ] **Step 2: Run** `bun test ./tests/preview.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `previewHtml` and the command.
- [ ] **Step 4: Run** the file. Expected: PASS.
- [ ] **Step 5: Commit** `feat: preview sheet`.

### Task 18: Sample sets, every icon, tuning

**Files:**
- Create: `samples/lucide.json`, `samples/tabler.json`, `samples/tabler-filled.json`, `scripts/sample-sheet.ts`
- Modify: `src/svg/import.ts` (`DEFAULT_THRESHOLDS`), `src/styles/pen/style.ts` (`penForSize` factors), `tests/fixtures/golden/*`, the spec's Importer and Size variants sections (record tuned values)
- Test: `tests/all-icons.test.ts`

Each sample file is a JSON array of about 40 icon names from that pack at
the pinned version, chosen to cover: dense detail (gears, bugs, chips),
small enclosed shapes (locks, cameras, batteries), text-like glyphs
(headings, letters, `type`), large filled areas (filled pack: hearts,
stars, homes), many parallel lines (menus, alignment), dots and small
circles, arrows and chevrons, and the icons BearingKind's own set replaces
(Lucide `calendar`, `settings`, `check`, `x`, `plus`, `pencil`, `share`,
`info`, `clock`, and each pack's equivalents under its own names, e.g.
Tabler filled `info-circle`). Check every name against the installed pack
while writing the lists.

`scripts/sample-sheet.ts` builds `PreviewItem`s for the three samples at
default settings, seed `samples`, `sizes: [16, 24]` for `sized`, and writes
`sample-sheet.html` with indices on.

- [ ] **Step 1: Write the three sample files.**
- [ ] **Step 2: Write `tests/all-icons.test.ts`**: every sample name exists in its pack; then, after `bun run build`, `node dist/cli/bin.js generate` on a temp project with `"*"` for `lucide`, `tabler` and `tabler-filled` and all three targets → exit 0; for each pack the set of names under `svg/<pack>/` equals the set read independently with `readdir` from the pack's directory in `node_modules` (`.svg` files, extension stripped); the React and React Native index files export exactly `componentName(pack, name)` for each of them. Runs only when `ALL_ICONS=1` is set (it draws about 8 700 icons); say so in the handoff and run it in Steps 3 and 6.
- [ ] **Step 3: Run** `ALL_ICONS=1 bun test ./tests/all-icons.test.ts`. Fix every failure it reveals in `src/` with a unit test per fix in the matching earlier test file. Expected: PASS.
- [ ] **Step 4: Tune.** Run `bun scripts/sample-sheet.ts`, serve the sheet on a local HTTP server registered with `taskflow-cli devserver add`, open it with `taskflow-cli browser open`, and look at 16 px on both bands, base and sized. Adjust `DEFAULT_THRESHOLDS` and the `penForSize` factors until no sample icon clogs at 16 px and hatching lands on the shapes a person reads as solid. Record each change and its reason in the spec. Regenerate goldens (`UPDATE_GOLDEN=1`) only for changes the tuning intended, and name them in the commit message.
- [ ] **Step 5: Run** `bun run test && bun run typecheck`. Expected: PASS.
- [ ] **Step 6: Run** `ALL_ICONS=1 bun test ./tests/all-icons.test.ts` again. Expected: PASS.
- [ ] **Step 7: Commit** `feat: sample sets and tuned defaults`.

### Task 19: Owner sign-off

- [ ] **Step 1:** Leave the sheet served, log its URL with `taskflow-cli log info` and in the handoff entry. Ask the owner to review the sample at 16 px, light and dark, base and sized, and to spot-check icons outside it (`preview` on a config with `"*"` for a pack).
- [ ] **Step 2:** Apply the owner's feedback as in Task 18 Step 4 (per-icon problems the defaults cannot fix are noted as recommended `overrides` for the README, not hidden in code). After every change that alters drawings, rerun Task 18 Steps 5 and 6 and regenerate the sheet; the owner reviews the new sheet. Repeat until the owner signs off.
- [ ] **Step 3:** Record the sign-off in the spec's "Decided by the owner" section with the date and the commit it covers. Stop the server (`taskflow-cli devserver remove`). Run the section's Codex review; if a fix changes drawings, the sign-off is repeated on the new sheet. Append the handoff entry, push.
