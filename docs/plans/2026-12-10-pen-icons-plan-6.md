# Pen Icons, plan 6: release and studio adoption

**Goal:** release `pen-icons@0.1.0` to npm (with `pen-icons tune` and the hosted configurator ready for public use) and transition BearingKind's six products onto the published package: Baby Sleep Tracker (BST), Journal, Taskflow, TaskTray, MailTray, and Rookshade.

**Architecture:**
- **Custom hand-drawn `Art` icons stay as-is** (BST's 14 event types and bespoke marks, Rookshade's chess pieces and brand marks, Taskflow/TaskTray agent logos, app icons, splash marks, menu bar stopwatches/envelopes, website stories). BearingKind's `render.ts` delegates to `penBody` exported from `pen-icons`, so every custom drawing stays byte-identical while removing the duplicated renderer.
- **Standard UI icons transition to `pen-icons`** using Lucide (`lucide-static`) and Tabler (`@tabler/icons`) packs with per-project `pen-icons.config.ts` files and locked seeds.
- **Delivery fits each platform:** Vite plugin for Taskflow; `pen-icons generate` (or Metro plugin) for BST and Journal; `pen-icons generate` SVG target + committed assets for native Swift apps (direct SVGs in MailTray, vector PDFs + Swift enum via `sync.ts` in TaskTray).

**Main spec:** [docs/specs/2026-12-02-pen-icons-design.md](../specs/2026-12-02-pen-icons-design.md) (Roadmap item 6 and first npm release).

## How to work this plan

This file is the index. Each section is one session: read this index, [handoff.md](2026-12-10-pen-icons-plan-6/handoff.md), and the section's own file. Do not open other sections unless an Interfaces note sends you there. At the end of a section, append its entry to `handoff.md` (at most five lines: what landed, commits, and anything the next section must know).

| # | Section | Target repo | Depends on |
|---|---|---|---|
| 1 | [Release prep and npm publish](2026-12-10-pen-icons-plan-6/01-release.md) | `@kuindji/pen-icons` | — |
| 2 | [BearingKind renderer and Rookshade](2026-12-10-pen-icons-plan-6/02-bearingkind-renderer-and-rookshade.md) | `BearingKind/main` | 1 |
| 3 | [Baby Sleep Tracker and Journal](2026-12-10-pen-icons-plan-6/03-bst-and-journal.md) | `BearingKind/main` | 2 |
| 4 | [Taskflow](2026-12-10-pen-icons-plan-6/04-taskflow.md) | `taskflow` | 1 |
| 5 | [TaskTray](2026-12-10-pen-icons-plan-6/05-tasktray.md) | `task-tray` | 1, 2 |
| 6 | [MailTray](2026-12-10-pen-icons-plan-6/06-mailtray.md) | `mailtray` | 1, 2 |

Sections 2 and 4 can run in parallel once Section 1's npm publish is live; Sections 3, 5, and 6 depend on Section 2 for shared `penBody` / `render.ts` continuity. Section 3 must keep any shared BearingKind `art.ts` drawings and legacy SVG paths that BearingKind's `tasktray-art.ts` or TaskTray's `sync.ts` still reference until Section 5 finishes.

## Global Constraints

- Work on `main` in each repo (no feature branches without approval). No `Co-Authored-By` lines in commit messages.
- **Seeds:** `pen-icons` seeds each generated icon with `<config.seed>/<pack>/<iconName>`. Putting an old BearingKind seed string into `pen-icons.config.ts` does **not** reproduce a hand-drawn `art.ts` icon, because both the input geometry (Lucide/Tabler SVG vs `art.ts`) and the seed format (`<seed>/<pack>/<name>` vs `<id>/pen`) differ. Lock a project seed in each `pen-icons.config.ts` (and tune it with `pen-icons tune`) for deterministic builds; keep custom `Art` icons on `penBody(..., { seed: "${seed}/pen" })` when byte-identical output is required.
- **Visual sign-off:** every project that moves icons from hand-drawn `art.ts` to Lucide/Tabler generates a side-by-side HTML comparison sheet (old drawing vs `pen-icons` drawing at the app's real sizes on light and dark) served over HTTP for owner review before removing the old drawings.
- **Licences:** every repo that adopts `pen-icons` commits the full generated `NOTICE.md` / `pen-icons-NOTICE.md` (preserving Lucide's full ISC + Feather MIT text and Tabler's MIT text) AND ships it inside each distributed release artifact (web bundle, Electron app, iOS/Android app, macOS `.app`, and TaskTray's Share Extension bundle).
- **Native builds stay JS-free:** TaskTray and MailTray commit generated icon assets (PDFs or SVGs) so `swift build` and Xcode never require Node or Bun.
- **Codex review:** review each section's implementation with `gpt-6.2-sol` (`codex-review` skill, `-m gpt-6.2-sol`) and verify every finding before updating `handoff.md`.
