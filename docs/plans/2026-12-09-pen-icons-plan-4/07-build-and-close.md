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
- Produces: `dist/configurator/` — `index.html`, the bundled scripts (page and worker), `styles.css` (or the bundle's CSS), `fonts/*.ttf`, `fonts/OFL.txt`, `assets/tile.svg`. `Bun.build` with the HTML entry, minified; the worker as its own entry when the HTML build does not emit it (check which, record it in the handoff); file names stable enough for `tune` (no hosting cache concerns yet).

- [ ] **Step 1: Write failing tests:** in the packed package, `dist/configurator/index.html` exists and every file under `dist/configurator/` matches the allowlist above (by extension and folder); no file anywhere under `dist/` contains Lucide's `calendar` path data or a Tabler icon name list (search for `lucide-static` and `@tabler/icons/icons`); `tests/tune/packed.test.ts` (Node, the packed package installed in a temp project with `lucide-static` and a `.ts` config): spawn `node <pkg>/dist/cli/bin.js tune --no-open --port 0`, read the URL from stdout, `GET /` is the page, `GET /api/initial` with the token returns the config, `POST /api/save` with the file's sha256 rewrites it (`.bak` present, loads back), `POST /api/done` and the process exits 0.
- [ ] **Step 2: Run** `bun test ./tests/package.test.ts ./tests/tune/packed.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the build script; run `bun run build` and open `dist/configurator/` through `pen-icons tune` on a temp project in the browser: the page draws, tunes and saves as on the bench.
- [ ] **Step 4: Run** `bun run test && bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: the configurator ships in the package; tune serves it`.

### Task 18: README and close

**Files:**
- Modify: `README.md` (a "Tuning in the browser" section: `pen-icons tune`, its flags, saving and the `.bak`, the token; and for contributors, `bun run configurator` and `--project`), `docs/specs/2026-12-02-pen-icons-design.md` (CLI: `tune`'s flags; Roadmap item 4 done, hosting still to come), `docs/specs/2026-12-09-pen-icons-configurator-design.md` (status: done at `<sha>`; any builder's calls that changed), `docs/plans/2026-12-09-pen-icons-plan-4/handoff.md`

- [ ] **Step 1: Write** the README section and the spec updates.
- [ ] **Step 2: Final gate:** `bun run test` and `bun run typecheck` pass; `ALL_ICONS=1 bun test ./tests/all-icons.test.ts` passes (drawings unchanged).
- [ ] **Step 3: Commit** `docs: configurator README; plan 4 done`.
- [ ] **Step 4: Codex whole-plan review** (gpt-6.2-sol, Mode B) of every plan 4 commit against the configurator spec and this plan; verify findings, fix confirmed ones with tests, record declined ones in the handoff.
- [ ] **Step 5: Handoff entry** closing the plan, naming what waits for the owner (hosting the page on the subdomain, the deferred filled packs).
