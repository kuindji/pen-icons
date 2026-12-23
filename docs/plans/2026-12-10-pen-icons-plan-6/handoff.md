# Plan 6 handoff log

One entry per finished section, newest last. Five lines at most each: what
landed, the last commit, and anything the next section must know that its own
file does not say.

Starting state (2026-12-10): plans 1 to 5 are closed; `pen-icons` is at
`2ed4dde` with all 12 styles, bundler plugins, web configurator, CLI `tune`,
and hover animation complete. Package name `pen-icons` is available on npm
(checked 2026-12-10). BearingKind's `render.ts` matches `penBody` at commit
`5fe4dc210` with 0 byte diffs across all 173 exported icons, 39 marks/stories/
illustrations, 519 light-pen renders, and MailTray's 43 prototype icons.

<!-- Section entries go below. -->

**Section 1 (Tasks 1–4, pre-release prep), done 2026-12-10; Task 5 (publish) awaits the owner.** Landed: `penBody`, `ICON_PEN`, and `Pen` exported from `src/index.ts` (with `hatch.sp` finite-positive guard when hatching is active, tested in browser VM and unit tests); configurator `showIntro` fires right after `/api/initial` only when `!initial.canSave` (local `pen-icons tune` skips it); `Config` download button restored (guards stray overrides; uses `POST api/config-text` under local `tune` to keep `out.dir`/`types`/format); `package.json` set to `0.1.0` with `"private"` removed, `bugs`, `keywords`, `prepublishOnly`, and `chmod 0o755` on `dist/cli/bin.js`; README updated and `Unreleased` banner removed.
Codex (`gpt-6.2-sol`) review of both the diff and Plan 6: all 10 findings (3 blocking in Plan 6, 5 medium, 2 minor) verified and fixed.
Remaining in Section 1 (owner, tomorrow): run `npm publish`, `git tag v0.1.0 && git push origin main v0.1.0`, `bun run site:deploy`, and smoke-test `npx pen-icons@0.1.0 --version` + `npx pen-icons@0.1.0 tune --no-open`. Then proceed to Sections 2 and 4.

**Section 1, publish, done 2026-12-23 by the owner.** `pen-icons@0.1.0` is on npm, identical to a pack of `538fc1d`. Not seen done: the `v0.1.0` tag, `site:deploy` and the `npx` smoke test.

**Section 2 (BearingKind renderer, Rookshade pilot), done 2026-12-23.** BearingKind/main `28abda6e9` (local, not pushed): `render.ts` draws through `penBody`; `pen-icons` is pinned to `0.1.0` (the repo pins exact versions). 222 drawings × 8 pens × 2 seeds are byte-equal; Rookshade's app files did not change.
Codex (`gpt-6.2-sol`): two findings. Fixed: importing `pen-icons` in browser code adds about 75 KiB gzipped, so the site's story addresses moved to `stories/files.ts` and `build.test.ts` guards it. Left: a seed with an emoji draws differently from the old renderer; no seed has one.
For Sections 3, 5 and 6: keep `render.ts` and `pen-icons` out of anything a browser or app bundles. Known failures that are not ours: `artwork > is current` (`cards/rookshade.png`) and `themes.css > is current`. Under load, 5 s test limits fail; rerun with `--timeout=120000`.

**Section 3 (BST, Journal), closed 2026-12-23 without a redraw: owner decision.** The owner compared 61 pack redraws with the current drawings side by side and kept ours ("ours are better"). BST, Journal and Rookshade already draw through `penBody` since Section 2, so no app changes. No `pen-icons.config.ts`, `lucide-static` or `NOTICE.md` in BearingKind.
If a redraw comes up again: Lucide's `flip-horizontal-2` now mirrors top to bottom (use `flip-vertical-2`), and stars, play, pause, record and contrast need `tabler-filled` with `hatch: "none"`.

**Section 4 (Taskflow), done 2026-12-23.** taskflow `bac7f7d0` (local, not pushed): `pen-icons` pinned to `0.1.0` from npm, `packages/ui/vendor/` gone; all 65 drawings byte-equal; build emits `pen-icons-NOTICE.md`. UI tests fail in bulk with or without the change (files interfere); run file by file, all 211 pass.

**Icon picks (Sections 4, 5 and 6), 2026-12-23: owner decision, per icon.** The list is in `icon-picks.md`. BearingKind/main `61e085f3f` (`d8b104399` before a rebase): `pack/` holds the 40 Lucide and Tabler icons picked for TaskTray and MailTray, byte-equal to what the owner saw, with `NOTICE.md`; `source/pen-icons.config.ts` draws them, `source/mailtray-uses.ts` is MailTray's list. 11 `tasktray/` drawings are gone; no other drawing changed.
Taskflow `bb2915e9` (local): nine icons are back on the BearingKind drawings. `6923ceb2` adds Lucide's licence to the mobile app, which already drew one Lucide icon.
TaskTray `e08a825d` and MailTray `eb462432` (local): each repo's `Scripts/pen-icons/sync.ts` copies from BearingKind and `--check` guards it; the licences ship in the apps. MailTray keeps seven prototype icons (`own.mjs`). TaskTray's `edit` is now about 1.35 times the SF pencil it replaced.
Under heavy load, TaskTray's `testHeaderAndCKeysShareOneCopyFeedback` fails with the old icons too (it samples a 0.15 s fade). Many MailTray async tests time out in a full run under that load; those passed in smaller runs.
Codex (`gpt-6.2-sol`): picks match the list; six findings. Five fixed or answered in the commits. Open, not ours: the website's `mailtray-assets` stops because MailTray removed the themes `default-light` and `tf-gruvbox-dark`, which the site still lists. Its icons were refreshed with the older `themes.json`.

**UsageTray and Taskflow mobile, done 2026-12-23.** usage-tray `3936b67`: `pen-refresh.pdf` and the licence notice are copied from TaskTray, so recopy them when TaskTray's change. taskflow `6667bdd8`: 14 mobile icons are drawn from Lucide as on desktop, and a test keeps the two lists from drifting. All Plan 6 commits are pushed. Lightpen's interface still uses SF Symbols; the owner said not to touch it yet.
