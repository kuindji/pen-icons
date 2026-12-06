# Section 5: Metro and Jest

**Start here.** Read the plugins spec's "Bundlers" (Metro, Jest, "Metro and
Jest edits"), and the plan index (Review Focus 2 and 4 are partly owned
here). Look up Metro's `resolver.resolveRequest` contract, its
`virtualModule` resolution (`resolver.unstable_allowVirtualModules`; see
`metro-resolver`'s `types.d.ts` and `metro/src/node-haste/DependencyGraph/ModuleResolution.js`
in the version you pin), and Jest's custom `resolver` contract. Both hosts
call the resolver synchronously; that is why Task 13 exists.

**Consumes:** `createIconServer`, `Served`, `IconLoadError` (Task 4);
`defaultCacheDir`, `writeCacheFileSync`, `cacheFileName` (Task 4);
`parseSpecifier`, `SpecifierError` (Task 2); `ModuleFormat` (Task 3); the
harness, `casesModule`, `project.json` `checks` (Task 9); plan 1's
`generate`, `GenerateReport`.

**Produces for later sections:** `pen-icons/metro`, `pen-icons/jest`.

---

### Task 13: Synchronous drawing

**Files:**
- Create: `src/plugin/sync.ts`, `src/plugin/sync-worker.ts` (the implementation), `src/plugin/sync-boot.ts` (the worker's entry)
- Test: `tests/plugin/sync.test.ts`

**Interfaces:**
- Produces:
  - `interface SyncOptions { root: string; config?: string; cacheDir?: string }`.
  - `type SyncResult = { ok: true; code: string } | { ok: true; asset: { name: string; source: string; licence: string } } | { ok: false; error: string }` — the served module, or (for `svg` with `url`) the asset as `Served` carries it; `error` the `IconLoadError`/`SpecifierError` message.
  - `function loadSync(opts: SyncOptions, specifier: string, parsed: ParsedImport, format: ModuleFormat): SyncResult`.
  - `function generateSync(opts: SyncOptions, check: boolean, declaration: "write" | "check" | "skip"): GenerateReport` (the policy passed through to `generate`; a worker failure — bootstrap, transport, exit or timeout — is thrown as an `Error` with the worker's message, while `loadSync` returns `{ ok: false, error }` for the same failures).
  - `const SYNC_TIMEOUT_MS = 60_000`.
- Mechanism: one worker thread per process and per `SyncOptions`, started on first use, holding one `IconServer` created with `revalidate: false` (a snapshot: every request in the process sees the same config and drawings, so one Metro graph never gets two sources for one virtual path). A request goes to the worker over a dedicated `MessageChannel` port; the caller then blocks in `Atomics.wait` on a shared `Int32Array` cell, which the worker sets and `Atomics.notify`s *after* posting its reply; the caller reads the reply with `receiveMessageOnPort` (no event loop needed). The wait is bounded by `SYNC_TIMEOUT_MS`; the worker starts from `sync-boot.ts`, a few lines with no imports of ours that install the reply and failure signalling first and then `await import()` the implementation inside `try`, so a failure while loading the implementation (or any later uncaught error, or `process.exit`) is posted as an error reply and signalled through the cell. A timeout gets its own message (`the Pen Icons worker did not answer within 60 s`). On those failures the worker is terminated and discarded, and the cause is reported (`loadSync` returns `{ ok: false, error }`, `generateSync` throws; both tested with a worker that exits); the next call starts a new worker. The worker is `unref`'d.
- The worker never sees file changes: a new process (Metro or Jest restart) is the only way a config edit takes effect (owner, 2026-12-06).
- Worker path: the worker is started from `sync-boot.ts` (`.js` when built), found beside the module as `src/config/load.ts` finds `load-worker`; the boot loads `sync-worker`. Only bootstrap, transport, exit and timeout failures discard the worker; an ordinary icon error (a missing icon, a bad SVG) is a normal `{ ok: false }` reply and keeps the snapshot.

- [ ] **Step 1: Write failing tests** (temp project as in Task 4):
  - `loadSync(…, "pen-icons/react/lucide/calendar", …, "cjs")` → `{ ok: true, code }` equal to `server.load(…, "cjs")`'s code for the same config.
  - 40 distinct Lucide icons in a row take under 3 s in total (the config loads once).
  - `calender` → `{ ok: false }` with the server's message.
  - two failure hooks (env vars read by `sync-boot.ts`): the implementation fails to load (the boot imports a path that throws) → `{ ok: false }` naming the load error; the worker calls `process.exit(1)` on its first request → `{ ok: false }` naming the exit. Both well within `SYNC_TIMEOUT_MS`; the next call succeeds with a fresh worker. Run both under Node as well as Bun (spawn Node on a small script importing the built module).
  - `svg/lucide/calendar?url` → the asset variant, equal to `server.load`'s.
  - editing the seed (or a custom SVG) and calling again in the same process returns the old code (the snapshot); a new process returns the new drawing.
  - `generateSync(opts, true, "check")` on a stale `out.dir` reports the differing paths without writing.
- [ ] **Step 2: Run** `bun test ./tests/plugin/sync.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `sync.ts` and `sync-worker.ts`.
- [ ] **Step 4: Run** the file, then `bun run test && bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: synchronous drawing for Metro and Jest`.

### Task 14: Metro

**Files:**
- Create: `src/metro.ts`, `tests/projects/metro-bare/` (bare Metro of the version Expo's SDK pins, with `@react-native/metro-config`, `metro.config.js` wrapped by `withPenIcons`, an `index.js` importing the same icons, `bundle-check.mjs` using `Metro.runBuild`), `tests/projects/metro/` (`package.json` with Expo's current SDK and the `react-native`/`react-native-svg` it pairs with, lockfile, `metro.config.js` (CommonJS, `expo/metro-config`'s `getDefaultConfig` wrapped by `withPenIcons`), `app.json`, `index.js`, `App.js` rendering `casesModule("esm", { raw: true, target: "react-native", url: false })`'s icons, `project.json`, `bundle-check.mjs`)
- Modify: `package.json` (`exports["./metro"]`, `metro` optional peer)

**Interfaces:**
- Produces: `function withPenIcons<T extends { projectRoot?: string; resolver?: { resolveRequest?: unknown; unstable_allowVirtualModules?: boolean } }>(config: T, options?: { config?: string; generate?: boolean | "check" }): T` — returns a config with `resolver.unstable_allowVirtualModules: true` and a `resolver.resolveRequest` that handles our specifiers and passes every other request to the config's own `resolveRequest` if it had one, else `context.resolveRequest`. Ours: `loadSync(…, "esm")` → `{ type: "virtualModule", virtualPath, source }`, where `virtualPath` is `<projectRoot>/node_modules/pen-icons/.virtual/<moduleKey>.js` (one per specifier; both prefixes share it; relative imports never occur in our modules). A failing icon → a thrown resolution error carrying the message (Metro fails the bundle with it; a module that throws at runtime would let the export succeed). `?url` → an error saying Metro has no URL for an SVG and to import the markup instead. `root` is `config.projectRoot` (else `process.cwd()`). `generate` runs `generateSync` once inside `withPenIcons` with declaration `"skip"` (`true`) or `"check"` (`"check"`); Metro never writes the declaration (its users run `pen-icons types`), so no dev/export phase detection is needed. It throws with `generate`'s messages on any failure and, in check mode, on any of `changed`, `removed` or `declaration.changed` (naming the paths).
- Barrel modules re-export from `pen-icons/react-native/…` specifiers, which come back through the resolver.

Run Expo commands with `EXPO_OFFLINE=1` (no network lookups); the test never starts a simulator.

- [ ] **Step 1: Spike (before code):** in both projects, return one hand-written `virtualModule` from a throwaway `resolveRequest` and check that the production bundle (`Metro.runBuild` for bare Metro; `npx expo export --platform ios --no-bytecode` for Expo) contains it, and that a dev server (`npx expo start`, then fetching the iOS bundle URL once) serves it. Record the Metro versions and the results in `handoff.md`. If either rejects virtual modules, stop and ask the owner.
- [ ] **Step 2: Write `bundle-check.mjs`** for both projects (run through `checks`; Metro output cannot run in Node, so `project.json` has `"outDir": null, "results": null`). Bare Metro: `Metro.runBuild` (production, minified) contains the licence comment, the calendar's React Native drawing bundled once (Task 9's count rule), and the `ring` drawing; `calender` and `?url` fail with their messages. Expo: `npx expo export --platform ios --no-bytecode` (production, minified JavaScript, so comments are inspectable) succeeds; the bundle contains the `lucide` licence comment, the calendar bundled once (Task 9's count rule), and the `ring` drawing; a copy of `App.js` importing `pen-icons/react-native/lucide/calender` fails the export with the `IconLoadError` message; one importing `pen-icons/svg/lucide/calendar?url` fails with the Metro `?url` message. If Metro's minifier drops `/*!` comments, record it in `handoff.md` for the README (Task 20).
- [ ] **Step 2b: Mode B on Metro** (bare project): `generate: true` with an absent declaration writes `out.dir` and no declaration; `generate: "check"` with current outputs and a stale declaration makes `withPenIcons` throw naming the declaration.
- [ ] **Step 3: Restart semantics** (Review Focus 2), in both projects: build, edit the seed, build again in a new process without clearing Metro's cache → record whether the bundle has the new drawing; with the cache cleared (`--clear`, or `resetCache: true`) → the new drawing (asserted). The README states the observed behaviour.
- [ ] **Step 4: Implement `src/metro.ts`** until `PROJECTS=1 PROJECT=metro-bare` and `PROJECT=metro` pass.
- [ ] **Step 5: Commit** `feat: pen-icons/metro`.

### Task 15: Jest

**Files:**
- Create: `src/jest.cts` (compiled by `tsc` to `dist/jest.cjs`, so `require("pen-icons/jest")` returns the resolver function itself; it reaches the ESM implementation in `src/plugin/` through `require(esm)`), `tests/projects/jest/` (`package.json` with Jest's current major and its default `babel-jest`, lockfile, `jest.config.js` (CommonJS, `resolver: "pen-icons/jest"`), `jest.wrapped.config.js` (`resolver: "<rootDir>/pen-icons-resolver.cjs"`), `pen-icons-resolver.cjs` (`module.exports = require("pen-icons/jest").createResolver({ next: require.resolve("./my-resolver.js") })`), `my-resolver.js`, `cases.jest.tmpl.cjs`, `jest-check.mjs`, `project.json`)
- Modify: `package.json` (`exports["./jest"]`: `types`, `require` → `dist/jest.cjs`, `import` → the same file; `jest` optional peer)

**Interfaces:**
- Produces: `export = resolver` in `src/jest.cts` (TypeScript emits `module.exports = resolver` and a declaration that keeps the callable type and its properties; `module.exports =` written by hand would emit an empty declaration) where `resolver(path: string, options: { rootDir: string; defaultResolver: (path: string, options: object) => string }): string`, with `resolver.sync = resolver` and `resolver.createResolver` — so Jest versions that unwrap `default`, read `sync`, or call the export directly all work. Ours → `loadSync({ root: process.cwd() }, …, "cjs")` (the spec's rule: Jest has no bundler root, and its `rootDir` may be `src`; tested with `rootDir: "src"` and the Pen Icons config beside `package.json`, including a custom icon) → the code written with `writeCacheFileSync(root, defaultCacheDir(root), code, "cjs")` → its path. A failing icon resolves to a cache file whose code throws the error message (Jest replaces resolver exceptions with "Cannot find module"). `?url` → the asset written as a `.svg` cache file and a CommonJS `urlModule` cache file exporting its absolute path (a string; builder's call, recorded), computed at runtime as `require("path").join(__dirname, "<hash>.svg")` so the module's bytes hold no checkout path (tested: two project roots produce byte-identical URL modules, each import pointing at its own SVG). `createResolver(opts?: { config?: string; cacheDir?: string; next?: string | JestResolver }): JestResolver` (`cacheDir`, resolved against `process.cwd()`, replaces `defaultCacheDir`; tested with a non-default directory) — `next` (an absolute path, or a resolver function) replaces the default resolver for other requests. Jest's `resolver` option is a module path, so a project wanting `createResolver` points Jest at its own small file that exports the result (as `pen-icons-resolver.cjs` above).

- [ ] **Step 1: Create the project:** the test file (from `cases.jest.tmpl.cjs`, requiring `./src/cases.cjs`, the `casesModule("cjs")` output, so no `.mjs` reaches Jest's default transform) writes `results()` to `jest-results.json`; `project.json` `{ "outDir": null, "notice": false, "url": false, "templates": { "cases.jest.tmpl.cjs": "cases.test.cjs" }, "results": [{ "source": "jest-results.json", "cases": "full", "run": "bunx jest" }], "checks": ["jest-check.mjs"] }`; the harness compares it; the test itself asserts that `url` is a string naming an existing file whose bytes equal the expected asset.
- [ ] **Step 2: Add the failure and wrapping cases:** a second test requiring `pen-icons/react/lucide/calender` fails with the `IconLoadError` message (not "Cannot find module"); `jest --config jest.wrapped.config.js` (through `pen-icons-resolver.cjs`; `my-resolver.js` maps `@app/x` to `./src/x.js`) resolves both an `@app/x` import and the icons. Both failure and wrapper tests are templates that `jest-check.mjs` materializes and runs, not the harness.
- [ ] **Step 3: Write `jest-check.mjs`** (it also runs Step 2's cases): run Jest, edit the seed, run Jest again (new process, no `--clearCache`) → `jest-results.json` `calendar` equals `expected-seed2.json` (record if `--clearCache` turns out to be needed, and assert with it).
- [ ] **Step 4: Run** `PROJECTS=1 PROJECT=jest bun test ./tests/projects.test.ts`. Expected: FAIL, then PASS once `src/jest.ts` works.
- [ ] **Step 5: Run** `bun run test && bun run typecheck`. Expected: PASS.
- [ ] **Step 6: Commit** `feat: pen-icons/jest`.
