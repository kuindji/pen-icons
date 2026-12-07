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

    test("a loop counts as closed when its end is within 0.05 of its start, by distance", () => {
        const loop = (end: string): string[] =>
            roles(run(svg(`<path d="M4 4H20V20H4L${end}" stroke="#000" fill="none"/>`)));
        // 0.04 on each axis: about 0.057 away, so open
        expect(loop("4.04 4.04")).toEqual(["line"]);
        // 0.035 on each axis: about 0.049 away, so closed
        expect(loop("4.035 4.035")).toEqual(["body"]);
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

    // review findings, section 3

    test("a vertex touching the interior of its own contour's edge splits the region", () => {
        const r = importSvg(svg(`<path d="M2 4L10 16L6 4L8 8L16 4Z" fill="#000"/>`), {
            lineWidth: 1.75,
            thresholds: { bodyArea: 30, dotRadius: 1.25 },
        });
        expect(count(r.art)).toEqual({ bodies: 0, fills: 2, lines: 0, dots: 0 });
    });

    test("a filled vertex near the start is kept", () => {
        for (const d of ["M2 2L22 22L2.04 2Z", "M2 2L22 22L2.04 2"])
            expect(count(run(svg(`<path d="${d}" fill="#000"/>`)).art)).toEqual({
                bodies: 0,
                fills: 1,
                lines: 0,
                dots: 0,
            });
    });

    test("the area probe of a stroked filled subpath does not spend the icon's vertex budget", () => {
        const d = [
            ...Array.from({ length: 51 }, (_, i) => `M2 ${2 + (20 * i) / 51}h22v.1h-22Z`),
            ...Array.from({ length: 98 }, (_, i) => `M${2 + (20 * i) / 98} 2h.1v22h-.1Z`),
        ].join(" ");
        const r = run(
            svg(`<path d="${d}"/><rect x="1" y="1" width="10" height="10" stroke="#000"/>`),
        );
        expect(r.subpaths.length).toBe(150);
    });

    test("a ring crossing a hole through its corners is not inside the ink", () => {
        const r = run(
            svg(
                `<path fill-rule="evenodd" d="M1 1H23V23H1Z M8 8H16V16H8Z" fill="#000"/><path d="M4 4L20 20H4Z" fill="none" stroke="#000"/>`,
            ),
        );
        expect(roles(r)).toEqual(["body", "hole", "body"]);
    });

    test("a subpath adding no area keeps its own closure and is never a body", () => {
        const closed = svg(`<path d="M4 4H14V14H4Z M16 20H22Z" fill="#000" stroke="#000"/>`);
        expect(failure(() => run(closed, [1])).code).toBe("bad-override");
        expect(run(closed).art.lines?.[0]?.closed).toBe(true);
        const open = run(svg(`<path d="M4 4H14V14H4Z M16 20H22H16" fill="#000" stroke="#000"/>`));
        expect(open.art.lines?.[0]?.closed).toBeUndefined();
        expect(open.subpaths[1]!.closed).toBe(false);
    });

    test("an override index selects every region it is a source of, apart", () => {
        const r = run(svg(`<path d="M2 2L22 22L2 22L22 2Z M0 23H1V24H0Z" fill="#000"/>`), [0]);
        expect(count(r.art)).toEqual({ bodies: 2, fills: 1, lines: 0, dots: 0 });
    });

    // review findings, section 3, round 2

    test("a ring sharing a hole's edge stays in the ink, on either side", () => {
        const hole = `<path fill-rule="evenodd" d="M1 1H23V23H1Z M8 8H16V16H8Z" fill="#000"/>`;
        for (const tri of ["M8 4V20H4Z", "M16 4V20H20Z"])
            expect(roles(run(svg(`${hole}<path d="${tri}" fill="none" stroke="#000"/>`)))).toEqual([
                "body",
                "hole",
                "line",
            ]);
    });

    test("the area probe has no vertex limit", () => {
        let d = "M1 1H23V23H1Z M2 2";
        for (let i = 0; i < 73; i++) d += `V${2 + i / 4}H22v.125H2v-.125`;
        d += "V2";
        for (let i = 0; i < 73; i++) d += `H${2 + i / 4}h.125V22h-.125V2`;
        d += "H2Z";
        const r = run(svg(`<path d="${d}" fill="#000" stroke="#000"/>`));
        expect(count(r.art).bodies).toBe(1);
    });

    test("a ring crossing a hair-thin slit is not inside", () => {
        const r = run(
            svg(
                `<path d="M2 2H12V17H12.00000001V2H22V22H2Z" fill="none" stroke="#000"/><path d="M4 5H20L12 20Z" fill="none" stroke="#000"/>`,
            ),
        );
        expect(roles(r)).toEqual(["body", "body"]);
    });

    test("filled ring endpoints are compared exactly", () => {
        const r = run(
            svg(`<path d="M2.000000476637158 2L2 22L2.000000477037158 2Z" fill="#000"/>`),
        );
        expect(count(r.art).fills).toBe(1);
    });

    // review findings, section 3, round 3

    test("a split region keeps its body", () => {
        // the threshold it was found at: one piece is above it, one below
        const r = importSvg(
            svg(`<path fill-rule="evenodd" d="M16 8H2L0 6L14 10L6 8L16 10L0 12Z"/>`),
            { lineWidth: 1.75, thresholds: { bodyArea: 12, dotRadius: 1.25 } },
        );
        expect(count(r.art)).toEqual({ bodies: 1, fills: 1, lines: 0, dots: 0 });
    });

    test("a retraced spur encloses no ink", () => {
        const r = run(
            svg(
                `<path d="M2 2H7V5H17H7V17H17V2H22V22H2Z" fill="none" stroke="#000"/><path d="M4 5H20V20H4Z" fill="none" stroke="#000"/>`,
            ),
        );
        expect(roles(r)).toEqual(["body", "body"]);
    });

    test("the no-area cutoff applies to each region, not their sum", () => {
        const r = run(
            svg(
                `<path stroke="#000" d="M1 1H23V23H1Z M4 4h.0009765625v.0009765625h-.0009765625V4H8h.0009765625v.0009765625h-.0009765625V4H4Z"/>`,
            ),
        );
        expect(roles(r)).toEqual(["body", "line"]);
    });

    // review findings, section 3, round 4

    test("a boundary stretch is judged right beside it, not a hair away", () => {
        const y1 = 12 + 2 ** -20;
        const thin = run(
            svg(
                `<path d="M12 2H22V22H12V${y1}H2V12H12Z" fill="#000"/><path d="M13 4H21V20H13V${y1}H4V12H13Z" fill="none" stroke="#000"/>`,
            ),
        );
        expect(roles(thin)).toEqual(["body", "line"]);
        const y2 = 17 - 2 ** -21;
        const spur = run(
            svg(
                `<path d="M2 2H7V${y2}H17H7V17H17V2H22V22H2Z" fill="none" stroke="#000"/><path d="M4 ${y2}H20V20H4Z" fill="none" stroke="#000"/>`,
            ),
        );
        expect(roles(spur)).toEqual(["body", "body"]);
    });

    test("the no-area probe divides regions as resolveFill does", () => {
        const d = 1800 * 2 ** -20;
        const r = run(
            svg(
                `<path fill-rule="evenodd" fill="#000" stroke="#000" d="M1 1H15V15H1Z M18 18L${18 + d} ${18 + d}L18 ${18 + d}L${18 + d} 18Z"/>`,
            ),
        );
        expect(roles(r)).toEqual(["body", "line"]);
    });
});

