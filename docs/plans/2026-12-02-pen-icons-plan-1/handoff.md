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
