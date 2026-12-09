# Section 6: Look and the owner's review

**Start here.** Read the configurator spec ("Look", "Decided by the owner"),
handoff.md. Read, never write, BearingKind's site for reference:
`~/Projects/BearingKind/main/web/bearingkind/src/site.css`, its generated
theme tokens (`src/generated/`), and its fonts
(`web/bearingkind/dist/fonts/Rubik_{400Regular,500Medium,600SemiBold}.ttf`).
Nothing from BearingKind is imported or linked at build or run time: files
and values are copied into `configurator/`.

---

### Task 15: Fonts and styling

**Files:**
- Create: `configurator/styles.css`, `configurator/fonts/Rubik-400.ttf`, `Rubik-500.ttf`, `Rubik-600.ttf`, `configurator/fonts/OFL.txt`
- Modify: `configurator/index.html`, page modules as the layout needs

Rubik's OFL text: from the `@expo-google-fonts/rubik` package in BearingKind's `node_modules` if it carries one, else Google Fonts' `ofl/rubik/OFL.txt`. Colours, type sizes, radii and spacing: copy the values the BearingKind site uses (one light and one dark palette) as CSS custom properties in `styles.css`; the page follows `prefers-color-scheme`, with a toggle. Layout: settings panel at the left (scrolls on its own), the grid filling the rest, the focus panel over the grid; at narrow widths the panel stacks above the grid. The drawing bands keep the sheets' fixed colours, whatever the page theme.

- [ ] **Step 1: Implement**; check in the browser at 1440 × 900 and 390 × 844, light and dark: every control reachable, nothing overlaps, fonts load (no fallback in the network log).
- [ ] **Step 2: Run** `bun run test && bun run typecheck`. Expected: PASS.
- [ ] **Step 3: Commit** `feat: configurator styling and fonts`.

### Task 16: Pen-style background tiles, and the owner's review

**Files:**
- Create: `configurator/tiles/marks.ts`, `scripts/configurator-tiles.ts`, `configurator/assets/tile.svg` (generated, committed)
- Modify: `configurator/styles.css`
- Test: `tests/configurator/tiles.test.ts`

**Interfaces:**
- Produces: `TILE_MARKS: { name: string; svg: string }[]` — abstract marks written in this repo as 24-unit SVGs (hatching patches, scribbles, short wobbly strokes, ink dots; no icon shapes); `bun scripts/configurator-tiles.ts [--check]` draws each mark with Pen at its defaults (`drawIcon`, pack `custom`, seed `configurator-tiles`) and lays them out in one 192 × 192 tile (`currentColor` ink, each mark placed and rotated in a fixed order), writing `configurator/assets/tile.svg`; `--check` exits 1 when the file differs.

CSS uses the tile as a repeating `mask-image` over a layer coloured faintly from the theme, so one file serves light and dark. It sits behind the panels, never behind the drawing bands.

- [ ] **Step 1: Write the failing test:** `bun scripts/configurator-tiles.ts --check` exits 0 (the committed tile is current), and the tile contains no `<image>`, `<text>` or `<use>`.
- [ ] **Step 2: Run** `bun test ./tests/configurator/tiles.test.ts`. Expected: FAIL (no tile yet).
- [ ] **Step 3: Implement** the marks, the script and the CSS; generate the tile.
- [ ] **Step 4: Run** `bun run test && bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: Pen-style background tiles for the configurator`.
- [ ] **Step 6: The owner's review.** Open the bench for the owner (`taskflow-cli browser open "http://127.0.0.1:5317/" --label "configurator"`), say what to try (tune a style, compare, focus, select, download, and on a `--project` bench, save). Their changes go back to the task that owns them, each with its own commit. When they approve, add to the configurator spec's "Decided by the owner": `- <date>: the page's design approved by the owner at commit <sha>.` and commit `docs: configurator design approved`.

Section end: Codex review of Tasks 15–16, handoff entry.
