import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import type { P } from "../../src/geom/types.js";
import { SvgError } from "../../src/svg/errors.js";
import { collectShapes, type SourceShape } from "../../src/svg/shapes.js";

const ICONS = new URL("../../node_modules/", import.meta.url);
const icon = (path: string): string => readFileSync(new URL(path, ICONS), "utf8");
const svg = (body: string, attrs = 'viewBox="0 0 24 24"'): string => `<svg ${attrs}>${body}</svg>`;

function failure(f: () => unknown): SvgError {
    try {
        f();
    } catch (e) {
        if (e instanceof SvgError) return e;
        throw e;
    }
    throw new Error("expected an SvgError");
}

function one(shapes: SourceShape[]): SourceShape {
    expect(shapes.length).toBe(1);
    const s = shapes[0];
    if (!s) throw new Error("no shape");
    return s;
}

const allPts = (s: SourceShape): P[] => s.subpaths.flatMap((p) => p.pts);
const close = (a: P | undefined, b: P): void => {
    expect(a?.[0]).toBeCloseTo(b[0], 9);
    expect(a?.[1]).toBeCloseTo(b[1], 9);
};

describe("collectShapes", () => {
    test("Lucide calendar", () => {
        const shapes = collectShapes(icon("lucide-static/icons/calendar.svg"));
        expect(shapes.map((s) => s.element)).toEqual(["path#0", "path#1", "rect#2", "path#3"]);
        for (const s of shapes) {
            expect(s.paint).toMatchObject({ stroke: true, fill: false, strokeWidth: 2 });
            expect(s.paint.lineCap).toBe("round");
        }
        const rect = shapes[2];
        expect(rect?.subpaths.length).toBe(1);
        expect(rect?.subpaths[0]?.closed).toBe(true);
        for (const [x, y] of rect ? allPts(rect) : []) {
            expect(x).toBeGreaterThanOrEqual(3 - 1e-9);
            expect(x).toBeLessThanOrEqual(21 + 1e-9);
            expect(y).toBeGreaterThanOrEqual(3 - 1e-9);
            expect(y).toBeLessThanOrEqual(21 + 1e-9);
        }
    });

    test("width and height without a viewBox", () => {
        const s = one(
            collectShapes(svg(`<path d="M0 0H48" stroke="#000"/>`, 'width="48" height="48px"')),
        );
        expect(s.subpaths[0]?.pts).toEqual([
            [0, 0],
            [24, 0],
        ]);
        expect(s.paint.strokeWidth).toBe(0.5);
    });

    test("a non-square or offset viewBox lands centred in the 24 box", () => {
        const wide = one(
            collectShapes(svg(`<path d="M0 0L48 24" stroke="#000"/>`, 'viewBox="0 0 48 24"')),
        );
        expect(wide.subpaths[0]?.pts).toEqual([
            [0, 6],
            [24, 18],
        ]);
        const offset = one(
            collectShapes(svg(`<path d="M10 10h1" stroke="#000"/>`, 'viewBox="10 10 24 24"')),
        );
        expect(offset.subpaths[0]?.pts[0]).toEqual([0, 0]);
    });

    test("nested group transforms", () => {
        const s = one(
            collectShapes(
                svg(
                    `<g transform="translate(10 0)"><g transform="scale(2)"><path d="M1 1h1" stroke="#000"/></g></g>`,
                ),
            ),
        );
        expect(s.subpaths[0]?.pts).toEqual([
            [12, 2],
            [14, 2],
        ]);
        expect(s.paint.strokeWidth).toBe(2);
    });

    test("inherited paint and the inline style", () => {
        const g = one(
            collectShapes(svg(`<g stroke="currentColor" fill="none"><path d="M0 0h1"/></g>`)),
        );
        expect(g.paint).toMatchObject({ stroke: true, fill: false, strokeWidth: 1 });
        const styled = one(
            collectShapes(
                svg(`<path style="fill:none;stroke:red;stroke-width:3" fill="#000" d="M0 0h1"/>`),
            ),
        );
        expect(styled.paint).toMatchObject({ stroke: true, fill: false, strokeWidth: 3 });
        expect(
            collectShapes(svg(`<path d="M0 0h1" fill="none" stroke="#000" stroke-width="0"/>`)),
        ).toEqual([]);
    });

    test("inherit, unset and initial", () => {
        const g = (attrs: string): SourceShape =>
            one(
                collectShapes(
                    svg(
                        `<g fill="none" stroke="currentColor"><path d="M2 2h8v8h-8z" ${attrs}/></g>`,
                    ),
                ),
            );
        expect(g('fill="inherit"').paint.fill).toBe(false);
        expect(g('style="fill:inherit"').paint.fill).toBe(false);
        expect(g('style="fill:unset"').paint.fill).toBe(false);
        expect(g('fill="initial"').paint.fill).toBe(true);
        expect(g('stroke="initial" fill="#000"').paint.stroke).toBe(false);
    });

    test("display, opacity and visibility", () => {
        expect(
            collectShapes(
                svg(`<g display="none"><path d="M0 0h1" stroke="#000" display="inline"/></g>`),
            ),
        ).toEqual([]);
        expect(
            collectShapes(
                svg(
                    `<g display="inline" style="display:none"><path d="M0 0h1" stroke="#000"/></g>`,
                ),
            ),
        ).toEqual([]);
        expect(
            collectShapes(svg(`<g style="opacity:0"><path d="M2 2h8v8z" fill="#000"/></g>`)),
        ).toEqual([]);
        expect(collectShapes(svg(`<path d="M2 2h8v8z" fill="#000" opacity="0"/>`))).toEqual([]);
        const square = one(collectShapes(svg(`<rect width="6" height="4" rx="0" fill="#000"/>`)));
        expect(square.subpaths[0]?.pts).toEqual([
            [0, 0],
            [6, 0],
            [6, 4],
            [0, 4],
        ]);
        one(
            collectShapes(
                svg(
                    `<g visibility="hidden"><path d="M0 0h1" stroke="#000" visibility="visible"/></g>`,
                ),
            ),
        );
        expect(
            collectShapes(svg(`<g visibility="hidden"><path d="M0 0h1" stroke="#000"/></g>`)),
        ).toEqual([]);
    });

    test("Tabler filled heart: the invisible bounding path is dropped", () => {
        const s = one(collectShapes(icon("@tabler/icons/icons/filled/heart.svg")));
        expect(s.element).toBe("path#1");
        expect(s.paint.fill).toBe(true);
        expect(s.paint.stroke).toBe(false);
    });

    test("a line is never filled", () => {
        const s = one(collectShapes(svg(`<line x1="0" y1="0" x2="12" y2="0" stroke="#000"/>`)));
        expect(s.paint.fill).toBe(false);
        expect(s.subpaths[0]?.pts).toEqual([
            [0, 0],
            [12, 0],
        ]);
    });

    test("transparent paint", () => {
        expect(collectShapes(svg(`<rect width="24" height="24" fill="transparent"/>`))).toEqual([]);
        for (const c of [
            "#0000",
            "#ffffff00",
            "rgba(0, 0, 0, 0)",
            "hsla(0, 0%, 0%, 0%)",
            "rgb(0 0 0 / 0)",
        ])
            expect(collectShapes(svg(`<rect width="24" height="24" fill="${c}"/>`))).toEqual([]);
        one(collectShapes(svg(`<rect width="24" height="24" fill="rgba(0, 0, 0, 0.5)"/>`)));
        const s = one(
            collectShapes(
                svg(`<path d="M2 2h8v8h-8z" fill="#000" fill-opacity="0" stroke="#000"/>`),
            ),
        );
        expect(s.paint).toMatchObject({ stroke: true, fill: false });
    });

    test("inherited fill-opacity", () => {
        const rect = (own: string): SourceShape =>
            one(
                collectShapes(
                    svg(
                        `<g fill-opacity="0"><rect width="10" height="10" fill="#000" stroke="#000" ${own}/></g>`,
                    ),
                ),
            );
        expect(rect("").paint).toMatchObject({ fill: false, stroke: true });
        expect(rect('fill-opacity="1"').paint).toMatchObject({ fill: true, stroke: true });
    });

    test("dashed strokes are refused", () => {
        const e = failure(() =>
            collectShapes(
                svg(
                    `<g stroke-dasharray="3 3"><circle cx="12" cy="12" r="8" fill="none" stroke="#000"/></g>`,
                ),
            ),
        );
        expect(e.code).toBe("unsupported-attribute");
        expect(e.element).toBe("circle#1");
        one(
            collectShapes(
                svg(
                    `<g stroke-dasharray="none"><circle cx="12" cy="12" r="8" fill="none" stroke="#000"/></g>`,
                ),
            ),
        );
        one(
            collectShapes(
                svg(
                    `<circle cx="12" cy="12" r="8" fill="none" stroke="#000" stroke-dasharray="0, 0"/>`,
                ),
            ),
        );
        // a dash pattern on a fill-only shape draws nothing differently
        one(collectShapes(svg(`<circle cx="12" cy="12" r="8" stroke-dasharray="3 3"/>`)));
    });

    test("lengths: percentages and units", () => {
        const s = one(collectShapes(svg(`<rect width="50%" height="50%" fill="#000"/>`)));
        expect(s.subpaths[0]?.pts).toEqual([
            [0, 0],
            [12, 0],
            [12, 12],
            [0, 12],
        ]);
        expect(
            failure(() => collectShapes(svg(`<rect width="2em" height="2" fill="#000"/>`))).code,
        ).toBe("unsupported-attribute");
        const neg = failure(() => collectShapes(svg(`<rect width="-2" height="2" fill="#000"/>`)));
        expect(neg.code).toBe("unsupported-attribute");
        expect(neg.element).toBe("rect#0");
    });

    test("a circle keeps its centre and radius through a negative viewBox", () => {
        const s = one(
            collectShapes(
                svg(`<circle cx="-4" cy="0" r="3" fill="#000"/>`, 'viewBox="-12 -12 24 24"'),
            ),
        );
        expect(s.circle).toEqual({ cx: 8, cy: 12, r: 3 });
        for (const p of allPts(s)) expect(Math.hypot(p[0] - 8, p[1] - 12)).toBeCloseTo(3, 9);
    });

    test("a skewed or squashed circle has no circle", () => {
        const s = one(
            collectShapes(
                svg(`<circle cx="12" cy="12" r="3" fill="#000" transform="scale(1 2)"/>`),
            ),
        );
        expect(s.circle).toBeUndefined();
        const r = one(
            collectShapes(
                svg(
                    `<circle cx="0" cy="0" r="3" fill="#000" transform="translate(12 12) rotate(30)"/>`,
                ),
            ),
        );
        expect(r.circle?.cx).toBeCloseTo(12, 9);
        expect(r.circle?.r).toBeCloseTo(3, 9);
    });

    test("transform in the inline style is refused", () => {
        const e = failure(() =>
            collectShapes(
                svg(
                    `<g transform="translate(2 0)" style="transform:translateX(12px)"><path d="M0 0h1" stroke="#000"/></g>`,
                ),
            ),
        );
        expect(e.code).toBe("unsupported-attribute");
        expect(e.element).toBe("g#0");
        expect(
            failure(() =>
                collectShapes(svg(`<path d="M0 0h1" stroke="#000" style="transform-origin:0 0"/>`)),
            ).code,
        ).toBe("unsupported-attribute");
    });

    test("bare M and zero-length segments", () => {
        const s = one(collectShapes(svg(`<path d="M2 2H10M20 20" stroke="#000" fill="none"/>`)));
        expect(s.subpaths.length).toBe(2);
        expect(s.subpaths[1]).toEqual({ pts: [[20, 20]], closed: false, drawn: false });
        const z = one(collectShapes(svg(`<path d="M8 8L8 8" stroke="#000"/>`)));
        expect(z.subpaths).toEqual([{ pts: [[8, 8]], closed: false, drawn: true }]);
    });

    test("stroke width units", () => {
        const w = (v: string): number =>
            one(collectShapes(svg(`<path d="M0 0h1" stroke="#000" stroke-width="${v}"/>`))).paint
                .strokeWidth;
        expect(w("2px")).toBe(2);
        expect(w("10%")).toBeCloseTo(2.4, 12);
        expect(
            failure(() =>
                collectShapes(svg(`<path d="M0 0h1" stroke="#000" style="stroke-width:1em"/>`)),
            ).code,
        ).toBe("unsupported-attribute");
    });

    test("rect corner radii follow SVG's used-radius rules", () => {
        const s = one(collectShapes(svg(`<rect width="6" height="10" rx="8" stroke="#000"/>`)));
        for (const [x, y] of allPts(s)) {
            expect(x).toBeGreaterThanOrEqual(-1e-9);
            expect(x).toBeLessThanOrEqual(6 + 1e-9);
            expect(y).toBeGreaterThanOrEqual(-1e-9);
            expect(y).toBeLessThanOrEqual(10 + 1e-9);
            // rx 3, ry 5: the whole outline is the ellipse
            expect(((x - 3) / 3) ** 2 + ((y - 5) / 5) ** 2).toBeCloseTo(1, 9);
        }
        const r = one(
            collectShapes(svg(`<rect x="2" y="2" width="10" height="10" rx="2" stroke="#000"/>`)),
        );
        const pts = allPts(r);
        close(pts[0], [4, 2]);
        // the top-right corner is a quarter circle of radius 2 about (10, 4)
        const corner = pts.filter(([x, y]) => x > 10 && y < 4);
        expect(corner.length).toBeGreaterThan(0);
        for (const [x, y] of corner) expect(Math.hypot(x - 10, y - 4)).toBeCloseTo(2, 9);
        expect(collectShapes(svg(`<circle r="0" stroke="#000"/>`))).toEqual([]);
        expect(collectShapes(svg(`<rect width="0" height="5" fill="#000"/>`))).toEqual([]);
        expect(collectShapes(svg(`<ellipse rx="3" ry="0" fill="#000"/>`))).toEqual([]);
    });

    test("ellipse, polyline, polygon", () => {
        const e = one(collectShapes(svg(`<ellipse cx="12" cy="12" rx="6" ry="3" fill="#000"/>`)));
        for (const [x, y] of allPts(e))
            expect(((x - 12) / 6) ** 2 + ((y - 12) / 3) ** 2).toBeCloseTo(1, 9);
        expect(e.circle).toBeUndefined();
        const pl = one(
            collectShapes(svg(`<polyline points="1,1 5,1 5,5" stroke="#000" fill="none"/>`)),
        );
        expect(pl.subpaths).toEqual([
            {
                pts: [
                    [1, 1],
                    [5, 1],
                    [5, 5],
                ],
                closed: false,
                drawn: true,
            },
        ]);
        const pg = one(collectShapes(svg(`<polygon points="1 1 5 1 5 5" fill="#000"/>`)));
        expect(pg.subpaths[0]?.closed).toBe(true);
    });

    test("limits", () => {
        expect(
            failure(() =>
                collectShapes(
                    svg(`<g transform="scale(1e155)"><path d="M0 0L1 1" stroke="#000"/></g>`),
                ),
            ).code,
        ).toBe("out-of-range");
        const far = failure(() => collectShapes(svg(`<path d="M0 0L500 0" stroke="#000"/>`)));
        expect(far.code).toBe("out-of-range");
        expect(far.element).toBe("path#0");
        const many = Array.from({ length: 20_001 }, (_, i) => `L${(i % 2) * 0.5} ${i * 0.001}`);
        const big = failure(() =>
            collectShapes(svg(`<path d="M0 0${many.join("")}" stroke="#000"/>`)),
        );
        expect(big.code).toBe("too-complex");
        expect(big.element).toBe("path#0");
        // the budget is for the whole document
        const half = Array.from({ length: 10_001 }, (_, i) => `L${(i % 2) * 0.5} ${i * 0.001}`);
        const p = `<path d="M0 0${half.join("")}" stroke="#000"/>`;
        expect(failure(() => collectShapes(svg(p + p))).element).toBe("path#1");
    });

    test("unsupported content", () => {
        const text = failure(() => collectShapes(svg(`<text>a</text>`)));
        expect(text.code).toBe("unsupported-element");
        expect(text.element).toBe("text#0");
        expect(failure(() => collectShapes(svg(`<g><svg/></g>`))).code).toBe("unsupported-element");
        expect(failure(() => collectShapes(svg(`<defs/>`))).code).toBe("unsupported-element");
        expect(failure(() => collectShapes(svg(`<path d="M0 0h1" fill="url(#g)"/>`))).code).toBe(
            "unsupported-attribute",
        );
        expect(
            failure(() =>
                collectShapes(svg(`<path d="M0 0h1" fill="#000" style="filter:url(#f)"/>`)),
            ).code,
        ).toBe("unsupported-attribute");
        expect(
            failure(() => collectShapes(svg(`<path d="M0 0h1" fill="#000" clip-path="url(#c)"/>`)))
                .code,
        ).toBe("unsupported-attribute");
        expect(failure(() => collectShapes(svg(`<path d="M0 0h1"/>`, ""))).code).toBe("no-size");
        expect(
            failure(() => collectShapes(svg(`<path d="M0 0h1"/>`, 'viewBox="0 0 0 24"'))).code,
        ).toBe("no-size");
    });

    test("title, desc and metadata are skipped but counted", () => {
        const s = one(
            collectShapes(svg(`<title>t</title><desc>d</desc><path d="M0 0h1" stroke="#000"/>`)),
        );
        expect(s.element).toBe("path#2");
    });

    test("errors from path data and transforms name the element", () => {
        const e = failure(() => collectShapes(svg(`<g/><path d="M0 0L" stroke="#000"/>`)));
        expect(e.code).toBe("bad-path");
        expect(e.element).toBe("path#1");
        const t = failure(() =>
            collectShapes(svg(`<path d="M0 0h1" stroke="#000" transform="foo(1)"/>`)),
        );
        expect(t.code).toBe("bad-transform");
        expect(t.element).toBe("path#0");
    });
});

