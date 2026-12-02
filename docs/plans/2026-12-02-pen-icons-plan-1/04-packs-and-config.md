# Section 4: Packs, config, tune URL

**Start here.** Read the spec's Packs, Config, Seeds and URL encoding
sections, and the plan index. `src/packs/index.ts` and `src/config/load.ts`
are Node-only and exported from `src/node.ts`; `src/packs/ids.ts`,
`src/config/schema.ts` and `src/config/url.ts` are core (no `node:*`) and
exported from `src/index.ts`.

**Consumes:** `bindStyle`, `BoundStyle`, `STYLE_NAMES`, `StyleName`
(`src/styles/index.ts`, `src/styles/types.ts`); `ConfigError`
(`src/config/errors.ts`); `HatchOverride` (`src/svg/import.ts`);
`validateSizes` (`src/draw.ts`).

**Produces for later sections:** `openPack`, `ICON_NAME`, `ResolvedConfig`,
`defineConfig`, `resolveConfig`, `loadConfig`, `tunePayload`,
`encodeTuneUrl`, `decodeTuneFragment`, `TUNE_URL`.

---

### Task 11: Pack adapters

**Files:**
- Create: `src/packs/ids.ts` (core), `src/packs/index.ts` (Node)
- Modify: `src/node.ts` (export `openPack`, `PackError` and types)
- Test: `tests/packs.test.ts`

**Interfaces:**
- Produces:
  - `src/packs/ids.ts`: `type PackId = "lucide" | "tabler" | "tabler-filled" | "custom"`, `PACK_IDS: readonly PackId[]`, `ICON_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*$/`.
  - `src/packs/index.ts`: `interface PackLicense { spdx: string; text: string }`, `interface Pack { id: PackId; version: string | null; license: PackLicense | null; list(): Promise<string[]>; read(name: string): Promise<string> }`, `class PackError extends Error { code: "missing-package" | "missing-icon" | "missing-dir" | "bad-name"; pack: PackId; icon?: string }`, `function openPack(id: PackId, opts: { baseDir: string; customDir?: string }): Promise<Pack>`.

| Pack | Package | Directory | SPDX |
|---|---|---|---|
| `lucide` | `lucide-static` | `icons/` | ISC |
| `tabler` | `@tabler/icons` | `icons/outline/` | MIT |
| `tabler-filled` | `@tabler/icons` | `icons/filled/` | MIT |
| `custom` | — | `customDir` (absolute) | none: `license` and `version` `null` |

The package is resolved from the user's project with
`createRequire(join(baseDir, "package.json")).resolve("<pkg>/package.json")`
(`baseDir` is the config file's directory); `version` comes from that
`package.json`, `license.text` from the package's `LICENSE` file (a package
without one is `missing-package` with that reason). Missing package →
`missing-package`, message `Install <pkg> to use the <id> pack: npm i -D <pkg>`.
`list()` returns sorted names without `.svg`, only those matching
`ICON_NAME` (for `custom`, a non-matching `.svg` file makes `list()` reject
with `bad-name` naming it). `read(name)` rejects a name failing `ICON_NAME`
with `bad-name` before touching the file system, and an absent one with
`missing-icon`. Missing custom directory → `missing-dir`.

