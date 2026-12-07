# Task 16: Turbopack spike (Next 16.5.0, 2026-12-07)

Checked by hand in `tests/projects/next` with cache files written by `createIconServer` + `writeCacheFile`.

- **Config runs.** `next build` (Turbopack): the config function runs twice, both in the main process; the second
  run sees an env variable the first set. Static-generation workers do not run it. `next build --webpack` with
  `experimental.webpackBuildWorker: true`: once in the main process, then once in one worker child (its parent's
  env inherited, so `PEN_ICONS_NEXT_OWNER` reaches it), which runs the `webpack` function for `server`,
  `edge-server` and `client`; with it `false` (and by default when a `webpack` function is set) everything runs once
  in the main process. `next dev`: twice, in the `start-server.js` child; `next dev --webpack`: once, then the
  `webpack` function per compiler (client twice).
- **Bundler signal.** `process.env.TURBOPACK` in the config function: `"auto"` under `next build` and `next dev`
  (`"1"` with `--turbopack`), unset with `--webpack` (Next's `lib/bundler.ts` sets it before loading the config).
- **Aliases.** Exact `turbopack.resolveAlias` keys with `/` and a leading `~` work in build and dev, into
  `node_modules/.cache/pen-icons/`, one module for both prefixes (`sameModule` true). Targets must be `./`-relative,
  resolved from Next's project directory (not `process.cwd()`: `next build ./apps/web` from a workspace root keeps
  the workspace as cwd); absolute paths and `file:` URLs fail. Wildcard keys (`a/*` → `./dir/*.mjs`) work.
  The config function is not told the project directory (no argument, no env variable): builder's call, the wrapper
  takes the directory of the `next.config.*` file (or Next's `next.config.compiled.js` for legacy TS loading) on
  the stack when `withPenIcons` is called, else `process.cwd()`.
- **Unaliased icon.** `pen-icons/react/lucide/bell` in a second page reaches the stub: the build fails while
  collecting page data with the stub's message. An unaliased `~pen-icons/…` fails to compile ("Can't resolve").
- **Queries.** `pen-icons/svg/lucide/calendar?url` and `?size=16` on an aliased icon resolve to the alias target with
  the query kept, and silently give the plain markup. A `turbopack.rules` entry keyed `*.mjs` with
  `condition: { all: [{ path: /node_modules[\\/]\.cache[\\/]pen-icons[\\/]/ }, { query: /./ }] }` and a loader (an
  absolute path to a `.cjs` file) that throws fails the build with the loader's message; unqueried imports pass.
- **`compiler.runAfterProductionCompile`** exists, runs once in the main process after every compiler finished
  (Turbopack and webpack, worker or not), before type checking and page generation, with absolute
  `{ projectDir, distDir }`; a failed compilation never reaches it.
- **Licence comment.** Turbopack drops `/*!` comments from the server output in production: kept only with both
  `experimental.turbopackMinify: { server: false }` and `experimental.turbopackScopeHoisting: false` (README).