describe("review regressions", () => {
    test("a shape may hold title and desc, not animation", () => {
        one(collectShapes(svg(`<rect width="10" height="10"><title>t</title></rect>`)));
        const e = failure(() =>
            collectShapes(
                svg(
                    `<rect width="10" height="10"><set attributeName="x" to="8" begin="0s"/></rect>`,
                ),
            ),
        );
        expect(e.code).toBe("unsupported-element");
        expect(e.element).toBe("set#1");
    });

    test("CSS that moves a shape is refused", () => {
        for (const style of [
            "translate:8px",
            "rotate:45deg",
            "scale:2",
            "offset-path:path('M0 0H8')",
            "tr\\61 nsform:translateX(8px)",
        ]) {
            const e = failure(() =>
                collectShapes(svg(`<rect width="10" height="10" style="${style}"/>`)),
            );
            expect(e.code).toBe("unsupported-attribute");
        }
    });

    test("!important wins over a later declaration; a negative alpha is transparent", () => {
        expect(
            collectShapes(
                svg(`<rect width="10" height="10" style="fill:none !important;fill:red"/>`),
            ),
        ).toEqual([]);
        expect(collectShapes(svg(`<rect width="10" height="10" fill="rgba(0,0,0,-1)"/>`))).toEqual(
            [],
        );
    });

    test("the document budget counts the same points however paths are split", () => {
        const p = "M0 0H1H0Z".repeat(4000);
        one(collectShapes(svg(`<path d="${p + p}" stroke="#000"/>`)));
        expect(
            collectShapes(svg(`<path d="${p}" stroke="#000"/><path d="${p}" stroke="#000"/>`))
                .length,
        ).toBe(2);
    });

    test("a singular transform renders nothing", () => {
        expect(
            collectShapes(svg(`<line x2="4" y2="4" stroke="red" transform="scale(1 0)"/>`)),
        ).toEqual([]);
        expect(
            collectShapes(svg(`<g transform="scale(0)"><path d="M0 0h1" stroke="#000"/></g>`)),
        ).toEqual([]);
    });

    test("huge and tiny scales keep circles and percentages finite", () => {
        const c = one(
            collectShapes(svg(`<circle r="1e-155" fill="#000" transform="scale(1e155)"/>`)),
        );
        expect(c.circle?.r).toBeCloseTo(1, 9);
        const h = one(
            collectShapes(
                svg(`<circle cx="50%" cy="50%" r="10%" fill="#000"/>`, 'viewBox="0 0 1e155 1e155"'),
            ),
        );
        expect(h.circle?.cx).toBeCloseTo(12, 9);
        expect(h.circle?.r).toBeCloseTo(2.4, 9);
    });

    test("a zero-size dashed shape is skipped; dash tokens must be whole zeros", () => {
        expect(
            collectShapes(svg(`<rect width="0" height="10" stroke="#000" stroke-dasharray="2"/>`)),
        ).toEqual([]);
        expect(
            failure(() =>
                collectShapes(
                    svg(`<rect width="10" height="10" stroke="#000" stroke-dasharray="0junk 0"/>`),
                ),
            ).code,
        ).toBe("unsupported-attribute");
        one(
            collectShapes(
                svg(`<rect width="10" height="10" stroke="#000" stroke-dasharray="0px 0%"/>`),
            ),
        );
    });

    test("viewBox and width/height follow the number grammar", () => {
        expect(
            failure(() =>
                collectShapes(svg(`<path d="M0 0h1" stroke="#000"/>`, 'viewBox="0 0 0x18 24"')),
            ).code,
        ).toBe("no-size");
        one(collectShapes(svg(`<path d="M0 0h1" stroke="#000"/>`, 'width="+24" height="24"')));
        one(collectShapes(svg(`<path d="M0 0h1" stroke="#000"/>`, 'viewBox=" 0,0 , 24 24 "')));
    });

    test("stroke-opacity, fill-rule and percentages in a non-square box", () => {
        const so = (own: string): SourceShape =>
            one(
                collectShapes(
                    svg(
                        `<g stroke-opacity="0"><rect width="10" height="10" fill="#000" stroke="#000" ${own}/></g>`,
                    ),
                ),
            );
        expect(so("").paint).toMatchObject({ fill: true, stroke: false });
        expect(so('style="stroke-opacity:1"').paint).toMatchObject({ fill: true, stroke: true });
        const fr = (own: string): SourceShape =>
            one(
                collectShapes(
                    svg(`<g fill-rule="evenodd"><rect width="10" height="10" ${own}/></g>`),
                ),
            );
        expect(fr("").paint.fillRule).toBe("evenodd");
        expect(fr('fill-rule="initial"').paint.fillRule).toBe("nonzero");
        const c = one(
            collectShapes(
                svg(
                    `<circle cx="50%" cy="50%" r="10%" stroke-width="10%" fill="none" stroke="#000"/>`,
                    'viewBox="0 0 48 24"',
                ),
            ),
        );
        expect(c.circle?.cx).toBeCloseTo(12, 9);
        expect(c.circle?.cy).toBeCloseTo(12, 9);
        expect(c.circle?.r).toBeCloseTo(1.897366596, 8);
        expect(c.paint.strokeWidth).toBeCloseTo(1.897366596, 8);
    });

    test("skipped descendants consume indices; a hidden subtree is not examined", () => {
        const s = one(
            collectShapes(
                svg(
                    `<metadata><entry/></metadata><g display="none"><text/></g><path d="M0 0H1" stroke="#000"/>`,
                ),
            ),
        );
        expect(s.element).toBe("path#4");
    });
});

