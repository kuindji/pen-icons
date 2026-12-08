import { describe, expect, test } from "bun:test";
import type { Art, P } from "../../../src/geom/types.js";
import { mulberry32 } from "../../../src/random.js";
import { stampBody, stampWork, worn } from "../../../src/styles/stamp/render.js";
import { STAMP_DEFAULTS, stampForSize } from "../../../src/styles/stamp/style.js";
import { flattenPath } from "../../../src/svg/path.js";
import type { SvgNode } from "../../../src/svg/xml.js";
import { LUCIDE_CALENDAR, TABLER_FILLED_HEART, type StyleCase } from "../cases.js";
import { all, drawCase, numberCount, parseBody } from "../helpers.js";

const body = (c: StyleCase, opts: { settings?: object; size?: number } = {}): SvgNode =>
    parseBody(drawCase("stamp", c, opts).drawings[0]!.body);
const RING: StyleCase = { pack: "custom", name: "ring", file: "tests/fixtures/custom/ring.svg" };
const p0 = stampForSize(STAMP_DEFAULTS, undefined);
const draw = (art: Art, p = p0): SvgNode =>
    parseBody(stampBody(art, { seed: "s", idPrefix: "p", p }));
const sq = (x0: number, y0: number, x1: number, y1: number): P[] => [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
];
/** The drawing's root group and the mask it names. */
function masked(n: SvgNode): { g: SvgNode; mask: SvgNode | undefined } {
    const g = n.children.find((x) => x.name === "g")!;
    const ref = g.attrs.mask;
    const id = ref === undefined ? undefined : /url\(#(.+)\)/.exec(ref)![1];
    return { g, mask: all(n, "mask").find((m) => m.attrs.id === id) };
}
const arcs = (d: string): number => d.match(/a/g)?.length ?? 0;
const solids = (n: SvgNode): SvgNode[] =>
    all(n, "path").filter((p) => p.attrs.fill === "currentColor");

describe("stamp", () => {
    test("lucide calendar: everything in one group under one mask of a rect, the patch and 140 speckles", () => {
        const n = body(LUCIDE_CALENDAR);
        const { g, mask } = masked(n);
        expect(n.children.filter((x) => x.name === "g").length).toBe(1);
        expect(all(n, "mask").length).toBe(1);
        expect(mask!.children.map((x) => x.name)).toEqual(["rect", "ellipse", "path"]);
        expect(mask!.children[0]!.attrs.fill).toBe("#fff");
        const e = mask!.children[1]!;
        expect(e.attrs["fill-opacity"]).toBe("0.35");
        expect([e.attrs.rx, e.attrs.ry, e.attrs.fill]).toEqual(["5", "3.5", "#000"]);
        expect(e.attrs.transform).toMatch(/^rotate\(/);
        for (const k of ["cx", "cy"] as const) {
            expect(Number(e.attrs[k])).toBeGreaterThanOrEqual(4);
            expect(Number(e.attrs[k])).toBeLessThanOrEqual(20);
        }
        expect(arcs(mask!.children[2]!.attrs.d!)).toBe(280);
        expect(all(g, "path").length).toBeGreaterThan(0);
    });

    test("at 16 px 42 speckles; with speckles 0 and patch 0 there is no mask at all", () => {
        const { mask } = masked(body(LUCIDE_CALENDAR, { size: 16 }));
        expect(arcs(mask!.children[2]!.attrs.d!)).toBe(84);
        const bare = body(LUCIDE_CALENDAR, { settings: { speckles: 0, patch: 0 } });
        expect(all(bare, "mask")).toEqual([]);
        expect(masked(bare).g.attrs.mask).toBeUndefined();
        // patch 0 alone: the speckles only
        const { mask: m } = masked(body(LUCIDE_CALENDAR, { settings: { patch: 0 } }));
        expect(m!.children.map((x) => x.name)).toEqual(["rect", "path"]);
    });

    test("speckles fall on the box, each 0.55–1 × speck", () => {
        const { mask } = masked(body(LUCIDE_CALENDAR, { settings: { speck: 1 } }));
        const d = mask!.children.find((x) => x.name === "path")!.attrs.d!;
        const radii = [...d.matchAll(/a(\.\d+|\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]));
        expect(radii.length).toBe(280);
        for (const r of radii) {
            expect(r).toBeGreaterThanOrEqual(0.55);
            expect(r).toBeLessThanOrEqual(1);
        }
    });

    test("strokes have square caps and miter joins, at the style's width", () => {
        const { g } = masked(body(LUCIDE_CALENDAR));
        expect(g.attrs["stroke-linecap"]).toBe("square");
        expect(g.attrs["stroke-linejoin"]).toBe("miter");
        expect(g.attrs.stroke).toBe("currentColor");
        const widths = new Set(all(g, "path").map((p) => p.attrs["stroke-width"]));
        expect(widths).toEqual(new Set(["2.4"]));
    });

    test("strokes of one width share one path; an unfilled body is its rings only", () => {
        const n = draw({
            bodies: [sq(4, 4, 20, 20)],
            lines: [
                {
                    pts: [
                        [6, 8],
                        [18, 8],
                    ],
                },
                {
                    pts: [
                        [6, 12],
                        [18, 12],
                    ],
                    w: 1,
                },
            ],
        });
        const paths = all(n, "path").filter((p) => p.attrs["stroke-width"] !== undefined);
        expect(paths.map((p) => p.attrs["stroke-width"])).toEqual(["2.4", "1"]);
        expect(flattenPath(paths[0]!.attrs.d!).length).toBe(2);
        expect(solids(n)).toEqual([]);
    });

    test("worn: points every half unit, each within ± wear/2 of the line", () => {
        const out = worn(
            [
                [0, 0],
                [10, 0],
            ],
            false,
            mulberry32(3),
            0.4,
        );
        expect(out.length).toBe(21);
        out.forEach(([x, y], i) => {
            expect(Math.abs(x - i * 0.5)).toBeLessThanOrEqual(0.2);
            expect(Math.abs(y)).toBeLessThanOrEqual(0.2);
        });
        expect(out.some(([, y]) => Math.abs(y) > 0.05)).toBe(true);
        // a small mark wears less: at most a quarter of its box
        const tiny = worn(sq(0, 0, 0.4, 0.4), true, mulberry32(3), 1);
        const base = worn(sq(0, 0, 0.4, 0.4), true, mulberry32(3), 0);
        tiny.forEach(([x, y], i) => {
            expect(Math.abs(x - base[i]![0])).toBeLessThanOrEqual(0.05 + 1e-9);
            expect(Math.abs(y - base[i]![1])).toBeLessThanOrEqual(0.05 + 1e-9);
        });
    });

    test("tabler filled heart: a solid fill inside the masked group", () => {
        const n = body(TABLER_FILLED_HEART);
        const { g, mask } = masked(n);
        expect(mask).toBeDefined();
        const s = solids(n);
        expect(s.length).toBe(1);
        expect(all(g).includes(s[0]!)).toBe(true);
        expect(all(n, "clipPath")).toEqual([]);
    });

    test("custom ring's solid keeps its hole: two rings, even-odd, clipped out of the hole", () => {
        const n = body(RING);
        const s = solids(n);
        expect(s.length).toBe(1);
        expect(s[0]!.attrs["fill-rule"]).toBe("evenodd");
        expect(flattenPath(s[0]!.attrs.d!).length).toBe(2);
        const clips = all(n, "clipPath");
        expect(clips.length).toBe(1);
        expect(all(clips[0]!, "path")[0]!.attrs.d).toStartWith("M-4 -4H28V28H-4Z");
    });

    test("dots are discs at 1.15 × radius; a dot drawn as a stroke is a round disc at 1.15 × half its width", () => {
        const c = all(
            draw({
                dots: [[12, 12, 1]],
                lines: [
                    {
                        pts: [
                            [5, 5],
                            [5.01, 5],
                        ],
                    },
                ],
            }),
            "circle",
        );
        expect(c.map((x) => x.attrs.r)).toEqual(["1.38", "1.15"]);
        expect(c[0]!.attrs.cx).toBe("5.01");
        for (const x of c) expect(x.attrs.fill).toBe("currentColor");
    });

    test("an empty ring or line draws nothing", () => {
        for (const art of [
            { bodies: [[]] },
            { lines: [{ pts: [] }] },
            { fills: [[[]]] },
            { bodies: [[[]]], filled: [0] },
            { clear: [[]] },
        ] as Art[]) {
            const out = stampBody(art, { seed: "s", idPrefix: "p", p: p0 });
            expect(out).not.toMatch(/NaN|Infinity|d=""/);
        }
    });

    test("the mask's draws come first: the ink does not move the speckles", () => {
        const a = masked(draw({ lines: [{ pts: sq(4, 4, 8, 8) }] })).mask!;
        const b = masked(draw({ bodies: [sq(2, 2, 22, 22)], dots: [[3, 3, 1]] })).mask!;
        expect(b.children.slice(1)).toEqual(a.children.slice(1));
    });
});

describe("stamp work", () => {
    test("covers what it draws at the most speckles and wear", () => {
        const p = stampForSize({ ...STAMP_DEFAULTS, speckles: 400, wear: 1, speck: 1.5 }, 16);
        const art: Art = {
            bodies: [[sq(2, 2, 22, 22), sq(8, 8, 16, 16)], sq(3, 3, 9, 9)],
            filled: [0],
            fills: [[sq(2, 2, 22, 22), sq(8, 8, 16, 16)]],
            lines: [
                { pts: sq(4, 4, 20, 20), closed: true },
                {
                    pts: [
                        [1, 1],
                        [23, 23],
                    ],
                },
                { pts: [[5, 5]] },
            ],
            dots: [[12, 12, 1]],
            clear: [sq(2, 2, 7, 7)],
            over: { bodies: [sq(14, 14, 22, 22)] },
        };
        const out = stampBody(art, { seed: "s", idPrefix: "p", p });
        expect(numberCount(out) / 2).toBeLessThanOrEqual(4 * stampWork(art, p) + 64);
        for (const c of [LUCIDE_CALENDAR, RING, TABLER_FILLED_HEART]) {
            const d = drawCase("stamp", c, {});
            expect(numberCount(d.drawings[0]!.body)).toBeGreaterThan(0);
        }
    });

    test("work charges every ring it visits, even an empty one", () => {
        const empty = Array.from({ length: 1000 }, (): P[] => []);
        expect(stampWork({ bodies: [empty] }, p0)).toBeGreaterThanOrEqual(1000);
        expect(stampWork({ bodies: [empty], filled: [0] }, p0)).toBeGreaterThanOrEqual(1000);
        expect(stampWork({ fills: [empty] }, p0)).toBeGreaterThanOrEqual(1000);
    });
});

describe("stamp review", () => {
    const flat = stampForSize({ ...STAMP_DEFAULTS, wear: 0, speckles: 0, patch: 0 }, undefined);

    test("a second ring outside the first is an island, not a hole: it is not clipped away", () => {
        const n = draw({ fills: [[sq(2, 2, 8, 8), sq(16, 16, 22, 22)]] }, flat);
        expect(solids(n).length).toBe(1);
        expect(all(n, "clipPath")).toEqual([]);
        // a hole and an island inside it: only the hole (inside the first ring) is clipped
        const m = draw({ fills: [[sq(2, 2, 22, 22), sq(6, 6, 18, 18), sq(10, 10, 14, 14)]] }, flat);
        const clip = all(m, "clipPath");
        expect(clip.length).toBe(1);
        const d = all(clip[0]!, "path")[0]!.attrs.d!;
        expect(flattenPath(d).length).toBe(3);
    });

    test("holes are drawn exactly, through their own points, in the fill and the clip", () => {
        const hole: P[] = [
            [6, 6],
            [18, 6],
            [18, 18],
            [12, 18],
            [12, 12],
            [6, 12],
        ];
        const n = draw({ fills: [[sq(2, 2, 22, 22), hole]] }, flat);
        const exact = "M6 6L18 6L18 18L12 18L12 12L6 12Z";
        expect(solids(n)[0]!.attrs.d!.endsWith(exact)).toBe(true);
        expect(all(all(n, "clipPath")[0]!, "path")[0]!.attrs.d).toBe(`M-4 -4H28V28H-4Z${exact}`);
    });

    test("strokes of one width share one path whatever lies between them in source order", () => {
        const line = (y: number, w?: number) => ({
            pts: [
                [4, y],
                [20, y],
            ] as P[],
            ...(w === undefined ? {} : { w }),
        });
        const n = draw({ lines: [line(6), line(12, 1), line(18)] }, flat);
        const paths = all(n, "path").filter((p) => p.attrs["stroke-width"] !== undefined);
        expect(paths.map((p) => p.attrs["stroke-width"])).toEqual(["2.4", "1"]);
        expect(flattenPath(paths[0]!.attrs.d!).length).toBe(2);
    });
});
