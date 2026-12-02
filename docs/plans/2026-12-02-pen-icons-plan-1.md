# Pen Icons, plan 1: core, Pen style, importer, packs, config, CLI

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a working `pen-icons` npm package (unpublished) that redraws Lucide,
Tabler (outline and filled) and custom SVGs in the Pen style from a project
config, and writes SVG, React and React Native output through a CLI.

**Architecture:** a pure core (SVG text → geometry → styled SVG markup) that
runs in Node and in browsers, wrapped by Node-only parts: pack resolution,
config loading, file output and the CLI. The Pen style is a byte-identical
port of BearingKind's renderer.

**Tech Stack:** TypeScript (strict), Bun for development and tests, `tsc` for
the Node build, `fast-xml-parser` (SVG parsing), `jiti` (loading
`pen-icons.config.ts` under Node). Dev-only: `lucide-static@1.86.0`,
`@tabler/icons@3.55.0`.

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
| 1 | [Scaffold and the Pen renderer](2026-12-02-pen-icons-plan-1/01-scaffold-and-pen.md) | 1–3 | — |
| 2 | [Reading SVG](2026-12-02-pen-icons-plan-1/02-svg-reader.md) | 4–6 | 1 |
| 3 | [Import, styles, drawing an icon](2026-12-02-pen-icons-plan-1/03-import-and-style.md) | 7–9 | 1, 2 |
| 4 | [Packs, config, tune URL](2026-12-02-pen-icons-plan-1/04-packs-and-config.md) | 10–12 | 3 |
| 5 | [Outputs and CLI](2026-12-02-pen-icons-plan-1/05-generate-and-cli.md) | 13–15 | 4 |
| 6 | [Preview, samples, tuning, sign-off](2026-12-02-pen-icons-plan-1/06-preview-and-signoff.md) | 16–18 | 5 |
| 7 | [README and whole-plan review](2026-12-02-pen-icons-plan-1/07-readme-and-review.md) | 19 | 6 |

Each section ends with a Codex review (gpt-6.2-sol, `codex-review` skill) of
the section's commits; fix confirmed findings before the handoff entry.

## Global Constraints

- Repository `~/Projects/@kuindji/pen-icons`, branch `main`, push after each section. No feature branches.
- Commit messages carry no `Co-Authored-By` lines (owner's rule).
- Package name `pen-icons`, MIT, `"type": "module"`, `engines.node: ">=20"`. Not published in this plan.
- TypeScript `strict` plus `noUncheckedIndexedAccess`; no `any`; narrow `unknown` at boundaries.
- Tests exercise behaviour, never source text: never read a `.ts` file and assert on its contents.
- Core modules (`src/geom`, `src/random.ts`, `src/styles`, `src/svg`, `src/draw.ts`, `src/config/url.ts`, `src/config/schema.ts`) import nothing from `node:*` and touch no file system: they must run in a browser.
- Same config and same pack versions → byte-identical output, under Bun and under Node.
- The package makes no network calls and sends no telemetry. `tune` only opens a URL in the user's browser.
- No BearingKind branding inside rendered icon markup. Branding goes in CLI output, generated file headers, `NOTICE.md` and the README.
- The npm package ships no third-party icons: packs are read from the user's installed packages at generate time.
- No BearingKind drawings (`art.ts`) in this repository. Only the renderer is ported.
- Website URL constant: `https://pen-icons.bearingkind.com`.
- Format with `bun fmt` before each commit (settings in `bunfig.toml`, copied from BearingKind: `printWidth = 100`, `tabWidth = 4`, Markdown ignored).

## Review Focus

1. **`generate` deleting files.** Only files listed in the previous `pen-icons.manifest.json` may be removed; a user's own files in `out.dir`, or a missing manifest, mean nothing is deleted. Test in Task 14.
2. **A listed icon name a pack does not have** (`lucide: ["calender"]`) is an error naming pack and name; the other icons still generate and the CLI exits 1. Test in Task 15.
3. **Custom SVGs in odd shapes:** no `viewBox` (only `width`/`height`), a non-square `viewBox`, transforms on nested groups, `stroke` set on a parent `g`. All land correctly in the 24 box. Tests in Task 6.
4. **Typos in the config** (`settings.wobbel`, `out.target`) are errors naming the key path, never silently ignored. Test in Task 11.
5. **Determinism under Node,** not only Bun: the built CLI reproduces the golden output. Test in Task 15 (dist smoke).

---
