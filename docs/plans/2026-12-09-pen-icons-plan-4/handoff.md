# Plan 4 handoff log

One entry per finished section, newest last. Five lines at most each: what
landed, the last commit, and anything the next section must know that its
own file does not say (a renamed route, a helper's real signature, a
deviation the owner approved).

Starting state (2026-12-09): plan 3 closed at `ae28d1f`; the configurator
spec and roadmap change at `24f08b8`. Stamp, Pixelate, Wind and Brush's
re-sign await the owner's review (sheets in the repo root); their iPhone
checks are pending (simulator check passed, `c3ae0e8`).

<!-- Section entries go below. -->

**Section 1 (core additions), done 2026-12-09, last code commit `7190e06`.** Landed: `src/config/source.ts` (`configFormatOf`, `withTuned`, `configSource`), `src/config/hash.ts`, `src/zip.ts`, `src/generate/clashes.ts`, `src/tune-protocol.ts`, `DrawRequest.onWork`, `tunePayload` without icons; all exported from `src/index.ts` and called in the browser-sandbox test. `tests/stub-package.ts` has `stubPenIcons(dir)` for Task 4.
Real signatures and behaviour: `outputClashes(wanted, { targets, sizes, components })`; `MAX_NAME_BYTES` moved to `clashes.ts` (`write.ts` re-exports it). `withTuned` resolves the payload by the config's rules, keeps empty pack lists, and throws `ConfigError("custom.dir")` for custom icons without `customDir`. The validators accept a lowercase-hex revision only (it is always `sha256Hex` output), reject unknown keys, and report payload errors as `payload.<path>`.
The zip's central entries say "made by Unix" (mode 0644), because macOS `unzip` ignores the UTF-8 flag and would rename `ü` under an MS-DOS host. `zipSize(lengths)` in `src/zip.ts` (not exported from the core) is the preflight.
Codex review: fixed four of six findings. Left as is: uppercase revisions (the server compares its own lowercase digest) and `-0` in settings (JSON, and so the page's payload, cannot carry it, and normalizing it would touch drawing inputs).

**Section 2 (API, `tune` server, dev bench), done 2026-12-09, last code commit `6346266`.** Landed: `src/tune/{api,project,guard,server}.ts` (exported from `src/node.ts`, plus `ApiError`, `MAX_BODY`), `pen-icons tune [--config] [--port] [--no-open]`, `configurator/{dev,dev-context,build-worker}.ts`, placeholder `index.html`, `src/main.ts`, `src/worker.ts`, `src/bundle-worker.ts`; `tests/raw-http.ts` (`raw(port, path, headers, method, body)`) for server tests.
Wire details for the page: error responses are `text/plain` messages; `config-text` answers 409 when the config changed and 400 for custom icons without `custom.dir`; `save` always answers a `SaveResult` JSON body, with status 200 (ok), 409 (`changed`) or 400 (`invalid`). The token arrives as `?t=` and goes back in `X-Pen-Icons-Token`; the bench without `--project` needs none. `devContext.configText` works (a new `.ts` over the bench's config, revision `""`); its `save` is refused.
Deviation: `ProjectHooks` gained a third test-only hook, `checkedPass` (inside each checked load). The bench keeps its context and token on `globalThis` across `bun --hot` reloads. README still describes the old `tune --url` (Task 18 rewrites it).
Codex review: fixed 9 of 10 findings. Left: on Node 22.14 a CommonJS config that `require()`s an ESM helper can miss that helper's own imports in `LoadedConfig.dependencies` (a gap in the existing loader). The revision's values part still catches any change that reaches the values; a comment-only edit there goes unnoticed.

**Section 3 (page foundation), done 2026-12-09, last code commit `9be5bb4`.** Landed: `configurator/src/{state,fragment,draw-job,scheduler,worker,api,sets,grid,main}.ts` as Tasks 7–9 specify, plus `job-icons.ts` (fetch a job's SVGs; null when superseded) and `url-writer.ts` (fragment writes coalesced 250 ms, unchanged hashes skipped, refused writes ignored). The page works on the bench and on a `--project` bench (token kept on reload, changed-file banner, "Load from file").
Deviations (Codex review): `DrawReply` has a third variant `{ id, channel, ack: true }`, sent by the worker as it takes a job; the scheduler posts a channel's next job only after the previous one's ack, and `begin` drops an unposted job (so the worker holds at most one job per channel). `Drawn` (`Extract<DrawReply, { key }>`) lives in `draw-job.ts`; `drawOne` returns it. `renderGrid` takes two extra arguments, `latest` (dims cells drawn by an older job) and `focus` (marks the cell); cells are kept by key, so a reply redraws one cell. Hand-edited fragments are re-read on `hashchange` (banner and unknown-set notice rechecked).
For Section 4: `main.ts` has no panel yet; a setting change should set `state.payload` and call `update(true)` (which redraws through the cached SVGs). Focus is already fetched and drawn by key when off-page; Task 11 only needs to show it. The page's CSS is a minimal inline `<style>` in `index.html` (Section 6 replaces it).
Codex review: fixed all 8 findings (fetch race, fragment `{toString:null}` throw, worker inbox, history quota, banner on hash edit, `.band[hidden]`, unknown set, search box sync). One full-suite run showed an unnamed 5 s hook timeout that two reruns did not reproduce.
