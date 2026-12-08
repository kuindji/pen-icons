import { describe, expect, test } from "bun:test";
import type { Art, P } from "../../../src/geom/types.js";
import { hypot } from "../../../src/math.js";
import { mulberry32, seedOf } from "../../../src/random.js";
import { neonBody, neonWork, type Seam, tubeRuns } from "../../../src/styles/neon/render.js";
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
    test("a 32-point circle gives exactly one run, opened by a seam with a wide gap", () => {
        const circle: P[] = Array.from({ length: 32 }, (_, i) => {
            const a = (i / 32) * 2 * Math.PI;
            return [12 + 8 * Math.cos(a), 12 + 8 * Math.sin(a)];
        });
        const runs = tubeRuns(circle, true, 52, mulberry32(7));
        expect(runs.length).toBe(1);
        const r = runs[0]!;
        expect(r.start).toBeDefined();
        expect(r.start!.open).toBe(true);
        expect(r.end).toEqual(r.start);
        const [a, z] = [r.pts[0]!, r.pts[r.pts.length - 1]!];
        expect(hypot(a[0] - z[0], a[1] - z[1])).toBeLessThan(1e-9);
        expect(len(r.pts)).toBeCloseTo(len([...circle, circle[0]!]), 6);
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
        expect(runs[0]!.start!.open).toBe(false);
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
    test("charges the length sharpening adds", () => {
        const art: Art = {
            lines: [
                {
                    pts: [
                        [10, 10],
                        [11, 10],
                        [11, 11],
                        [10, 11.01],
                    ],
                    w: 50,
                },
            ],
        };
        const p = neonForSize(NEON_DEFAULTS, undefined);
        expect(numberCount(neonBody(art, { seed: "s", idPrefix: "x", p })) / 2).toBeLessThanOrEqual(
            4 * neonWork(art, p) + 64,
        );
    });

    test("a grid of tiny loops is charged as small rings", () => {
        const circ: P[] = Array.from({ length: 90 }, (_, i) => {
            const a = (i / 90) * 2 * Math.PI;
            return [5 + 0.8 * Math.cos(a), 5 + 0.8 * Math.sin(a)];
        });
        const art: Art = { lines: Array.from({ length: 64 }, () => ({ pts: circ, closed: true })) };
        const p = neonForSize(NEON_DEFAULTS, 16);
        expect(neonWork(art, p)).toBeLessThan(10000);
        expect(numberCount(neonBody(art, { seed: "s", idPrefix: "x", p })) / 2).toBeLessThanOrEqual(
            4 * neonWork(art, p) + 64,
        );
    });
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

/** Each subpath of path data as its points (every coordinate pair, control points included). */
const subpathPoints = (d: string): P[][] =>
    d
        .split("M")
        .filter((x) => x.trim() !== "")
        .map((x) => {
            const n = x.match(/-?\d*\.?\d+/g)!.map(Number);
            const out: P[] = [];
            for (let i = 0; i + 1 < n.length; i += 2) out.push([n[i]!, n[i + 1]!]);
            return out;
        });
const draw = (art: Art, settings: object = {}): SvgNode =>
    parseBody(
        neonBody(art, {
            seed: "s",
            idPrefix: "x",
            p: neonForSize({ ...NEON_DEFAULTS, ...settings }, undefined),
        }),
    );
const depth = (x: P, s: Seam): number => (x[0] - s.at[0]) * s.k[0] + (x[1] - s.at[1]) * s.k[1];

describe("neon review", () => {
    test("a run with one seam closes along the seam, its round end kept whole", () => {
        const pts: P[] = [
            [0, 0],
            [5, 0],
            [5, 5],
        ];
        const seam = tubeRuns(pts, false, 52, mulberry32(1))[0]!.end!;
        const d = tubes(draw({ lines: [{ pts }] }))[0]!.attrs.d!;
        const first = subpathPoints(d)[0]!;
        // the closing Z runs from the last point back to the first: both on the seam's cut, 0.85 / 2 short of it
        expect(d.split("M")[1]!.trim().endsWith("Z")).toBe(true);
        expect(depth(first[0]!, seam)).toBeCloseTo(-0.425, 2);
        expect(depth(first[first.length - 1]!, seam)).toBeCloseTo(-0.425, 2);
        // the round end reaches 1.05 past the pulled-back start
        expect(Math.min(...first.map((q) => q[0]))).toBeCloseTo(0.4 - 1.05, 1);
    });

    test("a loop's opening leaves the wide gap between its two ends", () => {
        const circle: P[] = Array.from({ length: 32 }, (_, i) => {
            const a = (i / 32) * 2 * Math.PI;
            return [12 + 8 * Math.cos(a), 12 + 8 * Math.sin(a)];
        });
        // the drawing's own stream (seed "s"): its one loop draws first
        const seam = tubeRuns(circle, true, 52, mulberry32(seedOf("s")))[0]!.start!;
        const b = draw({ lines: [{ pts: circle, closed: true }] });
        for (const q of subpathPoints(tubes(b)[0]!.attrs.d!).flat())
            if (hypot(q[0] - seam.at[0], q[1] - seam.at[1]) < 3)
                expect(Math.abs(depth(q, seam))).toBeGreaterThan((0.8 + 0.5) / 2 - 0.01);
    });

    test("a run too short for its seams is clipped to them, so runs never cross", () => {
        const sq: P[] = [
            [10, 10],
            [11, 10],
            [11, 11],
            [10, 11],
        ];
        const runs = tubeRuns(sq, true, 52, mulberry32(1));
        const d = tubes(draw({ lines: [{ pts: sq, closed: true }] }, { width: 0.8 }))[0]!.attrs.d!;
        expect(d).not.toContain("C");
        const subs = subpathPoints(d);
        expect(subs.length).toBe(4);
        const half = (0.35 + 0.32) / 2 - 0.01;
        subs.forEach((pts, j) => {
            for (const q of pts) {
                expect(depth(q, runs[j]!.end!)).toBeLessThan(-half);
                expect(depth(q, runs[j]!.start!)).toBeGreaterThan(half);
            }
        });
    });

    test("a loop no wider than the tube is one small ring without a glow", () => {
        const b = draw({
            lines: [
                {
                    pts: [
                        [0, 0],
                        [1, 0],
                        [1, 1],
                    ],
                    closed: true,
                },
            ],
        });
        expect(all(b, "circle").length).toBe(1);
        expect(tubes(b)).toEqual([]);
        expect(glows(b)).toEqual([]);
    });

    test("an open L too short for its seam: each leg clipped to its side of it", () => {
        const pts: P[] = [
            [0, 0],
            [0.5, 0],
            [0.5, 0.5],
        ];
        const [a] = tubeRuns(pts, false, 52, mulberry32(1), 2.1);
        const subs = subpathPoints(tubes(draw({ lines: [{ pts }] }))[0]!.attrs.d!);
        expect(subs.length).toBe(2);
        const half = (0.35 + 0.5) / 2 - 0.01;
        for (const q of subs[0]!) expect(depth(q, a!.end!)).toBeLessThan(-half);
        for (const q of subs[1]!) expect(depth(q, a!.end!)).toBeGreaterThan(half);
    });

    test("a tight curve (a rounded tip) is one sharp corner with a seam: Lucide star", () => {
        const t = tubes(body(lucide("star")));
        // five tips, five seams: five pieces of tube
        expect(subpaths(t[0]!.attrs.d!)).toBe(5);
    });

    test("a tiny hole in a filled shape gets no glow over it", () => {
        const b = draw({
            fills: [
                [
                    [
                        [2, 2],
                        [22, 2],
                        [22, 22],
                        [2, 22],
                    ],
                    [
                        [11.5, 11.5],
                        [12.5, 11.5],
                        [12.5, 12.5],
                        [11.5, 12.5],
                    ],
                ],
            ],
        });
        // the outer square's four runs only
        const g = subpathPoints(glows(b)[0]!.attrs.d!);
        expect(g.length).toBe(4);
        for (const q of g.flat()) expect(hypot(q[0] - 12, q[1] - 12)).toBeGreaterThan(5);
    });

    test("a pull-back landing on a vertex keeps the round end whole", () => {
        const pts: P[] = [
            [0, 0],
            [0.4, 0],
            [5, 0],
        ];
        const run = tubeRuns(pts, false, 52, mulberry32(1))[0]!.pts;
        expect(run[0]).toEqual([0.4, 0]);
        expect(run[1]).not.toEqual([0.4, 0]);
        const first = subpathPoints(tubes(draw({ lines: [{ pts }] }))[0]!.attrs.d!)[0]!;
        expect(Math.min(...first.map((q) => q[0]))).toBeCloseTo(0.4 - 1.05, 1);
    });

    test("a small dot's ring is never stroked wider than its radius", () => {
        const c = all(draw({ dots: [[12, 12, 0.3125]] }), "circle")[0]!;
        expect(c.attrs.r).toBe("0.25");
        expect(c.attrs["stroke-width"]).toBe("0.25");
    });

    test("bends up to 160° are seams, either way round; sharper ones end round", () => {
        const bent = (deg: number, side: 1 | -1): P[] => {
            const t = (deg * Math.PI) / 180;
            return [
                [0, 0],
                [5, 0],
                [5 + 5 * Math.cos(t), side * 5 * Math.sin(t)],
            ];
        };
        for (const side of [1, -1] as const) {
            expect(tubeRuns(bent(159.9, side), false, 52, mulberry32(1))[0]!.end).toBeDefined();
            expect(tubeRuns(bent(160, side), false, 52, mulberry32(1))[0]!.end).toBeDefined();
            expect(tubeRuns(bent(160.1, side), false, 52, mulberry32(1))[0]!.end).toBeUndefined();
        }
    });

    test("a reversal draws two round-ended tubes, whichever way it turns", () => {
        for (const pts of [
            [
                [15, 12],
                [5, 12],
                [10, 12],
            ],
            [
                [5, 12],
                [15, 12],
                [10, 12],
            ],
        ] as P[][]) {
            const t = tubes(draw({ lines: [{ pts }] }));
            expect(subpaths(t[0]!.attrs.d!)).toBe(2);
        }
    });

    test("a loop too short to open is one closed ring of the tube's outer side", () => {
        const t = tubes(
            draw(
                {
                    lines: [
                        {
                            pts: [
                                [5, 5],
                                [6.1, 6.1],
                                [5, 7.2],
                                [3.9, 6.1],
                            ],
                            closed: true,
                        },
                    ],
                },
                { bend: 150 },
            ),
        );
        expect(subpaths(t[0]!.attrs.d!)).toBe(1);
    });

    test("sharpening never flattens a loop below three corners", () => {
        const runs = tubeRuns(
            [
                [5, 5],
                [9.125, 5],
                [5.25, 5.25],
                [5, 6.25],
            ],
            true,
            52,
            mulberry32(1),
            4,
        );
        const key = (r: { pts: P[] }): string =>
            JSON.stringify([...r.pts].sort((x, y) => x[0] - y[0] || x[1] - y[1]));
        expect(new Set(runs.map(key)).size).toBe(runs.length);
        expect(runs.length).toBeGreaterThan(2);
    });

    test("an outline folding across its neighbour's seam is clipped to it", () => {
        // a 140° turn the tube does not break at (bend 145), then a 150° bend that is a seam
        const pts: P[] = [
            [0, 0],
            [4, 0],
            [4 - 4 * Math.cos((40 * Math.PI) / 180), -4 * Math.sin((40 * Math.PI) / 180)],
        ];
        const t2 = (150 * Math.PI) / 180,
            dir = Math.atan2(pts[2]![1] - pts[1]![1], pts[2]![0] - pts[1]![0]) + t2;
        pts.push([pts[2]![0] + 4 * Math.cos(dir), pts[2]![1] + 4 * Math.sin(dir)]);
        const runs = tubeRuns(pts, false, 145, mulberry32(1), 2.1);
        expect(runs.length).toBe(2);
        const seam = runs[0]!.end!;
        const subs = subpathPoints(tubes(draw({ lines: [{ pts }] }, { bend: 145 }))[0]!.attrs.d!);
        const half = (0.35 + 0.5) / 2 - 0.01;
        for (const q of subs[0]!) expect(depth(q, seam)).toBeLessThan(-half);
        for (const q of subs[1]!) expect(depth(q, seam)).toBeGreaterThan(half);
    });

    test("a long run curving round past a seam's line keeps its whole tube: Tabler filled cloud, camera", () => {
        for (const name of ["cloud", "camera"]) {
            const b = body({
                pack: "tabler-filled",
                name,
                file: `node_modules/@tabler/icons/icons/filled/${name}.svg`,
            });
            const runs = subpaths(glows(b)[0]!.attrs.d!),
                outlines = tubes(b).reduce((n, t) => n + subpaths(t.attrs.d!), 0);
            expect(outlines).toBe(runs);
            // the outline runs beside the whole centre line: no stretch of it was cut away
            const outline = tubes(b).flatMap((t) => subpathPoints(t.attrs.d!).flat());
            for (const q of subpathPoints(glows(b)[0]!.attrs.d!).flat())
                expect(
                    Math.min(...outline.map((o) => hypot(o[0] - q[0], o[1] - q[1]))),
                ).toBeLessThan(1.05 + 0.5);
        }
    });

    test("a short run's sides reach at most half the tube's width past the bend", () => {
        const d = tubes(
            draw({
                lines: [
                    {
                        pts: [
                            [0, 0],
                            [0.5, 0],
                            [0, 0.2],
                        ],
                    },
                ],
            }),
        )[0]!.attrs.d!;
        // along each leg, past the bend at (0.5, 0): the first leg runs +x, the second leaves it toward (0, 0.2)
        const [a, b] = subpathPoints(d);
        const l = hypot(0.5, 0.2),
            back: P = [0.5 / l, -0.2 / l];
        for (const q of a!) expect(q[0] - 0.5).toBeLessThanOrEqual(1.05 + 0.01);
        for (const q of b!)
            expect((q[0] - 0.5) * back[0] + q[1] * back[1]).toBeLessThanOrEqual(1.05 + 0.01);
    });

    test("a tiny loop takes its draw: the loops after it open in the same place whatever its size", () => {
        const circle = (r: number, cx: number): P[] =>
            Array.from({ length: 32 }, (_, i) => {
                const a = (i / 32) * 2 * Math.PI;
                return [cx + r * Math.cos(a), 12 + r * Math.sin(a)];
            });
        const big = (r: number): string =>
            tubes(
                draw({
                    lines: [
                        { pts: circle(r, 4), closed: true },
                        { pts: circle(6, 15), closed: true },
                    ],
                }),
            )[0]!.attrs.d!;
        const second = (d: string): string => "M" + d.split("M").slice(-1)[0];
        // radius 1.04 is a ring (no tube), 1.06 a tube; the loop after opens in the same place
        expect(subpaths(big(1.04))).toBe(1);
        expect(subpaths(big(1.06))).toBe(2);
        expect(second(big(1.04))).toBe(second(big(1.06)));
    });
});
