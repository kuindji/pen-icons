# Section 5: Selection, downloads, save

**Start here.** Read the configurator spec ("State", "`pen-icons tune`",
saving), handoff.md, the Interfaces of Tasks 1–4 and 7–9. Code to read
first: `src/generate/outputs.ts` (`buildOutputs`, `OutputContext`, the
manifest and notice), `src/tune/project.ts`, `configurator/src/`.

---

### Task 12: The selection

**Files:**
- Create: `configurator/src/selection.ts`
- Modify: `configurator/src/grid.ts`, `configurator/src/main.ts`
- Test: `tests/configurator/selection.test.ts`

**Interfaces:**
- Produces (pure):
  ```ts
  interface Selection { icons: TunePayload["icons"]; custom: string[] }
  function isSelected(s: Selection, pack: PackId, name: string): boolean;
  function toggle(s: Selection, pack: PackId, name: string, packNames: readonly string[]): Selection;
  function setWholePack(s: Selection, pack: Exclude<PackId, "custom">, on: boolean): Selection;
  function selectedIcons(s: Selection, packs: PackInfo[]): { pack: PackId; name: string }[];
  ```
  Lists stay sorted and unique; a pack with no names left is removed; removing one name from a `"*"` pack expands it to `packNames` minus that name; adding the last missing name of a pack does not turn it into `"*"` (only `setWholePack` does); custom names only toggle `custom`. `selectedIcons` follows `PACK_IDS` order, `"*"` expanded, custom last.

Grid: a checkbox on each cell; "select all shown" and "clear shown" for the current view; the set picker's "selection" shows the count. Selection changes write the fragment (`c`), custom stays in memory.

- [ ] **Step 1: Write failing tests** for each rule above (including toggling a name off `"*"` and on again, and custom).
- [ ] **Step 2: Run** `bun test ./tests/configurator/selection.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**; in the browser: select three sample icons, switch to "selection", see exactly them; reload, still selected.
- [ ] **Step 4: Run** the tests again and `bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: configurator selection`.

### Task 13: Downloads

**Files:**
- Create: `configurator/src/download.ts`
- Modify: `configurator/src/focus.ts`, `configurator/src/panel.ts`, `configurator/src/main.ts`
- Test: `tests/configurator/download.test.ts`

**Interfaces:**
- Consumes: `buildOutputs`, `configHashInput`, `sha256Hex`, `zipFiles`, `configSource`, `resolveConfig`, `PACKAGE_VERSION`, the scheduler's `bundle` channel.
- Produces:
  ```ts
  function pageConfig(s: PageState, i: TuneInitial): ResolvedConfig; // resolveConfig of style, settings, seed, sizes, icons (+custom), overrides, out { idPrefix, targets: s.view.targets }
  function bundleFiles(icons: DrawnIcon[], config: ResolvedConfig, packs: PackInfo[]): Promise<Map<string, string>>; // buildOutputs with configHash = sha256Hex(configHashInput(config)), generator `pen-icons@${PACKAGE_VERSION}`, each used pack's version and licence
  function configDownload(config: ResolvedConfig): { name: "pen-icons.config.ts"; text: string }; // configSource(config, "ts")
  ```

Downloads: in the focus panel, "SVG" saves `<pack>-<name>.svg` (`svgDocument` of the drawing for the chosen size); in the panel, target checkboxes (`svg`, `react`, `react-native`, saved in the view) and "Download all" draws every selected icon on the `bundle` channel with a progress count and a cancel button (the page stays responsive; a Tabler `"*"` selection is about 5 500 icons), then saves `pen-icons.zip` (`zipFiles(bundleFiles(…))`); "Config" saves `configDownload`. An icon that fails to draw is listed after the download, not silently dropped.

- [ ] **Step 1: Write failing tests:** `bundleFiles` for two fixture icons with targets `["svg", "react"]` has exactly the paths `buildOutputs` gives with `configHash(config)` from `src/config/load.ts`, and its manifest's `configHash` equals that digest; `configDownload(pageConfig(…))` loads back (temp folder, `loadConfig`) to the same `configHash`; `pageConfig` carries the view's targets.
- [ ] **Step 2: Run** `bun test ./tests/configurator/download.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**; in the browser: download one SVG and the zip for the fixture selection with all three targets; `unzip -l` lists the svg, react and react-native files, `NOTICE.md` and the manifest.
- [ ] **Step 4: Run** `bun run test && bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: configurator downloads`.

### Task 14: Saving under `tune`

**Files:**
- Create: `configurator/src/diff.ts`, `configurator/src/save.ts`
- Modify: `configurator/src/panel.ts`, `configurator/src/main.ts`
- Test: `tests/configurator/diff.test.ts`

**Interfaces:**
- Consumes: `POST api/config-text`, `POST api/save`, `POST api/done`, `TuneInitial.file`, `canSave`.
- Produces: `lineDiff(a: string, b: string): { kind: "same" | "add" | "del"; text: string }[]` (longest common subsequence over lines; equal lines are `same`).

Save (shown only when `canSave`): "Save to <file name>" (or "Create pen-icons.config.ts" when `file` is null) fetches `config-text`, shows the diff, and above it, when `replaces`, the warning "This rewrites the file: its comments and any code beyond plain settings are replaced." Confirm posts `save` with `expected` = `initial.file.sha256` (`""` without a file). Success shows the path and the backup and refreshes `initial` (so a second save works). `changed` shows "The config file changed since this page loaded." with "Reload from file" (re-fetch `initial`, replace the state, keep the view). "Done" posts `done` and shows that the tab can be closed. With `canSave` false (dev bench, hosted) none of this shows.

- [ ] **Step 1: Write failing tests** for `lineDiff`: identical texts all `same`; one line inserted, one deleted, one changed (a `del` then an `add`); empty to text all `add`.
- [ ] **Step 2: Run** `bun test ./tests/configurator/diff.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**; in the browser, on the bench with `--project <temp project>` (a `.ts` config with a comment): tune, save, see the warning and diff, confirm; the file is rewritten and `.bak` holds the old one; edit the file by hand, save again: refused with the reload offer; reload, save: works.
- [ ] **Step 4: Run** `bun run test && bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: configurator saves the config under tune`.

Section end: Codex review of Tasks 12–14 (brief it on Review Focus 1 and 5), handoff entry.
