import { describe, expect, test } from "bun:test";
import type { Art, P } from "../../../src/geom/types.js";
import { hypot } from "../../../src/math.js";
import { mulberry32 } from "../../../src/random.js";
import { neonBody, neonWork, tubeRuns } from "../../../src/styles/neon/render.js";
import { NEON_DEFAULTS, neonForSize } from "../../../src/styles/neon/style.js";
import type { SvgNode } from "../../../src/svg/xml.js";
import { TABLER_FILLED_HEART, type StyleCase } from "../cases.js";
import { all, drawCase, numberCount, parseBody } from "../helpers.js";

const body = (c: StyleCase, opts: { settings?: object; size?: number } = {}): SvgNode =>
    parseBody(drawCase("neon", c, opts).drawings[0]!.body);
const lucide = (name: string): StyleCase => ({
    pack: "lucide",
    name,
    file: `node_modules/lucide-static/icons/${name}.svg`,
});
const CHEVRON = lucide("chevron-right");
const RING: StyleCase = { pack: "custom", name: "ring", file: "tests/fixtures/custom/ring.svg" };
/** The glow: paths with a stroke opacity. */
const glows = (n: SvgNode): SvgNode[] =>
    all(n, "path").filter((p) => p.attrs["stroke-opacity"] !== undefined);
/** The tube outlines: stroked paths without an opacity. */
const tubes = (n: SvgNode): SvgNode[] =>
    all(n, "path").filter(
        (p) =>
            p.attrs["stroke-width"] !== undefined &&
            p.attrs["stroke-opacity"] === undefined &&
            p.attrs.stroke !== "none",
    );
/** Filled regions. */
const regions = (n: SvgNode): SvgNode[] =>
    all(n, "path").filter((p) => p.attrs["fill-opacity"] !== undefined);
const subpaths = (d: string): number => d.match(/M/g)?.length ?? 0;
const solidInk = (n: SvgNode): SvgNode[] =>
    all(n).filter((e) => e.attrs.fill === "currentColor" && e.attrs["fill-opacity"] === undefined);
const len = (r: readonly P[]): number =>
    r.slice(1).reduce((s, q, i) => s + hypot(q[0] - r[i]![0], q[1] - r[i]![1]), 0);

describe("tubeRuns", () => {
    const L: P[] = [
        [0, 0],
        [5, 0],
        [5, 5],
    ];
    test("an L of two 5-unit legs splits at bend 52 and stays whole at bend 120", () => {
        expect(tubeRuns(L, false, 52, mulberry32(1)).length).toBe(2);
        expect(tubeRuns(L, false, 120, mulberry32(1)).length).toBe(1);
    });
    test("a bend of up to 120° is a seam: both runs reach it; a line's own ends are pulled back 0.4", () => {
        const [a, b] = tubeRuns(L, false, 52, mulberry32(1));
        expect(a!.pts[0]![0]).toBeCloseTo(0.4, 10);
        expect(a!.pts[a!.pts.length - 1]).toEqual([5, 0]);
        expect(a!.start).toBeUndefined();
        expect(a!.end!.at).toEqual([5, 0]);
        expect(a!.end!.k[0]).toBeCloseTo(Math.SQRT1_2, 10);
        expect(a!.end!.k[1]).toBeCloseTo(Math.SQRT1_2, 10);
        expect(b!.start).toEqual(a!.end);
        expect(b!.pts[0]).toEqual([5, 0]);
        expect(b!.pts[b!.pts.length - 1]![1]).toBeCloseTo(4.6, 10);
        expect(b!.end).toBeUndefined();
    });
    test("a sharper bend ends both runs round, pulled back 0.4", () => {
        const [a, b] = tubeRuns(
            [
                [0, 0],
                [5, 0],
                [0, 1],
            ],
            false,
            52,
            mulberry32(1),
        );
        expect(a!.end).toBeUndefined();
        expect(b!.start).toBeUndefined();
        expect(a!.pts[a!.pts.length - 1]![0]).toBeCloseTo(4.6, 10);
        expect(hypot(b!.pts[0]![0] - 5, b!.pts[0]![1])).toBeCloseTo(0.4, 10);
    });
    test("a 32-point circle gives exactly one run, with a gap where it was opened", () => {
        const circle: P[] = Array.from({ length: 32 }, (_, i) => {
            const a = (i / 32) * 2 * Math.PI;
            return [12 + 8 * Math.cos(a), 12 + 8 * Math.sin(a)];
        });
        const runs = tubeRuns(circle, true, 52, mulberry32(7));
        expect(runs.length).toBe(1);
        const r = runs[0]!.pts;
        expect(runs[0]!.start).toBeUndefined();
        expect(runs[0]!.end).toBeUndefined();
        const gap = hypot(r[0]![0] - r[r.length - 1]![0], r[0]![1] - r[r.length - 1]![1]);
        expect(gap).toBeGreaterThan(0.7);
        expect(gap).toBeLessThan(0.81);
        expect(len(r)).toBeCloseTo(len([...circle, circle[0]!]) - 0.8, 6);
    });
    test("a closed square is four runs joined by seams, the loop's start included", () => {
        const sq: P[] = [
            [0, 0],
            [6, 0],
            [6, 6],
            [0, 6],
        ];
        const runs = tubeRuns(sq, true, 52, mulberry32(1));
        expect(runs.length).toBe(4);
        for (const r of runs) {
            expect(len(r.pts)).toBeCloseTo(6, 10);
            expect(r.start).toBeDefined();
            expect(r.end).toBeDefined();
        }
        expect(runs[0]!.start).toEqual(runs[3]!.end);
    });
    test("a 0.5-unit run keeps a visible middle: 20 % pulled back at each end", () => {
        const [r] = tubeRuns(
            [
                [0, 0],
                [0.5, 0],
            ],
            false,
            52,
            mulberry32(1),
        );
        expect(r!.pts[0]![0]).toBeCloseTo(0.1, 10);
        expect(r!.pts[r!.pts.length - 1]![0]).toBeCloseTo(0.4, 10);
    });
    test("repeated points neither bend nor break; one point is one run, none is none", () => {
        expect(
            tubeRuns(
                [
                    [0, 0],
                    [2, 0],
                    [2, 0],
                    [4, 0],
                ],
                false,
                15,
                mulberry32(1),
            ).length,
        ).toBe(1);
        expect(tubeRuns([[3, 3]], false, 52, mulberry32(1))).toEqual([
            { pts: [[3, 3]], start: undefined, end: undefined },
        ]);
        expect(tubeRuns([], true, 52, mulberry32(1))).toEqual([]);
    });
});

