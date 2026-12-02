# Section 4: Packs, config, tune URL

**Start here.** Read the spec's Packs, Config, Seeds and URL encoding
sections, and the plan index. `src/packs/` and `src/config/load.ts` are
Node-only; `src/config/schema.ts` and `src/config/url.ts` are core (no
`node:*`).

**Consumes:** `bindStyle`, `BoundStyle`, `STYLE_NAMES`, `StyleName` (`src/styles/index.ts`, `src/styles/types.ts`);
`ConfigError` (`src/config/errors.ts`); `HatchOverride` (`src/svg/import.ts`).

**Produces for later sections:** `openPack`, `ResolvedConfig`,
`defineConfig`, `resolveConfig`, `loadConfig`, `encodeTuneUrl`,
`decodeTuneFragment`, `TUNE_URL`.

---

### Task 10: Pack adapters

**Files:**
- Create: `src/packs/ids.ts` (core: ids only, so `schema.ts` and `url.ts` can import them), `src/packs/index.ts` (Node)
- Test: `tests/packs.test.ts`

**Interfaces:**
- Produces:
  - `src/packs/ids.ts`: `type PackId = "lucide" | "tabler" | "tabler-filled" | "custom"`, `PACK_IDS: readonly PackId[]`.
  - `src/packs/index.ts`:
  - `interface PackLicense { name: string; spdx: string; url: string }`
  - `interface Pack { id: PackId; version: string | null; license: PackLicense | null; list(): Promise<string[]>; read(name: string): Promise<string> }`
  - `class PackError extends Error { code: "missing-package" | "missing-icon" | "missing-dir"; pack: PackId; icon?: string }`
  - `function openPack(id: PackId, opts: { cwd: string; customDir?: string }): Promise<Pack>`

| Pack | Package | Directory | Licence |
|---|---|---|---|
| `lucide` | `lucide-static` | `icons/` | ISC, `https://github.com/lucide-icons/lucide/blob/main/LICENSE` |
| `tabler` | `@tabler/icons` | `icons/outline/` | MIT, `https://github.com/tabler/tabler-icons/blob/main/LICENSE` |
| `tabler-filled` | `@tabler/icons` | `icons/filled/` | same as `tabler` |
| `custom` | — | `customDir` resolved against `cwd` | `null`; `version` `null` |

The package is resolved from the user's project with
`createRequire(join(cwd, "package.json")).resolve("<pkg>/package.json")`; its
`version` comes from that `package.json`. Missing package → `missing-package`
whose message is `Install <pkg> to use the <id> pack: npm i -D <pkg>`.
`list()` returns sorted names without `.svg`. `read()` of an absent name →
`missing-icon`. Missing custom directory → `missing-dir`.