- [ ] **Step 1: Write failing tests** (this repo as `baseDir`): `lucide` version `1.86.0`, `license.spdx` `ISC`, `license.text` contains `Feather`; `list()` includes `calendar`; `read("calendar")` starts with `<!-- @license lucide-static`; `tabler-filled` `read("heart")` contains `fill="currentColor"`; `read("calender")` → `missing-icon` with `icon` `calender`; `read("../package")` → `bad-name`; a temp dir with an empty `package.json` → `openPack("lucide")` rejects `missing-package` and the message contains `npm i -D lucide-static`; `custom` over a temp dir with `a.svg`, `b.svg` lists `["a", "b"]`, and adding `a b.svg` makes `list()` reject `bad-name`.
- [ ] **Step 2: Run** `bun test ./tests/packs.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** both files.
- [ ] **Step 4: Run** the file. Expected: PASS.
- [ ] **Step 5: Commit** `feat: pack adapters for Lucide, Tabler and custom SVGs`.

### Task 12: Config: schema, resolution, loading

**Files:**
- Create: `src/config/schema.ts` (core), `src/config/load.ts` (Node), `src/config/load-worker.ts` (Node)
- Modify: `package.json` (dependency `jiti`, exact version), `src/index.ts` (export `defineConfig`, `resolveConfig` and config types), `src/node.ts` (export `loadConfig`)
- Test: `tests/config.test.ts`

**Interfaces:**
- Produces, in `schema.ts`:
  - `type Target = "svg" | "react" | "react-native"`
  - `interface PenIconsConfig { schema?: 1; style?: StyleName; settings?: DeepPartial<PenSettings>; seed?: string; sizes?: number[]; icons: Partial<Record<PackId, string[] | "*">>; custom?: { dir: string }; overrides?: Record<string, { hatch?: HatchOverride }>; out: { dir: string; targets: Target[]; idPrefix?: string } }`
  - `interface ResolvedConfig { schema: 1; style: BoundStyle; seed: string; sizes: number[] | undefined; icons: Partial<Record<PackId, string[] | "*">>; customDir: string | undefined; overrides: Record<string, { hatch?: HatchOverride }>; out: { dir: string; targets: Target[]; idPrefix: string } }` (`customDir` and `out.dir` exactly as written, relative or absolute).
  - `function defineConfig(c: PenIconsConfig): PenIconsConfig` (identity, for types).
  - `function resolveConfig(raw: unknown): ResolvedConfig`.
  - The shared field checks, exported for `url.ts`, each reporting errors under its top-level key: `resolveStyle(style: unknown, settings: unknown): BoundStyle` (paths `style`, `settings.…`), `resolveSeed(raw: unknown): string` (`seed`), `resolveSizes(raw: unknown): number[] | undefined` (`sizes.…`; it calls `validateSizes` from `src/draw.ts`, which owns the rule), `resolveIcons(raw: unknown, opts: { allowCustom: boolean }): Partial<Record<PackId, string[] | "*">>` (`icons.…`).
- Produces, in `load.ts`: `CONFIG_FILES = ["pen-icons.config.ts", "pen-icons.config.mjs", "pen-icons.config.js", "pen-icons.config.json"]`, `function loadConfig(cwd: string, file?: string): Promise<{ config: ResolvedConfig; path: string; baseDir: string; hash: string }>`. `baseDir` is the config file's directory; `out.dir`, `custom.dir` and pack lookup are relative to it. `hash` is SHA-256 hex of the canonical JSON (sorted keys) of every field that changes output: `{ style: name, settings, seed, sizes, icons, overrides, idPrefix, targets, customDir }`.

Resolution rules: defaults `schema 1`, `style "pen"`, `seed "pen-icons"`,
`idPrefix "pi"`. Unknown keys anywhere → `ConfigError` with the path.
`icons` keys must be pack ids; listed names must match `ICON_NAME`;
`custom` in `icons` requires `custom.dir`. `sizes` are integers in
[8, 256], de-duplicated and sorted; an empty array is an error. `targets`
non-empty, each a `Target`, no duplicates. Override keys are
`<pack>/<name>` with a known pack and a valid name. `idPrefix` matches
`/^[a-z][a-z0-9-]*$/`. `settings` go through `bindStyle(style, settings)`.
`.ts`/`.mjs`/`.js` are evaluated in a fresh `node:worker_threads` `Worker`
per call (`load-worker.ts`, which loads the file with
`createJiti(import.meta.url, { fsCache: false })` and posts back the
default export; it must be structured-cloneable plain data, else
`ConfigError`). A new worker has its own module cache, so an edited config
and its local imports are never served stale in a long-running process;
jiti alone cannot promise that, since it hands ESM to Node's own
`import()`. The worker is terminated after each load; `.json` through `JSON.parse`. Any error while
reading, parsing or evaluating the file becomes `ConfigError` with path
`""` and a message naming the file and the original error.

- [ ] **Step 1: Write failing tests**: a minimal `{ icons: { lucide: ["calendar"] }, out: { dir: "x", targets: ["svg"] } }` resolves with the defaults above; `settings: { wobbel: 1 }` → path `settings.wobbel`; `out: { dir: "x", target: ["svg"] }` → path `out.target`; `icons: { feather: [] }` → path `icons.feather`; `icons: { lucide: ["../x"] }` → path `icons.lucide.0`; `sizes: [24, 16, 24]` → `[16, 24]`; `sizes: [4]` → path `sizes.0`; `icons: { custom: ["a"] }` without `custom.dir` → path `custom.dir`; overrides key `"lucide"` → path `overrides.lucide`; `loadConfig` on a temp dir holding `sub/pen-icons.config.ts` (importing `defineConfig` by relative path from this repo's `src/index.ts`), called with `file` pointing at it, returns `baseDir` `<tmp>/sub` and a 64-char hash; the same config with keys in another order hashes the same, and changing only `targets` changes the hash; loading leaves no new files in the temp dir or in `node_modules/.cache`; no config file → `ConfigError` path `""` naming the four file names; malformed JSON, and a `.ts` config that throws on import, → `ConfigError` whose message names the file; in one process, loading an `.mjs` config that imports a local `./seed.mjs`, editing `seed.mjs`, and loading again returns the new seed (same for `.ts`); the packed-package test (Task 16) repeats this under Node through `pen-icons/node`.
- [ ] **Step 2: Run** `bun test ./tests/config.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `schema.ts` and `load.ts`.
- [ ] **Step 4: Run** the file. Expected: PASS.
- [ ] **Step 5: Commit** `feat: config schema and loading`.

