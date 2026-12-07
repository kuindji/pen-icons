# Pen Icons, plan 3: more styles

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** eleven styles beside Pen (`brush`, `dry-brush`, `pencil`, `rough`,
`spatter`, `neon`, `constellation`, `cut-paper`, `stamp`, `pixelate`, `wind`),
each chosen with the config's `style`, tuned with its own `settings`, drawn
the same on every engine, legible at 16 px and signed off by the owner on the
legibility sample and on an iPhone.

**Architecture:** a foundation section first: shared drawing helpers under
`src/styles/shared/` (Pen moved onto the path helpers, its output unchanged),
a `filled` marker on `Art` set by the importer, a style registry with exported
settings metadata, a markup budget, one conformance suite and one golden
table that every registered style passes automatically, the comparison and
sample sheets, and a React Native device fixture. Then one section per style
(`src/styles/<id>/style.ts` and `render.ts`, like Pen), stroke styles first,
effect styles last; shared helpers grow in the first section that needs them.
A last section writes the README and closes the plan.

**Tech Stack:** plan 1 and 2's stack. No new package dependency. The device
fixture is its own Expo app under `tests/device/` (Expo SDK 58), built with
`xcodebuild` and driven with `agent-device`.

**Spec:** [docs/specs/2026-12-07-pen-icons-styles-design.md](../specs/2026-12-07-pen-icons-styles-design.md),
which extends [the main design](../specs/2026-12-02-pen-icons-design.md).
Visual reference, not code: [the spike](../specs/2026-12-07-pen-icons-styles-spike/README.md).

## How to work this plan

This file is the index. Each section below is one session: read the styles
spec, the main spec's "Pen style", "Determinism", "Size variants",
"Importer" and "Style interface", this index, [handoff.md](2026-12-07-pen-icons-plan-3/handoff.md)
and the section's own file. A style section also reads
[every-style.md](2026-12-07-pen-icons-plan-3/every-style.md) (the
requirements and closing procedure every style shares) and its own sketch
in the spike (line range given in its file). Open nothing else from earlier
sections unless an Interfaces block sends you there. At the end of a
section, append its entry to `handoff.md` (five lines at most: what landed,
commits, anything the next section must know) and push. If a section runs
out of room anyway (the foundation is the heaviest), stop after a committed
task and write the entry with what remains; a follow-up session finishes the
section before the next one starts.

| # | Section | Tasks | Depends on |
|---|---|---|---|
| 1 | [Foundation](2026-12-07-pen-icons-plan-3/01-foundation.md) | 1–6 | — |
| 2 | [Brush](2026-12-07-pen-icons-plan-3/02-brush.md) | 7–8 | 1 |
| 3 | [Dry brush](2026-12-07-pen-icons-plan-3/03-dry-brush.md) | 9–10 | 2 (stroke outline) |
| 4 | [Pencil](2026-12-07-pen-icons-plan-3/04-pencil.md) | 11–12 | 3 (parallel lines) |
| 5 | [Rough](2026-12-07-pen-icons-plan-3/05-rough.md) | 13–14 | 3 (parallel lines) |
| 6 | [Spatter](2026-12-07-pen-icons-plan-3/06-spatter.md) | 15–16 | 3 (parallel lines) |
| 7 | [Neon](2026-12-07-pen-icons-plan-3/07-neon.md) | 17–18 | 2 (stroke outline) |
| 8 | [Constellation](2026-12-07-pen-icons-plan-3/08-constellation.md) | 19–20 | 1 |
| 9 | [Cut paper](2026-12-07-pen-icons-plan-3/09-cut-paper.md) | 21–22 | 2 (stroke outline) |
| 10 | [Stamp](2026-12-07-pen-icons-plan-3/10-stamp.md) | 23–24 | 1 |
| 11 | [Pixelate](2026-12-07-pen-icons-plan-3/11-pixelate.md) | 25–26 | 6 (coverage bands) |
| 12 | [Wind](2026-12-07-pen-icons-plan-3/12-wind.md) | 27–28 | 11 (coverage) |
| 13 | [README and close](2026-12-07-pen-icons-plan-3/13-readme-and-close.md) | 29 | all |

Sections run in table order (one owner, one sign-off at a time). Every
section ends with a Codex review (gpt-6.2-sol, `codex-review` skill, Mode B,
pinned with `-m gpt-6.2-sol`, in the background) of the section's commits;
verify each finding yourself and fix confirmed ones before the handoff entry.
A style section's sign-off by the owner is part of the section: the section
is not done without it. A style the owner rejects after tuning is dropped
(every-style.md, "Dropping a style"), not shipped.

## Global Constraints

