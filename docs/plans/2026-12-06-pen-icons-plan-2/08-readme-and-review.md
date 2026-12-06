# Section 8: README and whole-plan review

**Start here.** Read both specs, the plan index and `handoff.md` (every
section's findings feed the README). Run `bun run build && node dist/cli/bin.js --help`
to see the real CLI.

---

### Task 20: README, whole-plan review, close

**Files:**
- Modify: `README.md`, `docs/specs/2026-12-06-pen-icons-plugins-design.md` (status), `docs/specs/2026-12-02-pen-icons-design.md` (Roadmap item 2 links the plugins spec; Non-goals no longer list bundler plugins as later), `docs/plans/2026-12-06-pen-icons-plan-2/handoff.md`

- [ ] **Step 1: README.** Add a "Bundler plugins" section (anchor `#bundler-plugins`, which the stubs link to) after Commands, and update what changed elsewhere (`icons`/`out` optional, `types`, the `types` and `notice` commands). It covers, in this order: the three ways in (per-icon imports, the barrel, `generate` from the bundler) with one example each; the import forms and what each gives (`react`, `react-native`, `svg` with `?url`, `?size`, `?raw`; per-icon imports have a default export only, the barrel the names; the `~pen-icons/` alias and its per-target tsconfig lines; with no plugin, the stub's message); setup per tested bundler (Vite, Vitest, webpack, Rspack, Rollup, esbuild, Bun, Metro/Expo, Next, Jest), each a copy of the test project's config lines; TypeScript (per-icon imports need nothing; the barrel's `pen-icons.d.ts`, committing it, `types --check` in CI; a misspelt per-icon name fails at build time, not in `tsc`); running without a config; mode B and `generate: "check"`; licences (`pen-icons-NOTICE.md`, the per-module comment, `pen-icons notice` for Metro and Turbopack, and how to keep `/*!` comments where a minifier drops them); Metro and Jest pick up config edits after a restart (as their test projects observed); Next under Turbopack and `bun test` serve listed icons only and no `svg` queries, and Turbopack picks up config and custom SVG edits after restarting `next dev`. Name only tested bundlers and versions.
- [ ] **Step 2: Check** every new README snippet against the test project it came from (same lines), and every CLI example in a temp project with the `npm pack` tarball (as plan 1's Task 20 did). For each minifier setting the README recommends to keep `/*!` comments, rebuild that project with it and confirm the icon, barrel and URL-module comments (or their extracted `*.LICENSE.txt` equivalents) are present.
- [ ] **Step 3: Whole-plan Codex review** of every commit since the plan's first commit, with both specs as the requirement. Verify each important finding yourself; fix confirmed ones with tests.
- [ ] **Step 4: Run** `bun run test && bun run typecheck && bun run build && bun fmt`, then `PROJECTS=1 bun test ./tests/projects.test.ts` (one project at a time, as the harness does). Expected: all pass, and `git status --short` shows nothing `bun fmt` changed.
- [ ] **Step 5:** Set the plugins spec's status to "Plan 2 done (<date>, <commit>)", update the main spec's Roadmap item 2, append the final handoff entry naming the next plan (more styles, Roadmap item 3), commit `docs: README for plan 2`, push.
