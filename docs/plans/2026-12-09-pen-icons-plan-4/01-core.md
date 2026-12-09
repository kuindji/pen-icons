# Section 1: Core additions

**Start here.** Read the configurator spec ("State", "`pen-icons tune`",
"Determinism and checks") and the main spec's "Config" and "URL encoding".
Code to read first: `src/config/schema.ts` (`ResolvedConfig`,
`resolveConfig`, `canonicalJson`), `src/config/load.ts` (`CONFIG_FILES`,
`loadConfig`, `configHash`), `src/config/url.ts`, `src/draw.ts`,
`src/generate/outputs.ts` (`buildOutputs`, `OutputContext`), `src/index.ts`,
`tests/config.test.ts` (how a temp `.ts` config importing `pen-icons` is set
up and loaded).

Everything here is core: browser-safe, exported from `src/index.ts`, covered
by the browser-sandbox test. No drawing changes.

---

### Task 1: The config writer

**Files:**
- Create: `src/config/source.ts`
- Modify: `src/index.ts` (exports)
- Test: `tests/config/source.test.ts`

**Interfaces:**
- Consumes: `ResolvedConfig`, `resolveStyle`, `TunePayload`. Not `CONFIG_FILES` (it lives in the Node loader).
- Produces:
  - `type ConfigFormat = "ts" | "mjs" | "js" | "json"`; `configFormatOf(path: string): ConfigFormat` (by the extension alone: `.ts`, `.mjs`, `.js`, `.json`; anything else throws `ConfigError("", …)`).
  - `withTuned(c: ResolvedConfig, p: TunePayload, custom: readonly string[] | "*"): ResolvedConfig` — `style` (with complete settings), `seed`, `sizes` and pack `icons` from `p`; `icons.custom` = `custom` (sorted, or `"*"`; absent when an empty list); when the selection is empty, `icons` is `{}` if `c.icons` was defined (an explicit empty list, which `generate` accepts and which clears its files) and absent if it was not; every other field (`customDir`, `overrides`, `out`, `types`) from `c`.
  - `configSource(c: ResolvedConfig, format: ConfigFormat): string` — the file text, ending in a newline.

Text rules: `ts`, `mjs` and `js` are `import { defineConfig } from "pen-icons";`, a blank line, then `export default defineConfig({…});`; `json` is the same object as `JSON.stringify(obj, null, 4)`. Keys in this order, each written only when it differs from "unset": `style`, `settings` (always, complete), `seed`, `sizes`, `icons` (packs in `PACK_IDS` order, a whole pack as `"*"`), `custom: { dir }`, `overrides` (non-empty), `out` (`dir`, `targets`, and `idPrefix` only when not `"pi"`; omitted when empty), `types` (`false` for `null`, omitted when `"pen-icons.d.ts"`). Object literals indent by four spaces; keys are bare when they match `/^[A-Za-z_$][\w$]*$/`, else JSON-quoted; strings and numbers as `JSON.stringify` writes them.

