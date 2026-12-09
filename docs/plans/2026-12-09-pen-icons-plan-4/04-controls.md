# Section 4: Tuning controls

**Start here.** Read the configurator spec ("Goals", "State"), handoff.md,
and the Interfaces of Tasks 7–9. Code to read first: `src/styles/index.ts`
(`STYLE_NAMES`, `STYLE_SETTINGS`), `src/styles/validate.ts` (`RangeTree`),
one style's `style.ts` (its defaults, ranges, `integers`),
`configurator/src/`.

---

### Task 10: The settings panel

**Files:**
- Create: `configurator/src/controls.ts`, `configurator/src/panel.ts`
- Modify: `configurator/src/main.ts`, `configurator/index.html`
- Test: `tests/configurator/controls.test.ts`

**Interfaces:**
- Consumes: `STYLE_SETTINGS`, `STYLE_NAMES`, `resolveStyle`, `resolveSizes`, `PageState`.
- Produces (pure, `controls.ts`):
  ```ts
  interface Control { path: string; label: string; min: number; max: number; step: number; integer: boolean }
  function controlsFor(info: StyleSettingsInfo): Control[];       // every leaf of info.ranges, depth-first in key order
  function valueAt(settings: unknown, path: string): number;
  function withValue(settings: unknown, path: string, value: number): unknown; // a copy; the input is not changed
  function parseSizes(text: string): { sizes: number[] | undefined; error: string | null }; // "16, 24" → [16, 24]; "" → undefined; by resolveSizes
  function newSeed(): string; // 8 base36 characters from crypto.getRandomValues
  ```
  `path` is dotted (`hatch.angle`); `label` the last segment split at camel humps and lowercased (`lineWidth` → "line width"); `step` 1 for integers, else the power of ten at or below `(max − min) / 200`.

Panel: style select (`STYLE_NAMES` order; a change resets settings to that style's defaults and the compare to `none`), one row per control (range slider and number input, the number input clamped and rounded for integers, groups headed by the path's first segment), seed field with "new seed", sizes field (error shown beside it, the last valid sizes kept), "reset to defaults". Every change updates the state, redraws, and rewrites the fragment. Clearing the sizes field means unsized (the job has no `sizes`).

- [ ] **Step 1: Write failing tests:** for every style in `STYLE_NAMES`, `controlsFor` paths equal the flattened range keys and each control's `integer` matches `info.integers`, and `valueAt(defaults, path)` lies within `[min, max]`; `withValue(PEN defaults, "hatch.angle", 30)` changes only that value and leaves the input untouched; `parseSizes("16, 24")`, `parseSizes("")`, `parseSizes("abc")` (error); `label` of `lineWidth`; `newSeed()` matches `/^[0-9a-z]{8}$/`.
- [ ] **Step 2: Run** `bun test ./tests/configurator/controls.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**; in the browser: dragging Pen's `wobble` redraws continuously with the controls responsive; switching to Pixelate shows its three settings; the fragment follows; reloading the page restores the same settings.
- [ ] **Step 4: Run** `bun run test && bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: configurator settings panel`.

### Task 11: Compare, focus and the numbers

**Files:**
- Create: `configurator/src/stats.ts`, `configurator/src/focus.ts`
- Modify: `configurator/src/grid.ts`, `configurator/src/panel.ts`, `configurator/src/main.ts`
- Test: `tests/configurator/stats.test.ts`

**Interfaces:**
- Consumes: the scheduler's `compare` channel, `MARKUP_BUDGET`, `WORK_BUDGET`.
- Produces: `budgetLevel(value: number, budget: number): "ok" | "high" | "over"` (`high` from 0.8 × budget, `over` above it); `compareJob(main: Omit<DrawJob, "id">, compare: Compare): Omit<DrawJob, "id"> | null` — the current main job with `channel: "compare"` and the compare's style and settings (null for `none`; `defaults` = the main style's defaults, `style` = that style at its defaults, `pinned` = the pinned settings); icons, SVGs, seed, sizes, overrides and prefix are the main job's.

Compare: a select (none, defaults, each other style) and a "pin current" button; when on, each cell shows the compare drawing beside the main one in both bands. Focus: clicking an icon opens a panel with it at 192 px (the largest drawing) and each sized drawing scaled up, main and compare side by side, with each drawing's markup and work against the budgets (coloured by `budgetLevel`). The grid marks cells whose drawings are `high` or `over`, and shows errors in place.

- [ ] **Step 1: Write failing tests:** `budgetLevel` at 0, 0.79, 0.8, 1.0 and 1.01 × budget; `compareJob` for each `Compare` kind (settings of `defaults` equal `STYLE_SETTINGS[style].defaults`, pinned settings carried, `none` is null, icons and overrides equal the main job's).
- [ ] **Step 2: Run** `bun test ./tests/configurator/stats.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**; in the browser: compare against defaults while dragging a setting; pin, change, see both; focus Tabler filled `brand-signal` in Stamp and read its markup (about 53 000 at defaults, handoff of plan 3).
- [ ] **Step 4: Run** `bun run test && bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: configurator compare, focus and budgets`.

Section end: Codex review of Tasks 10–11, handoff entry. The owner may start tuning on the bench from here (say so in the handoff); their look at the page's design is Section 6.
