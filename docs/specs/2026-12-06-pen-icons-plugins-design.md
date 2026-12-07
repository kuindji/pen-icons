# Pen Icons: bundler plugins (plan 2)

Date: 2026-12-06. Status: approved by the owner on 2026-12-06; plan 2 (docs/plans/2026-12-06-pen-icons-plan-2.md) approved by the owner on 2026-12-07, including the Vite `?raw`/`?url` limitation below. Plan 2 done (2026-12-07, 929b376).

Extends [the main design](2026-12-02-pen-icons-design.md) (Roadmap item 2,
approach C). Everything there still holds unless this document says
otherwise: determinism, no network, no telemetry, no third-party icons in the
package, licences pass through, branding outside the drawings, Bun for
development, behaviour-only tests, no `any`.

## Intent

`pen-icons generate` (plan 1) needs a step that writes files, plus a list of
every icon in the config. Plan 2 lets a developer import an icon in their
code and have their bundler draw it at build time, with the same core and the
same drawing. This is meant to be the easiest way in, because adoption is the
point of the project (main spec, Intent). Projects differ in their habits, so
plan 2 covers as many of them as it can: per-icon imports, one barrel of the
configured icons, and generated files kept up to date by the bundler.

## Goals

1. Three ways in, all from the one `pen-icons.config.ts`:
   - **A, per-icon imports:** `import Calendar from "pen-icons/react/lucide/calendar"`.
     Importing the icon is what gets it drawn. Nothing is written to disk.
   - **C, barrel:** `import { LucideCalendar } from "pen-icons/react"`, which
     exports every icon the config's `icons` lists, as `index.ts` does today.
     No components are written to disk; its types come from one committed
     declaration file (see TypeScript).
   - **B, generate from the bundler:** a plugin option runs `generate` when
     the build or dev server starts, and again in dev when the config or a
     custom SVG changes.
2. Bundlers: Vite, webpack, Rspack, Rollup, esbuild (one implementation over
   `unplugin`), Metro (its own resolver), Next.js (a config wrapper: webpack
   gets the plugin; Turbopack gets B plus aliases), and a Jest resolver so
   tests render real icons. Each bundler has its own test project in this
   repo, pinned to that bundler's current major release.
3. No TypeScript setup for the default import form.
4. A module drawn by the plugin draws exactly what `generate` writes for the
   same icon and config.

## Non-goals

Separate npm packages per bundler; a runtime-drawing component; Vue/Svelte/
Angular component targets (the `svg` target serves them as markup or URL);
Parcel, Farm, Rolldown as tested targets (the `unplugin`
adapters for them may work; the README names only tested bundlers); a disk
cache of our own for unplugin bundlers (drawing costs about 2.3 ms per icon
with two sizes, measured 2026-12-06 on 300 Lucide icons; webpack and Rspack
have their own persistent caches).

## Anti-goals

- A plugin module that draws differently from `generate`, or differently
  between runs, machines or bundlers.
- Network access, telemetry, or writes anywhere but the plugin's cache
  folder, the barrel's declaration file and (in mode B) `out.dir`.
- A missing plugin failing silently or with a bundler's generic error when
  the default import form is used.
- "Should work" claims in the README for bundlers without a test project.

## Approaches considered

Each in its own message to the owner, 2026-12-06.

- **What a plugin does.** A: per-icon imports drive drawing (unplugin-icons'
  model). B: the plugin runs `generate`. C: one virtual barrel mirroring
  `index.ts`. **Owner: all three**, because projects have their own
  conventions and covering more of them helps adoption.
- **Which bundlers.** 1: broad (Vite, webpack, Rspack, Rollup, esbuild,
  Metro, Next wrapper, each tested). 2: Vite, webpack, Metro tested, the
  rest "should work". 3: Vite and Metro only. **Owner: 1.**
