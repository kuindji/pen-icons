# Plan 2 handoff log

One entry per finished section, newest last. Five lines at most each: what
landed, the last commit, and anything the next section must know that its
own file does not say.

<!-- Section entries go below. -->

**Section 1** (6074c7b, 11bcff2, df30e76, review fixes facfc28): optional `icons`/`out`, `types`, `findConfigFile`/`loadPluginConfig`/`declarationPath`, config `dependencies` (Node `registerHooks` from 22.15, else `register` posting straight to the loader; Bun `onResolve` plus `require.cache`; `_resolveFilename`), specifiers, served modules (`describeComponent` in `targets.ts` prints both the `.tsx` and the JS).
- `LoadedConfig`/`PluginConfig` also carry `notes` (print each once; `generate` does, `pen-icons types` and the plugins should). `inConfigFile(path, f)` names the file in post-load ConfigErrors. `NOTICE_NAME` is in `src/plugin/modules.ts`.
- Owner, 2026-12-07: `pen-icons/reactive` is claimed (diagnostic); `pen-icons/package.json` passes through.
- Known gaps: on Node < 22.15 the imports of a `require()`d ES module are not recorded; the pack reader follows a symlink inside `custom.dir` (plan 1 behaviour; the icon server may refuse it, owner's call); under Node a `.ts` config's default import of a `.json` file gets `{ default: … }` (plan 1 bug, Bun is right).

**Section 2** (d60ad74, 453cfad, 2e5c9bf, 25fddd5, review fixes 6ee6786): icon server (`src/plugin/server.ts`; one drawing per icon shared by every target/format; one barrel listing per config state; test hook `read`), cache folder, `WatchInputs`/`mergeWatch` in `src/plugin/watch.ts`, `packageLookup` (node_modules only; Bun alone resolves from its install cache), declaration file + `pen-icons types` (`writeTypes` takes `log` for config notes), `pen-icons notice`, exports/stubs/types (`tests/packed.ts` builds and packs once per process).
- A failed config is retried by each later `load` (its missing imports are not stamped); a dependency edited while the config evaluates forces one reload.
- No bundler entry exists yet: Task 8 writes the first `.cts` shim (`tsc` already emits `.cjs`/`.d.cts` from `src/**/*.cts`). Node 22.12 reports an error thrown inside `require(esm)` as uncaught, so require() smoke checks assert on exit code and stderr.
- Deviation: the plan's `noticeText` test named `tests/fixtures/golden/NOTICE.md`, a hand-written file; the test compares with generate's `NOTICE.md`. Open (owner's call): `applyOutputs` still allows a symlinked ancestor of `out.dir` (plan 1 rule), which mode B inherits.
