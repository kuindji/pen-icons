import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import type { Art } from "../../src/geom/types.js";
import { SvgError } from "../../src/svg/errors.js";
import { type HatchOverride, type ImportResult, importSvg } from "../../src/svg/import.js";

const ICONS = new URL("../../node_modules/", import.meta.url);
const icon = (path: string): string => readFileSync(new URL(path, ICONS), "utf8");
const lucide = (name: string): string => icon(`lucide-static/icons/${name}.svg`);
const tabler = (name: string): string => icon(`@tabler/icons/icons/${name}.svg`);
const svg = (body: string): string => `<svg viewBox="0 0 24 24">${body}</svg>`;

const run = (text: string, hatch?: HatchOverride): ImportResult =>
    importSvg(text, hatch === undefined ? { lineWidth: 1.75 } : { lineWidth: 1.75, hatch });
const roles = (r: ImportResult): string[] => r.subpaths.map((s) => s.role);
const count = (a: Art) => ({
    bodies: a.bodies?.length ?? 0,
    fills: a.fills?.length ?? 0,
    lines: a.lines?.length ?? 0,
    dots: a.dots?.length ?? 0,
});

function failure(f: () => unknown): SvgError {
    try {
        f();
    } catch (e) {
        if (e instanceof SvgError) return e;
        throw e;
    }
    throw new Error("expected an SvgError");
}

const square = (x: number, y: number, s: number): string => `M${x} ${y}h${s}v${s}h${-s}Z`;

