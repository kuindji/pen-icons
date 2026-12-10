# Pen Icons, plan 5: hover animation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** icons that loop a quiet, configurable motion while
`<X animate={isHovered} />` is true: Neon flickers, Constellation twinkles,
Wind flows, the other eight styles boil, Pixelate stays still. Plain SVG
files animate when the page sets an attribute, and the configurator tunes
and plays it.

**Architecture:** a new `animate` config key (`strength`, `speed`) travels
like `seed` and `sizes` through the config, the hash, the tune URL and the
config writer. `drawIcon` keeps each drawing's `body` as today and, when
`animate` is set and the style animates, adds an `animated` body: for
boil, the rest body plus two frames made by a seeded geometric warp; for
flicker, twinkle and flow, the style's own body with tagged parts. A core
function writes the CSS (keyframes plus rules scoped by an animation key
and a marker attribute, inside `prefers-reduced-motion: no-preference`).
The SVG and React targets print the animated body plus a `<style>`, and
the component maps `animate` to the marker. React Native prints the rest
body.

**Tech Stack:** plans 1–4's stack. No new dependency.

**Spec:** [docs/specs/2026-12-10-pen-icons-animation-design.md](../specs/2026-12-10-pen-icons-animation-design.md).

## How to work this plan

This file is the index. Each section below is one session: read the
animation spec, this index, [handoff.md](2026-12-10-pen-icons-plan-5/handoff.md)
and the section's own file. Open nothing else from earlier sections unless
an Interfaces block sends you there. At the end of a section, append its
entry to `handoff.md` (five lines at most: what landed, commits, anything the
next section must know) and push. If a section runs out of room, stop after
a committed task and write the entry with what remains.

| # | Section | Tasks | Depends on |
|---|---|---|---|
| 1 | [Config and the warp](2026-12-10-pen-icons-plan-5/01-config-and-warp.md) | 1–2 | — |
| 2 | [Drawing the animations](2026-12-10-pen-icons-plan-5/02-drawing.md) | 3–5 | 1 |
| 3 | [Outputs](2026-12-10-pen-icons-plan-5/03-outputs.md) | 6–7 | 2 |
| 4 | [Configurator](2026-12-10-pen-icons-plan-5/04-configurator.md) | 8–9 | 3 |
| 5 | [Tuning with the owner, README, close](2026-12-10-pen-icons-plan-5/05-tune-and-close.md) | 10–11 | 4 |

Sections run in table order. Every section ends with a Codex review
(gpt-6.2-sol, `codex-review` skill, Mode B, pinned with `-m gpt-6.2-sol`, in
the background) of the section's commits; verify each finding yourself and
fix confirmed ones before the handoff entry. Sections 4 and 5 check the page
in a browser through the Playwright MCP tools against the dev server
(`bun run configurator`, registered with `taskflow-cli devserver add`), and
show the owner pages over HTTP, never `file://`.

## Global Constraints

- Repository `~/Projects/@kuindji/pen-icons`, branch `main`, push after each section. No feature branches. Commit messages carry no `Co-Authored-By` lines (owner's rule). `bun fmt` before each commit.
- Everything in plans 1–4's Global Constraints still holds: TypeScript `strict` plus `noUncheckedIndexedAccess`, no `any`, behaviour-only tests (never source text), no telemetry, the package stays `"private": true`, determinism rules for core code (`src/math.ts`, no `**`, no other `Math` members; randomness only from `src/random.ts`).
- **Without `animate` in the config, every drawing and every plain SVG file is byte-identical to today:** every style golden, parity fixture, `tests/golden.test.ts`, and the pinned `configHash` digest in `tests/config.test.ts` stay untouched. Component files change only by the `animate` prop (Task 7), and their goldens are updated in that task alone.
- Core modules stay browser-safe (the browser-sandbox test in `tests/package.test.ts`); the configurator imports the core only through `src/index.ts`.
- Motion is CSS only: no runtime script beyond mapping the prop to an attribute. Every rule sits inside `@media (prefers-reduced-motion: no-preference)`.
- The generated CSS contains no `<`, `>` or `&` (it is printed as a JSX text child and inside SVG files unescaped).
- Names fixed for every section: marker attribute `data-pi-animate` (present = playing), animation key attribute `data-pi-a`, part tag attribute `data-pi-anim`. Frame ids are the rest id plus `-f1` / `-f2` (suffix after the local id).
- Owner's machine rules: heavy runs (all-icons, packed-package tests, the bundler projects) one at a time; no simulators or devices in this plan.

## Review Focus

1. **Many icons on one page with different settings** (the configurator's compare column, or two apps' icons on one site): each icon plays its own keyframes, never another's. Test: Task 3 (`animationCss` scoping: two keys' rules never match each other's root).
2. **An icon with clip paths or masks** (Pen and Pencil hatching, Stamp wear, any style with `clear`): every boil frame clips with its own warped clip, and no id repeats in the animated body, including after the React `useId` swap and the configurator's re-prefix. Tests: Task 2 (warp ids), Task 3 (ids unique across frames for every style's case), Task 7 (React output ids).
3. **A user with reduced motion on**, or CSS not applied (SVG through `<img>`, a sanitizer stripping `<style>`), or an app hiding the `<svg>`: the icon shows its rest drawing only (or nothing when hidden), never two frames at once. Test: Task 3 (frames 1 and 2 carry `opacity="0"` in the markup itself; every rule inside the media query; boil animates opacity, not visibility), Task 9 (browser: seeking across frame boundaries, marker removal, reduced motion).
4. **A strict TypeScript app** (`noUnusedLocals`, `noUnusedParameters`, `exactOptionalPropertyTypes`) importing a component generated without `animate` configured: it compiles, and `animate={true}` neither warns in React nor reaches the DOM. Test: Task 7.
5. **The heaviest icons with animation on** (Tabler filled brand-signal in Wind, Stamp's 53 KB brand-signal): the animated body stays inside `MARKUP_BUDGET`, or that drawing drops only its animation with a warning; generation never fails because of `animate`. Test: Task 3 (a forced small budget) and Task 10's all-icons run.
