# Section 1: Config, specifiers, served modules

**Start here.** Read the plugins spec's "Import specifiers", "What each
import gives", "Modes and the config" and "TypeScript", and the plan index
(Review Focus 5 is owned here). Background from plan 1, open only as needed:
`src/config/schema.ts`, `src/config/load.ts`, `src/generate/targets.ts`,
`src/generate/markup.ts`, `src/generate/run.ts`, `src/preview/run.ts`,
`src/config/url.ts`.

**Consumes:** `ResolvedConfig`, `resolveConfig`, `configHash`, `loadConfig`,
`LoadedConfig`, `ConfigError` (`src/config/*`); `DrawnIcon`, `pickDrawing`,
`svgDocument` (`src/draw.ts`); `convertMarkup`, `JsxMode`
(`src/generate/markup.ts`); `reactFile`, `reactNativeFile`, `HEADER_TEXT`,
`componentModule` (`src/generate/targets.ts`); `componentName`; `PACK_IDS`,
`PackId`, `ICON_NAME`.

**Produces for later sections:** the optional `icons`/`out` config and the
`types` key, `loadPluginConfig`, `parseSpecifier`/`moduleKey`, and the
served-module emitters.

---

### Task 1: Optional `icons` and `out`, the `types` key, configless loading

**Files:**
- Modify: `src/config/schema.ts`, `src/config/load.ts`, `src/generate/run.ts`, `src/preview/run.ts`, `src/config/url.ts` (only where they read `icons`/`out`), `src/index.ts`, `src/node.ts`
- Test: `tests/config.test.ts`, `tests/generate/run.test.ts` (or the file that holds `generate`'s tests), `tests/preview.test.ts`

**Interfaces:**
- Produces:
  - `PenIconsConfig`: `icons?: IconLists`; `out?: { dir?: string; targets?: Target[]; idPrefix?: string }`; `types?: string | false`.
  - `ResolvedConfig`: `icons: IconLists | undefined`; `out: { dir: string | undefined; targets: Target[] | undefined; idPrefix: string }` (always present; `idPrefix` defaults to `"pi"`); `types: string | null` (default `"pen-icons.d.ts"`, `null` for `false`; as written, relative to the config file).
  - `type GenerateConfig = ResolvedConfig & { icons: IconLists; out: { dir: string; targets: Target[]; idPrefix: string } }`.
  - `function requireIcons(c: ResolvedConfig, purpose: string): IconLists` — ConfigError at `icons`, reason `is required for <purpose>`.
  - `function requireForGenerate(c: ResolvedConfig): GenerateConfig` — ConfigError at `icons`, `out.dir` or `out.targets` (first missing), reason `is required for generate`.
  - `src/config/load.ts`: `interface ConfigDiscovery { selected: string | undefined; missing: string[] }`; `function findConfigFile(root: string, file?: string): Promise<ConfigDiscovery>` — without evaluating anything: with `file`, `selected` is it resolved against `root` (even when absent) and `missing` is empty; otherwise `selected` is the first of `CONFIG_FILES` present and `missing` every candidate ranked above it (all of them when none is present). Adapters watch `selected` and `missing` even when evaluating the config fails, and the icon server re-runs it on each load (with `revalidate`), so a newly created or higher-priority config takes over. `interface PluginConfig { config: ResolvedConfig; path: string | undefined; baseDir: string; hash: string; dependencies: string[] }` (`dependencies`: the absolute paths of the local modules the config imported, outside any `node_modules`, as the config worker resolved them. The rule: every local file the config's evaluation resolves, by any way a config can load code (static and dynamic `import`, `require`, `createRequire`, jiti), is recorded at resolution time — before it is loaded, so a file that then fails to load is still recorded. Mechanisms in `load-worker.ts`: jiti's resolutions; for natively loaded ESM a module resolve hook — Node's (`module.registerHooks` or `register`, whichever the supported range offers), Bun's `Bun.plugin` `onResolve` under Bun (Node's hooks are inert there); for native CommonJS (including `createRequire`), a wrapper around `Module._resolveFilename` installed in the worker before evaluation (Node removes a module that throws from `require.cache`, so the cache cannot be used); the builder records the choices; tested under Bun and under Node 20.19 with plan 1's `seed.mjs` fixture and with a `pen-icons.config.js` (CommonJS) that `require`s `./seed.cjs`: `dependencies` is `[<dir>/seed.mjs]` and `[<dir>/seed.cjs]`, and an ESM config loading `seed.cjs` through `createRequire` with `seed.cjs` throwing yields a `ConfigError` whose `dependencies` include `seed.cjs`). When evaluation fails, the `ConfigError` carries `dependencies` too (the paths reached before the failure), and every adapter watches them, so fixing a broken `seed.mjs` alone recovers the build. (`LoadedConfig` is assignable to it); `function loadPluginConfig(root: string, file?: string, opts?: LoadOptions): Promise<PluginConfig>`: with `file`, exactly `loadConfig(root, file, opts)` (a missing file is its error); without, the first of `CONFIG_FILES` in `root`, else `{ config: resolveConfig({}), path: undefined, baseDir: root, hash: configHash(resolveConfig({})), dependencies: [] }`.
  - Exports: `requireIcons`, `requireForGenerate`, `GenerateConfig` from `src/index.ts`; `loadPluginConfig`, `PluginConfig` from `src/node.ts`.
  - `src/generate/run.ts` helpers take the icon list and targets explicitly, so a config without `out` can use them: `openConfiguredPacks(config: ResolvedConfig, icons: IconLists, baseDir: string): Promise<ConfiguredIcons>`; `checkConfiguredIcons(config: ResolvedConfig, icons: Pick<ConfiguredIcons, "packs" | "wanted">, opts: { targets: readonly Target[] | undefined; components: boolean; strayOverrides: boolean }): IconChecks` — component-name collisions are checked when `components` is true or `targets` has a component target; file-name length and case collisions only for `targets`; overrides of icons not wanted are reported when `strayOverrides` is true (`generate` and `preview` pass `true`, with or without `out`; the plugins pass `false`).

Rules:
- `configHash` keeps its field names; unset `icons` and `out.targets` hash as `null`, `out.dir` is not hashed (as today). `types` is not hashed. The digest pinned in `tests/config.test.ts` does not change.
- `out.targets: []` stays an error (`must name at least one target`); `out: {}` is allowed.
- `generate`, `preview` and `tune` call `requireForGenerate` / `requireIcons(c, "preview")` / `requireIcons(c, "tune")` right after loading; the CLI prints the ConfigError as it prints others (exit 2, as every ConfigError today).
- `types` must stay inside the config file's directory once resolved (`../x.d.ts` or an absolute path elsewhere → ConfigError at `types`, checked by `loadConfig`/`loadPluginConfig`, which know the directory). When `out.dir` is set, the two must not overlap in either direction (the declaration inside `out.dir`, or `out.dir` inside or equal to the declaration path), compared case-insensitively → ConfigError at `types`, also from `loadConfig`/`loadPluginConfig`, so every writer (generate, `pen-icons types`, the plugins) is covered. That error is only for a `types` the config sets: when `types` is absent and the default `pen-icons.d.ts` would overlap `out.dir` (a plan 1 config with `out.dir: "."`), the loaded config has `types: null` and `pen-icons types`/`generate` print once `no declaration: the default pen-icons.d.ts is inside out.dir; set types to write one`. Tested: such a plan 1 config loads, `generate` and `preview` run as before, and per-icon imports work.
- `function declarationPath(c: PluginConfig): string | undefined` (`src/config/load.ts`) — the absolute declaration path, `undefined` for `types: false`; the only way writers get it.

- [ ] **Step 1: Write failing tests:**
  - `resolveConfig({})` → defaults: style `pen`, seed `"pen-icons"`, `icons` undefined, `out` `{ dir: undefined, targets: undefined, idPrefix: "pi" }`, `types` `"pen-icons.d.ts"`.
  - `resolveConfig({ types: false }).types` → `null`; `{ types: "" }`, `{ types: 3 }` → ConfigError at `types`; `{ out: { idPrefix: "x" } }` resolves; `{ out: { targets: [] } }` still fails at `out.targets`; `{ tipes: "a" }` → ConfigError at `tipes`, "is not a known key".
  - `requireForGenerate(resolveConfig({ icons: { lucide: ["x"] } }))` → ConfigError path `out.dir`, reason `is required for generate`; `requireIcons(resolveConfig({}), "the barrel")` → path `icons`, reason `is required for the barrel`.
  - The pinned `configHash` digest test still passes unchanged; a config with `types: "src/x.d.ts"` hashes the same as without it.
  - `findConfigFile(dirWithMalformedConfigTs)` → `selected` its path, `missing` `[]`, without evaluating it; `findConfigFile(emptyTempDir)` → `selected` undefined, `missing` all four candidates; a dir with only `pen-icons.config.json` → `missing` the `.ts`, `.mjs` and `.js` candidates.
  - `loadPluginConfig(emptyTempDir)` → `path` undefined, `baseDir` the dir, seed `"pen-icons"`; `loadPluginConfig(dir, "missing.ts")` rejects with the not-found ConfigError; a dir holding `pen-icons.config.json` loads it.
  - CLI: `generate` in a dir whose config has no `out` → exit 2, stderr names `out.dir`; `preview` with no `icons` → exit 2 naming `icons`; `preview` with `icons` and no `out` works.
  - `types: "../x.d.ts"` → ConfigError at `types` from `loadConfig`; `types: "src/icons/a.d.ts"` with `out.dir: "./src/icons"`, `types: "icons.d.ts"` with `out.dir: "./icons.d.ts/generated"`, and `types: "Gen/x.d.ts"` with `out.dir: "./gen"` each → ConfigError at `types` from `loadConfig`.
  - `checkConfiguredIcons` with `targets: undefined, components: true` reports a component-name collision (`lucide/a-b`, `lucide/a_b`) and no file-name checks.
- [ ] **Step 2: Run** `bun test ./tests/config.test.ts ./tests/cli.test.ts ./tests/preview.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** the schema, `loadPluginConfig`, the helper signatures, and the `require…` calls in `generate`, `preview`, `tune`.
- [ ] **Step 4: Run** `bun run test && bun run typecheck`. Expected: PASS, goldens untouched.
- [ ] **Step 5: Commit** `feat: icons and out optional; types key; configless plugin loading`.

### Task 2: Import specifiers

**Files:**
- Create: `src/plugin/specifier.ts` (core)
- Test: `tests/plugin/specifier.test.ts`

**Interfaces:**
- Produces:
  - `type ComponentTarget = "react" | "react-native"`.
  - `type ParsedImport = { kind: "icon"; target: ComponentTarget; pack: PackId; name: string } | { kind: "svg"; pack: PackId; name: string; url: boolean; size: number | undefined } | { kind: "barrel"; target: ComponentTarget }`.
  - `class SpecifierError extends Error { readonly specifier: string }` — message `<specifier>: <reason>`.
  - `function parseSpecifier(spec: string): ParsedImport | undefined` — ownership is decided on the part before the first `?`: ours when that part starts with `~pen-icons/`, is `pen-icons/react`, `pen-icons/react-native` or `pen-icons/svg`, starts with one of those followed by `/`, or has the icon shape `pen-icons/<segment>/<segment>/<anything>` with at least three segments after `pen-icons/` (so `pen-icons/vue/lucide/x` and `pen-icons/vue/heroicons/heart` get a diagnostic naming the allowed targets and packs; the package's own entry points have at most two segments, so they still pass through); a one-segment `pen-icons/<x>` that is not one of the package's own entry points (`node`, the bundler entries, `package.json`, `types/…`, `tilde/…`) is ours too, so `pen-icons/vue` and `pen-icons/reactive` get the same diagnostic (tested; owner, 2026-12-07: `reactive` was also listed as passing through, which the one-segment rule contradicts, and the rule wins); otherwise `undefined` (so `pen-icons`, `pen-icons/node`, `pen-icons/vite`, `pen-icons/package.json`, `pen-icons/types/react`, `pen-icons/tilde/svg` pass through). Throws `SpecifierError` for anything of ours that is malformed, query included.
  - `function moduleKey(p: ParsedImport): string` — canonical, prefix-free: `react/lucide/calendar`, `react` (barrel), `svg/lucide/calendar`, `svg/lucide/calendar?size=16`, `svg/lucide/calendar?size=16&url` (keys in that order; `raw` never appears).
  - `const SPECIFIER_PREFIXES = ["pen-icons/", "~pen-icons/"] as const`.

Rules: exactly `<target>` or `<target>/<pack>/<name>` after the prefix; `<pack>` one of `PACK_IDS` (exact case); `<name>` matches `ICON_NAME` (no `.`, `%`, `/`); no empty segments, no trailing `/`. Queries only on `svg` icons, parsed by splitting on `&` (not `URLSearchParams`, which decodes `%`): `url` and `raw` bare flags only (`url=1` is an error), never both; `size=<n>` with `n` matching `^[1-9][0-9]{0,3}$` and ≤ 4096; each key at most once; any other key, an empty query (`…calendar?`) or `&&` is an error. `~pen-icons/svg` and `pen-icons/svg` (no icon) are errors saying there is no `svg` barrel.

- [ ] **Step 1: Write failing tests** (Review Focus 5):
  - both prefixes parse `react/lucide/calendar`, `react-native/tabler-filled/heart`, `react` (barrel), `svg/custom/logo` to equal `ParsedImport`s, and `moduleKey` of each pair is equal.
  - `svg/lucide/calendar?size=16&url` and `?url&size=16` → same key `svg/lucide/calendar?size=16&url`; `?raw` → key `svg/lucide/calendar`.
  - pass-through (`undefined`): `pen-icons`, `pen-icons/node`, `pen-icons/vite`, `pen-icons/package.json`, `pen-icons/types/react`, `lucide-react`, `./pen-icons/react/x`.
  - each throws `SpecifierError` whose message starts with the specifier: `pen-icons/react/lucide/../../x`, `pen-icons/react/custom/..%2Fsecret`, `pen-icons/react/LUCIDE/x`, `pen-icons/react/lucide/`, `pen-icons/react/lucide`, `pen-icons/react//x`, `pen-icons/svg`, `~pen-icons/svg`, `pen-icons/svg/lucide/x?url=1`, `?size=0`, `?size=4097`, `?size=016`, `?size=16&size=24`, `?url&raw`, `?foo`, `pen-icons/react/lucide/x?url`, `pen-icons/svg/lucide/x?`, `pen-icons/svg/lucide/x?url&&size=16`, `~pen-icons/vue/lucide/x`, `pen-icons/vue/lucide/x`, `pen-icons/vue`, `pen-icons/reactive`, `pen-icons/react?url`, `pen-icons/svg?raw`.
- [ ] **Step 2: Run** `bun test ./tests/plugin/specifier.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `src/plugin/specifier.ts`.
- [ ] **Step 4: Run** the file. Expected: PASS.
- [ ] **Step 5: Commit** `feat: Pen Icons import specifiers`.

### Task 3: Served modules (JavaScript components, svg, barrel)

**Files:**
- Create: `src/plugin/modules.ts` (core)
- Modify: `src/generate/targets.ts` (share the component's structure between the TSX file and the JS module), `src/generate/markup.ts` if the JSX conversion is split into a tree plus printers
- Test: `tests/plugin/modules.test.ts`

**Interfaces:**
- Consumes: `ParsedImport`, `ComponentTarget` (Task 2).
- Produces:
  - `type ModuleFormat = "esm" | "cjs"`.
  - `interface PackOrigin { npm: string; version: string; spdx: string }` (`null` for `custom`).
  - `function licenceComment(pack: PackId, origin: PackOrigin | null): string` — the exact text from Global Constraints, `/*! … */`.
  - `function iconModule(icon: DrawnIcon, target: ComponentTarget, opts: { format: ModuleFormat; licence: string }): string` — the licence comment, then JavaScript with JSX turned into `jsx`/`jsxs`/`Fragment` from `react/jsx-runtime` (`require` in `cjs`), `useId` from `react` when ids are used, react-native-svg components in `react-native`; the component (named `componentName(pack, name)` inside the module, for React DevTools) is the default export only (`exports.default` with `__esModule` in `cjs`).
  - `function svgModule(markup: string, opts: { format: ModuleFormat; licence: string }): string` — the licence comment, then a default export of the markup string.
  - `function svgAsset(markup: string, licence: string): string` — `<!-- <licence text without the /*! and */> -->\n` + markup + `\n` (the `?url` file's bytes).
  - `const BARREL_COMMENT = "/*! icons drawn by Pen Icons https://pen-icons.bearingkind.com. Licence: pen-icons-NOTICE.md */"`.
  - `function urlModule(urlExpression: string, licence: string, format: ModuleFormat): string` — the licence comment, then a default export of the JavaScript expression the adapter builds (a string literal, or `import.meta.ROLLUP_FILE_URL_<ref>`, …); the value is always a string.
  - `function barrelModule(target: ComponentTarget, icons: readonly { pack: string; name: string }[], format: ModuleFormat): string` — `BARREL_COMMENT`, then for each icon sorted as `supportFiles` sorts them, a re-export of the default of `pen-icons/<target>/<pack>/<name>` as `componentName(pack, name)` (so the bundler shares the per-icon module, whichever prefix imported the barrel).
  - `function markupFor(icon: DrawnIcon, size: number | undefined): string` — `svgDocument` of `pickDrawing(icon, size)` when `size` is set, else of the largest drawing (as `svg/<pack>/<name>.svg`).

`reactFile`/`reactNativeFile` must produce byte-identical output to before
(their existing tests and the goldens hold); the JS module is printed from the
same component description, not from a second hand-written template.

- [ ] **Step 1: Write failing tests:**
  - for Lucide `calendar` and the `tests/fixtures/custom/ring.svg` fixture, drawn with sizes `[16, 24]`: `renderToStaticMarkup` of the `iconModule` (written to a temp dir as `.mjs`, imported) equals that of the plan 1 `reactFile` `.tsx` (imported with Bun, as plan 1's target tests do) for props `{}`, `{ size: 16 }`, `{ size: 20, color: "red", title: "Cal", className: "c" }`; two instances in one render have disjoint ids in both.
  - the `cjs` module, `require`d, renders the same markup as the `esm` one.
  - `react-native`: the module imports only `react-native-svg`, `react` and `react/jsx-runtime`; with `react-native-svg` replaced by a stub module mapping each component to its lowercase SVG tag, its element tree (tags, attributes, `clipRule` on referencing elements) matches the `reactNativeFile` component rendered over the same stub.
  - `licenceComment("lucide", { npm: "lucide-static", version: "1.86.0", spdx: "ISC" })` → `/*! lucide icon via lucide-static@1.86.0 (ISC), drawn by Pen Icons https://pen-icons.bearingkind.com. Licence: pen-icons-NOTICE.md */`; `licenceComment("custom", null)` → `/*! custom icon, drawn by Pen Icons https://pen-icons.bearingkind.com */`.
  - `svgModule` default export equals `markupFor(icon, undefined)`; `markupFor(icon, 16)` is the 16 drawing; `svgAsset` starts with `<!-- lucide icon via lucide-static@1.86.0 (ISC), drawn by Pen Icons` and ends with the markup and `\n`.
  - `urlModule('"/a.svg"', comment, "esm")` starts with `comment` and default-exports `"/a.svg"`.
  - `barrelModule("react", [lucide/calendar, tabler-filled/heart], "esm")` starts with `BARREL_COMMENT` and re-exports `LucideCalendar` from `pen-icons/react/lucide/calendar` and `TablerFilledHeart` from `pen-icons/react/tabler-filled/heart`, in `supportFiles` order.
  - `iconModule` output is identical across two calls and, in `tests/package.test.ts`'s browser VM, `src/plugin/modules.ts` and `src/plugin/specifier.ts` load (add them to its core list).
- [ ] **Step 2: Run** `bun test ./tests/plugin/modules.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `src/plugin/modules.ts` and the shared component description in `targets.ts`.
- [ ] **Step 4: Run** `bun run test && bun run typecheck`. Expected: PASS, goldens untouched.
- [ ] **Step 5: Commit** `feat: JavaScript modules for imported icons`.
