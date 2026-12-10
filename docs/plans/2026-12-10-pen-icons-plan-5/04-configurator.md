# Section 4: Configurator

**Start here.** Read the animation spec ("Configurator") and the handoff
entries of sections 1–3. Code to read first: `configurator/src/state.ts`
(`PageState`, `withPayload`), `panel.ts` (how seed and sizes are built by
hand), `controls.ts`, `draw-job.ts` (`DrawJob`, `drawOne`), `worker.ts`,
`grid.ts` (`drawingSvg`, cells), `focus.ts`, `stats.ts`, `fragment.ts`,
`styles.css`, `configurator/README.md` if present. Run the bench with
`bun run configurator` (http://127.0.0.1:5317/) and register it with
`taskflow-cli devserver add`.

The page keeps its look: new controls use the panel's existing control
classes and layout, no new visual language.

---

### Task 8: `animate` in the page's state, drawing and grid

**Files:**
- Modify: `configurator/src/draw-job.ts` (`DrawJob`, `jobConfigInput`), `configurator/src/worker.ts` (if it builds requests itself), `configurator/src/bundle.ts` (`pageConfigInput`, `rawConfig`, the `DrawJob` in `runBundle`), `configurator/src/main.ts` (the compare signature), `configurator/src/grid.ts`, `configurator/src/focus.ts`, `configurator/src/stats.ts`
- Test: `tests/configurator/*` (the existing draw-job, fragment and grid tests)

**Interfaces:**
- Consumes: `TunePayload.animate`, `DrawnIcon.animation`, `Drawing.animated`, `animationKey`, `animationCss`.
- Produces:
  - `DrawJob.animate?: AnimateSettings` — set from `state.payload.animate` for both channels (compare uses the same `animate`); `drawOne` passes it into the request.
  - `drawingSvg(d: Drawing | null, px: number, animation?: { key: string; css: string }): SVGSVGElement` — with `animation` and `d.animated`: sets `data-pi-a`, prepends a `<style>` with the CSS, and uses `reprefixIds(d.animated, …)`; otherwise as today.
  - Stats' markup figure is the inner markup length checked against `MARKUP_BUDGET`: `animated.length` when present, else `body.length`. A drawing with `animationDropped` shows the budget mark as "high" with the reason in its title, and the focus drawer lists "animation dropped at <size> px" under the stats; the ZIP result notice lists the same lines (from `animationWarnings`, `src/animate/warnings.ts`, exported from `src/index.ts`).
  - The fragment carries `animate` inside the payload (no new fragment parameter); an old fragment without it opens with animation off.
  - Downloads: `pageConfigInput`, `rawConfig`, `jobConfigInput` and the `DrawJob` that `runBundle` builds all carry `animate` when it is set (and only then), so the ZIP and the config download match the preview.
  - The compare column's signature in `main.ts` includes `state.payload.animate ?? null`, so turning animation on or off, or moving a slider, redraws the compare column too.

- [ ] **Step 1: Write failing tests:** `drawOne` for a job with `animate` returns drawings with `animated`, and the same job without it returns none; a fragment round trip keeps `animate`; an old fragment (encoded before, no `animate`) decodes with it absent; a ZIP from `runBundle` for page state with `animate` holds the same files (and manifest hash) as `generate` with the equivalent config, and the config download text contains `animate`; the compare signature changes when `animate` is turned on, changed, or turned off. `drawingSvg` needs a DOM the unit suite doesn't have, so its checks (`data-pi-a`, one `<style>`, ids prefixed `g<serial>` including the frames' `…-f1`) go into Task 9's browser check.
- [ ] **Step 2: Run** `bun test ./tests/configurator`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `bun test ./tests/configurator && bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: configurator draws animated icons`.

### Task 9: The Animation section, hover, play all

**Files:**
- Modify: `configurator/src/panel.ts`, `configurator/src/main.ts`, `configurator/src/grid.ts`, `configurator/src/focus.ts`, `configurator/styles.css`, `configurator/index.html` (if the panel's markup lives there)
- Test: `tests/configurator/*` (panel test, if the panel has one), plus the browser check below

**Interfaces:**
- Produces:
  - Panel section "Animation", after Sizes: an on/off switch (on sets `payload.animate` to the defaults, or to the last values used in this page session; off removes the key), and `strength` and `speed` sliders from `ANIMATE_RANGES` (disabled while off). Changing them sets `state.payload` and calls `update(true)`, as the other settings do.
  - Hover: a grid cell's svgs (main and compare) get `data-pi-animate` while the pointer is over the cell or the cell has keyboard focus; the focus drawer's specimen and swatches while the pointer is over the drawer's preview.
  - "Play all": a toggle in the Animation section (page-only state, not in the fragment, not saved) that sets `data-pi-animate` on every drawn svg while on.
  - With a style whose animation is none (Pixelate), the section shows "Pixelate doesn't animate" and keeps the controls (the setting still saves).

- [ ] **Step 1: Write failing tests** where the existing configurator tests reach (panel building, state changes): turning animation on puts the defaults in the payload, off removes `animate`, slider values land in the payload, the save text (`config-text` through the bench's `devContext`) contains `animate` when on and not when off.
- [ ] **Step 2: Run** `bun test ./tests/configurator`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `bun test ./tests/configurator && bun run typecheck && bun run build`. Expected: PASS.
- [ ] **Step 5: Browser check** with the Playwright MCP tools on the bench: turn animation on, hover a Pen cell and take two screenshots ~300 ms apart (the frames differ), hover a Neon, a Constellation and a Wind cell (motion visible across screenshots), Pixelate shows the note, "play all" animates every cell. With `browser_evaluate`: a drawn svg has `data-pi-a`, one `<style>`, unique ids on the page and every `url(#…)` resolving; pausing the boil animations (`document.getAnimations()`) and seeking `currentTime` to just before and after each third shows exactly one frame at computed opacity 1; removing `data-pi-animate` returns f1 and f2 to opacity 0; with reduced motion emulated (`browser_emulate_media`, `reducedMotion: "reduce"`) `document.getAnimations()` on the svg is empty. Note in the handoff anything that looked off.
- [ ] **Step 6: Commit** `feat: configurator Animation section, hover playback and play all`.
