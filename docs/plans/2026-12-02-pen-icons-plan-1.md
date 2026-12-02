# Pen Icons, plan 1: core, Pen style, importer, packs, config, CLI

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a working `pen-icons` npm package (unpublished) that redraws Lucide,
Tabler (outline and filled) and custom SVGs in the Pen style from a project
config, and writes SVG, React and React Native output through a CLI.

**Architecture:** a pure core (SVG text → geometry → styled SVG markup) that
runs in Node and in browsers, wrapped by Node-only parts: pack resolution,
config loading, file output and the CLI. The Pen style is a port of
BearingKind's renderer on portable math: same drawing, numbers within 0.02
of BearingKind's, and byte-identical across Bun, Node and browsers.

**Tech Stack:** TypeScript (strict), Bun for development and tests, `tsc` for
the Node build, `fast-xml-parser` (SVG parsing), `clipper-lib` with
`@types/clipper-lib` (filled regions under SVG fill rules), `jiti` (loading `pen-icons.config.ts` under Node).
Dev-only: `lucide-static@1.86.0`, `@tabler/icons@3.55.0`, React and
react-native-svg for target tests.

**Spec:** [docs/specs/2026-12-02-pen-icons-design.md](../specs/2026-12-02-pen-icons-design.md).
Read it before any section.

## How to work this plan

This file is the index. Each section below is one session: read the spec,
this index, [handoff.md](2026-12-02-pen-icons-plan-1/handoff.md) and the
section's own file, nothing else from earlier sections unless the section's
Interfaces blocks send you there. At the end of a section, append its entry
to `handoff.md` (five lines at most: what landed, commit, anything the next
section must know) and push.

| # | Section | Tasks | Depends on |
|---|---|---|---|
| 1 | [Scaffold, portable math, the Pen renderer](2026-12-02-pen-icons-plan-1/01-scaffold-and-pen.md) | 1–4 | — |
| 2 | [Reading SVG](2026-12-02-pen-icons-plan-1/02-svg-reader.md) | 5–7 | 1 |
| 3 | [Import, styles, drawing an icon](2026-12-02-pen-icons-plan-1/03-import-and-style.md) | 8–10 | 1, 2 |
| 4 | [Packs, config, tune URL](2026-12-02-pen-icons-plan-1/04-packs-and-config.md) | 11–13 | 3 |
| 5 | [Outputs and CLI](2026-12-02-pen-icons-plan-1/05-generate-and-cli.md) | 14–16 | 4 |
| 6 | [Preview, samples, tuning, sign-off](2026-12-02-pen-icons-plan-1/06-preview-and-signoff.md) | 17–19 | 5 |
| 7 | [README and whole-plan review](2026-12-02-pen-icons-plan-1/07-readme-and-review.md) | 20 | 6 |

Each section ends with a Codex review (gpt-6.2-sol, `codex-review` skill) of
the section's commits; fix confirmed findings before the handoff entry.

## Global Constraints

- Repository `~/Projects/@kuindji/pen-icons`, branch `main`, push after each section. No feature branches.
- Commit messages carry no `Co-Authored-By` lines (owner's rule).
- Package name `pen-icons`, MIT, `"type": "module"`, `engines.node: ">=20"`. Not published in this plan.
- TypeScript `strict` plus `noUncheckedIndexedAccess`; no `any`; narrow `unknown` at boundaries.
- Tests exercise behaviour, never source text: never read a `.ts` file and assert on its contents.
- Core modules (`src/math.ts`, `src/geom`, `src/random.ts`, `src/styles`, `src/svg`, `src/draw.ts`, `src/packs/ids.ts`, `src/config/errors.ts`, `src/config/schema.ts`, `src/config/url.ts`, `src/generate/names.ts`, `src/generate/markup.ts`, `src/generate/targets.ts`, `src/generate/outputs.ts`, `src/generate/request.ts`, `src/preview/sheet.ts`) import nothing from `node:*` and touch no file system: they must run in a browser. `src/index.ts` exports only core; Node APIs go through `src/node.ts` (`pen-icons/node`).
- Same config and same pack versions → byte-identical output, under Bun, Node and browsers. Core code calls only these `Math` members: `sqrt`, `abs`, `floor`, `ceil`, `round`, `min`, `max`, `imul`, `PI`; trigonometry and `hypot` come from `src/math.ts` (spec, Determinism).
- The package makes no network calls and sends no telemetry. `tune` only opens a URL in the user's browser.
- No BearingKind branding inside rendered icon markup. Branding goes in CLI output, generated file headers, `NOTICE.md` and the README.
- The npm package ships no third-party icons: packs are read from the user's installed packages at generate time.
- No BearingKind drawings (`art.ts`) in this repository. Only the renderer is ported.
- Website URL constant: `https://pen-icons.bearingkind.com`.
- Format with `bun fmt` before each commit (settings in `bunfig.toml`, copied from BearingKind: `printWidth = 100`, `tabWidth = 4`, Markdown ignored).

## Review Focus

1. **`generate` deleting or overwriting files.** Only generated files (header present) listed in the previous manifest, inside `out.dir` and reached without symlinks, may be removed; a user's file is never overwritten. Tests in Task 15.
2. **A listed icon name a pack does not have** (`lucide: ["calender"]`) is a failure naming pack and name; nothing is written (all or nothing) and the CLI exits 1. Test in Task 16.
3. **Custom SVGs in odd shapes:** no `viewBox` (only `width`/`height`), an offset or non-square `viewBox`, transforms on nested groups, `stroke` on a parent `g`, `display`/`visibility`. All land correctly in the 24 box. Tests in Task 7.
4. **Typos in the config** (`settings.wobbel`, `out.target`) are errors naming the key path, never silently ignored. Test in Task 12.
5. **Determinism across runtimes:** the packed package under Node reproduces the golden output and the math bit patterns, and the core runs in a browser-like sandbox. Test in Task 16.

---