describe("importSvg", () => {
    test("Lucide calendar: the rect is the only body", () => {
        const r = run(lucide("calendar"));
        expect(count(r.art)).toEqual({ bodies: 1, fills: 0, lines: 3, dots: 0 });
        for (const l of r.art.lines ?? []) expect(l.w).toBe(1.75);
        expect(roles(r)).toEqual(["line", "line", "body", "line"]);
        expect(r.subpaths.map((s) => s.element)).toEqual(["path#0", "path#1", "rect#2", "path#3"]);
        expect(r.subpaths[2]!.closed).toBe(true);
        expect(r.subpaths[2]!.centroid[0]).toBeCloseTo(12, 6);
        expect(r.subpaths[2]!.centroid[1]).toBeCloseTo(12, 6);
    });

    test("Tabler outline calendar: an unclosed loop back to its start is a body", () => {
        const r = run(tabler("outline/calendar"));
        expect(roles(r)).toEqual(["body", "line", "line", "line"]);
        expect(r.subpaths[0]!.closed).toBe(true);
    });

    test("Lucide settings: a loop ending a hair short of its start is a body", () => {
        expect(roles(run(lucide("settings")))).toEqual(["body", "line"]);
    });

    test("a small stroked square is a closed line", () => {
        const r = run(svg(`<path d="${square(11, 11, 2)}" stroke="#000" fill="none"/>`));
        expect(count(r.art)).toEqual({ bodies: 0, fills: 0, lines: 1, dots: 0 });
        expect(r.art.lines?.[0]?.closed).toBe(true);
    });

    test("concentric stroked squares: the outer is a body, the inner a closed line", () => {
        const r = run(
            svg(
                `<path d="${square(4, 4, 16)}" stroke="#000" fill="none"/><path d="${square(8, 8, 8)}" stroke="#000" fill="none"/>`,
            ),
        );
        expect(roles(r)).toEqual(["body", "line"]);
        expect(r.art.lines?.[0]?.closed).toBe(true);
    });

    test("a triangle crossing the opening of a U is not inside it", () => {
        const r = run(
            svg(
                `<path d="M4 5L20 5L12 20Z" stroke="#000" fill="none"/><path d="M2 2H7V17H17V2H22V22H2Z" stroke="#000" fill="none"/>`,
            ),
        );
        expect(roles(r)).toEqual(["body", "body"]);
    });

    test("a thin filled ring is a fill, not a body", () => {
        const r = run(
            svg(
                `<path fill-rule="evenodd" d="M8 8h8v8h-8Z M8.25 8.25h7.5v7.5h-7.5Z" fill="#000"/>`,
            ),
        );
        expect(count(r.art)).toEqual({ bodies: 0, fills: 1, lines: 0, dots: 0 });
        expect(roles(r)).toEqual(["fill", "hole"]);
    });

    test("a stroked square in the ink of a filled one is a line; in its hole, a body", () => {
        const inInk = run(
            svg(
                `<path d="${square(2, 2, 20)}" fill="#000"/><path d="${square(5, 5, 6)}" stroke="#000" fill="none"/>`,
            ),
        );
        expect(roles(inInk)).toEqual(["body", "line"]);
        const inHole = run(
            svg(
                `<path fill-rule="evenodd" d="${square(2, 2, 20)} ${square(7, 7, 10)}" fill="#000"/><path d="${square(9, 9, 6)}" stroke="#000" fill="none"/>`,
            ),
        );
        expect(roles(inHole)).toEqual(["body", "hole", "body"]);
        expect(count(inHole.art).bodies).toBe(2);
    });

    test("Tabler filled heart is one body", () => {
        const r = run(tabler("filled/heart"));
        expect(count(r.art)).toEqual({ bodies: 1, fills: 0, lines: 0, dots: 0 });
        expect(roles(r)).toEqual(["body"]);
    });

    test("Tabler filled plus (no Z) is closed and eligible", () => {
        const r = run(tabler("filled/plus"));
        expect(r.subpaths[0]!.closed).toBe(true);
        expect(count(run(tabler("filled/plus"), [0]).art).bodies).toBe(1);
        expect(count(run(tabler("filled/plus"), "none").art)).toEqual({
            bodies: 0,
            fills: 1,
            lines: 0,
            dots: 0,
        });
    });

    test("a line element and an open path with the default fill are lines", () => {
        for (const el of [
            `<line x1="2" y1="2" x2="20" y2="20" stroke="#000"/>`,
            `<path d="M0 0L12 0" stroke="#000"/>`,
        ]) {
            const r = run(svg(el));
            expect(count(r.art)).toEqual({ bodies: 0, fills: 0, lines: 1, dots: 0 });
            expect(roles(r)).toEqual(["line"]);
        }
    });

    test("a bare M is ignored", () => {
        const r = run(svg(`<path d="M2 2H10M20 20" stroke="#000" fill="none"/>`));
        expect(count(r.art)).toEqual({ bodies: 0, fills: 0, lines: 1, dots: 0 });
        expect(roles(r)).toEqual(["line", "ignored"]);
    });

    test("a filled and stroked path: a subpath adding no area is drawn as a line", () => {
        const r = run(svg(`<path d="M4 4H14V14H4Z M16 20H22" fill="#000" stroke="#000"/>`));
        expect(roles(r)).toEqual(["body", "line"]);
        expect(count(r.art)).toEqual({ bodies: 1, fills: 0, lines: 1, dots: 0 });
        expect(r.art.lines?.[0]?.closed).toBeUndefined();
    });

    test("a filled and stroked figure-eight is two bodies", () => {
        const r = run(svg(`<path d="M2 2L22 22L2 22L22 2Z" fill="#000" stroke="#000"/>`));
        expect(count(r.art)).toEqual({ bodies: 2, fills: 0, lines: 0, dots: 0 });
    });

    test("Lucide circle-divide: a body, a line and two round-capped dots", () => {
        const r = run(lucide("circle-divide"));
        expect(count(r.art)).toEqual({ bodies: 1, fills: 0, lines: 1, dots: 2 });
        for (const d of r.art.dots ?? []) expect(d[2]).toBeCloseTo(1.75 / 2, 12);
        expect(roles(r)).toEqual(["body", "line", "dot", "dot"]);
    });

    test("a zero-length butt-capped subpath leaves no ink", () => {
        const r = run(svg(`<path d="M8 8L8 8" stroke="#000"/>`));
        expect(count(r.art)).toEqual({ bodies: 0, fills: 0, lines: 0, dots: 0 });
        expect(roles(r)).toEqual(["ignored"]);
    });

    test("Lucide ellipsis: three dots, whatever the override", () => {
        for (const h of [undefined, "all"] as const) {
            const r = run(lucide("ellipsis"), h);
            expect(count(r.art)).toEqual({ bodies: 0, fills: 0, lines: 0, dots: 3 });
            for (const d of r.art.dots ?? []) expect(d[2]).toBeCloseTo(1 + 1.75 / 2, 12);
            expect(roles(r)).toEqual(["dot", "dot", "dot"]);
        }
        expect(failure(() => run(lucide("ellipsis"), [0])).code).toBe("bad-override");
    });

    test("a filled small circle is a dot of its own radius", () => {
        const r = run(svg(`<circle cx="5" cy="6" r="1" fill="#000"/>`));
        expect(r.art.dots).toEqual([[5, 6, 1]]);
    });

    test("overrides on Lucide calendar", () => {
        expect(count(run(lucide("calendar"), "none").art).bodies).toBe(0);
        expect(roles(run(lucide("calendar"), "none"))).toEqual(["line", "line", "line", "line"]);
        expect(roles(run(lucide("calendar"), "all"))).toEqual(["line", "line", "body", "line"]);
        expect(roles(run(lucide("calendar"), [2]))).toEqual(["line", "line", "body", "line"]);
        const open = failure(() => run(lucide("calendar"), [0]));
        expect(open.code).toBe("bad-override");
        expect(open.message).toContain("0");
        const out = failure(() => run(lucide("calendar"), [9]));
        expect(out.code).toBe("bad-override");
        expect(out.message).toContain("9");
    });

    test("an override index selects every region it is a source of", () => {
        const text = svg(`<path d="M2 2h12v12h-12Z M10 10h12v12h-12Z" fill="#000"/>`);
        for (const i of [0, 1]) {
            const r = run(text, [i]);
            expect(count(r.art)).toEqual({ bodies: 1, fills: 0, lines: 0, dots: 0 });
        }
        expect(count(run(text, "none").art)).toEqual({ bodies: 0, fills: 1, lines: 0, dots: 0 });
    });

    test("'all' makes small stroked rings and small filled regions bodies", () => {
        const r = run(
            svg(
                `<path d="${square(2, 2, 2)}" stroke="#000" fill="none"/><path d="${square(10, 10, 2)}" fill="#000"/>`,
            ),
            "all",
        );
        expect(count(r.art)).toEqual({ bodies: 2, fills: 0, lines: 0, dots: 0 });
        expect(count(run(svg(`<path d="${square(10, 10, 2)}" fill="#000"/>`)).art)).toEqual({
            bodies: 0,
            fills: 1,
            lines: 0,
            dots: 0,
        });
    });

    test("holes of a filled body stay in the body", () => {
        const r = run(
            svg(
                `<path fill-rule="evenodd" d="${square(2, 2, 20)} ${square(8, 8, 8)}" fill="#000"/>`,
            ),
        );
        const b = r.art.bodies?.[0];
        expect(Array.isArray(b?.[0]?.[0])).toBe(true);
        expect((b as unknown[]).length).toBe(2);
    });
});
