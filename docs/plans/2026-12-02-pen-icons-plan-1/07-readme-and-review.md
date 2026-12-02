# Section 7: README and whole-plan review

**Start here.** Read the spec, the plan index and `handoff.md`. Run
`bun run build && node dist/cli/bin.js --help` to see the real CLI.

---

### Task 20: README, whole-plan review, close

**Files:**
- Create: `docs/images/` (README images), `scripts/readme-images.ts`
- Modify: `README.md`, `docs/specs/2026-12-02-pen-icons-design.md` (status), `docs/plans/2026-12-02-pen-icons-plan-1/handoff.md`

- [ ] **Step 1: Draw four simple source icons of this project's own** (a calendar, a gear, a bell, a filled heart) as plain SVGs in `docs/images/source/`, and write `scripts/readme-images.ts`, which redraws them to `docs/images/pen/` (default settings, seed `readme`). Run it. No pack artwork is committed.
- [ ] **Step 2: Rewrite `README.md`** for developers, in this order: what it does (one paragraph and the before/after pairs from `docs/images/`); install (`npm i -D pen-icons` plus the pack packages); a minimal `pen-icons.config.ts`; `generate`, `--check` in CI, `preview`, `tune`; using the React and React Native components (`size`, `color`, `title`), and that generated code is for bundlers; every Pen setting with default and range (from `PEN_DEFAULTS` and `PEN_RANGES`); `sizes`; `overrides` with the per-icon recommendations from Task 19; packs and their licences, and that output carries them in `NOTICE.md`; the browser-safe `pen-icons` entry and the Node `pen-icons/node` entry; that apps rendering several independent React roots on one page give each a distinct `identifierPrefix` (ids come from `useId`); "Made by BearingKind" with links to `https://bearingkind.com` and the configurator. Mark it unreleased.
- [ ] **Step 3: Check** every command and config example in the README in a temp project that installs the `npm pack` tarball as in Task 16 Step 3, with `tune --no-open` while the configurator is not live. Expected: each works as written.
- [ ] **Step 4: Whole-plan Codex review** of every commit since `7ccee25` (the plan's first commit), with the spec as the requirement. Verify each important finding yourself; fix confirmed ones with tests. If any fix changes drawings, return to Task 19 for a fresh owner sign-off and record the newly approved commit before going on.
- [ ] **Step 5: Run** `bun run test && ALL_ICONS=1 bun test ./tests/all-icons.test.ts && bun run typecheck && bun run build && bun fmt`. Expected: all pass, and `git status --short` shows nothing `bun fmt` changed.
- [ ] **Step 6:** Set the spec's status line to "Plan 1 done (<date>, <commit>)", append the final handoff entry naming plan 2 (bundler plugins) as next, commit `docs: README for plan 1`, push.
