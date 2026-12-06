# Section 1: Scaffold, portable math and the Pen renderer

**Start here.** Read the spec (sections Pen style, Determinism, Seeds,
Constraints), the plan index (Global Constraints), and BearingKind's
renderer, read only:
`~/Projects/BearingKind/main/assets/baby-sleep-tracker/icons/source/render.ts`,
`geom.ts` (types and `rings` only) and `light-pens.ts`. Check that
`render.ts` still matches commit `471ce1ab4`
(`git -C ~/Projects/BearingKind/main diff 471ce1ab4 -- assets/baby-sleep-tracker/icons/source/render.ts`
prints nothing). If it changed, port the newer version and record the new
commit in the spec's Pen style section.

**Produces for later sections:** the package skeleton, `Art` geometry types,
portable math, the seeded PRNG, `penBody`, and committed parity fixtures.

---

### Task 1: Package skeleton

**Files:**
- Create: `package.json`, `tsconfig.json`, `tsconfig.build.json`, `bunfig.toml`, `src/index.ts`, `src/node.ts`, `tests/smoke.test.ts`

**Interfaces:**
- Produces: scripts `bun run test` (`bun test ./tests`), `bun run typecheck` (`tsc -p tsconfig.json`), `bun run build` (`tsc -p tsconfig.build.json`); entry points `pen-icons` → `dist/index.js` (browser-safe core) and `pen-icons/node` → `dist/node.js` (Node APIs).

- [ ] **Step 1: Write `package.json`**: name `pen-icons`, version `0.0.0`, `"private": true` until release, `"type": "module"`, `license: "MIT"`, `author: "Ivan Kuindzhi"`, `repository` `https://github.com/kuindji/pen-icons`, `homepage` `https://pen-icons.bearingkind.com`, `engines.node: ">=20"`, `exports` `"."` → `dist/index.js` + `dist/index.d.ts` and `"./node"` → `dist/node.js` + `dist/node.d.ts`, `bin.pen-icons` → `dist/cli/bin.js`, `files: ["dist", "README.md", "LICENSE"]`. Dev dependencies at exact versions: `typescript` (latest 6.x), `@types/bun`, `@types/node` (20.x line), `lucide-static@1.86.0`, `@tabler/icons@3.55.0`.
- [ ] **Step 2: Write `tsconfig.json`**: `noEmit: true`, includes `src`, `tests`, `scripts`; `target`/`lib` ES2023 plus `DOM` (core uses `TextEncoder`, `btoa`), `module`/`moduleResolution` `NodeNext`, `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `isolatedModules`, `skipLibCheck`, `types: ["bun", "node"]`. **`tsconfig.build.json`**: extends it with `noEmit: false`, `rootDir: src`, `outDir: dist`, `declaration: true`, `types: ["node"]`, includes `src` only. Relative imports carry `.js` extensions.
- [ ] **Step 3: Write `bunfig.toml`**: `[install] exact = true`; `[fmt] printWidth = 100`, `tabWidth = 4`, `ignorePatterns = ["**/*.md", "tests/fixtures/**"]`.
- [ ] **Step 4: Write `tests/smoke.test.ts`** asserting `import("../src/index.js")` and `import("../src/node.js")` resolve; both entry files start empty.
- [ ] **Step 5: Run** `bun install && bun run test && bun run typecheck && rm -rf dist && bun run build`. Expected: pass, no type errors, `dist/index.js`, `dist/index.d.ts`, `dist/node.js` exist. `git status --short` shows no `dist/`.
- [ ] **Step 6: Commit** `chore: package skeleton`.

### Task 2: Portable math

**Files:**
- Create: `src/math.ts`
- Test: `tests/math.test.ts`, `tests/fixtures/math-bits.json`

**Interfaces:**
- Produces: `hypot(x: number, y: number): number` (`Math.sqrt(x * x + y * y)`), `sin(x: number): number`, `cos(x: number): number`, `atan2(y: number, x: number): number`, `PI` (`Math.PI`), `mathBits(inputs: readonly number[]): string[]` (per input, the hex bit patterns of `sin(x)`, `cos(x)`, `atan2(x, 1)`, `hypot(x, 1)`; the format of `tests/fixtures/math-bits.json`).

`sin`, `cos` and `atan2` are ports of fdlibm (`k_sin`, `k_cos`,
`__ieee754_rem_pio2` limited to |x| < 2^19·π/2 with Cody-Waite reduction,
`atan`/`atan2`) using only `+ - * /`, comparisons and the `Math` members the
index allows. Arguments beyond the supported range throw. The file starts
with fdlibm's copyright and permission notice, kept verbatim (tsc keeps
comments, so it ships in `dist/`).

- [ ] **Step 1: Write failing tests**: over 100 000 seeded inputs in [−50, 50], `sin`, `cos` within 2 ulp of `Math.sin`/`Math.cos` and `atan2` within 2 ulp of `Math.atan2`; exact special cases (`sin(0) === 0`, `cos(0) === 1`, `atan2(0, -1) === Math.PI`, `atan2(1, 0) === Math.PI / 2`); and `mathBits` of 64 fixed inputs (listed in the fixture file) equals `tests/fixtures/math-bits.json` (written once with `UPDATE_MATH_BITS=1`). Section 5's dist test checks the same file under Node.
- [ ] **Step 2: Run** `bun test ./tests/math.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `src/math.ts`; write the bits file.
- [ ] **Step 4: Run** the file. Expected: PASS.
- [ ] **Step 5: Commit** `feat: portable math`.

