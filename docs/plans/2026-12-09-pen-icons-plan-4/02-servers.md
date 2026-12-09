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
      configText(req: SaveRequest): Promise<ConfigText>; // req.text is ignored here
      save(req: SaveRequest): Promise<SaveResult>;
      done?(): void;
  }
  interface ApiResponse { status: number; type: string; body: string }
  function handleApi(ctx: TuneContext, method: string, path: string, body: string): Promise<ApiResponse>;
  function projectContext(cwd: string, configFile?: string): Promise<TuneContext>;
  ```
  Routes: `GET /api/initial`, `GET /api/packs`, `GET /api/sets`, `GET /api/svg/<pack>/<name>` (`image/svg+xml`), `POST /api/config-text`, `POST /api/save` (JSON in and out), `POST /api/done` (204, no body; calls `ctx.done` when set). Unknown path 404, wrong method 405, a body `validateSaveRequest` rejects 400 with the message, an unknown pack or a name failing `ICON_NAME` 404, `PackError` `missing-icon` 404, any other error 500 with its message.

`projectContext` rules:
- Discovery: `findConfigFile(cwd, configFile)`. No file found and none named: the defaults (`resolveConfig({})`), `file: null`. A named file that is missing, or a file that fails to load, rejects (the CLI reports it and exits 1 before serving). Packs and `custom.dir` resolve from the loaded config's `baseDir`.
- `packs()`: each of `lucide`, `tabler`, `tabler-filled` whose package `openPack` finds and whose `list()` succeeds (a missing package is left out; a `list()` failure rejects with the message); `custom` when `custom.dir` is set. Custom SVGs are read as `generate` reads them (`Pack.read`, symlinks included: same policy, no new rule).
- `initial()`: `custom` and `customDir` from the config, `targets` the config's `out.targets` or `["svg"]`, `canSave: true`, `generator` `pen-icons@${PACKAGE_VERSION}`.
- `sets()`: one set `{ id: "config", label: "This config" }` of the config's icons, a `"*"` pack expanded to its names.
- `configText`: `configSource(withTuned(current, payload, custom), format)` with the file's format (`ts` for a new file); `old` the file's text or null; `replaces` true when the file is not exactly `configSource(current, format)`.
- `save`, one at a time (a promise chain: a second save waits for the first): load the config again; the file's `sha256Hex` (or `""` when absent) must equal `expected`, and `configText(req).text` must equal `req.text` (so a changed imported file, or any change since the preview, is caught), else `{ ok: false, reason: "changed" }` and nothing is written. Then: an existing `<file>.bak` that is not a regular file (`lstat`) refuses as `invalid`; copy the old file to `<file>.bak`; check the digest once more; write the new text to a temp file in the same folder and `rename` it over the config (a new config: `open` with flag `wx`, refused as `changed` if it exists). Return the config's and the backup's paths.

- [ ] **Step 1: Write failing tests** (temp project whose packs resolve from this repo's `node_modules`, as `tests/generate/run.test.ts` sets one up): `GET /api/initial` of a `.json` config returns its payload, `file.format` `"json"` and the file's sha256; `GET /api/packs` lists `lucide` with `names` containing `calendar`; `GET /api/svg/lucide/calendar` equals the installed file; `/api/svg/lucide/..%2Fx` and `/api/svg/nope/x` are 404; `PUT /api/save` is 405; a save with the right `expected` and `text` writes that text, leaves `.bak` equal to the old file, and `initial()` afterwards reports the new sha256; a stale `expected` returns `changed` and leaves the file byte-identical; a `text` that differs from what `config-text` gives returns `changed`; a `.ts` config importing its seed from `./seed.ts`: preview, change `seed.ts`, save returns `changed`; two saves started together with the same `expected`: one `ok`, one `changed`; a `.bak` that is a symlink: `invalid`, nothing written; a project with no config: `initial().file === null`, save with `expected: ""` creates `pen-icons.config.ts` that loads back, and a second such save returns `changed`; `projectContext(cwd, "missing.ts")` rejects; `replaces` is true for a `.ts` config with a `// comment` and false right after a save; `POST /api/done` is 204 with an empty body and calls `done`.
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
  function checkRequest(o: { host: string | undefined; path: string; token: string | undefined; port: number; expected: string }): 200 | 403;
  // 403 when host is not `127.0.0.1:<port>` or `localhost:<port>`; for /api/* also when token !== expected

  interface TuneServerOptions { ctx: TuneContext; staticDir: string; port?: number; token?: string }
  interface TuneServer { url: string; address: string; port: number; token: string; done: Promise<void>; close(): Promise<void> }
  function startTuneServer(o: TuneServerOptions): Promise<TuneServer>; // url = `http://127.0.0.1:${port}/?t=${token}`
  ```
  `done` resolves on `POST /api/done`, on `close()`, or when the CLI's SIGINT handler calls `close()`; `close()` is idempotent and resolves once the listener has stopped. `MainOptions.onTuneServer?: (s: TuneServer) => void` (tests use it to stop the server).

Server rules: `node:http` on `127.0.0.1`, `port` default 0 (a free one); every request passes `checkRequest` (token header `X-Pen-Icons-Token`); `/api/*` goes to `handleApi` with the context's `done` wired to settle `done`; other paths are static files under `staticDir` (`/` is `index.html`; content type by extension: html, js, css, svg, json, ttf, woff2, txt, map), and a path whose real path is not inside `staticDir`'s real path is 404.

`pen-icons tune [--config <file>] [--port <n>] [--no-open]` (`--url` removed): `projectContext(cwd, config)` (a rejection prints the message, exit 1), start the server with `staticDir` = the package's `dist/configurator/` (`fileURLToPath(new URL("../configurator/", import.meta.url))` from the built CLI), print `encodeTuneUrl(tunePayload(config), server.url)`, open it unless `--no-open`, wait for `done`, exit 0. Usage line: `Serve the configurator on this machine with this config; it offers to save the tuned config back.`

- [ ] **Step 1: Write failing tests:** `checkRequest` table (right host and token; `localhost:<port>`; foreign host; wrong port; `/api/x` without or with a wrong token; a static path without a token is allowed); server on a temp `staticDir` with an `index.html`: `GET /` 200 with that file; `GET /api/initial` without the token, with a wrong token, and with the right token but `Host: evil.example:<port>` are 403; with token and right host 200; a raw `http.request` with path `/../package.json` (not `fetch`, which normalises it) and a symlink inside `staticDir` pointing outside are 404; `server.address === "127.0.0.1"`; `POST /api/done` resolves `done`; `close()` twice resolves both times and settles `done`; CLI: `tune --no-open --port 0` in a temp project prints one URL on `127.0.0.1` whose fragment decodes (`decodeTuneFragment`) to `tunePayload` of the config, and `main()` resolves 0 after the test calls `close()` from `onTuneServer`; `tune --url x` is a usage error (exit 2, as other unknown options); `tune --config missing.ts` exits 1 without serving.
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
  - **The worker URL contract, for every mode:** the page starts its worker with `new Worker("worker.js", { type: "module" })`, resolved against the page's URL. `buildWorker(): Promise<string>` (`configurator/build-worker.ts`) bundles `configurator/src/worker.ts` with `Bun.build({ target: "browser", format: "esm" })` and returns the code; the dev bench serves it at `/worker.js`, built on each request (so a style change reaches the next page load), and Task 17 writes the same bundle to `dist/configurator/worker.js`. (Bun's HTML build does not emit a `new Worker(new URL(…))` entry; checked 2026-12-09.)
  - `bun run configurator [-- --port <n>] [-- --project <dir>]`: `Bun.serve` on `127.0.0.1` (default port 5317) with `routes: { "/": index.html import, "/worker.js": buildWorker, "/api/*": handleApi }`, `development: { hmr: true }`. Every request passes `checkRequest`; without `--project` the bench reads only this repo and the token is not required for `/api/*`; with `--project`, `projectContext(dir)` instead of `devContext` and the token is required (printed in the URL as `?t=`), exactly as `tune`.

- [ ] **Step 1: Write failing tests:** `devContext(repo)`: `initial().payload.style === "pen"`, `sizes` `[16, 24]`, `custom` `["crossing", "ring"]`; `sets()` ids in the order above, `sample-lucide` has `samples/lucide.json`'s length; `svg("custom", "ring")` equals `tests/fixtures/custom/ring.svg`; `save` is refused; `buildWorker()` returns non-empty ES module code without `import` statements left for `../../src` paths.
- [ ] **Step 2: Run** `bun test ./tests/configurator`. Expected: FAIL.
- [ ] **Step 3: Implement**; start `bun run configurator`, register it (`taskflow-cli devserver add --pid <pid> --label "configurator :5317"`), check `curl -s http://127.0.0.1:5317/api/sets` lists four sets, `curl -s -H "Host: evil.example:5317" …` is 403, and the page shows the initial JSON and gets the placeholder worker's reply (Playwright MCP).
- [ ] **Step 4: Run** `bun run test && bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: the configurator dev bench`.

Section end: Codex review of Tasks 4–6 (brief it on Review Focus 1, 2 and 5), handoff entry.
