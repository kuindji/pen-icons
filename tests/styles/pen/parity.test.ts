import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { penBody } from "../../../src/styles/pen/render.js";
import { caseKey, PARITY_CASES } from "../../fixtures/parity/cases.js";

const expected = JSON.parse(
    readFileSync(new URL("../../fixtures/parity/expected.json", import.meta.url), "utf8"),
) as { renderCommit: string; cases: Record<string, string> };

const NUMBER = /-?\d+(?:\.\d+)?(?:e[-+]?\d+)?/g;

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
            expect(got.replace(NUMBER, "#")).toBe(want!.replace(NUMBER, "#"));
            const a = got.match(NUMBER) ?? [],
                b = want!.match(NUMBER) ?? [];
            let worst = 0;
            for (let i = 0; i < a.length; i++)
                worst = Math.max(worst, Math.abs(Number(a[i]) - Number(b[i])));
            expect(worst).toBeLessThanOrEqual(0.02);
        });
    }
});
