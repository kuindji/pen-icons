# Section 2: API, `tune` server, dev server

**Start here.** Read the configurator spec ("Icon sources", "`pen-icons
tune`"), handoff.md, and Section 1's Interfaces blocks (`src/tune-protocol.ts`,
`configSource`, `withTuned`, `sha256Hex`). Code to read first:
`src/cli/main.ts` (`runTune`, `MainOptions`, `ALLOWED`), `src/config/load.ts`
(`findConfigFile`, `loadConfig`, `LoadedConfig.baseDir` and `dependencies`),
`src/packs/index.ts` (`openPack`, `Pack`, `PackError`),
`tests/cli.test.ts` (the `tune` tests), `scripts/fixture.ts`,
`samples/*.json`.

`src/tune/` is Node-only (reached from the CLI and `pen-icons/node`, never
from `src/index.ts`).

---

### Task 4: The API over a context

**Files:**
- Create: `src/tune/api.ts`, `src/tune/project.ts`
- Test: `tests/tune/api.test.ts`

**Interfaces:**
- Consumes: Section 1's protocol types, `configSource`, `withTuned`, `configFormatOf`, `sha256Hex`, `findConfigFile`, `loadConfig`, `openPack`.
- Produces:
  ```ts
  interface TuneContext {
      initial(): Promise<TuneInitial>;   // loads the config file again on every call
      packs(): Promise<PackInfo[]>;
      sets(): Promise<IconSet[]>;
      svg(pack: PackId, name: string): Promise<string>;
      configText(req: ConfigTextRequest): Promise<ConfigText>;
      save(req: SaveRequest): Promise<SaveResult>;
      done?(): void;
  }
  interface ApiResponse { status: number; type: string; body: string }
  function handleApi(ctx: TuneContext, method: string, path: string, body: string): Promise<ApiResponse>;
  function projectContext(cwd: string, configFile?: string, hooks?: { beforeCommit?(): Promise<void>; afterCommit?(): Promise<void> }): Promise<TuneContext>; // hooks: tests only
  ```
  Routes: `GET /api/initial`, `GET /api/packs`, `GET /api/sets`, `GET /api/svg/<pack>/<name>` (`image/svg+xml`), `POST /api/config-text`, `POST /api/save` (JSON in and out), `POST /api/done` (204, no body; calls `ctx.done` when set). Unknown path 404, wrong method 405, a body `validateConfigTextRequest` / `validateSaveRequest` rejects 400 with the message, an unknown pack or a name failing `ICON_NAME` 404, `PackError` `missing-icon` 404, any other error 500 with its message.

`projectContext` rules:
- Discovery: `findConfigFile(cwd, configFile)`. No file found and none named: the defaults (`resolveConfig({})`), `file: null`. A named file that is missing, or a file that fails to load, rejects (the CLI reports it and exits 1 before serving). Packs and `custom.dir` resolve from the loaded config's `baseDir`.
- `packs()`: each of `lucide`, `tabler`, `tabler-filled` (a pack whose package is not installed is listed with `names: []` and `error` naming the install command, as `generate` words it), and `custom` when `custom.dir` is set; a pack whose `openPack` or `list()` fails (a missing custom folder, a bad file name) is listed with `names: []` and `error` set, and the editor still starts (explicitly listed icons of it can still be tried by `svg`). `sets()` expands `"*"` from these listings (a failed pack contributes nothing). Opened `Pack` handles are kept per context and reopened when `initial()` loads the config again. Custom SVGs are read as `generate` reads them (`Pack.read`, symlinks included: same policy, no new rule).
- `initial()`: `custom` from the config (`[]` when none), `customDir` (`null` when unset), `targets` the config's `out.targets` or `["svg"]`, `canSave: true`, `generator` `pen-icons@${PACKAGE_VERSION}`.
- `sets()`: one set `{ id: "config", label: "This config" }` of the config's icons, a `"*"` pack expanded to its names.
- Loading with a revision: a first load discovers the dependency paths; then a checked pass reads the config's and those dependencies' bytes, loads again, and reads them again: the dependency path set must be the same and every byte unchanged, else repeat from discovery (at most three times, then reject with "the config kept changing while loading"). The revision and the values come from the same checked pass. The revision (Task 3) is recomputed this way on every `initial`, `configText` and `save`; a request whose `revision` differs gets `{ ok: false, reason: "changed" }` (`configText` rejects with that message, 409). This catches edits to the config and to any file it imports, before the preview and between preview and confirmation.
- A request selecting custom icons when the config has no `custom.dir` is `invalid` (400), before any text is made.
- `configText`: `configSource(withTuned(current, payload, custom), format)` with the file's format (`ts` for a new file); `old` the file's text or null; `replaces` true when the file is not exactly `configSource(current, format)`.
- `save`, one at a time (a promise chain: a second save waits for the first), in this order, writing nothing before step 4:
  1. A config path that is a symlink (`lstat`) is `invalid` ("the config file is a symlink; save it by hand").
  2. Recompute the revision; it must equal `req.revision`, and `configText(req).text` must equal `req.text`; else `changed`.
  3. Stage: write `req.text` to a new temp file in the config's folder (`wx`, mode `0o600`, then `fsync`); it stays `0o600` until step 6.
  4. Back up (existing config only): write the old bytes (those the revision covered) to the first free name of `<file>.bak`, `<file>.bak-2`, `<file>.bak-3`, … with `wx` and mode `0o600`, so no existing file is ever replaced and the backup is never more readable than needed.
  5. `await hooks.beforeCommit?.()`, then recompute the revision once more and `lstat` the config again; if the revision changed or it became a symlink, remove the temp file and the backup just made, return `changed`; else `chmod` the temp file to the config's current permission bits (from that `lstat`).
  6. Commit: `rename` the temp file over the config; a new config is published with `link(temp, config)` (fails if one appeared: remove the temp file, return `changed`), then the temp file is removed. The `rename` or `link` is the commit point.
  Any error before the commit point removes the temp file and step 4's backup before rejecting. After it, nothing is removed: the backup is kept, and a failure reading the new revision (`await hooks.afterCommit?.()` lets a test throw there) returns `ok: true` with `revision: null`. The window between step 5 and step 6 against an editor that writes the file at that instant remains; the README says so (Task 18).
  Returns the config's and the backup's paths and the new revision (`SaveResult`'s `revision`).

- [ ] **Step 1: Write failing tests** (temp project whose packs resolve from this repo's `node_modules`, as `tests/generate/run.test.ts` sets one up, with Task 1's `stubPenIcons(dir)` so written `.ts` configs load): `GET /api/initial` of a `.json` config returns its payload, `file.format` `"json"` and a 64-hex revision; `GET /api/packs` lists `lucide` with `names` containing `calendar`; `GET /api/svg/lucide/calendar` equals the installed file; `/api/svg/lucide/..%2Fx` and `/api/svg/nope/x` are 404; `PUT /api/save` is 405; a save with the right `revision` and `text` writes that text, leaves `.bak` equal to the old file, and `initial()` afterwards reports a new revision; with a regular `.bak` already there, it stays byte-identical and the backup goes to `.bak-2`; a stale `revision` returns `changed` and leaves the folder unchanged (no temp file, no new backup); a `text` that differs from what `config-text` gives returns `changed`; a `.ts` config importing its seed from `./seed.ts`: changing `seed.ts` before `config-text` makes it 409, and changing it between `config-text` and `save` makes the save `changed`; a `beforeCommit` hook that edits the config: `changed`, the edit survives, no temp file or new backup is left; a `beforeCommit` hook that throws on a project without a config: no config file and no temp file remain; two saves started together with the same revision: one `ok`, one `changed`; a config that is a symlink: `invalid`, nothing written; a `0o600` config stays `0o600` after a save and its backup is `0o600` (under umask `0o022`); a hook that edits `seed.ts` during the checked pass: `initial()` repeats and returns the **new** seed with a revision covering it; a config whose seed comes from a package under its `node_modules` (absent from `LoadedConfig.dependencies`, which the test asserts): changing that package's file changes the revision through the resolved values; a `beforeCommit` hook that `chmod`s the config to `0o600` (from `0o644`): the published file is `0o600`; an `afterCommit` hook that throws: `ok: true`, `revision: null`, the new text in place and the backup byte-identical to the old file; `custom: "*"` with a missing custom folder: `packs()` lists `custom` with `error`, `sets()` resolves, `initial()` resolves; selecting custom icons without `custom.dir`: 400; a custom folder holding `my logo.svg`: `packs()` lists `custom` with `error` set and the other packs normally; a project with no config: `initial().file === null`, save with `revision: ""` creates `pen-icons.config.ts` that loads back, and a second such save returns `changed`; `projectContext(cwd, "missing.ts")` rejects; `replaces` is true for a `.ts` config with a `// comment` and false right after a save; `POST /api/done` is 204 with an empty body and calls `done`.
- [ ] **Step 2: Run** `bun test ./tests/tune/api.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `api.ts` (routing and validation only) and `project.ts`.
- [ ] **Step 4: Run** `bun test ./tests/tune && bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: the tune API over a project`.

### Task 5: The guard, the `tune` server and command

**Files:**
- Create: `src/tune/guard.ts`, `src/tune/server.ts`
- Modify: `src/cli/main.ts` (`runTune`, usage, `ALLOWED`, `OPTIONS`), `src/node.ts` (export `startTuneServer`, `projectContext`, `handleApi`, `checkRequest` and their types)
- Test: `tests/tune/server.test.ts`, `tests/cli.test.ts`

**Interfaces:**
- Consumes: Task 4.
- Produces:
  ```ts
  // guard.ts: one rule for every server that can read a project (tune, and the dev bench with --project)
  function newToken(): string; // 32 hex chars, crypto.randomBytes(16)
  function checkRequest(o: { host: string | undefined; path: string; token: string | undefined; port: number; expected: string | null }): 200 | 403;
  // 403 when host is not `127.0.0.1:<port>` or `localhost:<port>`; for /api/* also when expected is a string and token !== expected
  // (expected null: host-only mode, used by the dev bench without --project)

  interface TuneServerOptions { ctx: TuneContext; staticDir: string; port?: number; token?: string }
  interface TuneServer { url: string; address: string; port: number; token: string; done: Promise<void>; close(): Promise<void> }
  function startTuneServer(o: TuneServerOptions): Promise<TuneServer>; // url = `http://127.0.0.1:${port}/?t=${token}`
  ```
  `done` resolves on `POST /api/done`, on `close()`, or when the CLI's SIGINT handler calls `close()`; `close()` is idempotent and resolves once the listener has stopped. `MainOptions.onTuneServer?: (s: TuneServer) => void` (tests use it to stop the server).

Server rules: `node:http` on `127.0.0.1`, `port` default 0 (a free one); every request passes `checkRequest` (token header `X-Pen-Icons-Token`); `/api/*` goes to `handleApi` with the context's `done` wired to settle `done`; other paths are static files under `staticDir` (`/` is `index.html`; content type by extension: html, js, css, svg, json, ttf, woff2, txt, map), and a path whose real path is not inside `staticDir`'s real path is 404.

`pen-icons tune [--config <file>] [--port <n>] [--no-open]` (`--url` removed): `projectContext(cwd, config)` (a rejection prints the message, exit 1), start the server with `staticDir` = the package's `dist/configurator/` (`fileURLToPath(new URL("../configurator/", import.meta.url))` from the built CLI), print `encodeTuneUrl(initial.payload, server.url)` + `&r=<initial.file.revision>`, or `&r=` when there is no file (`initial` = `await ctx.initial()`), open it unless `--no-open`, install a SIGINT handler that calls `close()`, wait for `done`, and in `finally` remove the handler and `await server.close()` (the listener is stopped before `main` resolves), exit 0. Usage line: `Serve the configurator on this machine with this config; it offers to save the tuned config back.`

- [ ] **Step 1: Write failing tests:** `checkRequest` table (right host and token; `localhost:<port>`; foreign host; wrong port; `/api/x` without or with a wrong token; a static path without a token is allowed); server on a temp `staticDir` with an `index.html`: `GET /` 200 with that file; `GET /api/initial` without the token, with a wrong token, and with the right token but `Host: evil.example:<port>` are 403; with token and right host 200; a raw `http.request` with path `/../package.json` (not `fetch`, which normalises it) and a symlink inside `staticDir` pointing outside are 404; `server.address === "127.0.0.1"`; `POST /api/done` resolves `done`; `close()` twice resolves both times and settles `done`; CLI: `tune --no-open --port 0` in a temp project prints one URL on `127.0.0.1` whose fragment decodes (`decodeTuneFragment`) to `tunePayload` of the config, and `main()` resolves 0 after the test posts `/api/done` over HTTP (with the token; no test-side `close()`), after which a new connection to the port is refused; `tune --url x` is a usage error (exit 2, as other unknown options); `tune --config missing.ts` exits 1 without serving (update the existing bad-config `tune` test in `tests/cli.test.ts` to the new behaviour and exit code).
- [ ] **Step 2: Run** `bun test ./tests/tune/server.test.ts ./tests/cli.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the guard, the server and the command; remove the old remote-URL tests.
- [ ] **Step 4: Run** `bun run test && bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: pen-icons tune serves the configurator locally`.

### Task 6: The dev bench

**Files:**
- Create: `configurator/dev.ts`, `configurator/dev-context.ts`, `configurator/index.html` (placeholder: a `<pre>` filled by `configurator/src/main.ts` with `GET api/initial`'s JSON; Section 3 replaces it), `configurator/src/main.ts`, `configurator/src/worker.ts` (placeholder: answers any message with `{ ok: true }`; Section 3 replaces it), `configurator/build-worker.ts`
- Modify: `package.json` (`"configurator": "bun --hot configurator/dev.ts"`), `tsconfig.json` (`include` gains `configurator`)
- Test: `tests/configurator/dev-context.test.ts`, `tests/configurator/worker-build.test.ts`

**Interfaces:**
- Consumes: `handleApi`, `projectContext`, `checkRequest`, `newToken`, `FIXTURE_ICONS`, `FIXTURE_SEED`, `fixtureSvg`.
- Produces:
  - `devContext(repo: string): TuneContext` — `initial()`: Pen at its defaults, seed `FIXTURE_SEED`, sizes `[16, 24]`, the fixture's pack icons as the selection and its custom icons (`ring`, `crossing`) as `custom`, `customDir` `tests/fixtures/custom`, `targets: ["svg"]`, `file: null`, `canSave: false`, `generator` as in Task 4; `packs()`: the three packs from this repo's `node_modules` plus `custom` over `tests/fixtures/custom`; `sets()`: `fixture` (the fixture icons, in order), `sample-lucide`, `sample-tabler`, `sample-tabler-filled` (from `samples/*.json`); `save` returns `{ ok: false, reason: "invalid", message: "saving is off on the dev bench" }`.
  - **The worker URL contract, for every mode:** the page starts its drawing worker with `new Worker("worker.js", { type: "module" })` and its download worker with `new Worker("bundle-worker.js", { type: "module" })`, resolved against the page's URL. `buildWorkers(o: { minify: boolean }): Promise<{ files: Map<string, string>; inputs: string[] }>` (`configurator/build-worker.ts`) bundles `configurator/src/worker.ts` and `configurator/src/bundle-worker.ts` with `Bun.build({ target: "browser", format: "esm" })` and returns the two files by name and every source file the bundles read (from the build's metafile if Bun 1.4 offers one, else recorded by a build plugin); the dev bench serves them at `/worker.js` and `/bundle-worker.js`, built on each request, and Task 17 writes the same files to `dist/configurator/`. (Bun's HTML build does not emit a `new Worker(new URL(…))` entry; checked 2026-12-09.) `main.ts` does not accept HMR updates, so a change anywhere in its import graph, which includes every style through `src/index.ts`, reloads the page, and the reload starts fresh workers built from the new code.
  - `bun run configurator [-- --port <n>] [-- --project <dir>]`: `Bun.serve` on `127.0.0.1` (default port 5317) with `routes: { "/": index.html import, "/worker.js" and "/bundle-worker.js": buildWorkers, "/api/*": handleApi }`, `development: { hmr: true }`. The page's HTML and bundled assets carry no project data and are served as Bun serves them; `/api/*` and the worker routes pass `checkRequest` first: host-only (`expected: null`) without `--project` (the bench reads only this repo), token required with `--project` (`projectContext(dir)` instead of `devContext`; the token printed in the URL as `?t=`), exactly as `tune`. `POST /api/done` is 204 and changes nothing on the bench.

- [ ] **Step 1: Write failing tests:** `devContext(repo)`: `initial().payload.style === "pen"`, `sizes` `[16, 24]`, `custom` `["crossing", "ring"]`; `sets()` ids in the order above, `sample-lucide` has `samples/lucide.json`'s length; `svg("custom", "ring")` equals `tests/fixtures/custom/ring.svg`; `save` is refused; `buildWorkers({ minify: false })` returns both files as non-empty ES module code with no `import` left, and its `inputs` include nothing under `node_modules/lucide-static`, `node_modules/@tabler/icons` or `samples/`; a `--project` bench started on a temp project (on a free port) answers `/api/initial` 403 with a foreign `Host`, without a token and with a wrong one, 200 with the token, and a `POST /api/save` without the token leaves the project's config byte-identical.
- [ ] **Step 2: Run** `bun test ./tests/configurator`. Expected: FAIL.
- [ ] **Step 3: Implement**; start `bun run configurator`, register it (`taskflow-cli devserver add --pid <pid> --label "configurator :5317"`), check `curl -s http://127.0.0.1:5317/api/sets` lists four sets, `curl -s -H "Host: evil.example:5317" …` is 403, and the page shows the initial JSON and gets the placeholder worker's reply (Playwright MCP); create `configurator/src/bundle-worker.ts` as a placeholder too (Task 13 replaces it).
- [ ] **Step 4: Run** `bun run test && bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: the configurator dev bench`.

Section end: Codex review of Tasks 4–6 (brief it on Review Focus 1, 2 and 5), handoff entry.