- [ ] **Step 1: Write failing tests:** the exact text of `configSource` for `resolveConfig({ style: "stamp", seed: "app", icons: { lucide: ["bell"] } })` in `ts` (the full file as a string literal, every Stamp setting present); the `json` text of the same; for each of the four formats, in a temp folder: write `configSource(withTuned(c, p, ["logo"]), fmt)` for a `c` with `custom: { dir: "./svg-src" }`, an override `"lucide/bell": { hatch: "none" }`, `out: { dir: "icons", targets: ["svg", "react"], idPrefix: "app" }` and `types: false`, and a payload `p` whose icons include `tabler: "*"`; the temp folder has a stub package `node_modules/pen-icons/` (`package.json` with `"type": "module"` and `"exports": "./index.ts"`; `index.ts` is `export * from "<repo>/src/index.ts"`) so the written `"pen-icons"` import resolves as written (the shared helper `tests/stub-package.ts`, `stubPenIcons(dir: string): void`, which Task 4 reuses); load it with `loadConfig` and compare the resolved fields directly, not only `configHash` (which skips `out.dir` and `types`), and never whole `style` objects (they hold functions): `style.name`, `style.settings`, `seed`, `sizes`, `icons` (with `tabler: "*"` and `custom: ["logo"]`), `customDir === "./svg-src"`, `overrides`, `out` (all three fields) and `types === null`; repeat once with `types: "types/icons.d.ts"`; `withTuned(c, p, "*")` writes `custom: "*"`; `withTuned` with an empty selection gives `icons === undefined` for a config without `icons` and `{}` for one with them; `configFormatOf("x/pen-icons.config.mjs") === "mjs"`, `configFormatOf("a.yaml")` throws.
- [ ] **Step 2: Run** `bun test ./tests/config/source.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `src/config/source.ts` and export its three functions and the type from `src/index.ts`.
- [ ] **Step 4: Run** `bun test ./tests/config/source.test.ts ./tests/package.test.ts && bun run typecheck`. Expected: PASS (the sandbox test proves it browser-safe).
- [ ] **Step 5: Commit** `feat: write a config file from a resolved config`.

### Task 2: A browser-safe config hash, and a zip writer

**Files:**
- Create: `src/config/hash.ts`, `src/zip.ts`
- Modify: `src/config/load.ts` (`configHash` uses `configHashInput`), `src/index.ts`
- Test: `tests/config/hash.test.ts`, `tests/zip.test.ts`

**Interfaces:**
- Produces:
  - `configHashInput(c: ResolvedConfig): string` — the canonical JSON `configHash` hashes today (same fields, same nulls); `configHash` becomes `sha256(configHashInput(c))`, digest unchanged.
  - `sha256Hex(text: string): Promise<string>` — UTF-8, `globalThis.crypto.subtle.digest("SHA-256", …)`, lowercase hex.
  - `zipFiles(files: ReadonlyMap<string, string | Uint8Array>): Uint8Array` — a stored (method 0) zip, entries in map order, names UTF-8 with general-purpose flag bit 11, every entry dated 1980-01-01 00:00 (DOS date `0x0021`, time `0`), own CRC-32 table. Same input, same bytes. No ZIP64: more than 65 535 entries, or any size or offset over `0xFFFFFFFF`, throws `ZipLimitError` (exported) before writing anything; the page turns it into "Too many files: pick fewer icons, sizes or targets".

- [ ] **Step 1: Write failing tests:** `await sha256Hex(configHashInput(c)) === configHash(c)` for three configs (defaults; Stamp with sizes and icons; one with overrides and `customDir`); the pinned digest in `tests/config.test.ts` still passes untouched; `zipFiles` of `a.txt` = `"hello"` and `d/ü.svg` = `"<svg/>"`: bytes start with `PK\x03\x04`, the CRC field of the first entry is `0x3610a686`, two calls give equal bytes, and when `unzip` is on the PATH (`test.skipIf`), `unzip -Z1` lists both names and `unzip -p` returns both contents; an empty map is a valid empty zip (22-byte end record only); 65 535 one-byte entries zip, 65 536 throw `ZipLimitError`.
- [ ] **Step 2: Run** `bun test ./tests/config/hash.test.ts ./tests/zip.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** both modules; move `configHash`'s field object into `configHashInput`; export `configHashInput`, `sha256Hex`, `zipFiles`, `ZipLimitError` from `src/index.ts`.
- [ ] **Step 4: Run** `bun test ./tests/config ./tests/zip.test.ts ./tests/config.test.ts ./tests/package.test.ts && bun run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: browser-safe config hash input and a zip writer`.

### Task 3: Payload without icons, work reporting, the tune protocol types

**Files:**
- Create: `src/tune-protocol.ts`, `src/generate/clashes.ts`
- Modify: `src/generate/run.ts` (`checkConfiguredIcons` uses `outputClashes`; its results unchanged), `src/config/url.ts` (`tunePayload`), `src/draw.ts` (`DrawRequest.onWork`), `src/index.ts` (exports). `src/version.ts` stays Node-only and is not exported from the core: the page gets the generator string from `TuneInitial.generator`.
- Test: `tests/url.test.ts`, `tests/draw.test.ts`, `tests/tune-protocol.test.ts`

