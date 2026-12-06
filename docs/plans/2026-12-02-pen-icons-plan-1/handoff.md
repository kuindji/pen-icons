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
