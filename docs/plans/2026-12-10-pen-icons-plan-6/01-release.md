# Section 1: Release prep and npm publish

**Repo:** `/Users/kuindji/Projects/@kuindji/pen-icons`

## Goal

Ship `pen-icons@0.1.0` to npm with everything needed by both public users and BearingKind's six apps: the `penBody` low-level export, local CLI `pen-icons tune` without the website intro modal, the restored Config download button on the configurator, clean package metadata, and a redeployed hosted site.

## Tasks

### Task 1: Export `penBody`, `ICON_PEN`, and `Pen` from the core
- Export `ICON_PEN`, `type Pen`, and `penBody` from `src/index.ts`.
- Guard `hatchFor` in `src/styles/pen/render.ts` so non-finite or non-positive `pen.hatch.sp` throws `RangeError` when hatching is active (instead of looping forever), while `hatch.frac: 0` still disables hatching.
- Verify browser-sandbox portability in `tests/package.test.ts` (calling `penBody` with `ICON_PEN` and `lineScale` inside the bare VM where non-portable `Math.*` throws).
- Import `penBody` and `ICON_PEN` through `src/index.ts` in `tests/styles/pen/render.test.ts` and test the `hatch.sp` guard.
- Document `penBody`, `ICON_PEN`, `Pen`, and `hatch.frac: 0` in `README.md` under "Using the library".

### Task 2: Configurator ready for CLI `tune` and npm release
- In `configurator/src/main.ts`, show `intro-dialog` right after `/api/initial` resolves (once per startup) gated by `if (!initial.canSave)` so local `pen-icons tune` sessions skip the public website's first-visit licence modal while the hosted site does not wait on `/api/packs` or `/api/sets`.
- Restore the `Config` download button (`hooks.downloadConfig()`) in `configurator/src/outputs-panel.ts` and `configurator/src/main.ts` (removed in `2ed4dde` while unpublished), blocking it when stray overrides exist and using `POST api/config-text` under local `tune` so `out.dir`, `types`, and file format stay intact.
- Update `README.md` "Tuning in the browser" to mention downloading `pen-icons.config.ts`.

### Task 3: Package metadata and executable CLI bin
- In `package.json`: set `"version": "0.1.0"`, remove `"private": true`, add `"bugs"` and `"keywords"`, and add `"prepublishOnly": "rm -rf dist && bun run build"`.
- In `scripts/build-static.ts`: `chmodSync(join(repo, "dist/cli/bin.js"), 0o755)` so the CLI binary is executable in the built package.
- In `README.md`: remove the `> **Unreleased.**` banner.

### Task 4: Verification gate (before publish)
- Run a clean build matching `prepublishOnly`: `rm -rf dist && bun run build && bun run typecheck && bun run test && bun run site` (note: `prepublishOnly` requires `bun` on `PATH` when running `npm publish`).
- Pack from the clean build (`npm pack`) and confirm `pen-icons-0.1.0.tgz` contains only `dist/`, `README.md`, `LICENSE`, and `package.json` (no test fixtures, sample sheets, or third-party pack SVGs).
- Install the packed tarball in a temp folder and invoke `./node_modules/.bin/pen-icons --version` directly on a Node-only `PATH` (verifying the shebang, executable mode, and `0.1.0` output), alongside `tests/tune/packed.test.ts`.
- Run Codex review (`gpt-6.2-sol`) on the pre-release diff and fix confirmed findings.

### Task 5: Publish (owner action)
1. Confirm `git status` is clean on `main` and pushed to `origin/main`.
2. Run `npm publish` (triggers `prepublishOnly` build and publishes `pen-icons@0.1.0`).
3. Tag the release: `git tag v0.1.0 && git push origin v0.1.0`.
4. Redeploy the hosted configurator with the restored Config button: `bun run site:deploy`.
5. Smoke test in a temp folder: `npx pen-icons@0.1.0 --version` and `npx pen-icons@0.1.0 tune --no-open`.
