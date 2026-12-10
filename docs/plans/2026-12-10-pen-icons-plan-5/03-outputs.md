# Section 3: Outputs

**Start here.** Read the animation spec ("Outputs") and the handoff entries
of sections 1–2. Code to read first: `src/generate/targets.ts`
(`svgFiles`, `ROOT`, `describeComponent`, `drawingsNode`, `componentFile`,
`TYPES`), `src/generate/markup.ts` (`markupTree`, `ATTR_NAME`, `camel`),
`src/draw.ts` (`svgDocument`), `src/plugin/modules.ts` (`iconModule`, the
`svg/*` module), `scripts/build-static.ts`, `src/virtual/*.d.ts`,
`tests/generate/targets.test.ts` (its strict `tsc` checks at lines ~191–260),
`tests/projects/shared/pen-icons.config.ts`, `tests/projects/harness.ts`,
`tests/projects/expected.ts`.

---

### Task 6: SVG files and the markup tree

**Files:**
- Modify: `src/draw.ts` (`svgDocument`), `src/generate/targets.ts` (`svgFiles`), `src/generate/markup.ts`, `src/plugin/modules.ts` (the `svg/*` module)
- Test: `tests/generate/targets.test.ts` (it holds the markup-tree tests too), `tests/plugin/*` (the svg module's test)

**Interfaces:**
- Consumes: `Drawing.animated`, `DrawnIcon.animation` (Task 3).
- Produces:
  - `svgDocument(body: string, animation?: { key: string; css: string }): string` — without `animation`, exactly today's text. With it: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" data-pi-a="<key>"><style>CSS</style>BODY</svg>`.
  - The SVG file of a drawing is `svgDocument(d.animated, icon.animation)` when both exist, else `svgDocument(d.body)`. The plugin's `svg/*` module follows the same rule.
  - `markupTree` accepts `data-pi-anim` (and only that `data-` attribute): in `react` mode printed as the prop `data-pi-anim` (kebab case, not camelCased); in `react-native` mode dropped.

- [ ] **Step 1: Write failing tests:** with a config without `animate`, the SVG files are unchanged (the existing tests); with `animate: {}` and a Pen icon, the file starts with the root carrying `data-pi-a="boil-250-1000"`, then `<style>` holding `animationCss("boil", defaults)`, then the animated body; a Pixelate icon's file has no `data-pi-a` and no `<style>`; `markupTree('<g data-pi-anim="f1"/>', react)` prints `data-pi-anim="f1"`; the RN tree has no such prop; any other `data-*` attribute still throws; the plugin `svg/*` module for an animated config returns the same SVG document as the generated file's (the file adds a header comment and a final newline, the module doesn't); a config without `animate` writes SVG files byte-identical to `tests/fixtures/baseline/` (Task 1 Step 0; full files, headers included); the mixed-size fallback from Task 3 gives a 16 px file with `<style>` and frames and a 24 px file with neither.
- [ ] **Step 2: Run** `bun test ./tests/generate ./tests/plugin`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same plus `./tests/golden.test.ts ./tests/package.test.ts && bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: animated plain SVG files; data-pi-anim through the markup tree`.

### Task 7: The `animate` prop in React and React Native components

**Files:**
- Modify: `src/generate/targets.ts` (`ROOT`, `describeComponent`, `componentFile`, `TYPES`), `src/plugin/modules.ts` (if it builds the root or lead itself), `scripts/build-static.ts` (only if it does not already take `TYPES`), `src/virtual/*.d.ts` (only if they restate props), `tests/projects/shared/pen-icons.config.ts`, `tests/projects/shared/cases.ts`, `tests/projects/expected.ts` and the project checks that need it, the expected component strings in `tests/generate/targets.test.ts` (there are no stored component goldens)
- Test: `tests/generate/targets.test.ts`, `tests/plugin/*`, `tests/projects.test.ts`

**Interfaces:**
- Produces:
  - `params` is always `{ size = 24, color = …, title, animate, ...props }` (both modes); `animate` never reaches `...props`. The spelling that keeps strict builds quiet when `animate` is unused (for example `animate: _animate` with a `void`, or reading it) is the implementer's choice, decided by the strict `tsc` test below.
  - `TYPES` (both modes) gains `animate?: boolean`, documented: React — "While true, loops the icon's animation (set `animate` in the config; otherwise ignored). Stays still when the user prefers reduced motion."; React Native — "Accepted so shared code type-checks; React Native icons don't animate yet."
  - React with `icon.animation`: root props gain `data-pi-a` (the key, a string) and `data-pi-animate` (`animate ? "" : undefined`), both placed **after** `{...props}` so a caller's props can't override them; the lead gains `<style>{CSS}</style>` (CSS as a JSON string child) after the `<title>` conditional; each drawing prints `d.animated ?? d.body`. React without `icon.animation`, and React Native always: today's root, lead and bodies.

- [ ] **Step 1: Write failing tests:**
  - Without `animate` configured: the React and RN component files differ from `tests/fixtures/baseline/` only in the `params` line (the test applies that one substitution to the baseline and then compares bytes), and `types.ts` only by the `animate` member.
  - With `animate: {}`: the React component's root has `data-pi-a`, `data-pi-animate={animate ? "" : undefined}`, a `<style>` child; rendering it with `react-dom/server` for `animate: true` gives `data-pi-animate=""` on the `<svg>` and for `false` no such attribute; no `animate` attribute appears on the `<svg>` in either; ids stay unique in the rendered markup with two instances (Review Focus 2).
  - The RN component with `animate: {}` has no `data-pi-*`, no `style`, and the rest bodies.
  - The strict `tsc` check (`strict`, `noUnusedLocals`, `noUnusedParameters`, plus `exactOptionalPropertyTypes`) passes for React and RN components generated with and without `animate`, and for a file passing `animate={true}` to each (Review Focus 4).
  - The plugin-served React module for an animated config renders the same markup as the generated `.tsx` (the existing parity test, now with `animate`).
- [ ] **Step 2: Run** `bun test ./tests/generate ./tests/plugin`. Expected: FAIL.
- [ ] **Step 3: Implement**, then set `animate: {}` in `tests/projects/shared/pen-icons.config.ts`, add a `calendarAnimated` entry to `tests/projects/shared/cases.ts` (`createElement(Cal, { animate: true })`) and, because Next renders its pages from raw exports rather than `results()`, to both Next page templates and the case list in `tests/projects/next/check.mjs`; assert in the shared checks, independently of the parity oracle, that it holds `data-pi-animate=""` and a `<style>` and that `calendar` holds `data-pi-a` but no `data-pi-animate`; bring `expected.ts` along, so every bundler project builds and renders animated icons.
- [ ] **Step 4: Run** `bun test ./tests/generate ./tests/plugin ./tests/golden.test.ts ./tests/package.test.ts && bun run typecheck`, then (alone, heavy) `PROJECTS=1 bun test ./tests/projects.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: animate prop on React components (React Native accepts it)`.
