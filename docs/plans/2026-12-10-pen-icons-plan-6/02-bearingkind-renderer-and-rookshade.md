# Section 2: BearingKind renderer and Rookshade

**Repo:** `/Users/kuindji/Projects/BearingKind/main`
**Depends on:** Section 1 (`pen-icons@0.1.0` published on npm).

## Goal

Replace BearingKind's duplicated Pen renderer (`assets/baby-sleep-tracker/icons/source/render.ts`) with `penBody` from `pen-icons` with zero visual or byte change across all 173 existing SVGs, marks, splash images, App Store header, and website stories/illustrations. Keep Rookshade's custom chess pieces and brand marks untouched.

## What changes

### Task 1: Add `pen-icons` to BearingKind
- Add `"pen-icons": "^0.1.0"` to BearingKind's root `package.json` (`devDependencies`) and run `bun install`.
- No package-name collision: BearingKind's internal workspace package is `@mobile-apps/pen-icons`.

### Task 2: Replace the renderer body in `assets/baby-sleep-tracker/icons/source/render.ts`
- Replace the local PRNG, resampling, curve, hatching, and `inkArt` implementation (~170 lines) with `import { ICON_PEN, type Pen as CorePen, penBody } from "pen-icons"`.
- Keep BearingKind's ~25-line adapter interface so all 17 callers across `assets/`, `web/bearingkind/`, and `packages/pen-icons/` work unchanged:
  - `export interface Pen extends CorePen { readonly name?: string; }`
  - `export { ICON_PEN }` and `export const MENU_PEN: Pen = { ...ICON_PEN, second: 0, hatch: { ...ICON_PEN.hatch, frac: 0 } };`
  - `iconBody(art, id, pen = ICON_PEN, seed = id)` delegates to `penBody(art, { seed: `${seed}/pen`, idPrefix: pen.name === undefined ? `bst-${id}` : `bst-${id}-${pen.name}`, pen })`.
  - `iconFile(art, id, seed = id)` stays identical.
- Optionally re-export `P`, `Shape`, `Line`, `Dot`, and `Art` in `assets/baby-sleep-tracker/icons/source/geom.ts` from `pen-icons` (they are already structurally identical), keeping `geom.ts`'s shape builders (`arcPts`, `circle`, `rrect`, `Path`, `crescent`, `mapArt`, etc.).

### Task 3: Rookshade boundary
- **Stays untouched:** `assets/rookshade/pieces/source/render.ts` (100-unit chess piece sprite renderer with palettes) and all custom chess piece drawings under `assets/rookshade/pieces/`.
- **Inherits `pen-icons` automatically:** `assets/rookshade/pieces/source/mark.ts` (cradle via `render.ts`) and `assets/baby-sleep-tracker/icons/rookshade/{goal,exit}.svg`.
- **Optional follow-up:** Rookshade's 2 Lucide-equivalent game marks (`goal` -> `lucide/flag`, `exit` -> `lucide/door-open`) and shared UI icons (`chevron`, `help`, `undo`, `logout`) can stay in BearingKind's shared set or move alongside Section 3; no dedicated Rookshade `pen-icons.config.ts` is required.

### Task 4: Verify zero drift
- Run in `BearingKind/main`:
  - `bun assets/baby-sleep-tracker/icons/source/export.ts --check`
  - `bun assets/baby-sleep-tracker/icons/source/fit.ts --check`
  - `bun assets/baby-sleep-tracker/icons/source/tasktray-menubar.ts --check`
  - `bun run --cwd packages/pen-icons test` (covers `export.test.ts`, `fit-rule.test.ts`, `render.test.ts`)
  - `bun run --cwd packages/pen-icons generate:check`
  - `bun run typecheck:assets` (checks `assets/baby-sleep-tracker/icons/source/tsconfig.json`)
- Confirm `git diff` touches only `package.json`, `bun.lock`, and `assets/baby-sleep-tracker/icons/source/render.ts` (and optionally `geom.ts`), with **0 SVG diffs**.
- Run Codex review (`gpt-6.2-sol`) on the diff.
