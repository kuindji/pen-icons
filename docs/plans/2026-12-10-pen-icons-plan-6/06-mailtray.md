# Section 6: MailTray

**Repo:** `/Users/kuindji/Projects/mailtray` (native macOS Swift / AppKit)
**Depends on:** Section 1 (`pen-icons@0.1.0` published on npm) and Section 2 (BearingKind's `render.ts` using `penBody`).

## Goal

Retire MailTray's `docs/design/prototypes/index.html` + `node:vm` icon extraction hack (`Scripts/export-icons.mjs` and `Scripts/menubar-mark.mjs`). Generate MailTray's 44 UI icons directly as committed `.svg` files via `pen-icons generate`, keep `menubar-envelope` and `AppIcon` on `penBody`, and keep `swift build` 100% pure Swift.

## Why MailTray is the cleanest native migration

[Sources/ClientApp/Theme/PenIcon.swift](file:///Users/kuindji/Projects/mailtray/Sources/ClientApp/Theme/PenIcon.swift) already loads plain `.svg` files directly from `Sources/ClientApp/Resources/Icons/` via `NSImage(contentsOf: url)` with `image.isTemplate = true`. No PDF conversion step is needed.

## Icon split (44 `PenIconID` cases + `menubar-envelope` + `AppIcon`)

- **Transition to `pen-icons` (44 UI icons in `PenIconID`; 43 currently exported by `export-icons.mjs`, plus 1 committed directly):**
  - Direct Lucide matches (42): `edit` (`pencil`), `delete` (`trash-2`), `settings`, `restart` (`rotate-cw`), `undo` (`undo-2`), `tag`, `link`, `quote`, `error` (`circle-x`), `help` (`circle-question-mark`), `member` (`user`), `close` (`x`), `plus`, `star-off` (`star`), `photo-missing` (`image-off`), `mail`, `mail-open`, `archive`, `inbox`, `search`, `reply`, `forward`, `send`, `attach` (`paperclip`), `external` (`external-link`), `shield`, `lock`, `layout` (`panel-left`), `keyboard`, `list`, `wifi-off`, `pin`, `split-pane` (`columns-2`), `window` (`app-window`), `share`, `palette`, `book-open`, `translate` (`languages`), `swap-vertical` (`arrow-up-down`), `clock`, `warning` (`triangle-alert`), `check`.
  - Filled/active pairs (2, using distinct keys because one config allows one override per `<pack>/<name>`): `star-on` (`tabler-filled/star`) paired with `star-off` (`lucide/star`); `pin-on` (`tabler-filled/pin`) paired with `pin` (`lucide/pin` with `hatch: "none"`), or `lucide/pin` + `custom/pin-off` (as in Taskflow).
  - Note: if the owner prefers keeping any of MailTray's current hand-authored `PEN_ART` icons byte-identical instead of moving them to Lucide, those definitions move into a clean TS module rendered via `penBody` (already verified 43/43 prototype icons byte-identical against `penBody`).
- **Keep custom (2 brand marks):**
  - `Sources/ClientApp/Resources/MenuBar/menubar-envelope.svg`: move the envelope geometry out of `Scripts/menubar-mark.mjs` / `index.html` and call `penBody(ENVELOPE_24, { seed: "menubar-envelope/pen", idPrefix: "gt-menubar-envelope", pen: ICON_PEN })`.
  - `Resources/AppIcon.icon` / `Resources/AppIcon.icns`: `Scripts/app-icon/draw.ts` already imports `iconBody` from BearingKind's `render.ts` (which uses `penBody` after Section 2).

## Tasks

1. Add `Scripts/pen-icons/package.json` with `pen-icons@^0.1.0`, `lucide-static`, and `@tabler/icons`, plus `Scripts/pen-icons/pen-icons.config.ts` (`style: "pen"`, locked `seed: "mailtray"`, `out: { dir: "./generated-svg", targets: ["svg"] }`). Keep every script that imports `pen-icons` inside `Scripts/pen-icons/` (or put `package.json` at repo root, excluded from SwiftPM targets) so Node/Bun module resolution always finds `pen-icons`.
2. Generate a side-by-side HTML comparison sheet (current 44 SVGs in `Sources/ClientApp/Resources/Icons/` vs `pen-icons` drawings at 14, 16, and 20 px on light and dark) and get owner sign-off (tune seed/overrides with `pen-icons tune`).
3. Replace `Scripts/export-icons.mjs` with a sync script under `Scripts/pen-icons/` that runs `pen-icons generate`, reads `Scripts/pen-icons/generated-svg/svg/<pack>/<name>.svg`, writes the 44 SVGs into `Sources/ClientApp/Resources/Icons/<PenIconID>.svg`, checks that the set matches every case of `PenIconID` in `Sources/ClientApp/Theme/PenIcon.swift`, commits the full generated `NOTICE.md`, and bundles `NOTICE.md` inside the distributed `.app` via `Scripts/package-app.sh`.
4. Move `Scripts/menubar-mark.mjs` under `Scripts/pen-icons/` (updating `Scripts/make-icon.sh`), replace the `node:vm` + prototype HTML slice with a direct `penBody` call, and confirm `Scripts/make-icon.sh` reproduces `menubar-envelope.svg` byte-for-byte.
5. Verify: `--check` passes, `swift build` and `swift test` pass with zero JS runtime needed, `Scripts/package-app.sh` includes `NOTICE.md` in the `.app` bundle, and MailTray renders all 44 template icons crisply on light and dark macOS appearances. Review with Codex (`gpt-6.2-sol`).
