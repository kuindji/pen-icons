# Pen Icons, plan 4: the configurator

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** one web page where the owner (now), `pen-icons tune` users (local)
and later the public (hosted) pick icons, tune a style and see every icon
redraw live, then download one icon, all of them, or the config; under
`tune` the page offers to overwrite the project's config file.

**Architecture:** browser-safe core additions first (config writer, zip
writer, a browser-safe config hash input, work reporting). Then one small
API, `handleApi`, over a `TuneContext` (Node): the `tune` server
(`node:http`, `127.0.0.1`, per-run token) and the repo's Bun dev server both
answer the same `/api/*` routes with it, and the hosted site will later be
the GET routes written out as static files. The page (`configurator/`, plain
TypeScript and DOM, no framework) reads only those routes, draws in a Web
Worker with the core's `drawIcon`, and keeps its state in the URL fragment.
`bun run build` bundles it into `dist/configurator/`, which the package
ships.

**Tech Stack:** plans 1–3's stack. Bun's HTML imports for the dev server
(`Bun.serve` routes, `development: { hmr: true }`) and `Bun.build` for the
production bundle; `node:http` for `tune`. No new runtime dependency; no UI
framework.

**Spec:** [docs/specs/2026-12-09-pen-icons-configurator-design.md](../specs/2026-12-09-pen-icons-configurator-design.md),
which extends [the main design](../specs/2026-12-02-pen-icons-design.md)
("Config", "CLI", "URL encoding", "Outputs").

## How to work this plan

This file is the index. Each section below is one session: read the
configurator spec, this index, [handoff.md](2026-12-09-pen-icons-plan-4/handoff.md)
and the section's own file. Open nothing else from earlier sections unless
an Interfaces block sends you there. At the end of a section, append its
entry to `handoff.md` (five lines at most: what landed, commits, anything the
next section must know) and push. If a section runs out of room, stop after
a committed task and write the entry with what remains.

| # | Section | Tasks | Depends on |
|---|---|---|---|
| 1 | [Core additions](2026-12-09-pen-icons-plan-4/01-core.md) | 1–3 | — |
| 2 | [API, `tune` server, dev server](2026-12-09-pen-icons-plan-4/02-servers.md) | 4–6 | 1 |
| 3 | [Page foundation](2026-12-09-pen-icons-plan-4/03-page.md) | 7–9 | 2 |
| 4 | [Tuning controls](2026-12-09-pen-icons-plan-4/04-controls.md) | 10–11 | 3 |
| 5 | [Selection, downloads, save](2026-12-09-pen-icons-plan-4/05-output.md) | 12–14 | 4 |
| 6 | [Look and the owner's review](2026-12-09-pen-icons-plan-4/06-look.md) | 15–16 | 5 |
| 7 | [Build, package, close](2026-12-09-pen-icons-plan-4/07-build-and-close.md) | 17–18 | 6 |

Sections run in table order. Every section ends with a Codex review
(gpt-6.2-sol, `codex-review` skill, Mode B, pinned with `-m gpt-6.2-sol`, in
the background) of the section's commits; verify each finding yourself and
fix confirmed ones before the handoff entry. Page sections (3–6) check the
page in a browser through the Playwright MCP tools against the dev server
(`bun run configurator`, registered with `taskflow-cli devserver add`), and
show the owner pages over HTTP, never `file://`.

## Global Constraints

- Repository `~/Projects/@kuindji/pen-icons`, branch `main`, push after each section. No feature branches. Commit messages carry no `Co-Authored-By` lines (owner's rule). `bun fmt` before each commit.
- Everything in plans 1–3's Global Constraints still holds: TypeScript `strict` plus `noUncheckedIndexedAccess`, no `any`, behaviour-only tests (never source text), no telemetry, no branding inside drawings, no third-party icons shipped, no BearingKind drawings, the package stays `"private": true`, determinism rules for core code (`src/math.ts`, no `**`, no other `Math` members).
- Drawings do not change: every golden, parity fixture, the pinned `configHash` digest in `tests/config.test.ts` and every style's output stay byte-identical. The configurator draws through `drawIcon` exactly as `generate` does.
- Core modules (`src/` reachable from `src/index.ts`) stay browser-safe: no `node:*`, covered by the browser-sandbox test in `tests/package.test.ts`. Node-only code goes under `src/tune/` and is reachable from `pen-icons/node` and the CLI only.
- The page (`configurator/`) imports the core only through `src/index.ts` (later the package's main entry), never `src/*` internals, so it works unchanged against the published package.
- The npm package ships `dist/configurator/` and never a pack icon: no Lucide or Tabler SVG, list or drawing under `dist/` (checked in Task 17).
- Every server that can read or write a user's project (`tune`, and the dev bench with `--project`) binds `127.0.0.1` only and passes every request through one guard (`checkRequest`, Task 5): a `Host` of `127.0.0.1:<port>` or `localhost:<port>`, and on `/api/*` the per-run token. Saves are serialized, confirmed against the exact text the user saw, and written atomically.
- The worker is always `worker.js` beside the page (Task 6's contract), on the bench and in `dist/configurator/`.
- A saved config holds every setting of the style (complete, canonical), never only the changed ones (owner, 2026-12-09).
- The fragment stays version 1: `v` and `c` exactly as `encodeTuneUrl` writes them; page-only state in further parameters.
- Owner's machine rules: heavy runs (all-icons, the packed-package tests) one at a time; no simulators or devices are needed in this plan.

## Review Focus

1. **The config file changed while the page was open** (the user edited it, an imported file changed, `git checkout`, or a second tab saved first): save refuses with a message and the page offers to reload, never a silent overwrite. Test: Task 4 (stale revision, changed import before and after the preview, an edit just before commit, two saves at once).
2. **Another web page, or another machine, talks to the `tune` server or a `--project` bench:** a request without the token, with a wrong token, or with a foreign `Host` (DNS rebinding) gets 403 and touches nothing; the server is not reachable on other interfaces. Tests: Task 5 (guard and server), Task 6 (bench).
3. **Dragging a slider fast:** only the newest settings' drawings end on screen; a slow, older batch never overwrites a newer one, and the page never queues more than one pending batch. Test: Task 8 (scheduler with a fake worker).
4. **A broken or old fragment** (hand-edited, truncated, an unknown style, settings out of range): the page starts from the defaults and says why, never a blank page or an exception. Test: Task 7.
5. **A config the writer cannot express exactly** (`.ts` with comments, imports or computed values; `types: false`; `custom.dir`; overrides; `"*"`): the written file loads back to the tuned config with everything else intact, and the page warns before saving that code and comments will be replaced. Tests: Task 1 (round trip), Task 4 (`replaces` flag).
