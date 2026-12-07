// The conformance checks themselves: each kind of broken markup is caught.

import { describe, expect, test } from "bun:test";
import { bodyProblems } from "./helpers.js";

const OK = '<g fill="none" stroke="currentColor"><path d="M0 0L1 1"/></g>';
const problems = (body: string): string[] => bodyProblems(body, "p");

describe("bodyProblems", () => {
    test("conforming markup has none", () => {
        expect(problems(OK)).toEqual([]);
        expect(
            problems(
                `<defs><mask id="p-k0" maskUnits="userSpaceOnUse" x="0" y="0" width="1" height="1"><rect x="0" y="0" width="1" height="1" fill="#fff"/></mask></defs><g mask="url(#p-k0)">${OK}</g>`,
            ),
        ).toEqual([]);
    });
    test.each([
        ["an unprefixed id", `<defs><clipPath id="x-c0"><path d="M0 0"/></clipPath></defs>${OK}`],
        [
            "an id outside the form",
            `<defs><clipPath id="p-invalid"><path d="M0 0"/></clipPath></defs>${OK}`,
        ],
        [
            "a repeated id",
            `<defs><clipPath id="p-c0"><path d="M0 0"/></clipPath><clipPath id="p-c0"><path d="M0 0"/></clipPath></defs>${OK}`,
        ],
        ["a dangling reference", `<g clip-path="url(#p-c9)">${OK}</g>`],
        ["an entity-encoded dangling reference", `<g mask="url(&#35;p-k0)">${OK}</g>`],
        ["a shape with the default black fill", '<rect width="1" height="1"/>'],
        ["only a clip path", '<clipPath id="p-c0"><path d="M0 0L1 1" fill="none"/></clipPath>'],
        ["a hard-coded colour", '<path d="M0 0L1 1" fill="#f00"/>'],
        ["white outside a mask", '<path d="M0 0L1 1" fill="#fff"/>'],
        ["a filter", `<filter id="p-f0"/>${OK}`],
        ["a style attribute", '<path d="M0 0L1 1" fill="none" style="x"/>'],
        ["NaN", '<path d="M0 NaN" fill="none"/>'],
        ["path data that does not parse", '<path d="M0 0Q" fill="none"/>'],
    ])("%s", (_what, body) => {
        expect(problems(body).length).toBeGreaterThan(0);
    });
});
