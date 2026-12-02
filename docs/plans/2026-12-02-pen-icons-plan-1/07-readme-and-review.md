# Section 7: README and whole-plan review

**Start here.** Read the spec, the plan index and `handoff.md`. Run
`node dist/cli/main.js --help` after `bun run build` to see the real CLI.

---

### Task 19: README, whole-plan review, close

**Files:**
- Modify: `README.md`, `docs/specs/2026-12-02-pen-icons-design.md` (status), `docs/plans/2026-12-02-pen-icons-plan-1/handoff.md`

- [ ] **Step 1: Rewrite `README.md`** for developers, in this order: what it does (one paragraph and one before/after image pair from `tests/fixtures/golden/`, referenced by relative path); install (`npm i -D pen-icons` plus the pack packages); a minimal `pen-icons.config.ts`; `generate`, `--check` in CI, `preview`, `tune`; using the React and React Native components (`size`, `color`, `title`); every Pen setting with default and range (from `PEN_DEFAULTS` and Task 8's ranges); `sizes`; `overrides` with the per-icon recommendations from Task 18; packs and their licences, and that output keeps them (`NOTICE.md`); "Made by BearingKind" with links to `https://bearingkind.com` and the configurator. Mark it unreleased.
- [ ] **Step 2: Check** every command and config example in the README by running it in a temp project against `dist/`. Expected: each works as written.
- [ ] **Step 3: Whole-plan Codex review** of every commit since `4336310` (the design commit), with the spec as the requirement. Verify each important finding yourself; fix confirmed ones with tests.
- [ ] **Step 4: Run** `bun run test && bun run typecheck && bun run build && bun fmt`. Expected: all pass, and `git status --short` shows nothing `bun fmt` changed.
- [ ] **Step 5:** Set the spec's status line to "Plan 1 done (<date>, <commit>)", append the final handoff entry naming plan 2 (bundler plugins) as next, commit `docs: README for plan 1`, push.
