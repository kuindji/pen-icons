# Section 3: Baby Sleep Tracker and Journal

**Repo:** `/Users/kuindji/Projects/BearingKind/main`
**Depends on:** Section 2 (`pen-icons` installed in BearingKind and `render.ts` delegating to `penBody`).

## Goal

Transition standard Lucide/Tabler UI icons in Baby Sleep Tracker (BST) and Journal onto `pen-icons` (with a project `pen-icons.config.ts` tunable via `pen-icons tune`), while keeping BST's bespoke custom `Art` drawings untouched.

## Icon split

### Must stay custom (rendered via `penBody` / `export.ts`)
- **BST event-type drawings (14 icons):** `type-teething`, `type-sick`, `type-travel`, `type-daycare`, `type-vaccination`, `type-medicine`, `type-feeding`, `type-breastfeeding`, `type-bottle`, `type-solids`, `type-diaper`, `type-bath`, `type-tummy-time`, `type-woke-up`. None come from Lucide or Tabler.
- **BST bespoke marks (4 icons, confirm on comparison sheet):** `event` (no upstream pack), plus `owner`, `member`, `reader` (role marks), `day-sleep`, and `swipe` if their bespoke shapes read better than Lucide/Tabler stand-ins.
- **Runtime RN helpers (stay untouched):** `apps/baby-sleep-tracker/src/components/lib/chart-pen.ts` and `apps/baby-sleep-tracker/src/lib/pen-stroke.ts`.
- **App icons, splash marks, App Store header, website stories/illustrations:** stay on `penBody` via `render.ts`.

### Transition to `pen-icons` (Lucide + Tabler filled)
- **BST standard icons (21 direct Lucide + 10 standard equivalents):**
  - Direct Lucide: `calendar` (`calendar-days`), `chevron` (`chevron-right`), `check`, `close` (`x`), `plus`, `minus`, `edit` (`pencil`), `share-ios` (`share`), `share-android` (`share-2`), `invite` (`user-plus`), `more` (`ellipsis`), `restart` (`rotate-cw`), `export` (`file-spreadsheet`), `undo` (`undo-2`), `logout` (`log-out`), `success` (`circle-check`), `error` (`circle-x`), `info`, `warning` (`triangle-alert`), `time` (`clock-3`), `date-time` (`calendar-clock`).
  - Standard equivalents: `sun` (`lucide/sun`), `night-sleep` (`lucide/moon`), `notes` (`lucide/notebook`), `trends` (`lucide/chart-line`), `settings` (`lucide/settings`), `chevron-double` (`lucide/chevrons-right`), `arrow` (`lucide/arrow-right`), `help` (`lucide/circle-question-mark`), `link` (`lucide/link`), `qr` (`lucide/qr-code`), `star-off` (`lucide/star`), `star-on` (`tabler-filled/star`, distinct key so `star-off` and `star-on` never share one `lucide/star` override).
- **Journal icons (all 44 imported by `packages/journal-app` + 13 `packages/ui` icons):**
  - All 28 `JOURNAL_GROUPS` icons have direct pack matches: `journal` (`lucide/book-open`), `photos` (`lucide/images`), `more-circle` (`lucide/circle-ellipsis`), `photo-add` (`lucide/image-plus`), `mic`, `audio` (`audio-lines`), `tag`, `quote`, `place` (`map-pin`), `locate` (`locate-fixed`), `caption` (`message-square-text`), `sparkles`, `save-draft` (`lucide/save`), `play`, `pause`, `sound-on` (`volume-2`), `sound-off` (`volume-x`), `photo-missing` (`image-off`), `record` (`tabler-filled/circle`), `processing` (`hourglass`), `grip` (`grip-vertical`), `flip` (`flip-horizontal-2`), `delete` (`trash-2`), `contrast`, `highlights` (`sun-medium`), `shadows` (`moon`), `saturation` (`droplet`), `warmth` (`thermometer`).
  - All 16 shared icons Journal imports (`arrow`, `calendar`, `check`, `chevron`, `close`, `edit`, `file-text`, `help`, `invite`, `more`, `plus`, `restart`, `settings`, `sun`, `time`, `undo`) and all 13 `packages/ui` icons (`penUIIcons`) are already in the Lucide set above.

