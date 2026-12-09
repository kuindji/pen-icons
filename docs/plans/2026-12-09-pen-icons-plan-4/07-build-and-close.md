# Section 7: Build, package, close

**Start here.** Read the configurator spec ("Where it lives", the
anti-goals), handoff.md, the Interfaces of Tasks 5 and 6. Code to read
first: `package.json` (`build`, `files`), `scripts/build-static.ts`,
`tests/packed.ts`, `tests/package.test.ts`, `src/cli/main.ts` (`runTune`).

---

### Task 17: The production build, in the package

**Files:**
- Create: `scripts/build-configurator.ts`
- Modify: `package.json` (`build` gains `&& bun scripts/build-configurator.ts`), `tests/package.test.ts`
- Test: `tests/package.test.ts`, `tests/tune/packed.test.ts`

**Interfaces:**
- Produces: `dist/configurator/` — `index.html` and the page's bundled script and CSS (`Bun.build` with the HTML entry, minified), `worker.js` and `bundle-worker.js` (Task 6's `buildWorkers({ minify: true })`, at the URLs the page uses), `fonts/Rubik-{400,500,600}.ttf`, `fonts/OFL.txt`, `assets/tile.svg`. The script writes the exact list of files it emitted to stdout; Task 17's test pins that list.

- [ ] **Step 1: Write failing tests:** the packed tarball's `dist/configurator/` holds exactly the expected files (names by pattern for the hashed bundle names, nothing else); the page build's inputs and `buildWorkers`' `inputs` include nothing from `node_modules/lucide-static`, `node_modules/@tabler/icons`, `samples/`, `scripts/fixture.ts` or `configurator/dev*`; no file under `dist/configurator/` contains a pack icon's path data (Lucide `calendar`'s `d`, Tabler filled `heart`'s `d`) or a run of three or more pack icon names in a row (`"align-left","arrow-right"` style lists from `samples/`); `tests/tune/packed.test.ts` (Node, the packed package installed with `installPacked` and its runtime dependencies linked as `tests/package.test.ts` links them (`clipper-lib`, `fast-xml-parser`, `jiti`), in a temp project with `lucide-static` and a `.ts` config that imports `defineConfig` from `"pen-icons"`, plus a second project with `"type": "commonjs"` and a `.js` config): spawn `node <pkg>/dist/cli/bin.js tune --no-open --port 0` asynchronously (a 30 s timeout that kills the child, cleanup in `afterAll`), read the URL from stdout, `GET /` is the page, `GET /worker.js` and `GET /bundle-worker.js` are JavaScript, `GET /api/initial` with the token returns the config, `POST /api/config-text` then `POST /api/save` with its `text` and `initial`'s revision rewrites the file (`.bak` present, loads back with `"pen-icons"` resolved), `POST /api/done` and the process exits 0.
- [ ] **Step 2: Run** `bun test ./tests/package.test.ts ./tests/tune/packed.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the build script; run `bun run build` and open `dist/configurator/` through `pen-icons tune` on a temp project in the browser (Playwright MCP): the worker answers and the icons draw from the project's own installed packs, tuning and saving work as on the bench.
- [ ] **Step 4: Run** `bun run test && bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: the configurator ships in the package; tune serves it`.

### Task 18: README and close

**Files:**
- Modify: `README.md` (a "Tuning in the browser" section: `pen-icons tune`, its flags, saving and the numbered `.bak` files, the token, and that an editor writing the config at the very moment of a save can still be overwritten; and for contributors, `bun run configurator` and `--project`), `docs/specs/2026-12-02-pen-icons-design.md` (CLI: `tune`'s flags; Roadmap item 4 done, hosting still to come), `docs/specs/2026-12-09-pen-icons-configurator-design.md` (status: done at `<sha>`; any builder's calls that changed), `docs/plans/2026-12-09-pen-icons-plan-4/handoff.md`

- [ ] **Step 1: Write** the README section and the spec updates.
- [ ] **Step 2: Final gate:** `bun run test` and `bun run typecheck` pass; `ALL_ICONS=1 bun test ./tests/all-icons.test.ts` passes (drawings unchanged).
- [ ] **Step 3: Commit** `docs: configurator README; plan 4 done`.
- [ ] **Step 4: Codex whole-plan review** (gpt-6.2-sol, Mode B) of every plan 4 commit against the configurator spec and this plan; verify findings, fix confirmed ones with tests, record declined ones in the handoff.
- [ ] **Step 5: Handoff entry** closing the plan, naming what waits for the owner (hosting the page on the subdomain, the deferred filled packs).
