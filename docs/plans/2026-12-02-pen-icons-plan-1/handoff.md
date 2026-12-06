# Plan 1 handoff log

One entry per finished section, newest last. Five lines at most each: what
landed, the last commit, and anything the next section must know that its
own file does not say.

<!-- Section entries go below. -->

## Section 1 (done)

- Landed: package skeleton, `src/math.ts` (fdlibm sin/cos/atan2, bits fixture), `src/geom/types.ts`, `src/random.ts`, `src/styles/pen/render.ts` (`penBody`, `ICON_PEN`), parity fixtures; 45 tests. Last code commit `1120e35`.
- Pin moved to BearingKind `5fe4dc210`: `Art` has `hatch?: number` (a body fraction overriding the pen's; usable for per-icon hatch overrides). Spec updated.
- `seedOf` hashes every UTF-16 unit (differs from render.ts only on surrogate pairs). `sin`/`cos` throw `RangeError` beyond 2^19·π/2 or on non-finite input; `atan2` throws on non-finite input.
- `bun fmt` skips `tests/fixtures/**`, so `tests/fixtures/parity/cases.ts` is hand-formatted. Regenerate parity: `bun scripts/parity-fixtures.ts --render <BearingKind render.ts>`.

## Section 2 (done)

- Landed: `src/svg/` (errors, xml, number, path, transform, shapes): `collectShapes` reads all Lucide 1.86 and Tabler 3.55 icons, Bun = Node byte for byte; 127 tests. Last code commit `b97cb65` (two Sol review rounds fixed).
- `flattenPath(d, maxPoints?)` takes the document point budget. `Z` marks a subpath drawn (`M8 8Z` is a zero-length drawn subpath); a coincident-endpoint arc draws nothing; consecutive equal points are dropped.
- Builder's calls beyond the section file: `clip-path`/`mask`/`filter`/`marker*` = `none` accepted; markers, `vector-effect`, root `transform`, `transform-origin` attribute, CSS `translate`/`rotate`/`scale`/`offset-*` and CSS geometry on shapes refused; shapes may hold only `title`/`desc`/`metadata` children; a singular transform renders nothing.
- XML: element names fast-xml-parser reserves (`constructor`, `__proto__`) and nesting deeper than 100 are `malformed`. `matrixScale` is 0 when the determinant underflows (`scale(1e-200)` renders nothing).

## Section 3 (done)

- Landed: `src/svg/{fill,import}.ts`, `src/geom/polygon.ts`, `src/styles/{types,validate,index}.ts`, `src/styles/pen/style.ts`, `penWork`, `src/draw.ts`, core exports in `src/index.ts`; 9 goldens, `tests/fixtures/custom/{boundary,crossing,ring}.svg`; 220 tests. All Lucide/Tabler icons import. Last code commit `ff94273` (four Sol review rounds fixed).
- Builder's calls (spec Importer updated): a stroked loop ending within 0.05 of its start is closed (Tabler omits `Z`); `resolveFill` runs Clipper's plain union, splits self-touching contours only when cheap (≤5000 points, ≤1000 contacts) and only if the split covers the same area; region nesting is rebuilt by containment (Clipper's tree and orientation are wrong on some degenerate inputs); >50 000 segment crossings or >20 000 fill vertices → `too-complex`.
- APIs beyond the section file: `resolveFill(rings, rule, maxVertices?)`, `largestFilledArea`, `ringInsideRegion`, `ConfigError(path, message)`, `bindStyle(name, raw, path = "settings")` (`validate(undefined)` = defaults; own keys only), `WORK_BUDGET` in `src/draw.ts`; `Style.work`/`BoundStyle.work` exist.
- `UPDATE_GOLDEN=1 bun test ./tests/golden.test.ts` rewrites goldens; `tests/fixtures/golden/NOTICE.md` holds the pack licences. Residual risk: Clipper on degenerate overlapping-collinear fills; the plain union is the fallback.

## Section 4 (done)

- Landed: `src/packs/{ids,index}.ts`, `src/config/{schema,load,load-worker,url,plain}.ts`, `src/base64.ts`; 277 tests. Last code commit `c2be63d` (four Sol review rounds fixed).
- Builder's calls: icon lists and hatch indices de-duplicated and sorted; empty seed allowed; tune payloads require `style`, `settings`, `seed`, `icons`; `ConfigError` has `reason` and an empty path adds no prefix; every `loadConfig` error names the file; `loadConfig(cwd, file?, { timeoutMs })` (default `CONFIG_TIMEOUT_MS` 30 s); `toPlainData` (core) copies config data once, refusing getters, Maps, class instances, holes, stray keys and cycles at their path. `configHash` writes unset `sizes`/`customDir` as null (digest pinned in `tests/config.test.ts`).
- The schema does not check that an override's icon is listed: Task 16's `generate` reports it as an `icon` failure. A custom pack re-lists its folder when its stamp (dev, inode, mtime, ctime) changes; npm packs list once per `Pack`.
- Task 16 under Node: include a `.ts` config that default-imports compiled CommonJS (`__esModule` + `exports.default`); it passes under Bun either way. The browser-like VM needs `URLSearchParams` and `structuredClone` (core uses both).

## Section 5 (done)

- Landed: `src/generate/{names,markup,targets,outputs,request,write,run}.ts`, `src/cli/{main,bin,open-url}.ts`, `src/version.ts`, `pickDrawing`; 352 tests incl. `tests/package.test.ts` (packed package under Node, browser VM). Last code commit `d2cdfbf` (four Sol review rounds fixed).
- Builder's calls: a case-only rename renames the old entry to the new spelling, then the temp file over it (APFS keeps the old spelling otherwise); a stale path naming a kept file's directory entry is never removed; names over 255 bytes (incl. `<name>.<size>.svg`) and collisions are icon failures found before reading; with failures `applyOutputs` still runs check-only to report output failures; `tune` exits 1 if the opener cannot start; `main(argv, io, { cwd?, open? })`; `useId` only when ids are used; `src/index.ts` also exports the core generate helpers.
- Core no longer calls `structuredClone` (the VM sandbox needs only `URLSearchParams` beyond Task 16's list); `Math.sign` in `fill.ts` replaced.
- `load-worker.ts`: jiti's transform rebinds `jitiImport` (virtual module `pen-icons:cjs-interop`) so a `.ts` config default-importing CommonJS marked `__esModule` gets `exports.default` under Node as under Bun. Known limits: native `.mjs`/ESM `.js` configs keep Node semantics; Bun's own special cases (some bundled `node_modules` CJS) are not mirrored; changes to `out.dir` during a run are out of scope; opener success means spawned.
- Task 17: build requests with `drawRequestFor`. The case-sensitive write tests mount an `hdiutil` APFS image on macOS (skipped where unavailable).

## Section 6 (built and reviewed; awaiting the owner's sign-off, Task 19)

- Landed: `src/preview/{sheet,run}.ts`, `pen-icons preview`, `samples/*.json` (48/45/48), `scripts/sample-sheet.ts`, `tests/{preview,all-icons}.test.ts` (`ALL_ICONS=1` for the whole-pack runs), tuned `bodyArea` 30 and light pen at ≤16 px (spec records why); 370 tests. Last code commit `044fb60` (five Sol rounds fixed).
- Builder's calls: preview streams rows (`previewHead`/`previewRow`/`PREVIEW_TAIL`; a whole pack exceeds a string) and writes in place; `PreviewItem.baseError?` (unsized drawing failed, sized drew: a note, not a failure); preview reports generate's pre-draw failures via shared `checkConfiguredIcons`.
- Sheets served by `python3 -m http.server 8765` from the repo root (devserver registered): `http://127.0.0.1:8765/sample-sheet.html`, spot-check `…/pen-icons-preview.html` (100 seeded-random non-sample icons per pack; config in the session scratchpad, regenerate with `preview --config` on any `"*"`-subset config).
- Open with the owner: whole-pack sheets are huge (Lucide `"*"` 290 MB without sizes) because each drawing is inlined 8–16× per row as Task 17 prescribes; deduplicating with `<symbol>`/`<use href="#…">` would cut it ~8× but changes the plan's no-`href` rule.
- Next session: apply the owner's feedback (Task 19 Step 2), record the sign-off in the spec, stop the server (`taskflow-cli devserver remove --pid <pid>`), mark this entry done.