- [ ] **Step 1: Write failing tests** (with this repo as `cwd`): `lucide` version `1.86.0`, `list()` includes `calendar`, `read("calendar")` starts with `<!-- @license lucide-static`; `tabler-filled` `read("heart")` contains `fill="currentColor"`; `read("calender")` rejects with code `missing-icon`, `icon` `calender`; a temp dir with an empty `package.json` as `cwd` → `openPack("lucide")` rejects `missing-package` and the message contains `npm i -D lucide-static`; `custom` over a temp dir with `a.svg`, `b.svg` lists `["a", "b"]`.
- [ ] **Step 2: Run** `bun test ./tests/packs.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `openPack`.
- [ ] **Step 4: Run** the file. Expected: PASS.
- [ ] **Step 5: Commit** `feat: pack adapters for Lucide, Tabler and custom SVGs`.

### Task 11: Config: schema, resolution, loading

**Files:**
- Create: `src/config/schema.ts`, `src/config/load.ts`
- Modify: `package.json` (dependency `jiti`, exact version), `src/index.ts` (export `defineConfig` and config types)
- Test: `tests/config.test.ts`

**Interfaces:**
- Produces, in `schema.ts` (core):
  - `type Target = "svg" | "react" | "react-native"`
  - `interface PenIconsConfig { schema?: 1; style?: StyleName; settings?: unknown; seed?: string; sizes?: number[]; icons: Partial<Record<PackId, string[] | "*">>; custom?: { dir: string }; overrides?: Record<string, { hatch?: HatchOverride }>; out: { dir: string; targets: Target[]; idPrefix?: string } }` (`settings` typed per style through a `DeepPartial<PenSettings>` overload of `defineConfig`).
  - `interface ResolvedConfig { schema: 1; style: BoundStyle; seed: string; sizes: number[] | undefined; icons: Partial<Record<PackId, string[] | "*">>; customDir: string | undefined; overrides: Record<string, { hatch?: HatchOverride }>; out: { dir: string; targets: Target[]; idPrefix: string } }`
  - `function defineConfig(c: PenIconsConfig): PenIconsConfig` (identity, for types)
  - `function resolveConfig(raw: unknown): ResolvedConfig`
- Produces, in `load.ts` (Node): `CONFIG_FILES = ["pen-icons.config.ts", "pen-icons.config.mjs", "pen-icons.config.js", "pen-icons.config.json"]`, `function loadConfig(cwd: string, file?: string): Promise<{ config: ResolvedConfig; path: string; hash: string }>`. `hash` is SHA-256 hex of the canonical JSON (sorted keys) of `{ style: name, settings, seed, sizes, icons, overrides, idPrefix }`.

Resolution rules: defaults `schema 1`, `style "pen"`, `seed "pen-icons"`,
`idPrefix "pi"`. Unknown keys anywhere → `ConfigError` with the path.
`icons` keys must be pack ids; `custom` in `icons` requires `custom.dir`.
`sizes` are integers in [8, 256], de-duplicated and sorted; an empty array
is an error. `targets` non-empty, each a `Target`, no duplicates. Override
keys are `<pack>/<name>` with a known pack. `idPrefix` matches
`/^[a-z][a-z0-9-]*$/`. `settings` go through `bindStyle(style, settings)`.

- [ ] **Step 1: Write failing tests**: a minimal `{ icons: { lucide: ["calendar"] }, out: { dir: "x", targets: ["svg"] } }` resolves with the defaults above; `settings: { wobbel: 1 }` → `ConfigError` path `settings.wobbel`; `out: { dir: "x", target: ["svg"] }` → path `out.target`; `icons: { feather: [] }` → path `icons.feather`; `sizes: [24, 16, 24]` → `[16, 24]`; `sizes: [4]` → path `sizes.0`; `icons: { custom: ["a"] }` without `custom.dir` → path `custom.dir`; overrides key `"lucide"` → path `overrides.lucide`; `loadConfig` on a temp dir with `pen-icons.config.ts` that imports `defineConfig` from the repo's `src/index.ts` returns the resolved config and a 64-char hash, and the same config with keys in another order gives the same hash; no config file → `ConfigError` path `""` and a message naming the four file names.
- [ ] **Step 2: Run** `bun test ./tests/config.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `schema.ts` and `load.ts` (load `.ts`/`.mjs`/`.js` through `jiti`, `.json` with `JSON.parse`; take the default export).
- [ ] **Step 4: Run** the file. Expected: PASS.
- [ ] **Step 5: Commit** `feat: config schema and loading`.

### Task 12: Tune URL

**Files:**
- Create: `src/config/url.ts`
- Modify: `src/index.ts` (export the URL functions and `TUNE_URL`)
- Test: `tests/url.test.ts`

**Interfaces:**
- Produces: `TUNE_URL = "https://pen-icons.bearingkind.com/"`, `interface TunePayload { style: StyleName; settings: unknown; seed: string; sizes: number[] | undefined; icons: Partial<Record<Exclude<PackId, "custom">, string[] | "*">> }`, `function tunePayload(c: ResolvedConfig): TunePayload`, `function encodeTuneUrl(p: TunePayload, base?: string): string`, `function decodeTuneFragment(fragment: string): TunePayload`.

Format: `<base>#v=1&c=<base64url of UTF-8 JSON with sorted keys>`, no
padding. `custom` icons are left out. `decodeTuneFragment` accepts the
fragment with or without `#`, rejects any `v` other than `1` and any payload
`resolveConfig` would reject (it validates through the same rules), each
with `ConfigError`. Uses `TextEncoder` and `btoa`/`atob`, never `Buffer`.

- [ ] **Step 1: Write failing tests**: round trip `decodeTuneFragment(new URL(encodeTuneUrl(p)).hash)` deep-equals `p`; two payloads differing only in key order encode identically; `icons.custom` is absent from the payload; `#v=2&c=…` throws; a payload with `settings: { wobble: 9 }` throws path `settings.wobble`; a seed with non-ASCII characters (`"сид"`) round-trips.
- [ ] **Step 2: Run** `bun test ./tests/url.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `url.ts`.
- [ ] **Step 4: Run** `bun run test && bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: tune URL encoding`. Run the section's Codex review, fix confirmed findings, append the handoff entry, push.