- **Import path.** `pen-icons:react/…` (a scheme, needs tsconfig setup,
  webpack reads it as a URL scheme); `pen-icons/react/…` (a real subpath:
  types with no setup, a stub with a clear error without the plugin);
  `~pen-icons/react/…` (unplugin-icons' convention, needs tsconfig setup).
  The owner asked whether the real subpath could fall back to the original
  icon without a plugin; it cannot without shipping thousands of per-icon
  stubs over each pack's own React package (which users rarely have), and
  never for custom icons. **Owner: `pen-icons/…` as the default with an
  error stub, and `~pen-icons/…` as an alias resolving to the same module.**
- **`svg` target.** A URL to an emitted asset; the markup string; both by
  query. **Owner: both, markup by default, `?url` for the asset.**
- **Licence notice** without written files. A per-module comment; one emitted
  notice file; both. **Owner: both** (full texts in an emitted file, a
  one-line comment per module).
- **Packaging.** One package with subpaths; separate `@pen-icons/*`
  packages. **Owner: one package.**

## Decided by the owner (2026-12-06)

- Modes A, B and C, all reading the one config file.
- Bundlers: Vite, webpack, Rspack, Rollup, esbuild, Metro, Next (wrapper),
  Jest (resolver), each with its own test project.
- Import paths `pen-icons/<target>/<pack>/<name>` (default, no TypeScript
  setup, an error stub without the plugin) and `~pen-icons/<target>/<pack>/<name>`
  (alias, one tsconfig line); both resolve to one module.
- `svg` imports give the markup string by default and an asset URL with `?url`.
- Licence: an emitted `pen-icons-NOTICE.md` with full texts where the bundler
  can emit files, and a one-line licence comment in every module.
- One package, `pen-icons`, with a subpath per bundler.
- Barrel types come from a committed declaration file the tools write
  (`pen-icons.d.ts` by default), checked for drift like generated output.
- Without a config file, per-icon imports (A) work on the defaults.
- Mode B takes `generate: true` (write) or `generate: "check"` (write
  nothing, fail on drift); nothing depends on the environment.
- On Metro and Jest, edits to the config or a custom SVG take effect after a
  restart with a cleared cache; live updates are for the unplugin bundlers.
  (Plan 2's test projects observed that a restart alone is enough; the README
  says so.)
- Dogfood in the Taskflow UI first (the owner's app that will not be
  released): its Lucide-derived Pen icons come from `pen-icons/vite`, as long
  as they look the same as today; its custom-drawn icons stay as they are.

## Design

### Import specifiers

```
pen-icons/<target>/<pack>/<name>[?query]     A: one icon
~pen-icons/<target>/<pack>/<name>[?query]    A: the same, alias
pen-icons/<target>                           C: barrel (react, react-native)
~pen-icons/<target>                          C: the same, alias
```

- `<target>` is `react`, `react-native` or `svg`; `<pack>` a pack id;
  `<name>` an icon name matching `ICON_NAME`. Anything else under the prefix
  is an error naming the specifier and what is allowed.
- Both prefixes resolve to one module id per icon and target, so a bundle
  that uses both forms contains the icon once.
- Queries apply to `svg` only: `?url` (asset URL), `?raw` (markup, the
  default spelled out), `?size=<n>` (the drawing `pickDrawing` picks for
  `n`; without it, the largest drawing, as `svg/<pack>/<name>.svg`). They
  combine (`?url&size=16`). An unknown query key, or a query on a component
  target, is an error.
- There is no `svg` barrel: `generate` writes no `svg/index.ts` either.

### What each import gives

- **`react`, `react-native`, one icon:** a default export, the component
  `generate` writes for that icon (`reactFile`/`reactNativeFile`), with the
  same props, size picking, `useId` ids and drawing. Default export only
  (builder's call, recorded here: TypeScript cannot type a per-icon named
  export through one declaration for all icons; the barrel gives the names).
- **Barrel:** named exports `componentName(pack, name)` for every icon the
  config's `icons` lists (`"*"` expanded), plus the type `PenIconProps`.
- **`svg`:** a default export `string`: the markup (`svgDocument(body)`,
  ink `currentColor`) or, with `?url`, the URL of an emitted `.svg` asset
  whose bytes are the markup.
- Modules are served as JavaScript (ESM; CommonJS where Jest needs it), not
  TSX, so they need no loader in the user's bundler config. JSX becomes
  `react/jsx-runtime` calls. Rendering a served component and the generated
  `.tsx` for the same icon and props gives identical markup (tested).
- Every module starts with a licence comment that minifiers keep:
  `/*! <pack> icon via <npm package>@<version> (<SPDX>), drawn by Pen Icons
  https://pen-icons.bearingkind.com. Licence: pen-icons-NOTICE.md */`
  (custom icons: `/*! custom icon, drawn by Pen Icons … */`). Plain-text
  SVG assets carry the same text as an XML comment, and the module exporting
  an asset's URL carries the icon's comment too. Barrel modules start with
  `/*! icons drawn by Pen Icons https://pen-icons.bearingkind.com. Licence:
  pen-icons-NOTICE.md */`. A minifier that moves `/*!` comments into a
  separate licence file (webpack's default) still keeps them in the build. Whether each bundler's
  default minifier keeps it is tested; where one does not, the README says
  how to keep it.

### Modes and the config

- The plugin finds the config the way the CLI does, from the bundler's root
  (Vite `root`, webpack `context`, Metro `projectRoot`, otherwise the
  process's working directory). Option `config` names another file. The
  plugin's own options are only about the plugin (`config`, `generate`,
  where needed `cacheDir`); drawing settings live only in the config.
- **No config file** (and no `config` option): mode A draws with the
  defaults (style `pen`, seed `"pen-icons"`, default settings, no sizes, no
  custom pack), and the plugin prints once per process one line naming Pen
  Icons, saying no config was found and that a config with a seed of their
  own makes the set theirs, with the website. The barrel, mode B and
  `custom` imports fail with an error saying they need a config. A `config`
  option naming a file that does not exist is an error.
- `icons` and `out` become optional in the config. `generate`, `preview`,
  `tune`, the barrel and mode B fail with a ConfigError naming the missing
  key when they need it. A config file that `generate` accepted before plan
  2 hashes to the same `configHash`.
- Mode A draws any icon of any supported pack installed in the project, and
  any custom icon in `custom.dir`, whether or not `icons` lists it.
  `overrides`, `seed`, `settings`, `sizes`, `style` and `out.idPrefix`
  apply as in `generate` (`drawRequestFor`). An override for an icon no
  module uses is not an error in A or C (it is one in `generate`, as now).
- **Mode B** (`generate: true`): runs `generate` at build start and, in dev,
  again after the config or a custom SVG changes (in Vite's dev server before
  it serves anything, so the app never races it, but a failure is reported
  to the page instead of stopping the server). From a bundler, `generate: true` writes the outputs;
  it writes the declaration file only in dev or watch mode. Its failures fail the build
  (or show in the dev overlay), with `generate`'s messages. It keeps every
  `generate` safety rule. A and C still work alongside it.
  `generate: "check"` runs `generate --check` at build start instead: nothing
  is written, and any difference fails the build with the paths that differ.
  Neither value looks at the environment (`CI` or `NODE_ENV`).

### TypeScript

- `pen-icons/react/*`, `pen-icons/react-native/*` and `pen-icons/svg/*` get
  types from the package's `exports` (`types` conditions): a component typed
  with `PenIconProps` (React or React Native), or `string`. A misspelt icon
  name therefore type-checks and fails at build time with the pack's error.
- `pen-icons/tilde/react`, `pen-icons/tilde/react-native` and
  `pen-icons/tilde/svg` (types only, one per target so an `svg`-only project
  never loads React types) declare the `~pen-icons/*` modules for users of
  the alias: one `"types"` entry or `/// <reference>` per target used.
- **Barrel types** (owner, 2026-12-06): a declaration file the tools write,
  which the user commits. It declares `pen-icons/react`,
  `pen-icons/react-native`, `~pen-icons/react` and `~pen-icons/react-native`
  with a named export per icon the config's `icons` lists (`"*"` expanded)
  and `PenIconProps`.
  - Path: the config's new key `types` (relative to the config file, and
    inside the config file's directory; not inside `out.dir`), default
    `pen-icons.d.ts` beside it; `types: false` writes none. A config that
    does not set `types` and whose `out.dir` would contain the default
    (a plan 1 config with `out.dir: "."`) gets no declaration and a one-line
    note, never an error, so existing configs keep loading. No component of
    the path below the config's directory may be a symlink. If the path is not
    covered by the project's tsconfig `include`, the README shows the one line
    that adds it.
  - Written by `pen-icons generate`, by a new `pen-icons types` command, and by
    the plugin when its dev server (or watch mode) starts and after each
    config edit or change in a `custom: "*"` folder's listing (Vite, webpack,
    Rspack, Rollup, and Next in dev; esbuild, Metro and Jest never write it:
    their users run `pen-icons types`). A production build never writes it,
    and with `generate: "check"` the plugin only checks it. `generate --check`, `types --check`
    and `generate: "check"` fail when it differs.
  - Its first line is the generated header; an existing file without it is
    never overwritten (plan 1's ownership rule). It is written only when its
    content differs. It needs a config with `icons`; with no `icons` nothing
    is written.
  - It must not break type-checking in a project without React or React
    Native types (an `svg`-only project): how is the builder's call, tested
    in a fixture project without them.
  - Without the file, a barrel import still bundles and runs; only `tsc`
    complains.

### Without the plugin

`pen-icons/react…`, `pen-icons/react-native…` and `pen-icons/svg/…` resolve
(through `exports`) to a stub that throws, at import time, an error naming
the import family (`pen-icons/react/…`; a stub file cannot see the full
specifier, since `exports` maps every icon to it: builder's call, recorded
here) and saying to add the plugin, or under Next with Turbopack or
`bun test` to list the icon in `icons`, with the README's anchor. The
per-icon stubs have a default export so a static default import reaches the
throw. A static named import from a barrel stub fails earlier, with the
bundler's or Node's own missing-export error (Node names the requested
specifier and the missing export; bundlers name the stub file, hence the
stub files' names, `pen-icons-plugin-missing.<target>.js`). Under the `bun`
export condition, our subpaths map to paths that do not exist
(`pen-icons-plugin-missing/<target>/*.js`), so each specifier keeps its own
identity for `bun test`'s `mock.module` (which keys mocks by resolved file)
and an unlisted icon fails with Bun's "Cannot find package" error. The `pen-icons` and
`pen-icons/node` entries are unchanged.

Known limitation (found in plan review; for the owner to confirm with the
plan): Vite handles `?raw` and `?url` itself, on whatever file a specifier
resolves to, so without the plugin `pen-icons/svg/…?raw` gives the stub's
source text and `…?url` a URL to the stub, instead of an error. No package
file can prevent that. The stub's source begins with a comment carrying the
same message, so the text says what is wrong, and the README states the
limitation.

### Bundlers

| Subpath | Bundler | How |
|---|---|---|
| `pen-icons/vite` | Vite | unplugin, `enforce: "pre"` |
| `pen-icons/webpack` | webpack 5 | unplugin |
| `pen-icons/rspack` | Rspack | unplugin |
| `pen-icons/rollup` | Rollup | unplugin |
| `pen-icons/esbuild` | esbuild | unplugin |
| `pen-icons/bun` | Bun (`Bun.build`, and `bun test` through a preload) | unplugin, or a hand-written Bun plugin if unplugin's cannot serve runtime imports |
| `pen-icons/metro` | Metro (Expo, bare React Native) | `withPenIcons(metroConfig, options)`: a resolver in front of the project's own |
| `pen-icons/next` | Next.js | `withPenIcons(nextConfig, options)` |
| `pen-icons/jest` | Jest | a resolver |

- Bundlers, `unplugin`'s targets, Metro, Next and Jest are optional peer
  dependencies; `unplugin` is a dependency at an exact version.
- **Metro** (changed 2026-12-06, builder's call after the plan review: Metro
  0.87 has virtual modules): the resolver returns each drawn module as a
  Metro virtual module (`type: "virtualModule"`, with
  `resolver.unstable_allowVirtualModules` turned on by the wrapper), keyed by
  a virtual path per specifier. No cache folder on Metro; Metro versions
  without virtual modules are not supported. `?url` on Metro is an error
  (React Native has no URL for an SVG). Metro cannot emit files, so React
  Native projects get the licence texts from `pen-icons notice` (below).
- **Next:** under webpack (`next dev --webpack`, `next build --webpack`) the
  wrapper adds the webpack plugin. Under Turbopack (the default since Next 16)
  there is no resolve hook, so the wrapper draws ahead of time (builder's
  call, recorded here): when the Next config loads under Turbopack (and only
  then), it writes the served
  modules (the same JavaScript the plugin serves, licence comment included)
  for every icon the config's `icons` lists, for `react`, `react-native`,
  the barrels and plain `svg` (no query), into the cache folder, and aliases
  the specifiers to them with `turbopack.resolveAlias`. It never writes into
  the user's source tree unless `generate` is set (mode B, as above). So on
  Turbopack, per-icon imports work only for listed icons, and `svg` queries
  are not supported; the README says both. An unlisted icon resolves to a
  stub that throws an error saying Turbopack needs it in `icons`, where
  aliases allow that. Whether `resolveAlias` can do this (wildcards,
  per-icon entries, aliasing into `node_modules/.cache`) is confirmed by a
  spike at the start of the Next section; if it cannot, the plan returns to
  the owner before building the Turbopack path.
- **Jest:** `pen-icons/jest` is a Jest `resolver` that handles Pen Icons
  specifiers (writing modules to the cache folder, default
  `node_modules/.cache/pen-icons/`, in files named by the content's hash,
  as CommonJS Jest runs without transforming; a failing icon resolves to a
  module that throws its message, since Jest replaces resolver errors with
  "Cannot find module") and passes every other request to
  Jest's default resolver, or to a resolver the user names in its options.
  Jest resolves synchronously; how the config is loaded for it is the
  builder's call (the README shows at most the Jest config lines it needs).
- **Bun** (builder's call, recorded here, 2026-12-06): the Taskflow UI tests
  with `bun test`, which runs no Vite plugins, so the dogfood needs
  `pen-icons/bun`; it gets its own test project like the others. `Bun.build`
  takes the plugin as any bundler does. Bun's runtime plugins are not
  consulted for package imports (checked on Bun 1.4.4), so under `bun test`
  a preload registers every icon the config's `icons` lists with
  `mock.module`, under both prefixes; as on Turbopack, only listed icons
  work there and `svg` queries are not supported.
- **Vitest** runs Vite plugins, so `pen-icons/vite` covers it; the Vite test
  project includes a Vitest test rendering an icon (builder's call, recorded
  here: the README may then name Vitest as tested).
- **Metro and Jest edits** (owner, 2026-12-06): Metro and Jest cache
  resolutions, so edits to the config or a custom SVG take effect after a
  restart with a cleared cache (`expo start -c`, `jest --clearCache`). The
  README says so, with the behaviour the Metro and Jest test projects
  observe (a restart may be enough without clearing). Jest's content-hash
  file names and Metro's virtual-module sources mean a restart never serves
  a stale drawing.

### Licence notice

- Bundlers that can emit files (Vite, Rollup, webpack, Rspack, esbuild,
  `Bun.build`) emit `pen-icons-NOTICE.md` into the build output: the same
  text as `NOTICE.md` for the packs whose icons are in that build's output
  (read from the build's own module list, so a cached module counts and a
  removed import stops counting).
- `pen-icons notice [--out <file>]`: a new CLI command writing that text
  for every supported pack installed in the project, and `custom` when
  `custom.dir` is set (default file `pen-icons-NOTICE.md` beside the
  config). For Metro and Next-under-Turbopack builds (and anyone who wants
  the file in their repo). Generated files from `generate` keep plan 1's
  headers unchanged: `NOTICE.md` already travels with them in `out.dir`.

### Dev server, caching, errors

- Drawn modules are kept in memory per plugin instance, keyed by the
  config's hash, the pack's version and (custom) the file's stamp; each load
  re-checks the stamps of the config and of the custom file it reads, so a
  rebuild in any watch mode never serves a stale drawing. A config change
  also re-resolves the packs (`custom.dir` may have moved). No disk
  cache of our own for unplugin bundlers.
- Editing the config invalidates every Pen Icons module (a full reload is
  acceptable). Editing a custom SVG invalidates that icon's modules. A
  `package.json` change of an installed pack takes effect on restart
  (builder's call).
- An icon that fails (unknown name, unreadable SVG, a pack not installed, a
  config error) fails that module with `generate`'s message, prefixed with
  the specifier. In dev the overlay shows it and the rest of the app keeps
  running; a production build fails. Next's config-time work (Turbopack
  drawing, mode B, the declaration) reports in Next's terminal, since Next
  has no plugin overlay for it, and only in the build and dev phases
  (`next start` does no Pen Icons work).
- Served modules are byte-identical across runs and machines for the same
  config, pack versions, Pen Icons version and specifier.

### Dogfood: the Taskflow UI

All of the owner's apps already use Pen icons drawn by BearingKind's
renderer. Some are custom drawings, which stay as they are. Others were
taken from Lucide; those can come from this package, as long as they look
the same. The Taskflow UI (`~/Projects/taskflow/packages/ui`, Vite 6, React)
goes first, because the owner will not release it.

- Today: `scripts/sync-pen-icons.ts` copies about 75 BearingKind drawings
  into `sources.generated.ts`, and `PenIcon` (`name`, `turn`, `className`,
  `aria-label`) injects their markup with per-instance ids.
- After: the icons taken from Lucide are drawn by `pen-icons/vite` from
  `lucide-static`; the sync script keeps only the custom drawings. `PenIcon`
  keeps its props and its callers are unchanged. Which icons came from Lucide,
  and the Lucide name for each (`close` may be `x`), is a table the section
  builds from BearingKind's sources and the owner confirms.
- "Look the same" is judged by the owner on a side-by-side sheet: each
  icon as it is today and as the plugin draws it, at the sizes Taskflow
  uses, light and dark. The seed and settings in Taskflow's
  `pen-icons.config.ts` are tuned toward today's look; identical wobble is
  not expected (BearingKind's drawings were fitted by hand). An icon the
  owner rejects stays with the sync script.
- Taskflow depends on the unpublished package through a local `file:`
  dependency on this repository's packed tarball (builder's call, recorded
  here; it becomes an npm version after release). Taskflow's own tests,
  type-check and build pass, and the app is checked running.
- Taskflow pins Vite 6, so the Vite test project runs against Vite 6 as well
  as the current major.
- Work in the Taskflow repository happens on its `main`, as in this one.

## Left to the builder

- The JavaScript emitter for components (shared with, or alongside,
  `markup.ts`), and how the TSX targets and it stay in step.
- Module ids per bundler (`\0` prefixes, query handling), HMR wiring, the
  hash used for cache file names.
- How Jest loads the config synchronously.
- Peer dependency ranges, test project layout, how test projects install the
  packed package (as plan 1's Task 16 does).
- Error wording.
