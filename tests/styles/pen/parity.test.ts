import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { penBody } from "../../../src/styles/pen/render.js";
import { caseKey, PARITY_CASES } from "../../fixtures/parity/cases.js";

const expected = JSON.parse(
    readFileSync(new URL("../../fixtures/parity/expected.json", import.meta.url), "utf8"),
) as { renderCommit: string; cases: Record<string, string> };

const NUMBER = /-?\d+(?:\.\d+)?(?:e[-+]?\d+)?/g;
/** Ids and the references to them, compared exactly: the number check would read their digits as numbers. */
const IDS = /id="[^"]*"|url\(#[^)]*\)/g;
/** 0.02, plus slack for the binary difference of two two-decimal numbers (1.22 - 1.2 > 0.02). */
const TOLERANCE = 0.02 + 1e-9;

describe("parity with BearingKind's renderer", () => {
    test("every case has a fixture", () => {
        expect(Object.keys(expected.cases).sort()).toEqual(PARITY_CASES.map(caseKey).sort());
    });

    for (const c of PARITY_CASES) {
        test(caseKey(c), () => {
            const want = expected.cases[caseKey(c)];
            expect(want).toBeDefined();
            const got = penBody(c.art, {
                seed: `${c.id}/pen`,
                idPrefix: c.pen.name === undefined ? `bst-${c.id}` : `bst-${c.id}-${c.pen.name}`,
                pen: c.pen,
            });
            expect(got.match(IDS)).toEqual(want!.match(IDS));
            expect(got.replace(NUMBER, "#")).toBe(want!.replace(NUMBER, "#"));
            const a = got.match(NUMBER) ?? [],
                b = want!.match(NUMBER) ?? [];
            let worst = 0;
            for (let i = 0; i < a.length; i++)
                worst = Math.max(worst, Math.abs(Number(a[i]) - Number(b[i])));
            expect(worst).toBeLessThanOrEqual(TOLERANCE);
        });
    }
});