describe("neon", () => {
    test("chevron-right: hollow, two runs in the glow, tubes stroked at the wall", () => {
        const b = body(CHEVRON);
        expect(solidInk(b)).toEqual([]);
        const g = glows(b);
        expect(g.length).toBe(1);
        expect(subpaths(g.map((p) => p.attrs.d).join(""))).toBe(2);
        expect(g[0]!.attrs["stroke-opacity"]).toBe("0.13");
        expect(Number(g[0]!.attrs["stroke-width"])).toBeCloseTo(2.6 * 2.1, 2);
        const t = tubes(b);
        expect(t.length).toBe(1);
        expect(t[0]!.attrs["stroke-width"]).toBe("0.5");
        expect(subpaths(t[0]!.attrs.d!)).toBe(2);
    });
    test("the wall is capped at 0.4 × the tube's width: width 0.8, wall 1.5 strokes at 0.32", () => {
        const t = tubes(body(CHEVRON, { settings: { width: 0.8, wall: 1.5 } }));
        expect(t.map((p) => p.attrs["stroke-width"])).toEqual(["0.32"]);
    });
    test("16 px: the wall × 1.3", () => {
        expect(tubes(body(CHEVRON, { size: 16 }))[0]!.attrs["stroke-width"]).toBe("0.65");
    });
    test("glow opacity 0: no glow; a filled shape's glow follows it to its cap of 0.6", () => {
        expect(glows(body(CHEVRON, { settings: { glow: { opacity: 0 } } }))).toEqual([]);
        const r = regions(body(TABLER_FILLED_HEART, { settings: { glow: { opacity: 0.5 } } }));
        expect(r.map((p) => p.attrs["fill-opacity"])).toEqual(["0.6"]);
        expect(regions(body(TABLER_FILLED_HEART, { settings: { glow: { opacity: 0 } } }))).toEqual(
            [],
        );
    });
    test("Tabler filled heart: an even-odd glow fill at 0.26 under tube outlines, nothing solid", () => {
        const b = body(TABLER_FILLED_HEART);
        const r = regions(b);
        expect(r.length).toBe(1);
        expect(r[0]!.attrs["fill-opacity"]).toBe("0.26");
        expect(r[0]!.attrs["fill-rule"]).toBe("evenodd");
        expect(tubes(b).length).toBeGreaterThan(0);
        expect(solidInk(b)).toEqual([]);
    });
    test("custom ring keeps its hole: both rings in the one even-odd glow fill, each a tube", () => {
        const b = body(RING);
        const r = regions(b);
        expect(r.length).toBe(1);
        expect(r[0]!.attrs["fill-rule"]).toBe("evenodd");
        expect(subpaths(r[0]!.attrs.d!)).toBe(2);
        // each ring opened once: one run, one outline ring per run
        expect(subpaths(tubes(b)[0]!.attrs.d!)).toBe(2);
    });
    test("Lucide ellipsis: three stroked circle rings at 0.8 × the dots' radius", () => {
        const c = all(body(lucide("ellipsis")), "circle");
        expect(c.length).toBe(3);
        for (const e of c) {
            expect(e.attrs["stroke-width"]).toBe("0.5");
            expect(e.attrs.fill).toBeUndefined();
        }
    });
    test("a loop no wider than the tube is one small ring", () => {
        const art: Art = {
            lines: [
                {
                    pts: [
                        [10, 10],
                        [11, 10],
                        [11, 11],
                        [10, 11],
                    ],
                    closed: true,
                },
            ],
        };
        const b = parseBody(
            neonBody(art, { seed: "s", idPrefix: "x", p: neonForSize(NEON_DEFAULTS, undefined) }),
        );
        const c = all(b, "circle");
        expect(c.length).toBe(1);
        expect(Number(c[0]!.attrs.r)).toBeCloseTo((1 + 2.1) / 2, 2);
        expect(tubes(b)).toEqual([]);
    });
});

describe("neon work", () => {
    test("covers what it draws, with many bends and sharp settings", () => {
        const zig: P[] = Array.from({ length: 60 }, (_, i) => [i * 0.3, i % 2 ? 0 : 0.3]);
        const art: Art = {
            lines: [{ pts: zig }, { pts: zig.map(([x, y]) => [x, y + 5]), closed: true }],
            bodies: [zig.map(([x, y]) => [x, y + 10] as P)],
            filled: [0],
            dots: [[3, 3, 1]],
        };
        for (const s of [NEON_DEFAULTS, { ...NEON_DEFAULTS, bend: 15 }]) {
            const p = neonForSize(s, undefined);
            const out = neonBody(art, { seed: "w", idPrefix: "x", p });
            expect(numberCount(out) / 2).toBeLessThanOrEqual(4 * neonWork(art, p) + 64);
        }
    });
});
