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