describe("filled bodies", () => {
    const custom = (name: string): string =>
        readFileSync(new URL(`../fixtures/custom/${name}.svg`, import.meta.url), "utf8");
    const mixed = svg(
        '<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor"/><rect x="2" y="2" width="8" height="8" fill="currentColor"/>',
    );

    test("Tabler filled heart: its one body is filled", () => {
        const { art } = run(tabler("filled/heart"));
        expect(art.bodies?.length).toBe(1);
        expect(art.filled).toEqual([0]);
    });
    test("custom ring: its body is filled", () => {
        expect(run(custom("ring")).art.filled).toEqual([0]);
    });
    test("Lucide calendar: a stroked body is not filled", () => {
        expect(run(lucide("calendar")).art.filled).toBeUndefined();
        expect(run(lucide("calendar"), "all").art.filled).toBeUndefined();
    });
    test("indices follow the sorted bodies", () => {
        const { art } = run(mixed);
        expect(art.bodies?.length).toBe(2);
        expect(art.filled).toEqual([1]);
    });
    test("hatch none: no bodies, no filled marker", () => {
        const { art } = run(tabler("filled/heart"), "none");
        expect(art.bodies).toBeUndefined();
        expect(art.filled).toBeUndefined();
        expect(art.fills?.length).toBe(1);
    });
    test("hatch by index: a listed fill is a filled body, a listed ring is not", () => {
        const rect = run(mixed, [1]).art;
        expect(rect.bodies?.length).toBe(1);
        expect(rect.filled).toEqual([0]);
        const circle = run(mixed, [0]).art;
        expect(circle.bodies?.length).toBe(1);
        expect(circle.filled).toBeUndefined();
        expect(circle.fills?.length).toBe(1);
    });
});
