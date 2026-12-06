# Section 2: Icon server, declaration file, CLI, package entries

**Start here.** Read the plugins spec's "Modes and the config", "TypeScript",
"Without the plugin", "Licence notice" and "Dev server, caching, errors", and
the plan index (Review Focus 3 and 4 are owned here). Background from plan 1,
open only as needed: `src/generate/run.ts` (`openConfiguredPacks`,
`checkConfiguredIcons`, `inSource`, `generate`), `src/generate/write.ts`
(ownership and temp-file writes), `src/generate/outputs.ts` (`notice`),
`src/packs/index.ts`, `src/cli/main.ts`, `tests/package.test.ts` (how the
packed package is installed into a temp project).

**Consumes:** Section 1's `loadPluginConfig`, `PluginConfig`, `requireIcons`,
`ResolvedConfig.types`, `parseSpecifier`, `moduleKey`, `ParsedImport`,
`SpecifierError`, `iconModule`, `svgModule`, `svgAsset`, `barrelModule`,
`markupFor`, `licenceComment`, `ModuleFormat`, `PackOrigin`; plan 1's
`drawIcon`, `drawRequestFor`, `openPack`, `Pack`, `generate`,
`GenerateReport`, `applyOutputs`, `OutputError`, `HEADER_TEXT`.

