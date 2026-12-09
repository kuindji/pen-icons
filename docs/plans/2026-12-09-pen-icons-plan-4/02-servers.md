# Section 2: API, `tune` server, dev server

**Start here.** Read the configurator spec ("Icon sources", "`pen-icons
tune`"), handoff.md, and Section 1's Interfaces blocks (`src/tune-protocol.ts`,
`configSource`, `withTuned`, `sha256Hex`). Code to read first:
`src/cli/main.ts` (`runTune`, `MainOptions`, `ALLOWED`), `src/packs/index.ts`
(`openPack`, `Pack`, `PackError`), `src/generate/run.ts`
(`openConfiguredPacks`), `tests/cli.test.ts` (the `tune` tests),
`scripts/fixture.ts`, `samples/*.json`.

`src/tune/` is Node-only (reached from the CLI and `pen-icons/node`, never
from `src/index.ts`).

---

### Task 4: The API over a context

**Files:**
- Create: `src/tune/api.ts`, `src/tune/project.ts`
- Test: `tests/tune/api.test.ts`

**Interfaces:**
- Consumes: Section 1's protocol types, `configSource`, `withTuned`, `configFormatOf`, `sha256Hex`, `loadConfig`, `openPack`.
- Produces:
  ```ts
  interface TuneContext {
      initial(): Promise<TuneInitial>;   // re-reads the config file on every call
      packs(): Promise<PackInfo[]>;      // installed packs only, in PACK_IDS order; custom when custom.dir is set
      sets(): Promise<IconSet[]>;
      svg(pack: PackId, name: string): Promise<string>;
      configText(req: SaveRequest): Promise<ConfigText>;
      save(req: SaveRequest): Promise<SaveResult>;
  }
  interface ApiResponse { status: number; type: string; body: string }
  function handleApi(ctx: TuneContext, method: string, path: string, body: string): Promise<ApiResponse>;
  function projectContext(cwd: string, configFile?: string): TuneContext;
  ```
  Routes: `GET /api/initial`, `GET /api/packs`, `GET /api/sets`, `GET /api/svg/<pack>/<name>` (`image/svg+xml`), `POST /api/config-text`, `POST /api/save` (JSON in and out). Unknown path 404, wrong method 405, a body `validateSaveRequest` rejects 400 with the message, an unknown pack or a name failing `ICON_NAME` 404, a missing icon 404.

`projectContext` rules: with no config file, `initial()` is the defaults (`resolveConfig({})`), `file: null`, and `save` creates `pen-icons.config.ts` in `cwd` (refused as `changed` if one appeared meanwhile). `sets()` is one set `{ id: "config", label: "This config" }` of the config's icons, a `"*"` pack expanded to its names. `canSave: true`, `targets` the config's `out.targets` or `["svg"]`. `configText` builds `configSource(withTuned(current, payload, custom), format)`; `replaces` is true when the file on disk is not exactly `configSource(current, format)`. `save`: re-read the file; its `sha256Hex` (or `""` when absent) must equal `expected`, else `{ ok: false, reason: "changed" }` and nothing is written; then copy it to `<file>.bak` (overwriting an older one), write the new text, return both paths.

- [ ] **Step 1: Write failing tests** (temp project whose packs resolve from this repo's `node_modules`, as `tests/generate/run.test.ts` sets one up): `GET /api/initial` of a `.json` config returns its payload, `file.format` `"json"` and the file's sha256; `GET /api/packs` lists `lucide` with `names` containing `calendar`; `GET /api/svg/lucide/calendar` equals the installed file; `/api/svg/lucide/..%2Fx` and `/api/svg/nope/x` are 404; `PUT /api/save` is 405; a save with the right `expected` writes `configSource(withTuned(…))`, leaves `pen-icons.config.json.bak` equal to the old text and `initial()` afterwards reports the new sha256; a save with a stale `expected` returns `changed` and leaves the file byte-identical; a project with no config: `initial().file === null`, save with `expected: ""` creates `pen-icons.config.ts` that loads back; `replaces` is true for a `.ts` config with a `// comment` and false right after a save.
- [ ] **Step 2: Run** `bun test ./tests/tune/api.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `api.ts` (routing and validation only) and `project.ts`.
- [ ] **Step 4: Run** `bun test ./tests/tune && bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: the tune API over a project`.

### Task 5: The `tune` server and command

**Files:**
- Create: `src/tune/server.ts`
- Modify: `src/cli/main.ts` (`runTune`, usage, `ALLOWED`, `OPTIONS`), `src/node.ts` (export `startTuneServer`, `projectContext`, `handleApi` and their types)
- Test: `tests/tune/server.test.ts`, `tests/cli.test.ts`

**Interfaces:**
- Consumes: Task 4.
- Produces:
  ```ts
  interface TuneServerOptions { ctx: TuneContext; staticDir: string; port?: number; token?: string }
  interface TuneServer { url: string; port: number; token: string; done: Promise<void>; close(): Promise<void> }
  function startTuneServer(o: TuneServerOptions): Promise<TuneServer>; // url = `http://127.0.0.1:${port}/?t=${token}`
  ```
  `MainOptions.onTuneServer?: (s: TuneServer) => void` (tests use it to stop the server).

Server rules: `node:http` on `127.0.0.1`, `port` default 0 (a free one); every request whose `Host` is not `127.0.0.1:<port>` or `localhost:<port>` gets 403; `/api/*` also needs header `X-Pen-Icons-Token: <token>` (else 403); `POST /api/done` returns 204 and resolves `done`; other paths are static files under `staticDir` (`/` is `index.html`; content type by extension: html, js, css, svg, json, ttf, woff2, txt, map; a path resolving outside `staticDir`, or through a symlink out of it, is 404). Token: 32 hex chars from `crypto.randomBytes(16)` unless given.

`pen-icons tune [--config <file>] [--port <n>] [--no-open]` (`--url` removed): find the config (none is fine), start the server with `projectContext` and `staticDir` = the package's `dist/configurator/` (`fileURLToPath(new URL("../configurator/", import.meta.url))` from the built CLI), print `encodeTuneUrl(tunePayload(config), server.url)` (the token in the query, the config in the fragment), open it unless `--no-open`, then wait for `done` or SIGINT, close, exit 0. Usage line: `Serve the configurator on this machine with this config; it offers to save the tuned config back.`

- [ ] **Step 1: Write failing tests:** server on a temp `staticDir` with an `index.html`: `GET /` 200 with that file; `GET /api/initial` without the token, with a wrong token, and with the right token but `Host: evil.example:<port>` are 403; with token and right host 200; `GET /../package.json` and a symlink pointing outside are 404; `server.address` is `127.0.0.1`; `POST /api/done` resolves `done`; CLI: `tune --no-open --port 0` in a temp project prints one URL on `127.0.0.1` whose fragment decodes (`decodeTuneFragment`) to `tunePayload` of the config, and exits 0 once the test calls `close()` through `onTuneServer`; `tune --url x` is a usage error (exit 2, as other unknown options).
- [ ] **Step 2: Run** `bun test ./tests/tune/server.test.ts ./tests/cli.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the server and the command; remove the old remote-URL tests.
- [ ] **Step 4: Run** `bun run test && bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: pen-icons tune serves the configurator locally`.

### Task 6: The dev bench

**Files:**
- Create: `configurator/dev.ts`, `configurator/dev-context.ts`, `configurator/index.html` (placeholder: a `<pre>` filled by `configurator/src/main.ts` with `GET /api/initial`'s JSON; Section 3 replaces it), `configurator/src/main.ts`
- Modify: `package.json` (`"configurator": "bun --hot configurator/dev.ts"`), `tsconfig.json` (`include` gains `configurator`)
- Test: `tests/configurator/dev-context.test.ts`

**Interfaces:**
- Consumes: `handleApi`, `projectContext`, `FIXTURE_ICONS`, `FIXTURE_SEED`, `fixtureSvg`.
- Produces: `devContext(repo: string): TuneContext` — `initial()`: Pen at its defaults, seed `FIXTURE_SEED`, sizes `[16, 24]`, the fixture's pack icons as the selection and its custom icons (`ring`, `crossing`) as `custom`, `targets: ["svg"]`, `file: null`, `canSave: false`; `packs()`: the three packs from this repo's `node_modules` plus `custom` over `tests/fixtures/custom`; `sets()`: `fixture` (the fixture icons, in order), `sample-lucide`, `sample-tabler`, `sample-tabler-filled` (from `samples/*.json`); `save` returns `{ ok: false, reason: "invalid", message: "saving is off on the dev bench" }`.
  `bun run configurator [-- --port <n>] [-- --project <dir>]`: `Bun.serve` with `routes: { "/": index.html import, "/api/*": handleApi }`, `development: { hmr: true }`, on `127.0.0.1` (default port 5317); no token needed; with `--project`, `projectContext(dir)` instead of `devContext` (so saving can be tried on the bench). Prints the URL.

- [ ] **Step 1: Write failing tests:** `devContext(repo)`: `initial().payload.style === "pen"`, `sizes` `[16, 24]`, `custom` `["crossing", "ring"]`; `sets()` ids in the order above, `sample-lucide` has `samples/lucide.json`'s length; `svg("custom", "ring")` equals `tests/fixtures/custom/ring.svg`; `save` is refused.
- [ ] **Step 2: Run** `bun test ./tests/configurator/dev-context.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**; start `bun run configurator`, register it (`taskflow-cli devserver add --pid <pid> --label "configurator :5317"`), check `curl -s http://127.0.0.1:5317/api/sets` lists four sets and the page shows the initial JSON (Playwright MCP).
- [ ] **Step 4: Run** `bun run test && bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: the configurator dev bench`.

Section end: Codex review of Tasks 4–6 (brief it on Review Focus 1, 2 and 5), handoff entry.
