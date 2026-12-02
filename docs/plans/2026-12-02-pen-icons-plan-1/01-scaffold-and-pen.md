# Section 1: Scaffold and the Pen renderer

**Start here.** Read the spec (sections Pen style, Seeds, Constraints), the
plan index (Global Constraints), and BearingKind's renderer, read only:
`~/Projects/BearingKind/main/assets/baby-sleep-tracker/icons/source/render.ts`
and `geom.ts` (types and `rings` only) and `light-pens.ts`. Check that
`render.ts` still matches commit `471ce1ab4`
(`git -C ~/Projects/BearingKind/main diff 471ce1ab4 -- assets/baby-sleep-tracker/icons/source/render.ts`
prints nothing). If it changed, port the newer version and record the new
commit in the spec's Pen style section.

**Produces for later sections:** the package skeleton, `Art` geometry types,
the seeded PRNG, `penBody`, and committed parity fixtures.

---

### Task 1: Package skeleton

**Files:**
- Create: `package.json`, `tsconfig.json`, `tsconfig.build.json`, `bunfig.toml`, `src/index.ts`, `tests/smoke.test.ts`
- Modify: `.gitignore` (already ignores `node_modules/`, `dist/`)

**Interfaces:**
- Produces: scripts `bun run test` (`bun test ./tests`), `bun run typecheck` (`tsc --noEmit`), `bun run build` (`tsc -p tsconfig.build.json`, emits `dist/` with `.d.ts`).