**Interfaces:**
- Produces:
  - `tunePayload(c)` no longer requires `icons`: a config without them gives `icons: {}` (still never `custom`).
  - `DrawRequest.onWork?: (size: number | undefined, work: number) => void` — called once per drawing, in `drawings` order, with the work `drawIcon` already computes for its budget check, before that check (so an over-budget icon still reports).
  - `src/tune-protocol.ts` (types and one validator; no `node:*`):
    ```ts
    interface PackInfo { id: PackId; version: string | null; license: { spdx: string; text: string } | null; names: string[]; error: string | null } // error: the pack is installed but cannot be listed (names [])
    interface IconSet { id: string; label: string; icons: { pack: PackId; name: string }[] }
    interface TuneInitial {
        payload: TunePayload; custom: string[] | "*"; customDir: string | null;
        overrides: Record<string, IconOverride>; idPrefix: string; targets: Target[];
        file: { name: string; format: ConfigFormat; revision: string } | null; // revision: see below
        canSave: boolean;
        generator: string; // `pen-icons@<version>`, for the manifest
    }
    // revision: sha256Hex over the config's absolute path, its bytes, each of LoadedConfig.dependencies (path and
    // bytes, in order), and the canonical JSON of the loaded config's values (configHashInput plus out.dir and
    // types), so a change that reaches the values through an import the dependency list misses (node_modules,
    // createRequire on some Node versions) still changes it; "" when there was no config file
    interface ConfigTextRequest { payload: TunePayload; custom: string[] | "*"; revision: string }
    interface SaveRequest extends ConfigTextRequest { text: string } // text: the exact new file text the user confirmed
    interface ConfigText { text: string; old: string | null; replaces: boolean }
    type SaveResult = { ok: true; path: string; backup: string | null; revision: string | null } // revision null: saved, but reading it back failed; the page must reload | { ok: false; reason: "changed" | "invalid"; message: string };
    function validateConfigTextRequest(raw: unknown): ConfigTextRequest; // payload by validateTunePayload, custom "*" or names by ICON_NAME, revision "" or 64 hex; throws ConfigError
    function validateSaveRequest(raw: unknown): SaveRequest;             // the same, plus text a string
    ```

  - `src/generate/clashes.ts` (core, exported): `outputClashes(wanted: readonly { pack: string; name: string }[], o: { targets: readonly Target[] | undefined; sizes: readonly number[] | undefined; components: boolean }): Map<string, string>` — the case-folding, component-name and name-length checks moved out of `checkConfiguredIcons` unchanged (message per icon key, joined with `"; "`); the stray-override check stays in `run.ts`.

- [ ] **Step 1: Write failing tests:** `tunePayload` of a config without `icons` is `icons: {}` and survives `encodeTuneUrl` → `decodeTuneFragment`; `drawIcon` of Lucide `calendar` (fixture SVG) with sizes `[16, 24]` and `onWork` records one call per drawing with the drawings' sizes in order and positive work; an over-budget request (a hand-made SVG of many paths, as `tests/draw.test.ts` already makes one) calls `onWork` before throwing; `validateSaveRequest` accepts a valid request and throws on a custom name `"../x"`, on `revision: "abc"`, on a missing `text`, and on an unknown style; `validateConfigTextRequest` accepts the same request without `text`; `outputClashes` (below) gives exactly the messages `checkConfiguredIcons` gave before for `foo-bar`/`foo_bar` (component targets only) and `fooBar`/`foobar` (every target), and a 300-character name.
- [ ] **Step 2: Run** `bun test ./tests/url.test.ts ./tests/draw.test.ts ./tests/tune-protocol.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**; the CLI's current `tune` keeps working (its tests may need `icons` no longer being required: update their expectation, nothing else).
- [ ] **Step 4: Run** `bun run test && bun run typecheck`. Expected: PASS, goldens unchanged.
- [ ] **Step 5: Commit** `feat: tune payload without icons, work reporting, tune protocol types`.

Section end: Codex review of Tasks 1–3, handoff entry.
