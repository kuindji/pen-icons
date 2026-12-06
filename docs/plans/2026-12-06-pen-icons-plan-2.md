# Pen Icons, plan 2: bundler plugins

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** developers import Pen icons (`pen-icons/react/lucide/calendar`,
the `pen-icons/react` barrel, `pen-icons/svg/…`) and their bundler draws them
at build time. Vite, webpack, Rspack, Rollup, esbuild and Bun go through one
unplugin plugin; Metro and Jest get resolvers; Next gets a config wrapper.
Each is proven by a test project. The Taskflow UI is the first real user.

**Architecture:** a core layer (specifier parsing, JavaScript module emitters,
the barrel's declaration file) beside plan 1's targets, and one Node "icon
server" that loads the config, opens packs on demand, draws with plan 1's
`drawIcon` and caches modules in memory. Every bundler adapter is a thin layer
over that server. Synchronous hosts (Metro, Jest) reach it through a worker
thread and `Atomics.wait`; Metro gets virtual modules, Jest files in a
content-addressed cache folder. Hosts without a resolve hook (Next on
Turbopack, `bun test`) get the icons the config lists, drawn ahead.

**Tech Stack:** plan 1's stack, plus `unplugin` (exact version, a dependency).
Bundlers, Metro, Next, Jest and React are optional peer dependencies. Test
projects under `tests/projects/` pin their own bundler versions.

**Spec:** [docs/specs/2026-12-06-pen-icons-plugins-design.md](../specs/2026-12-06-pen-icons-plugins-design.md),
which extends [the main design](../specs/2026-12-02-pen-icons-design.md).
Read both before any section.

## How to work this plan

This file is the index. Each section below is one session: read both specs,
this index, [handoff.md](2026-12-06-pen-icons-plan-2/handoff.md) and the
section's own file, nothing else from earlier sections unless the section's
Interfaces blocks send you there. Plan 1's files are background: open them
only where a section names them. At the end of a section, append its entry
to `handoff.md` (five lines at most: what landed, commit, anything the next
section must know) and push.

| # | Section | Tasks | Depends on |
|---|---|---|---|
| 1 | [Config, specifiers, served modules](2026-12-06-pen-icons-plan-2/01-config-specifiers-modules.md) | 1–3 | — |
| 2 | [Icon server, declaration file, CLI, package entries](2026-12-06-pen-icons-plan-2/02-server-types-entries.md) | 4–7 | 1 |
| 3 | [The unplugin plugin, Vite and Vitest](2026-12-06-pen-icons-plan-2/03-unplugin-and-vite.md) | 8–10 | 2 |
| 4 | [webpack, Rspack, Rollup, esbuild, Bun](2026-12-06-pen-icons-plan-2/04-other-unplugin-bundlers.md) | 11–12 | 3 |
| 5 | [Metro and Jest](2026-12-06-pen-icons-plan-2/05-metro-and-jest.md) | 13–15 | 3 |
| 6 | [Next.js](2026-12-06-pen-icons-plan-2/06-next.md) | 16–17 | 4, 5 |
| 7 | [Dogfood: the Taskflow UI](2026-12-06-pen-icons-plan-2/07-dogfood-taskflow.md) | 18–19 | 4 |
| 8 | [README and whole-plan review](2026-12-06-pen-icons-plan-2/08-readme-and-review.md) | 20 | 6, 7 |

Each section ends with a Codex review (gpt-6.2-sol, `codex-review` skill,
pinned with `-m gpt-6.2-sol`) of the section's commits; fix confirmed
findings before the handoff entry.

## Global Constraints

- Repository `~/Projects/@kuindji/pen-icons`, branch `main`, push after each section. No feature branches. Section 7 also works in `~/Projects/taskflow` on its `main`, following that repo's `CLAUDE.md` (bun only, no `as any`, no unused exports).
- Commit messages carry no `Co-Authored-By` lines (owner's rule).
- Everything in plan 1's Global Constraints still holds: TypeScript `strict` plus `noUncheckedIndexedAccess`, no `any`, behaviour-only tests, byte-identical output across Bun, Node and browsers, the restricted `Math` members in core, no network, no telemetry, no branding inside drawings, no third-party icons shipped, no BearingKind drawings, website `https://pen-icons.bearingkind.com`, `bun fmt` before each commit. The package stays unpublished (`"private": true`).
- New core modules (no `node:*`, no file system, listed in the browser-sandbox test): `src/plugin/specifier.ts`, `src/plugin/modules.ts`, `src/generate/declaration.ts`. Everything else under `src/plugin/` and the bundler entries are Node-only and never imported by `src/index.ts`.
- Specifiers exactly as the plugins spec gives them: prefixes `pen-icons/` and `~pen-icons/`; targets `react`, `react-native`, `svg`; barrels only for `react` and `react-native`; queries only on `svg`: `url`, `raw`, `size=<integer 1–4096>`.
- Licence comment, exact text: `/*! <pack> icon via <npm package>@<version> (<SPDX>), drawn by Pen Icons https://pen-icons.bearingkind.com. Licence: pen-icons-NOTICE.md */`; custom icons `/*! custom icon, drawn by Pen Icons https://pen-icons.bearingkind.com */`. Emitted notice file name: `pen-icons-NOTICE.md`.
- A served component renders the same markup as plan 1's generated `.tsx` for the same icon, config and props. Plan 1's generated files (`generate`'s output, goldens) do not change, and a config `generate` accepted before plan 2 has the same `configHash`.
- `unplugin` is a dependency at an exact version; `vite`, `webpack`, `@rspack/core`, `rollup`, `esbuild`, `metro`, `next`, `jest`, `react`, `react-native-svg` are peer dependencies marked optional in `peerDependenciesMeta`.
- Every bundler entry (`pen-icons/vite`, `/webpack`, `/rspack`, `/rollup`, `/esbuild`, `/bun`, `/metro`, `/jest`, `/next`) loads both by `import` and by `require()` from a CommonJS config file. Supported Node becomes `^20.19.0 || >=22.12.0` (the range where `require()` of ESM works unflagged, and `unplugin`'s own `engines`): Task 7 sets `package.json` `engines.node` to it, the README states it, and `tests/entries.test.ts` runs its `require()` smoke checks on Node 20.19.0 and 22.12.0 exactly (fetched with `npx node@<version>` or the harness's equivalent) besides the current Node. For each entry: `require("pen-icons/<entry>")` is the plugin function itself (a `.cjs` shim, Task 7), and `import penIcons from "pen-icons/<entry>"` its default. Each entry's task adds an `import` and a `require()` smoke check of the packed package to `tests/entries.test.ts` (recording the Node version run), and `pen-icons/bun` must load under Node (no eager `bun:test` import).
- Test projects live in `tests/projects/<name>/`, each with its own `package.json` pinning exact versions (each bundler's latest release of its current major, looked up when the project is created, plus Vite 6 for Taskflow) and its own lockfile. `node_modules` in them is git-ignored. They run only under `PROJECTS=1` (optionally `PROJECT=<name>`), one project at a time, never in plain `bun test`.
- Machine etiquette (owner's rules): no simulators or devices in this plan (Metro is checked by bundling); heavy runs (test projects, builds) one at a time; if another session asks for quiet, pause them.

## Review Focus

1. **One icon, one module.** The same icon through `pen-icons/…`, `~pen-icons/…`, the barrel and two different files is drawn once and appears once in the bundle. Tests in Tasks 9 and 11 (Task 9's count rule: one calendar module in the build's module list, the runtime `sameModule`, and the drawing's path present).
2. **No stale drawings.** Editing the config's `seed` in a running Vite dev server or webpack/Rspack/Rollup/esbuild watch build changes the served module (and reloads Vite); moving `custom.dir` re-resolves the pack; on Metro and Jest a restart serves the new drawing. Tests in Tasks 4, 10, 11, 12, 14 and 15.
3. **Clear failures.** Without the plugin, an import throws the stub's message naming the import family (`pen-icons/react/…`) and the fix; a misspelt icon (`pen-icons/react/lucide/calender`) fails with the pack's missing-icon message prefixed by the specifier, fails a production build, and in dev leaves other modules working. Tests in Tasks 4, 7 and 10.
4. **Writes stay put.** The declaration file and mode B never overwrite or remove a file without the generated header, never follow a symlink, and the cache folder is the only other place written. Tests in Tasks 5 and 13.
5. **Hostile specifiers.** `pen-icons/react/lucide/../../x`, `pen-icons/react/custom/..%2Fsecret`, `pen-icons/react/LUCIDE/x`, `pen-icons/svg/lucide/x?url=1`, `?size=0`, `?size=16&size=24`, `pen-icons/svg` are errors naming the specifier; nothing is read outside a pack's folder. Tests in Task 2.

---