### Task 3: Geometry, PRNG and the Pen renderer port

**Files:**
- Create: `src/geom/types.ts`, `src/random.ts`, `src/styles/pen/render.ts`
- Test: `tests/styles/pen/render.test.ts`

**Interfaces:**
- Consumes: `hypot`, `sin`, `cos`, `PI` (Task 2).
- Produces:
  - `src/geom/types.ts`: `type P = [number, number]`, `type Shape = P[] | P[][]`, `interface Line { pts: P[]; w?: number; closed?: boolean }`, `type Dot = [number, number, number]`, `interface Art { bodies?: Shape[]; fills?: Shape[]; lines?: Line[]; dots?: Dot[]; clear?: P[][]; over?: Art; wk?: number }`, `function rings(s: Shape): P[][]`. Same meaning as BearingKind's `geom.ts`.
  - `src/random.ts`: `mulberry32(seed: number): () => number`, `seedOf(s: string): number` (FNV-1a, as in `render.ts`; `Math.imul` is exact and allowed).
  - `src/styles/pen/render.ts`: `interface Pen { amp: number; outline: number; lineW: number; lineScale?: number; second: number; hatch: { angle: number; sp: number; w: number; o: number; frac: number } }`, `const ICON_PEN: Pen` (values of BearingKind's `ICON_PEN`), `function penBody(art: Art, opts: { seed: string; idPrefix: string; pen: Pen }): string`.

`penBody` is `render.ts`'s `iconBody` with three changes only: the PRNG is
`mulberry32(seedOf(opts.seed))` (BearingKind passes `` `${id}/pen` ``); the
id prefix is `opts.idPrefix` (BearingKind's `bst-<id>` or
`bst-<id>-<name>`); `Math.hypot`, `Math.cos`, `Math.sin`, `Math.PI` come
from `src/math.ts`. Everything else stays as in `render.ts`: resample step
0.55, `wander`, `curve`, `hatchFor`, `inkArt`, the number formatter `f`.
Do not refactor them.

- [ ] **Step 1: Write failing tests** in `tests/styles/pen/render.test.ts`, on `BODY: Art = { bodies: [circle] }` (a 40-point circle of radius 6 at 12,12 built in the test):
  - `penBody(BODY, { seed: "x/pen", idPrefix: "p-x", pen: ICON_PEN })` contains `id="p-x-` and every `url(#…)` reference starts with `p-x-`.
  - same call twice returns identical strings; seed `"y/pen"` returns a different string.
  - `second: 0` → no `stroke-opacity="0.45"`; default pen → contains it.
  - `hatch.frac: 0` → no `<clipPath` and no `stroke-opacity="0.7"`, still `stroke-opacity="0.45"`.
  - a line with `w: 2` under `lineScale: 0.5` draws `stroke-width="1"`; a line without `w` draws `pen.lineW`.
  - the open line `[0, 0]` → `[0.275, 0.7778174593052023]` (a resampling boundary where `Math.hypot` differs between engines) draws exactly two `C` segments.
- [ ] **Step 2: Run** `bun test ./tests/styles/pen/render.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Port** the three files as described.
- [ ] **Step 4: Run** the test file. Expected: PASS. `bun run typecheck` clean.
- [ ] **Step 5: Commit** `feat: port the Pen renderer`.

### Task 4: Parity with BearingKind's renderer

**Files:**
- Create: `scripts/parity-fixtures.ts`, `tests/fixtures/parity/cases.ts`, `tests/fixtures/parity/expected.json`
- Test: `tests/styles/pen/parity.test.ts`

**Interfaces:**
- Consumes: `penBody`, `ICON_PEN`, `Art`, `Pen` (Task 3).
- Produces: `PARITY_CASES: { id: string; art: Art; pen: Pen & { name?: string } }[]` in `cases.ts`.

`cases.ts` holds geometry written for this repo, at least: a single body; a
body with a hole (`P[][]`); open lines with and without `w`; a closed line;
a fill; dots; `clear` with `over`; an `Art` with `wk: 0.7`. Each geometry is
paired with three pens: `ICON_PEN`; light-a (`name: "light-a"`, `amp 0.16`,
`outline 1.15`, `lineW 1.3`, `lineScale 1.3 / 1.75`, `second 0.45`, hatch
`{ angle 60, sp 2.3, w 0.42, o 0.6, frac 0.5 }`); light-c (`name: "light-c"`,
`amp 0.16`, `outline 1.2`, `lineW 1.35`, `lineScale 1.35 / 1.75`,
`second 0`, `ICON_PEN.hatch` with `frac 0`). Values from BearingKind's
`light-pens.ts`.

- [ ] **Step 1: Write `scripts/parity-fixtures.ts`**: `bun scripts/parity-fixtures.ts --render <absolute path to BearingKind render.ts>` imports that module's `iconBody`, renders every case as `iconBody(art, id, pen)`, and writes `tests/fixtures/parity/expected.json` as `{ "renderCommit": "<sha>", "cases": { "<id>/<pen name or 'icon'>": "<markup>" } }`. The sha is the last commit that touched `render.ts` (the script reads it from git and refuses uncommitted changes). It never runs in tests or CI.
- [ ] **Step 2: Run it** against `~/Projects/BearingKind/main/assets/baby-sleep-tracker/icons/source/render.ts` (as landed: `5fe4dc210`, the pin having moved from `471ce1ab4`). Expected: 3 × (number of geometries) entries.
- [ ] **Step 3: Write `tests/styles/pen/parity.test.ts`**: for every case, render `penBody(art, { seed: \`${id}/pen\`, idPrefix: name ? \`bst-${id}-${name}\` : \`bst-${id}\`, pen })`; replace every number in both strings with `#` and require the skeletons equal; require every pair of numbers to differ by at most 0.02.
- [ ] **Step 4: Run** `bun run test`. Expected: all pass. A skeleton mismatch means either a port bug (fix the port) or a resampling count flipped by the last-bit difference; only in the second case, nudge that fixture's geometry and say so in the commit message.
- [ ] **Step 5: Commit** `test: parity with BearingKind's renderer`. Run the section's Codex review, fix confirmed findings, append the handoff entry, push.
