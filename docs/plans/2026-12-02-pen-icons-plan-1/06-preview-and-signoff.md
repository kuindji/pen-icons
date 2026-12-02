# Section 6: Preview, samples, tuning, sign-off

**Start here.** Read the spec's CLI (`preview`), Importer, Size variants and
"Decided by the owner" (legibility bar) sections, and the plan index. This
section ends on the owner's sign-off, so it spans at least two sessions:
one to build and tune, one to apply the owner's feedback.

**Consumes:** `drawIcon`, `pickDrawing`, `DrawnIcon` (`src/draw.ts`);
`importSvg`, `SubpathInfo`, `DEFAULT_THRESHOLDS` (`src/svg/import.ts`);
`penForSize` (`src/styles/pen/style.ts`); `openPack`, `PackId`;
`loadConfig`; `main` (`src/cli/main.ts`).

**Produces:** `previewHtml`, the `preview` command, the sample lists, an
all-icons test, tuned thresholds and size factors, and the owner's sign-off.

---

### Task 16: Preview sheet and `preview` command

**Files:**
- Create: `src/preview/sheet.ts`
- Modify: `src/cli/main.ts` (add `preview`), `.gitignore` (`pen-icons-preview.html`, `sample-sheet.html`)
- Test: `tests/preview.test.ts`

**Interfaces:**
- Produces: `interface PreviewItem { pack: PackId; name: string; source: string | null; icon: DrawnIcon | null; subpaths: SubpathInfo[]; error: string | null }`, `PREVIEW_SIZES = [16, 20, 24, 32]`, `function previewHtml(items: PreviewItem[], opts: { title: string; indices: boolean }): string` (pure, a self-contained HTML document, no external requests).

Sheet layout, one row per icon: the source SVG at 24 px, then the pen
drawing at each `PREVIEW_SIZES` size (chosen with `pickDrawing`), on a light
and a dark band (`#fafaf7` ink `#1d1d1b`; `#1b1c1e` ink `#ecebe6`). With
`indices`, a 96 px source drawing per row with each subpath's index at its
centroid, coloured by role. Failed icons show their error in the row. A
header names Pen Icons and links the website.

CLI: `pen-icons preview [--config <file>] [--out <file>] [--indices]`,
default `--out pen-icons-preview.html` in the config's directory; prints
the written path.

- [ ] **Step 1: Write failing tests**: `previewHtml` of two items contains two rows, each with 4 pen drawings per band; with `indices` the row contains the index labels `0`…`n-1` of its `subpaths`; an item with an `error` shows its text; the output contains no `http` URL other than the website's; `main(["preview", …])` on the temp project of Task 15 writes the file and returns 0.
- [ ] **Step 2: Run** `bun test ./tests/preview.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `previewHtml` and the command.
- [ ] **Step 4: Run** the file. Expected: PASS.
- [ ] **Step 5: Commit** `feat: preview sheet`.

### Task 17: Sample sets, every icon, tuning

**Files:**
- Create: `samples/lucide.json`, `samples/tabler.json`, `samples/tabler-filled.json`, `scripts/sample-sheet.ts`
- Modify: `src/svg/import.ts` (`DEFAULT_THRESHOLDS`), `src/styles/pen/style.ts` (`penForSize` factors), `tests/fixtures/golden/*`, the spec's Importer and Size variants sections (record the tuned values)
- Test: `tests/all-icons.test.ts`

Each sample file is a JSON array of about 40 icon names from that pack,
chosen to cover: dense detail (gears, bugs, chips), small enclosed shapes
(locks, cameras, batteries), text-like glyphs (headings, letters, `type`),
large filled areas (filled pack: hearts, stars, homes), many parallel lines
(menus, alignment), dots and small circles, arrows and chevrons, and the
icons BearingKind's own set replaces (`calendar`, `settings`, `check`, `x`,
`plus`, `pencil`, `share`, `info`, `clock`). Every name must exist in the
pinned pack version.

`scripts/sample-sheet.ts` draws the three samples at defaults with
`sizes: [16, 24]` and seed `samples`, and writes `sample-sheet.html` with
indices on.

- [ ] **Step 1: Write `tests/all-icons.test.ts`**: every icon of `lucide`, `tabler` and `tabler-filled` at the pinned versions imports and draws at defaults without throwing, and every sample name exists. Expected under 60 s; if slower, keep it but make it run only with `ALL_ICONS=1` and say so in the handoff.
- [ ] **Step 2: Run** it. Fix every importer failure it finds in `src/svg/` (with a unit test per fix in the matching Section 2/3 test file). Expected: PASS.
- [ ] **Step 3: Write the samples and `scripts/sample-sheet.ts`;** run `bun scripts/sample-sheet.ts`.
- [ ] **Step 4: Tune.** Serve the sheet on a local HTTP server registered with `taskflow-cli devserver add`, open it with `taskflow-cli browser open`, and look at 16 px on both bands. Adjust `DEFAULT_THRESHOLDS` and the `penForSize` factors until no sample icon clogs at 16 px and hatching lands on the shapes a person reads as solid. Record each change and the reason in the spec. Regenerate goldens (`UPDATE_GOLDEN=1`) only for changes the tuning intended, and say which in the commit message.
- [ ] **Step 5: Run** `bun run test && bun run typecheck`. Expected: PASS.
- [ ] **Step 6: Commit** `feat: sample sets and tuned defaults`.

### Task 18: Owner sign-off

- [ ] **Step 1:** Leave the sheet served, and log its URL with `taskflow-cli log info` and in the handoff entry. Ask the owner to review the sample at 16 px, light and dark, and to spot-check icons outside it (`preview` on a config with `"*"` for a pack).
- [ ] **Step 2:** Apply the owner's feedback as in Task 17 Step 4 (per-icon problems the defaults cannot fix are noted as recommended `overrides` in the README task, not hidden in code). Repeat until the owner signs off.
- [ ] **Step 3:** Record the sign-off in the spec's "Decided by the owner" section with the date and the commit it covers. Stop the server (`taskflow-cli devserver remove`). Run the section's Codex review, fix confirmed findings, append the handoff entry, push.