### Task 13: Tune URL

**Files:**
- Create: `src/config/url.ts`, `src/base64.ts` (core: `utf8ToBase64(s: string): string` and `base64ToUtf8(b: string): string`, standard alphabet with padding, through `TextEncoder`/`TextDecoder` and `btoa`/`atob` on byte strings; `url.ts` maps them to base64url)
- Modify: `src/index.ts` (export the URL functions and `TUNE_URL`)
- Test: `tests/url.test.ts`

**Interfaces:**
- Produces: `TUNE_URL = "https://pen-icons.bearingkind.com/"`, `interface TunePayload { style: StyleName; settings: unknown; seed: string; sizes?: number[]; icons: Partial<Record<Exclude<PackId, "custom">, string[] | "*">> }`, `function tunePayload(c: ResolvedConfig): TunePayload`, `function validateTunePayload(raw: unknown): TunePayload`, `function encodeTuneUrl(p: TunePayload, base?: string): string`, `function decodeTuneFragment(fragment: string): TunePayload`.

Format: `<base>#v=1&c=<base64url of UTF-8 JSON with sorted keys>`, no
padding. `tunePayload` drops `custom` icons, and omits `sizes` when unset.
`encodeTuneUrl` accepts only an `http:` or `https:` base (else
`ConfigError` path `url`) and replaces any existing fragment.
`validateTunePayload` uses the shared field checks from `schema.ts`
(`resolveIcons` with `allowCustom: false`), rejects unknown keys, and
returns the canonical shape. `decodeTuneFragment` accepts the fragment with
or without `#`, rejects any `v` other than `1` and anything
`validateTunePayload` rejects, each with `ConfigError`. Uses `TextEncoder`,
`TextDecoder`, `btoa` and `atob`, never `Buffer`.

- [ ] **Step 1: Write failing tests**: round trip `decodeTuneFragment(new URL(encodeTuneUrl(p)).hash)` deep-equals `p`, with and without `sizes`; two payloads differing only in key order encode identically; `tunePayload` of a config with custom icons has no `custom` key; decoding a payload containing `icons.custom` throws path `icons.custom`; `#v=2&c=…` throws; `settings: { wobble: 9 }` throws path `settings.wobble`; a seed `"сид"` round-trips; `encodeTuneUrl(p, "javascript:alert(1)")` throws path `url`; a base with a query `https://x/?a=1` keeps the query.
- [ ] **Step 2: Run** `bun test ./tests/url.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `url.ts`.
- [ ] **Step 4: Run** `bun run test && bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: tune URL encoding`. Run the section's Codex review, fix confirmed findings, append the handoff entry, push.