**Produces for later sections:** `createIconServer` (every adapter's engine),
`noticeText`, the cache folder helpers, `applyOwnedFile`, the declaration
file and `pen-icons types`, `pen-icons notice`, and the package's virtual
entries, stubs and type files.

---

### Task 4: The icon server

**Files:**
- Create: `src/plugin/server.ts`, `src/plugin/cache.ts`
- Modify: `src/packs/index.ts` (add `npm: string | null` to `Pack`), `src/generate/outputs.ts` (export `noticeText`, add `NOTICE_ASSET`; `NOTICE.md` content unchanged), `src/node.ts` (export the server API)
- Test: `tests/plugin/server.test.ts`, `tests/plugin/cache.test.ts`

**Interfaces:**
- Produces:
  - `interface IconServerOptions { root: string; config?: string; log?: (line: string) => void; revalidate?: boolean }` (`log` defaults to `console.warn`; `revalidate` defaults to `true`; `false` freezes the config, packs and drawings the server first saw — the synchronous hosts' snapshot, Task 13).
  - `interface WatchInputs { files: string[]; dirs: string[]; missing: string[] }` (absolute; `dirs` are watched for their listing, as webpack's context dependencies and esbuild's `watchDirs` are; `missing` are paths whose appearance would change the result, as webpack's missing dependencies are).
  - The rule for every `WatchInputs`: register each path whose existence or content could change which file is used. The config: every `CONFIG_FILES` candidate in `root` that is absent (or ranked above the one used) goes in `missing`, the one used in `files`. An npm pack: each `node_modules/<pkg>/package.json` on Node's lookup chain from `baseDir` up to and including the one that won resolution (absent ones in `missing`), and the winner's real path, in `files`. Adapters without a missing-dependency notion register the exact missing paths as files where their watcher accepts absent files (Rollup's and Vite's chokidar-based watchers do), never a directory that would be watched recursively (the project root holds the build output: a rebuild loop), and otherwise skip `missing`.
  - `type Served = { code: string; watch: WatchInputs } | { asset: { name: string; source: string; licence: string }; watch: WatchInputs }` — the asset form only for `svg` with `url` (the adapter emits the asset and builds the module with `urlModule(…, licence, …)`); `name` is `<pack>-<name>.svg` or `<pack>-<name>.<size>.svg`; `watch` follows the rule below: the config discovery (`selected` in `files`, `missing` in `missing`), the source SVG the icon was read from (custom or npm pack), and the npm pack's lookup chain (its version is in the drawing's licence comment); `watch.dirs`: for a barrel, the custom directory when `icons` lists `custom: "*"` and an npm pack's icon folder when `icons` lists that pack as `"*"`. These are what a bundler's persistent cache must depend on, so upgrading a pack invalidates its cached modules.
  - `class IconLoadError extends Error { readonly specifier: string; readonly watch: WatchInputs }` — message `<specifier>: <reason>`; `watch` as for `Served`, so an adapter can register the inputs of a failed module and rebuild once they are fixed.
  - `interface IconServer { load(specifier: string, parsed: ParsedImport, format: ModuleFormat): Promise<Served>; fileChanged(path: string): "config" | "icon" | "none"; noticeFor(packs: readonly PackId[]): Promise<string | undefined>; config(): Promise<PluginConfig> }`.
  - `src/generate/outputs.ts`: `function noticeText(packs: OutputContext["packs"]): string` (core; what `NOTICE.md` holds today) and `NOTICE_ASSET = "pen-icons-NOTICE.md"`.
  - `function createIconServer(opts: IconServerOptions): IconServer`.
  - `src/plugin/cache.ts` (the cache folder Jest and Next use): `function defaultCacheDir(root: string): string` (`<root>/node_modules/.cache/pen-icons`); `function cacheFileName(content: string, ext: "mjs" | "cjs" | "svg"): string` (first 16 hex digits of the SHA-256 of `content`, then `.<ext>`); `function writeCacheFile(dir: string, content: string, ext): Promise<string>` and `function writeCacheFileSync(dir: string, content: string, ext): string` — create `dir` as needed, write only when the file is absent (temp file and `rename`), return the absolute path. `dir` and each existing component of it below `root` must not be a symlink (an `OutputError` `symlink` otherwise; the functions take `root` as their first parameter: `writeCacheFile(root, dir, content, ext)`). Never delete anything.

Behaviour:
- The config loads once (`loadPluginConfig(root, config)`) and again after `fileChanged(<config path or one of its dependencies>)`, or when a `load` finds that `findConfigFile` now selects a different file or the stamp (`mtimeMs`, `size`, `ino`) of the selected file or of any of `PluginConfig.dependencies` changed; a reload clears every cached module and every opened pack (`custom.dir` may have moved). A custom icon's cached module is likewise dropped when its SVG's stamp changed, and a cached barrel whose `icons` lists `custom: "*"` when the custom directory's listing changed (its `mtimeMs`). So any rebuild that calls `load` gets current drawings, with or without `fileChanged`. With `revalidate: false` (Metro's and Jest's worker snapshot), none of these checks run, and the first read of an icon's SVG is kept and reused for every target, query and format of that icon in the process, so a component and a markup import of the same icon always share one drawing (tested: load `custom/ring` as `react`, edit the SVG, then load it as `svg` markup: both equal the original drawing). Without a config file, the first `load` logs exactly once per process (a module-level flag, however many servers): `Pen Icons (https://pen-icons.bearingkind.com): no pen-icons.config.ts in <root>; drawing with the default seed. A config with a seed of your own makes the set yours.`
- Every cache entry and every pending load is bound to the config generation (a counter bumped by each reload, alongside the config hash) and the source stamp it started with: a load that finishes after a reload never stores its result, and returns it only to its own caller; the next `load` draws again under the current config. Tested: pause a load of `custom/ring` (an injected read hook), edit the seed and reload through a second `load`, release the first, then a third `load` equals the new seed's drawing.
- Packs open on first use (`openPack(id, { baseDir, customDir })`) and stay open until a reload; `custom` without a config, or without `custom.dir`, fails with `custom icons need a config with custom.dir`.
- An icon draws with `drawRequestFor(config, pack, name, svg)`; read and draw errors become `IconLoadError` with the reason `generate` reports (`inSource` for draw errors), prefixed by the specifier. A config error fails every load with the ConfigError's message. An override of an icon no module uses is not an error.
- Barrel: `requireIcons(config, "the <target> barrel")`, packs opened and `"*"` expanded with `openConfiguredPacks(config, icons, baseDir)`; any pack failure it returns, and any collision from `checkConfiguredIcons(…, { targets: undefined, components: true, strayOverrides: false })` (`byIcon`), fails the barrel with every message; `barrelModule` otherwise.
- Modules are cached by `moduleKey(parsed)` + format. `fileChanged(path)`: the config file → reload, `"config"`; a custom SVG some cached module was drawn from → drop those modules, `"icon"`; else `"none"`.
- `noticeFor(packs)`: `noticeText` over the given packs (opened as needed; `custom` gives its line), `undefined` for an empty list. Adapters pass the packs of the Pen Icons modules in the build's own output (Task 8), never a running tally.

- [ ] **Step 1: Write failing tests** (temp project with `node_modules` links to the repo's `lucide-static` and `@tabler/icons`, as plan 1's pack tests do; `tests/fixtures/custom/` as `custom.dir`):
  - `load("pen-icons/react/lucide/calendar", …, "esm")` → `code` equal to `iconModule(drawIcon(drawRequestFor(config, "lucide", "calendar", svg)), "react", { format: "esm", licence: licenceComment("lucide", { npm: "lucide-static", version: "1.86.0", spdx: "ISC" }) })`; `watch.files` holds the config file, `calendar.svg` and the winning `lucide-static/package.json` (link path and real path); `watch.missing` holds the higher-ranked config candidates and the absent `node_modules/lucide-static/package.json` paths below the winner; `watch.dirs` is empty.
  - with `pen-icons.config.json` in use, creating `pen-icons.config.ts` with another seed makes the next load use it (no `fileChanged`).
  - `svg/lucide/calendar?size=16&url` → `asset.name` `lucide-calendar.16.svg`, `asset.source` `svgAsset(markupFor(icon, 16), …)`.
  - no config file: two loads, on two servers in one process, log once; the module equals one drawn from `resolveConfig({})`; `custom/ring` fails naming `custom.dir`; the barrel fails naming `icons`.
  - `react/lucide/calender` → `IconLoadError`, message starts with `pen-icons/react/lucide/calender: ` and contains the pack's missing-icon text; a custom SVG with `<text>` → the `inSource` message (`custom/…: icons-src/….svg: text#0: …` form).
  - edit the config's seed, `fileChanged(configPath)` → `"config"`, the next load's code differs; edit `ring.svg` (a copy), `fileChanged` → `"icon"`, its next load differs and a cached Lucide module is unchanged; `fileChanged("/elsewhere")` → `"none"`.
  - barrel with `icons: { lucide: ["calendar"], "tabler-filled": ["heart"] }` → `barrelModule("react", …)`; with `lucide: ["a-b"]` and `["a_b"]`-style collisions → `IconLoadError` naming the collision.
  - `noticeText` of plan 1's golden pack set equals `tests/fixtures/golden/NOTICE.md`; `noticeFor([])` → `undefined`; `noticeFor(["lucide", "custom"])` contains the Lucide licence text and the custom line, and no Tabler section.
  - a barrel whose `icons` lists `tabler` in a project without `@tabler/icons` → `IconLoadError` naming the missing package (not a barrel without Tabler).
  - a barrel with `custom: "*"`: adding an SVG to the custom folder makes the next barrel load export it; with `revalidate: false`, nothing changes after any edit.
  - moving `custom.dir` to a second folder holding a different `ring.svg`, without calling `fileChanged`: the next `custom/ring` load draws the new file; editing a custom SVG without `fileChanged` likewise; a failed custom load's `IconLoadError.watch` lists that SVG.
  - an `overrides` entry for an icon never loaded does not fail any load.
  - cache: `writeCacheFile(root, dir, "x", "mjs")` twice → the same path named `cacheFileName("x", "mjs")`, written once (`mtimeMs` unchanged); different content → a different name; `dir` absent → created; nothing else in the parent changes; a symlinked `node_modules/.cache` → `OutputError` `symlink`, nothing written through it.
- [ ] **Step 2: Run** `bun test ./tests/plugin/server.test.ts ./tests/plugin/cache.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `src/plugin/server.ts`, `src/plugin/cache.ts` and `Pack.npm`.
- [ ] **Step 4: Run** `bun run test && bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: icon server for bundler plugins`.

### Task 5: The barrel's declaration file and `pen-icons types`

**Files:**
- Create: `src/generate/declaration.ts` (core), `src/generate/types-file.ts` (Node)
- Modify: `src/generate/write.ts` (add `applyOwnedFile`), `src/generate/run.ts` (generate writes the file), `src/cli/main.ts` (`types [--check]`, help text), `src/index.ts`, `src/node.ts`
- Test: `tests/generate/declaration.test.ts`, `tests/cli.test.ts`

**Interfaces:**
- Produces:
  - `function declarationFile(icons: readonly { pack: string; name: string }[], targets: readonly ComponentTarget[]): string` — first line `// ${HEADER_TEXT}`; a script (no top-level `import`/`export`) with, per target, `declare module "pen-icons/<target>"` and `declare module "~pen-icons/<target>"` blocks, each importing `PenIcon` and `PenIconProps` from `pen-icons/types/<target>` inside the block, re-exporting `PenIconProps` and declaring `export const <componentName>: PenIcon;` per icon in `supportFiles` order. No targets → the header line only.
  - `function declarationTargets(baseDir: string): ComponentTarget[]` (Node) — `react` when `@types/react/package.json` resolves from `baseDir`, `react-native` when `react-native-svg/package.json` does.
  - `function applyOwnedFile(root: string, path: string, content: string, opts: { check: boolean; header: string }): Promise<boolean>` — `true` when the file is absent or differs (written unless `check`). `path` must be inside `root` (`OutputError` `outside`); neither it nor any existing component between `root` and it may be a symlink (`symlink`); it must not be a directory (`not-a-file`); an existing file is replaced only when its first line is `opts.header` — the header line the writer itself puts first (the declaration `// ${HEADER_TEXT}`, the notice `<!-- ${HEADER_TEXT} -->`, whatever the file's extension; tested: `pen-icons notice --out NOTICES` run twice leaves the file byte-identical) — else `OutputError` `unmanaged`. Written through a temp file and `rename`, as `applyOutputs` writes.
  - `interface TypesReport { path: string; changed: boolean; failures: Failure[]; inputs: WatchInputs }` (`inputs`: the config file and its `dependencies`, and the custom directory when `icons` lists `custom: "*"`, so a plugin can watch them even when no module or mode B registered them); `function writeTypes(opts: { cwd: string; configPath?: string; check: boolean }): Promise<TypesReport | undefined>` (`undefined` when the config has `types: false`).
  - `GenerateReport.declaration: { path: string; changed: boolean } | undefined`; `GenerateReport.inputs: WatchInputs` (files: the config file, its `dependencies`, and every custom SVG it read or tried to read; dirs: the custom directory; filled on failure too, before any read fails).
  - `GenerateOptions.declaration?: "write" | "check" | "skip"` — default `"write"` (`"check"` when `check` is true); the CLI keeps the default; plugins pass `"skip"` in production builds.

Rules:
- Every writer gets the path from `declarationPath` (Task 1), so overlaps with `out.dir` are impossible by the time anything writes.
- When `generate` writes or checks a declaration with at least one component target, it runs `checkConfiguredIcons` with `components: true` (whatever `out.targets` is), so an `svg`-only config listing `custom/a-b` and `custom/a_b` fails before anything is written instead of producing a declaration with two `CustomAB` (TS2451); tested.
- Moving `types` or setting it to `false` never deletes the old declaration (it may be committed); the README says to delete the old file, since two declarations in the tsconfig `include` collide (TS2451).
- `generate` builds the declaration from the same `wanted` list it draws, checks it with `applyOwnedFile(baseDir, …, { check: true, header })` before `applyOutputs` writes anything (an `unmanaged`/`symlink` failure means nothing is written), and writes it after the outputs unless `declaration` is `"check"` or `"skip"`. With failures it writes nothing. `--check` reports a differing declaration as a difference (exit 1).
- `pen-icons types [--check]` needs a config with `icons` (`requireIcons(c, "types")`); with `types: false` it prints that nothing is configured and exits 0; collisions and pack failures are reported as `generate` reports them, exit 1.

- [ ] **Step 1: Write failing tests** (Review Focus 4):
  - `declarationFile([lucide/calendar, tabler-filled/heart], ["react"])` contains `declare module "pen-icons/react"` and `declare module "~pen-icons/react"`, `export const LucideCalendar: PenIcon;`, `export const TablerFilledHeart: PenIcon;`, no `react-native` block, and no line starting with `import`/`export` outside a block; `declarationFile(…, [])` is the header line plus `\n`.
  - `declarationTargets` on a temp dir with only `@types/react` linked → `["react"]`; with neither → `[]`.
  - `applyOwnedFile`: absent → written, `true`; same content again → `false`, `mtimeMs` unchanged; a user file without the header → `OutputError` `unmanaged`, file untouched; a symlink at the path → `symlink`, target untouched; a symlinked parent directory (`src` → elsewhere) → `symlink`, nothing written through it; a path outside `root` → `outside`; `check: true` on an absent file → `true`, nothing created.
  - `generate({ …, declaration: "skip" })` with an absent declaration writes the outputs and no declaration; `generate({ check: true })` with current outputs and a stale declaration → reports only the declaration; `inputs` lists the config, the custom directory and each custom SVG, also when one SVG is invalid.
  - `generate` in a project with `types: "src/pen-icons.d.ts"` writes it; a user-written `src/pen-icons.d.ts` makes `generate` fail with nothing written in `out.dir`; `generate --check` after editing the icon list → exit 1 naming the declaration path; `types: false` writes none.
  - CLI `types` writes `pen-icons.d.ts` beside the config; `types --check` exits 1 when stale, 0 when current.
- [ ] **Step 2: Run** `bun test ./tests/generate/declaration.test.ts ./tests/cli.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the files above.
- [ ] **Step 4: Run** `bun run test && bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: declaration file for the barrels; pen-icons types`.

### Task 6: `pen-icons notice`

**Files:**
- Create: `src/generate/notice.ts` (Node)
- Modify: `src/cli/main.ts` (`notice [--out <file>]`, help text), `src/node.ts`
- Test: `tests/generate/notice.test.ts`

**Interfaces:**
- Produces:
  - Consumes `noticeText` (Task 4).
  - `function writeNotice(opts: { cwd: string; configPath?: string; out?: string }): Promise<{ path: string; changed: boolean }>` — works without a config (`loadPluginConfig`); packs: each npm pack that `openPack` opens from the base directory, plus `custom` when `custom.dir` is set; default path `<baseDir>/pen-icons-NOTICE.md`, `--out` relative to `cwd` and inside it; written with `applyOwnedFile(cwd or baseDir, …)`.

- [ ] **Step 1: Write failing tests:** `pen-icons notice` in a project with only `lucide-static` installed and no config writes `pen-icons-NOTICE.md` with a `lucide` section and no `tabler` section; with `@tabler/icons` too, `tabler` and `tabler-filled` sections; with `custom.dir` set, the custom line; `--out legal/icons.md` writes there; an existing user file at the path → exit 1, untouched.
- [ ] **Step 2: Run** `bun test ./tests/generate/notice.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `bun run test && bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: pen-icons notice`.

### Task 7: Package entries, stubs and type files

**Files:**
- Create: `src/virtual/pen-icons-plugin-missing.react.js`, `…react-native.js`, `…svg.js` (plain JavaScript, no `.d.ts` beside them), `src/virtual/react-icon.d.ts`, `src/virtual/react-native-icon.d.ts`, `src/virtual/svg.d.ts`, `src/virtual/tilde-react.d.ts`, `src/virtual/tilde-react-native.d.ts`, `src/virtual/tilde-svg.d.ts`, `scripts/build-static.ts`
- Modify: `package.json` (`exports`, `typesVersions`, `build` script, `engines.node` to `^20.19.0 || >=22.12.0` per the index, `unplugin` not yet), `tests/package.test.ts`
- Test: `tests/entries.test.ts` (packed package, as `tests/package.test.ts` installs it)

**Interfaces:**
- Produces, in `package.json` `exports` (all targets under `dist/virtual/`):
  - `./react`, `./react-native`: `bun` → `./dist/virtual/pen-icons-plugin-missing/<target>.js` (a path that does not exist), `default` → the target's stub; no `types` (the barrel's types come from the declaration file, which TypeScript uses when the resolved file has no declarations).
  - `./react/*`, `./react-native/*`, `./svg/*`: `import: { types: <target>-icon.d.ts }` and `require: { types: <target>-icon.d.cts }` (same content, `.d.cts` for CommonJS consumers; tested: a `Node16` CommonJS file importing `pen-icons/svg/lucide/calendar?url` type-checks) beside `bun` → `./dist/virtual/pen-icons-plugin-missing/<target>/*.js` (never created: each specifier keeps its own identity for `mock.module`, Task 12); `default` → the target's stub.
  - Each bundler entry added later (`./vite`, `./webpack`, …) has `import: { types, default }` (the ESM module and its `.d.ts`) and `require: { types, default }` (a `.cjs` shim built from a `.cts` file written as `export = <the plugin function>`, which emits a callable `.d.cts`; tested: `import penIcons = require("pen-icons/webpack"); penIcons()` type-checks under `NodeNext`; with `.default` and `.penIcons` pointing at it too, loading the ESM implementation through `require(esm)`), so a CommonJS config writes `require("pen-icons/webpack")()`. Task 7 adds the shim pattern and its build; each entry's task adds its own pair.
  - `./types/react`, `./types/react-native`: types only, as `import: { types: <file>.d.ts }` and `require: { types: <file>.d.cts }` (same text; so the per-icon `.d.cts` and the generated declaration, which import `PenIconProps` from here, type-check in a CommonJS `Node16` project too — the CommonJS fixture imports a React icon and the barrel) → files exporting `PenIconProps` (the exact text `supportFiles` writes to `<target>/types.ts`, produced at build time by `scripts/build-static.ts` from the same source, never a second copy) and `type PenIcon = (props: PenIconProps) => ReactElement | null` (react-native: the same over its props).
  - `./tilde/react`, `./tilde/react-native`, `./tilde/svg`: `types` only, one file each, declaring `~pen-icons/<target>/*` (default export `PenIcon` of that target, or `string`); the `svg` file imports nothing.
  - `typesVersions` mapping the same subpaths for `moduleResolution: node`.
  - `build`: `tsc -p tsconfig.build.json && bun scripts/build-static.ts` (copies the stubs and `.d.ts` files, writes the `types/*` files).
- Stubs: each begins with a `/* … */` comment holding its message (so Vite's own `?raw`, which returns the file's text without the plugin, shows it; the spec's known limitation), and each is an ES module that throws on evaluation and also declares `export default undefined` after the throw, so a static default import links and reaches the throw (a module without the export fails at link time with Node's own error). The barrel stubs cannot declare every icon's name; a static named import from them fails with the bundler's or Node's missing-export error, which names the stub file, hence the file names. Messages: `pen-icons: "pen-icons/<target>/…" imports are drawn at build time by the Pen Icons bundler plugin, which is not set up in this build. Add it to your bundler config (or, with Next on Turbopack or under bun test, list the icon in the config's icons): https://github.com/kuindji/pen-icons#bundler-plugins` with `<target>` `react`, `react-native` or `svg`.

- [ ] **Step 1: Write failing tests** (Review Focus 3; temp project with the packed tarball, `typescript` and `@types/react` linked from the repo):
  - under Node, a module with the static `import Cal from "pen-icons/react/lucide/calendar"` fails with the stub message; so do `import("pen-icons/react")`, `require("pen-icons/react-native/lucide/calendar")` and a static default import of `pen-icons/svg/lucide/calendar`; a static `import { LucideCalendar } from "pen-icons/react"` fails with Node's missing-export error naming `LucideCalendar` and `pen-icons/react`; `import("pen-icons")` and `import("pen-icons/node")` still load.
  - `tsc --noEmit` (`moduleResolution: bundler`, `jsx: react-jsx`, `strict`, `skipLibCheck: false`) passes on `import Cal from "pen-icons/react/lucide/calendar"; <Cal size={16} title="x" />` and fails with TS2322 on `<Cal size="16" />`.
  - the same import passes with `moduleResolution: node`, `module: commonjs`, `ignoreDeprecations: "6.0"` (TypeScript 6 deprecates that resolver; through `typesVersions`).
  - an `svg`-only project with no `@types/react`, `skipLibCheck: false`: `import s from "pen-icons/svg/lucide/calendar?url"; const n: string = s;` and `?size=16` pass; adding the file `pen-icons types` writes for it (no React types, so no blocks) still passes.
  - with `"types": ["pen-icons/tilde/react", "pen-icons/tilde/svg"]`, `~pen-icons/react/lucide/calendar` and `~pen-icons/svg/lucide/calendar?url` type-check; without them, TS2307; in the `svg`-only project (no React types, `skipLibCheck: false`), `"types": ["pen-icons/tilde/svg"]` and a `~pen-icons/svg/lucide/calendar` import pass.
  - after `pen-icons types` with `icons: { lucide: ["calendar"] }`: `import { LucideCalendar, type PenIconProps } from "pen-icons/react"` and the same from `~pen-icons/react` pass; `import { LucideCalender } from "pen-icons/react"` fails (TS2305 or TS2724).
  - a React Native fixture (`react-native-svg` types, plan 1's RN `tsconfig`) passes on `import Cal from "pen-icons/react-native/lucide/calendar"; <Cal size={16} color="red" />`.
- [ ] **Step 2: Run** `bun test ./tests/entries.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the files and `package.json` changes.
- [ ] **Step 4: Run** `bun test ./tests/entries.test.ts ./tests/package.test.ts`. Expected: PASS. **If TypeScript does not resolve `?url`/`?size` specifiers through the `./svg/*` pattern, or rejects pattern targets without `*`, stop:** record what TypeScript does in `handoff.md` and ask the owner (the spec promises these types with no setup).
- [ ] **Step 5: Commit** `feat: package entries, stubs and types for imported icons`.