## Pipeline design

Because `@mobile-apps/pen-icons` (`packages/pen-icons/`) serves three consumers (`packages/journal-app`, `apps/ui-showcase`, and `web/bearingkind`), and BST also feeds `apps/baby-sleep-tracker/scripts/generate-pen-icons.ts`, `BabySleepWatch`, and `packages/journal-app/scripts/generate-tab-icons.ts` (4 native iOS tab-bar PNGs):

1. Add `lucide-static` and `@tabler/icons` to BearingKind's `devDependencies` and add `packages/pen-icons/pen-icons.config.ts` with `style: "pen"`, a locked `seed` (e.g. `"bearingkind"`), `out: { dir: "./generated-svg", targets: ["svg"] }`, and any per-icon `overrides` (`hatch: "none"` / `"all"`).
2. Run `pen-icons generate` (writes `packages/pen-icons/generated-svg/svg/<pack>/<name>.svg` and `packages/pen-icons/generated-svg/NOTICE.md`).
3. Keep `export.ts` for the custom `Art` icons, AND keep any shared `art.ts` drawings / legacy SVG paths still referenced by BearingKind's `tasktray-art.ts` (`edit`, `journal/play`, etc.) or TaskTray's `sync.ts` (`check.svg`, etc.) until Section 5 finishes.
4. Wire `packages/pen-icons/scripts/generate.ts`, `apps/baby-sleep-tracker/scripts/generate-pen-icons.ts` (including native tab PNGs and `BabySleepWatch` custom event assets), and Rookshade's shared-icon copy check (`apps/rookshade/src/pen-icons.test.ts`) to read from the generated SVG folder (via the name map) plus the remaining custom SVGs.
5. Ship the full generated `NOTICE.md` in the BST, Journal, and web release bundles (not only committed in git).
6. Optional follow-up (separate decision): switch `packages/journal-app` / `apps/baby-sleep-tracker` from `SvgAst` runtime XML parsing to `pen-icons` pre-compiled React Native components (`targets: ["react-native", "svg"]` or `pen-icons/metro`), keeping `PenIcon`'s `turn` and `scalesWithText` props and the 4 tab-bar PNGs from the `svg` target.

## Tasks

1. **Draft `packages/pen-icons/pen-icons.config.ts`** with explicit `out.dir: "./generated-svg"`, the BST + Journal icon lists, and install `lucide-static` and `@tabler/icons`.
2. **Build a side-by-side HTML comparison sheet** (served over HTTP, never `file://`) showing every transitioned BST and Journal icon: current BearingKind drawing beside the `pen-icons` drawing at 16, 20, and 24 px on light and dark.
3. **Owner visual review:** use `pen-icons tune` to adjust `seed` or per-icon `overrides.hatch`, and decide for the borderline BST icons (`owner`, `member`, `reader`, `day-sleep`, `swipe`, `link`, `qr`, `help`) whether each moves to Lucide or stays custom.
4. **Cut over generators and checks:** wire `pen-icons generate --check` into the repo's asset check flow, regenerate `packages/pen-icons/src/icons/*.generated.ts`, `packages/journal-app/assets/tab-icons/*.png`, BST's `sources.generated.ts` + native tab PNGs + Watch event assets, and Rookshade's checked-in shared SVG copies; commit and bundle `NOTICE.md`. Keep `art.ts` / `fit.generated.json` entries still referenced by `tasktray-art.ts` or TaskTray's `sync.ts` until Section 5 completes.
5. **Verify:** run `export.ts --check`, `fit.ts --check`, `pen-icons generate --check`, `packages/pen-icons` tests and `generate:check`, `packages/journal-app` `generate:tab-icons --check`, BST's `sources.test.ts` + Watch asset parity, and `apps/rookshade/src/pen-icons.test.ts`. Review with Codex (`gpt-6.2-sol`).
