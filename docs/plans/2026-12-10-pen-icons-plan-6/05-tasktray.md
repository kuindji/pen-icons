# Section 5: TaskTray

**Repo:** `/Users/kuindji/Projects/task-tray` (native macOS AppKit + iOS UIKit Swift)
**Depends on:** Section 1 (`pen-icons@0.1.0` published on npm) and Section 2 (BearingKind's `render.ts` using `penBody`).

## Goal

Move TaskTray's standard UI icons onto `pen-icons generate` (`targets: ["svg"]`) piped through TaskTray's existing `Scripts/pen-icons/sync.ts` PDF/Swift generator, keeping `swift build` and Xcode 100% free of Node/Bun, while preserving custom marks (agent logos, stopwatch menu bar mark, app icon).

## Why TaskTray uses a two-stage pipeline

TaskTray ships on both macOS (SwiftPM, no Xcode asset catalog) and iOS (UIKit cannot load raw SVGs with `UIImage(named:)`), so it commits vector PDFs (`Sources/TaskTrayShared/Resources/PenIcons/pen-*.pdf`) plus `Sources/TaskTrayShared/PenIcons/PenIcon.generated.swift` and `Scripts/pen-icons/manifest.generated.json`. `pen-icons` outputs SVG, React, and React Native (no PDF or Swift target), so `pen-icons generate` produces SVGs and `sync.ts` converts them to PDFs and Swift code.

Note: `pen-icons`'s SVG importer never produces `Art.clear` `<mask>` elements, so Lucide/Tabler-generated SVGs do not trigger the Quartz `/SMask` transparency bug that `sync.ts` works around for BearingKind's hand-drawn `Art`.

## Icon split (66 `TASKTRAY_USES` + `menubarMark` + `AppIcon`)

- **Transition to `pen-icons` (63 UI icons):**
  - Outline icons from `lucide`: `check`, `close` (`x`), `chevronRight`/`Down`/`Left` (`chevron-right` + turns), `arrowRight`/`Up` (`arrow-right` + turn), `plus`, `edit` (`pencil`), `settings`, `calendar`, `clock`, `refresh` (`rotate-cw`), `undo` (`undo-2`), `warning` (`triangle-alert`), `share`, `trash` (`trash-2`), `photos` (`images`), `grip` (`menu` or `grip-vertical`), `archive`, `unarchive` (`archive-restore`), `download` (`arrow-down-to-line`), `recurring` (`refresh-cw`), `copy`, `doc` (`file-text`), `search`, `pinOff` (`custom/pin-off` copy of Lucide `pin` with `hatch: "none"` if `lucide/pin` is also used, else `lucide/pin` with `hatch: "none"`), `home` (`house`), `checklist` (`list-checks`), `folder`, `inbox`, `chartBar` (`chart-no-axes-column-increasing`), `gauge`, `timer`, `cupOff` (`coffee`), `swap` (`arrow-left-right`), `reorder` (`arrow-up-down`), `chevronUpDown` (`chevrons-up-down`), `circle`, `list`, `tag`, `comment` (`message-square`), `reply`, `more` (`ellipsis`), `textLines` (`text-align-start`), `attach` (`paperclip`), `photo` (`image`), `cloudDownload` (`cloud-download`), `cloudOff` (`cloud-off`), `docQuestion` (`file-question-mark`), `driveError` (`hard-drive`), `checkCircle` (`circle-check`), `xmarkCircle` (`circle-x`).
  - Filled state icons from `tabler-filled` (verified against `@tabler/icons@3.55.0`): `play` (`player-play`), `stop` (`player-stop`), `pinOn` (`pin`), `homeFill` (`home`), `folderFill` (`folder`), `cupOn` (`mug`), `plusCircle` (`circle-plus`), `checkCircleFill` (`circle-check`), `xmarkCircleFill` (`circle-x`). Note: `@tabler/icons` has no `tabler-filled/chart-bar`; keep `chartBarFill` as a custom SVG in `custom.dir` (or pick a `tabler-filled/chart-*` variant on the comparison sheet).
- **Keep custom (3 agent logos + menu bar + app icon):**
  - `providerClaude`, `providerCodex`, `providerAntigravity` (custom SVGs in `custom.dir` or kept via `penBody`).
  - `menubarMark` (hatched stopwatch) and `AppIcon.svg` / `AppIcon-iOS.svg` (`Scripts/app-icon/draw.ts`): stay on `penBody` (via BearingKind's `render.ts` or direct `pen-icons` import).

## Tasks

1. Add `pen-icons@^0.1.0`, `lucide-static`, and `@tabler/icons` to TaskTray's `package.json` (`devDependencies`).
2. Create `pen-icons.config.ts` with `style: "pen"`, locked `seed: "tasktray"`, `out: { dir: "Scripts/pen-icons/generated-svg", targets: ["svg"] }`, and any needed `overrides`.
3. Generate a side-by-side HTML comparison sheet (current BearingKind PDFs/SVGs vs `pen-icons` drawings at TaskTray's real point sizes on light and dark) and get owner sign-off (using `pen-icons tune` to adjust seed/overrides).
4. Update `Scripts/pen-icons/sync.ts` to read the 63 standard icons from `pen-icons`'s SVG output (`Scripts/pen-icons/generated-svg/svg/<pack>/<name>.svg`, mapped to `PenIcon` case names and turns) and the 3 custom logos + `menubarMark` from their custom SVGs, write the committed PDFs, `PenIcon.generated.swift`, `manifest.generated.json`, and copy the full generated `NOTICE.md` into the repo and into TaskTray's distributed macOS app, iOS app, and Share Extension bundles (`Scripts/package-app.sh` and `Scripts/test-packaged-share-bundle.sh`).
5. Re-run `swift Scripts/pen-icons/measure.swift` and update `Sources/TaskTrayShared/PenIcons/PenMetrics.swift` for any optical size changes from Lucide/Tabler geometry.
6. Verify: `bun Scripts/pen-icons/sync.ts --check`, `swift test`, iOS tests (`PenIconImagesIOSTests`), and `Scripts/test-packaged-share-bundle.sh` (including checking `NOTICE.md` in the packaged bundles). After Section 5 merges, BearingKind's `tasktray-art.ts` and any Section 3 legacy drawings kept only for TaskTray can be cleaned up. Review with Codex (`gpt-6.2-sol`).
