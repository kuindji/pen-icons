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
  interface Selection { icons: TunePayload["icons"]; custom: string[] | "*" }
  function isSelected(s: Selection, pack: PackId, name: string): boolean;
  function toggle(s: Selection, pack: PackId, name: string, packNames: readonly string[]): Selection;
  function setWholePack(s: Selection, pack: Exclude<PackId, "custom">, on: boolean): Selection;
  function selectedIcons(s: Selection, packs: PackInfo[]): { pack: PackId; name: string }[];
  ```
  Lists stay sorted and unique; a pack with no names left is removed; removing one name from a `"*"` pack expands it to `packNames` minus that name; adding the last missing name of a pack does not turn it into `"*"` (only `setWholePack` does); custom names only toggle `custom` (a `"*"` custom selection expands to the custom pack's names minus the one removed, as packs do). `selectedIcons` follows `PACK_IDS` order, `"*"` expanded, custom last.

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
- Consumes: `buildOutputs`, `configHashInput`, `sha256Hex`, `zipFiles`, `configSource`, `resolveConfig`, `findCollisions`, `TuneInitial.generator`, the scheduler's `bundle` channel and `cancel`.
- Produces:
  ```ts
  function pageConfig(s: PageState, i: TuneInitial): ResolvedConfig; // resolveConfig of only the defined fields: style, settings, seed, sizes, icons (custom included only when selected), custom { dir: i.customDir } when custom icons are selected, overrides, out { idPrefix, targets: s.view.targets }
  function bundleCheck(icons: { pack: string; name: string }[]): string[]; // findCollisions (exported core) as `generate` reports them, one message per clash
  function bundleFiles(icons: DrawnIcon[], config: ResolvedConfig, packs: PackInfo[], generator: string): Promise<Map<string, string>>; // buildOutputs with configHash = sha256Hex(configHashInput(config)), generator from TuneInitial, each used pack's version and licence
  function configDownload(config: ResolvedConfig): { name: "pen-icons.config.ts"; text: string }; // configSource(config, "ts")
  ```

Downloads: in the focus panel, "SVG" saves `<pack>-<name>.svg` (`svgDocument` of the drawing for the chosen size); in the panel, target checkboxes (`svg`, `react`, `react-native`, saved in the view) and "Download all" draws every selected icon on the `bundle` channel with a progress count and a cancel button (the page stays responsive; a Tabler `"*"` selection is about 5 500 icons), then saves `pen-icons.zip`. The bundle runs in the worker: the page fetches the selected SVGs (one `AbortController`; Cancel aborts it and calls `scheduler.cancel("bundle")`), sends one `bundle` job, and the worker draws each icon (posting progress), runs `bundleCheck` first and `bundleFiles` and `zipFiles` last, and transfers the zip bytes back; Cancel means no download starts. Clashing names stop the bundle before drawing, with `generate`'s messages; an icon that cannot be fetched or drawn is left out and listed in a message shown with the download (never silently dropped); `ZipLimitError` shows "Too many files: pick fewer icons, sizes or targets". "Config" saves `configDownload`.

- [ ] **Step 1: Write failing tests:** `bundleFiles` for two fixture icons and the custom `ring` with targets `["svg", "react", "react-native"]` equals, path by path and **content by content**, `buildOutputs` with `configHash(config)` from `src/config/load.ts` (so the manifest's `configHash` is that digest); `bundleCheck` of custom `foo-bar` and `foo_bar` returns one clash message, as `generate` words it; `configDownload(pageConfig(…))` loads back (temp folder, import rewritten as in Task 1) to the same resolved fields; `pageConfig` carries the view's targets, has no `sizes` key when unsized, and sets `customDir` only when custom icons are selected (a selection with custom icons resolves without error).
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

Save (shown only when `canSave`): "Save to <file name>" (or "Create pen-icons.config.ts" when `file` is null) fetches `config-text`, shows the diff, and above it, when `replaces`, the warning "This rewrites the file: its comments and any code beyond plain settings are replaced." Confirm posts `save` with `expected` = `initial.file.sha256` (`""` without a file) and `text` = the exact text the diff showed. Success shows the path and the backup and refreshes `initial` (so a second save works). `changed` shows "The config file changed since this page loaded." with "Reload from file" (re-fetch `initial`, replace the state, keep the view). "Done" calls `postEmpty("api/done")`, clears the stored token, and shows that the tab can be closed. With `canSave` false (dev bench, hosted) none of this shows.

- [ ] **Step 1: Write failing tests** for `lineDiff`: identical texts all `same`; one line inserted, one deleted, one changed (a `del` then an `add`); empty to text all `add`.
- [ ] **Step 2: Run** `bun test ./tests/configurator/diff.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**; in the browser, on the bench with `--project <temp project>` (a `.ts` config with a comment): tune, save, see the warning and diff, confirm; the file is rewritten and `.bak` holds the old one; edit the file by hand, save again: refused with the reload offer; reload, save: works.
- [ ] **Step 4: Run** `bun run test && bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: configurator saves the config under tune`.

Section end: Codex review of Tasks 12–14 (brief it on Review Focus 1 and 5), handoff entry.
