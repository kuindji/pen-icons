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
  function selectedIcons(s: Selection, packs: PackInfo[]): { icons: { pack: PackId; name: string }[]; unavailable: { pack: PackId; error: string }[] }; // unavailable: selected `"*"` packs that are listed with an error or absent
  function strayOverrides(s: Selection, overrides: Record<string, IconOverride>, packs: PackInfo[]): string[]; // override keys naming an icon not selected (as `generate` would refuse them), sorted; under a `"*"` pack an override is stray unless the pack's listing has that name, and a `"*"` pack that is unavailable (listed with `error`, or absent) is skipped, as `generate` skips a whole pack it could not open or list
  ```
  Lists stay sorted and unique; a pack with no names left is removed; removing one name from a `"*"` pack expands it to `packNames` minus that name; adding the last missing name of a pack does not turn it into `"*"` (only `setWholePack` does); custom names only toggle `custom` (a `"*"` custom selection expands to the custom pack's names minus the one removed, as packs do). `selectedIcons` follows `PACK_IDS` order, `"*"` expanded, custom last.

Grid: a checkbox on each cell; "select all shown" and "clear shown" for the current view; in a pack view, "select the whole pack" (`setWholePack`, written as `"*"`) and its undo; the set picker's "selection" shows the count. Custom icons are selectable only when `customDir` is set. Selection changes write the fragment (`c`), custom stays in memory. When `strayOverrides` is not empty, the panel lists them ("has an override but is not selected; `generate` refuses this"), and Save and Download all are disabled until the icons are selected again or the overrides are edited in the file.

- [ ] **Step 1: Write failing tests** for each rule above (including toggling a name off `"*"` and on again, and custom); `strayOverrides` lists `lucide/bell` after `bell` is deselected and nothing once it is selected again, for `custom: "*"`, an override of a listed name is not stray and one of an unlisted name is; a `"*"` pack whose listing failed, and one whose package is missing, report none; a saved config (Task 1's writer, Task 4's flow) for a selection with no strays passes `generate --check`'s config checks (`checkConfiguredIcons` with `strayOverrides: true` reports none).
- [ ] **Step 2: Run** `bun test ./tests/configurator/selection.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**; in the browser: select three sample icons, switch to "selection", see exactly them; reload, still selected.
- [ ] **Step 4: Run** the tests again and `bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: configurator selection`.

### Task 13: Downloads