test("a stroke wider than twice the box is out of range", () => {
    const at = (w: string) =>
        failure(() => collectShapes(svg(`<path d="M10 12h4" stroke-width="${w}" stroke="#000"/>`)))
            .code;
    expect(at("1e308")).toBe("out-of-range");
    expect(at("48.5")).toBe("out-of-range");
    expect(collectShapes(svg('<path d="M10 12h4" stroke-width="48" stroke="#000"/>')).length).toBe(
        1,
    );
});

test("an infinite stroke width is out of range", () => {
    expect(
        failure(() =>
            collectShapes(
                svg(
                    `<line x2="1e-155" stroke-width="1e300" transform="scale(1e155)" stroke="#000"/>`,
                ),
            ),
        ).code,
    ).toBe("out-of-range");
});

describe("review round 2", () => {
    test("singular and extreme invertible transforms", () => {
        expect(
            collectShapes(
                svg(`<line x2="3" y2="3" stroke="#000" transform="matrix(1 5 5 25 0 0)"/>`),
            ),
        ).toEqual([]);
        const s = one(
            collectShapes(
                svg(`<line x2="1e-199" y2="1e201" stroke="#000" transform="scale(1e200 1e-200)"/>`),
            ),
        );
        expect(s.subpaths[0]?.pts).toEqual([
            [0, 0],
            [10, 10],
        ]);
        expect(s.paint.strokeWidth).toBe(1);
    });

    test("style splits only at top-level semicolons", () => {
        one(
            collectShapes(
                svg(
                    `<rect width="10" height="10" style="--label:'a;opacity:0 !important;x';opacity:1"/>`,
                ),
            ),
        );
        expect(
            failure(() =>
                collectShapes(
                    svg(
                        `<rect width="10" height="10" style="fill:url(data:image/png;base64,AA)"/>`,
                    ),
                ),
            ).code,
        ).toBe("unsupported-attribute");
    });

    test("an empty dash list does not cancel an inherited dash", () => {
        expect(
            failure(() =>
                collectShapes(
                    svg(
                        `<g stroke-dasharray="2"><rect width="10" height="10" stroke="red" stroke-dasharray=","/></g>`,
                    ),
                ),
            ).code,
        ).toBe("unsupported-attribute");
    });
});