- [ ] **Step 1: Write `package.json`**: name `pen-icons`, version `0.0.0`, `"private": true` until release, `"type": "module"`, `license: "MIT"`, `author: "Ivan Kuindzhi"`, `repository` `https://github.com/kuindji/pen-icons`, `homepage` `https://pen-icons.bearingkind.com`, `engines.node: ">=20"`, `exports["."]` → `dist/index.js` / `dist/index.d.ts`, `bin.pen-icons` → `dist/cli/main.js`, `files: ["dist", "README.md", "LICENSE"]`. Dev dependencies, exact versions: `typescript`, `@types/bun`, `@types/node`, `lucide-static@1.86.0`, `@tabler/icons@3.55.0`.
- [ ] **Step 2: Write `tsconfig.json`** (no emit, includes `src`, `tests`, `scripts`; `target`/`lib` ES2023, `module`/`moduleResolution` `NodeNext`, `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `isolatedModules`, `skipLibCheck`) and **`tsconfig.build.json`** (extends it, `rootDir: src`, `outDir: dist`, `declaration: true`, includes `src` only). Relative imports carry `.js` extensions (NodeNext).
- [ ] **Step 3: Write `bunfig.toml`**: `[install] exact = true`; `[fmt] printWidth = 100`, `tabWidth = 4`, `ignorePatterns = ["**/*.md", "tests/fixtures/**"]`.
- [ ] **Step 4: Write `tests/smoke.test.ts`** asserting `import("../src/index.js")` resolves, and an empty `src/index.ts`.
- [ ] **Step 5: Run** `bun install && bun run test && bun run typecheck && bun run build`. Expected: 1 pass, no type errors, `dist/index.js` exists. `git status --short` shows no `dist/`.
- [ ] **Step 6: Commit** `chore: package skeleton`.

### Task 2: Geometry, PRNG and the Pen renderer port

**Files:**
- Create: `src/geom/types.ts`, `src/random.ts`, `src/styles/pen/render.ts`
- Test: `tests/styles/pen/render.test.ts`

**Interfaces:**
- Produces:
  - `src/geom/types.ts`: `type P = [number, number]`, `type Shape = P[] | P[][]`, `interface Line { pts: P[]; w?: number; closed?: boolean }`, `type Dot = [number, number, number]`, `interface Art { bodies?: Shape[]; fills?: Shape[]; lines?: Line[]; dots?: Dot[]; clear?: P[][]; over?: Art; wk?: number }`, `function rings(s: Shape): P[][]`. Same meaning as BearingKind's `geom.ts`.
  - `src/random.ts`: `mulberry32(seed: number): () => number`, `seedOf(s: string): number` (FNV-1a, as in `render.ts`).
  - `src/styles/pen/render.ts`: `interface Pen { amp: number; outline: number; lineW: number; lineScale?: number; second: number; hatch: { angle: number; sp: number; w: number; o: number; frac: number } }`, `const ICON_PEN: Pen` (values of BearingKind's `ICON_PEN`), `function penBody(art: Art, opts: { seed: string; idPrefix: string; pen: Pen }): string`.

`penBody` is `render.ts`'s `iconBody` with two changes only: the PRNG is
`mulberry32(seedOf(opts.seed))` (BearingKind passes `` `${id}/pen` ``), and
the id prefix is `opts.idPrefix` (BearingKind's `bst-<id>` or
`bst-<id>-<name>`). Every other line, constant and floating-point operation
order stays as in `render.ts`: resample step 0.55, `wander`, `curve`,
`hatchFor`, `inkArt`, the number formatter `f`. Do not refactor them.

- [ ] **Step 1: Write the failing tests** in `tests/styles/pen/render.test.ts`, the behaviours BearingKind's `packages/pen-icons/src/render.test.ts` pins, on `BODY: Art = { bodies: [circle] }` (a 40-point circle of radius 6 at 12,12 built in the test):
  - `penBody(BODY, { seed: "x/pen", idPrefix: "p-x", pen: ICON_PEN })` contains `id="p-x-` and every `url(#…)` reference starts with `p-x-`.
  - same call twice returns identical strings; seed `"y/pen"` returns a different string.
  - `second: 0` → no `stroke-opacity="0.45"`; default pen → contains it.
  - `hatch.frac: 0` → no `<clipPath` and no `stroke-opacity="0.7"`, still `stroke-opacity="0.45"`.
  - a line with `w: 2` under `lineScale: 0.5` draws `stroke-width="1"`; a line without `w` draws `pen.lineW`.
- [ ] **Step 2: Run** `bun test ./tests/styles/pen/render.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Port** `src/geom/types.ts`, `src/random.ts`, `src/styles/pen/render.ts` as described.
- [ ] **Step 4: Run** the test file. Expected: PASS. `bun run typecheck` clean.
- [ ] **Step 5: Commit** `feat: port the Pen renderer`.

### Task 3: Parity fixtures against BearingKind's renderer

**Files:**
- Create: `scripts/parity-fixtures.ts`, `tests/fixtures/parity/cases.ts`, `tests/fixtures/parity/expected.json`
- Test: `tests/styles/pen/parity.test.ts`

**Interfaces:**
- Consumes: `penBody`, `ICON_PEN`, `Art`, `Pen` (Task 2).
- Produces: `tests/fixtures/parity/cases.ts` exporting `PARITY_CASES: { id: string; art: Art; pen: Pen & { name?: string } }[]`.

`cases.ts` holds geometry written for this repo, at least: a single body; a
body with a hole (`P[][]`); open lines with and without `w`; a closed line;
a fill; dots; `clear` with `over`; an `Art` with `wk: 0.7`. Each geometry is
paired with three pens: `ICON_PEN`; light-a (`name: "light-a"`, `amp 0.16`,
`outline 1.15`, `lineW 1.3`, `lineScale 1.3 / 1.75`, `second 0.45`, hatch
`{ angle 60, sp 2.3, w 0.42, o 0.6, frac 0.5 }`); light-c (`name: "light-c"`,
`amp 0.16`, `outline 1.2`, `lineW 1.35`, `lineScale 1.35 / 1.75`,
`second 0`, `ICON_PEN.hatch` with `frac 0`). Values from BearingKind's
`light-pens.ts`.

- [ ] **Step 1: Write `scripts/parity-fixtures.ts`**: `bun scripts/parity-fixtures.ts --render <absolute path to BearingKind render.ts>` imports that module's `iconBody`, renders every case as `iconBody(art, id, pen)`, and writes `tests/fixtures/parity/expected.json` as `{ "renderCommit": "<commit>", "cases": { "<id>/<pen name or 'icon'>": "<markup>" } }`. The commit is passed with `--commit`. The script never runs in tests or CI.
- [ ] **Step 2: Run it** against `~/Projects/BearingKind/main/assets/baby-sleep-tracker/icons/source/render.ts` with `--commit 471ce1ab4`. Expected: `expected.json` with 3 × (number of geometries) entries.
- [ ] **Step 3: Write `tests/styles/pen/parity.test.ts`**: for every case, `penBody(art, { seed: \`${id}/pen\`, idPrefix: name ? \`bst-${id}-${name}\` : \`bst-${id}\`, pen })` equals the expected string exactly.
- [ ] **Step 4: Run** `bun run test`. Expected: all pass. If any case differs, fix the port, never the fixture.
- [ ] **Step 5: Commit** `test: parity with BearingKind's renderer`. Run the section's Codex review, fix confirmed findings, append the handoff entry, push.