- Repository `~/Projects/@kuindji/pen-icons`, branch `main`, push after each section. No feature branches. Commit messages carry no `Co-Authored-By` lines (owner's rule). `bun fmt` before each commit.
- Everything in plans 1 and 2's Global Constraints still holds: TypeScript `strict` plus `noUncheckedIndexedAccess`, no `any`, behaviour-only tests (never source text), no network, no telemetry, no branding inside drawings, no third-party icons shipped, no BearingKind drawings, the package stays `"private": true`.
- Determinism: same config and pack versions give byte-identical output under Bun, Node and browsers. Core code calls only `Math.sqrt`, `abs`, `floor`, `ceil`, `round`, `min`, `max`, `imul` and `PI`; trigonometry and `hypot` come from `src/math.ts`; no `**` operator; randomness is one `mulberry32(seedOf(ctx.seed))` stream per drawing (`src/random.ts`), drawn in a fixed order.
- Pen does not change: its goldens (`tests/fixtures/golden/*.svg`), parity fixtures and the pinned `configHash` digest in `tests/config.test.ts` stay as they are; a config naming Pen, or no style, hashes and draws exactly as before.
- New modules under `src/styles/` are core: no `node:*`, no file system, reachable from `src/index.ts`, and covered by the browser-sandbox test in `tests/package.test.ts`.
- `clipper-lib` may be used only for its boolean operations (`Clipper.Execute`); never `ClipperOffset` or any other offsetting. Stroke outlines and offsets are our own code on the portable math.
- Style ids, in this display order: `pen`, `brush`, `dry-brush`, `pencil`, `rough`, `spatter`, `neon`, `constellation`, `cut-paper`, `stamp`, `pixelate`, `wind`. Each section appends its own id to the registry; `pen` stays the default.
- One ink: paint is `currentColor` only (`#fff` and `#000` only inside a `<mask>`). Elements a style may emit: `defs`, `g`, `path`, `circle`, `ellipse`, `rect`, `clipPath`, `mask`. Attributes: `id`, `d`, `cx`, `cy`, `r`, `rx`, `ry`, `x`, `y`, `width`, `height`, `transform`, `fill`, `fill-rule`, `fill-opacity`, `stroke`, `stroke-width`, `stroke-opacity`, `stroke-linecap`, `stroke-linejoin`, `stroke-dasharray`, `opacity`, `clip-path`, `clip-rule`, `mask`, `maskUnits`. No filters, patterns, gradients, `<use>`, text, images or `shape-rendering`.
- Every id a style emits is `${idPrefix}-<letter><n>`, made by the shared `nextId` (Task 1), so `reprefixIds` and the components' per-instance ids work unchanged.
- Settings: a nested object of numbers, each within an inclusive `[min, max]` range, validated by `mergeNumbers` (misspelt keys name their path). Counts are listed in the style's `integers` and rounded; directions are angles in degrees. Every new style has a `width` setting: the importer's line width for a source stroke of 2 (`Style.lineWidth`); Pen keeps its `lineWidth` and `outlineWidth`.
- Sizes: the small form applies in full at 16 px and below and blends linearly to the full form at 20 px (`smallness`, Task 1); on/off changes (dropping fibres, a pass) happen at 16 px and below (`isSmall`). A drawing without a size is the full form.
- Budgets: `WORK_BUDGET` stays 200 000 points; `MARKUP_BUDGET` is 262 144 characters per drawing body (Task 4; Pen's largest across the three packs is 86 721, Tabler filled `email-stamp`). Every icon of the three packs must draw within both budgets in every style at default settings, sizes `[16, 24]`. The final value is recorded in the styles spec in section 13.
- Device work follows the owner's CLAUDE.md: `agent-device` with `AGENT_DEVICE_IOS_TEAM_ID=9SX8S58CA8`, iPhone 15 Pro `00008130-001E1D611ABA001C`, open by bundle id, device muted, `agent-device close --session <name>` when done. No simulators. Heavy runs (all-icons, device builds, the packed-package tests) one at a time.

## Review Focus

1. **Filled packs stay filled.** Tabler filled icons and custom filled logos read solid in every style but Neon, and a filled shape with a hole (`custom/ring`) keeps the hole empty. Tests: Task 3's conformance check that the `filled` marker changes the drawing, and each style's own filled-body and ring tests (every-style.md, Task A step 1).
2. **Extreme settings.** Every setting at its range minimum and maximum, one at a time and all together, either draws valid markup or fails the icon with the budget error; never a hang, `NaN`, an exception of another kind or an unprefixed id. Test: Task 3's conformance suite, run for every registered style.
3. **Engines agree.** Every style's golden drawings come out the same under Bun, under the packed package on Node, and in the browser sandbox with `Math.sin`, `cos`, `tan`, `atan`, `atan2`, `hypot`, `exp`, `log`, `pow` and `random` made to throw. Test: Task 3 (golden table, `tests/package.test.ts`).
4. **Two icons on one page, and React Native.** Ids are prefixed and unique, every `url(#…)` resolves inside the drawing, and everything a style emits converts for react-native-svg and type-checks there. Tests: Task 3 (conformance), Task 6 (type check), each style's device check.
5. **Switching style in a running build.** Editing a config's `style` from `pen` to another style makes the running icon server serve the new style's drawing on the next load, and `generate --check` report every icon file as changed; no stale Pen drawing survives. Test: Task 7, the first section with a second style (`tests/plugin/server.test.ts`, `tests/cli.test.ts`).

---