**Files:**
- Create: `configurator/src/download.ts`, `configurator/src/bundle.ts`, `configurator/src/bundle-worker.ts` (replaces Task 6's placeholder)
- Modify: `configurator/src/focus.ts`, `configurator/src/panel.ts`, `configurator/src/main.ts`
- Test: `tests/configurator/download.test.ts`, `tests/configurator/bundle.test.ts`

**Interfaces:**
- Consumes: `buildOutputs`, `configHashInput`, `sha256Hex`, `zipFiles`, `ZipLimitError`, `configSource`, `resolveConfig`, `outputClashes`, `drawOne` (Task 8), `TuneInitial.generator`.
- Produces:
  ```ts
  function pageConfig(s: PageState, i: TuneInitial): ResolvedConfig; // resolveConfig of only the defined fields: style, settings, seed, sizes, icons (custom included only when selected), custom { dir: i.customDir } when custom icons are selected, overrides, out { idPrefix, targets: s.view.targets }
  function bundleCheck(icons: { pack: string; name: string }[], config: ResolvedConfig): string[]; // outputClashes for the config's targets and sizes (components: false), one `<pack>/<name>: <message>` per icon, as `generate` reports them
  type PackMeta = Pick<PackInfo, "id" | "version" | "license">;
  function bundleFiles(icons: DrawnIcon[], config: ResolvedConfig, packs: PackMeta[], generator: string): Promise<Map<string, string>>; // buildOutputs with configHash = sha256Hex(configHashInput(config)), generator from TuneInitial, each used pack's version and licence
  function configDownload(config: ResolvedConfig): { name: "pen-icons.config.ts"; text: string }; // configSource(config, "ts")
  function iconFile(icon: DrawnIcon, size: number | undefined): { name: string; text: string }; // the `svg/<pack>/<name>.svg` or `.<size>.svg` file buildOutputs writes for ["svg"] (generated header and all), named `<pack>-<name>[.<size>].svg`

  // bundle.ts: the download worker's job, pure so bun test runs it
  interface BundleRequest {
      id: number; config: Record<string, unknown>; // jobConfigInput-style raw config incl. out.targets
      packs: PackMeta[];
      generator: string; icons: { pack: PackId; name: string; svg: string }[];
  }
  type BundleReply =
      | { id: number; progress: number; total: number }
      | { id: number; error: string }                                   // clashes, ZipLimitError, or anything thrown
      | { id: number; zip: Uint8Array; failed: { key: string; error: string }[] }; // zip.buffer transferred
  function bundleFileCount(icons: number, config: ResolvedConfig): number; // files buildOutputs writes: run it on one and two stub icons, per-icon = difference, total = support files + per-icon × n
  function runBundle(req: BundleRequest, progress: (done: number, total: number) => void): Promise<BundleReply>;
  ```
  // download.ts: the page's side, with its effects injected so bun test can drive it
  interface DownloadDeps { fetchSvg(pack: PackId, name: string, signal: AbortSignal): Promise<string>; startWorker(): { post(r: BundleRequest): void; onReply(f: (r: BundleReply) => void): void; onError(f: (message: string) => void): void; terminate(): void }; save(name: string, bytes: Uint8Array): void }
  function downloadAll(sel: ReturnType<typeof selectedIcons>, config: ResolvedConfig, packs: PackMeta[], generator: string, deps: DownloadDeps, onProgress: (text: string) => void): { done: Promise<{ saved: boolean; failed: { key: string; error: string }[]; error: string | null }>; cancel(): void };
  ```
  `downloadAll` order: `bundleCheck` and `bundleFileCount` on the whole expanded selection (over 65 535: the limit error, nothing fetched); fetch every SVG (one `AbortController`), collecting fetch failures; post one `BundleRequest` of the fetched icons; merge the worker's `failed` with the fetch failures and one failure per unavailable pack (`<pack>/*: <error>`); save. A worker `onError` (it failed to load or threw at startup) terminates it, clears the progress, and settles `done` with that error and `saved: false`. `cancel()` aborts the fetches and terminates the worker; `done` then resolves `saved: false`.
  ```ts
  // runBundle (in the worker) repeats both checks on what it received, then: draw each icon with `drawOne`, reporting progress, collecting failures; `bundleFiles` of the drawn icons; `zipFiles` (its byte check runs before it allocates).

Downloads: in the focus panel, "SVG" saves `iconFile` for the chosen size; in the panel, target checkboxes (`svg`, `react`, `react-native`, saved in the view; at least one must stay checked, else "Download all" is disabled with "Pick at least one target") and "Download all" with a progress count and a Cancel button (a Tabler `"*"` selection is about 5 500 icons). `downloadAll` runs it (a new `bundle-worker.js` worker per download) and saves `pen-icons.zip`. Cancel aborts the fetches and `terminate()`s the bundle worker, so no download starts, the drawing worker is never blocked, and the next download starts a fresh worker. An icon that cannot be fetched or drawn is left out and listed with the download (never silently dropped). "Config" saves `configDownload`.

- [ ] **Step 1: Write failing tests:** `bundleFiles` for two fixture icons and the custom `ring` with targets `["svg", "react", "react-native"]` equals, path by path and **content by content**, `buildOutputs` with `configHash(config)` from `src/config/load.ts` (so the manifest's `configHash` is that digest); `runBundle` for the same icons returns a zip whose entries (read back with the test's own small reader, or `unzip -p` when present) equal those files; `bundleCheck` of custom `foo-bar` and `foo_bar` reports a clash with targets `["react"]` and none with `["svg"]`, and `fooBar`/`foobar` clash with `["svg"]`, worded as `generate` words them; `bundleFileCount` equals `buildOutputs(…).size` for 1, 2 and 5 icons with sizes `[16, 24]` and all three targets, and a request whose count passes 65 535 returns the limit error without calling `drawOne` (spy); `downloadAll` with a fake `fetchSvg` that fails one icon and a fake worker running `runBundle` in-process saves a zip of the others and reports the failed one; `cancel()` during the fetches and during the worker's run resolves `saved: false` and never calls `save`; a selection over the limit fails before any `fetchSvg` call; a selection with `custom: "*"` whose folder is missing, and one with a whole pack whose package is missing, report each as a failure in the result; a fake worker that calls `onError` at once settles `done` with the error and never calls `save`; `iconFile` equals the `svg/…` file `buildOutputs` writes, with and without a size; `configDownload(pageConfig(…))` loads back (temp folder with `stubPenIcons`) to the same resolved fields; `pageConfig`'s raw input has no `sizes` key when unsized, carries the view's targets, and sets `custom.dir` only when custom icons are selected (a selection with custom icons resolves without error).
- [ ] **Step 2: Run** `bun test ./tests/configurator/download.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**; in the browser: download one SVG and the zip for the fixture selection with all three targets; `unzip -l` lists the svg, react and react-native files, `NOTICE.md` and the manifest; start a whole-Tabler download, move a slider while it runs (the grid keeps redrawing), then Cancel during the fetches and again during drawing: no file is saved either time.
- [ ] **Step 4: Run** `bun run test && bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: configurator downloads`.

### Task 14: Saving under `tune`

**Files:**
- Create: `configurator/src/diff.ts`, `configurator/src/save.ts`
- Modify: `configurator/src/panel.ts`, `configurator/src/main.ts`
- Test: `tests/configurator/diff.test.ts`

**Interfaces:**
- Consumes: `POST api/config-text`, `POST api/save`, `POST api/done`, `TuneInitial.file` (its `revision`), `canSave`.
- Produces: `lineDiff(a: string, b: string): { kind: "same" | "add" | "del"; text: string }[]` (longest common subsequence over lines; equal lines are `same`).

Save (shown only when `canSave`): "Save to <file name>" (or "Create pen-icons.config.ts" when `file` is null) posts `config-text` with the current payload, custom selection and the draft's `base` (for a kept draft, the current revision the dialog shows the diff against), shows the diff, and above it, when `replaces`, the warning "This rewrites the file: its comments and any code beyond plain settings are replaced." Both requests carry that one revision, never `initial`'s latest on their own. The dialog keeps the payload, custom selection, revision and text it showed together; Confirm posts exactly those as the `SaveRequest` (tuning on behind the dialog does not change what is saved). Success shows the path and the backup and sets the draft's `base` to the returned revision (a `null` revision shows "Saved; reload to keep editing" and offers the reload) (so a second save works, and a later `initial` fetch never moves `base` on its own). `changed` (from either request) shows "The config file, or a file it imports, changed since this page loaded." with "Reload from file": re-fetch `initial`, `packs` and `sets`, clear the SVG cache, replace the state, keep the view. "Done" calls `postEmpty("api/done")`, clears the stored token, and shows that the tab can be closed. With `canSave` false (dev bench, hosted) none of this shows.

- [ ] **Step 1: Write failing tests** for `lineDiff`: identical texts all `same`; one line inserted, one deleted, one changed (a `del` then an `add`); empty to text all `add`.
- [ ] **Step 2: Run** `bun test ./tests/configurator/diff.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**; in the browser, on the bench with `--project <temp project>` (a `.ts` config with a comment): tune, save, see the warning and diff, confirm; the file is rewritten and `.bak` holds the old one; edit the file by hand, save again: refused with the reload offer; reload, save: works; open the dialog, edit the file, confirm: refused; on a project without a config, open two tabs, create the file from one, reload the other: it shows the changed-file prompt and cannot save over the new file without a fresh diff.
- [ ] **Step 4: Run** `bun run test && bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: configurator saves the config under tune`.

Section end: Codex review of Tasks 12–14 (brief it on Review Focus 1 and 5), handoff entry.
