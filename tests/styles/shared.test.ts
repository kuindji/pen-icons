import { describe, expect, test } from "bun:test";
import { type Art, type P, rings } from "../../src/geom/types.js";
import { cos, PI, sin } from "../../src/math.js";
import { clipDef, finish, layered, newCanvas, nextId } from "../../src/styles/shared/canvas.js";
import {
    coverageWork,
    inkCoverage,
    inkCost,
    inkCoverageWork,
    inkIndex,
    ringIndex,
} from "../../src/styles/shared/coverage.js";
import { bbox, nums, poly, resample, ringsWithin, segDist } from "../../src/styles/shared/path.js";
import {
    bits,
    simplify,
    simplifyCap,
    simplifyRing,
    simplifyRingCap,
    simplifyStats,
} from "../../src/styles/shared/simplify.js";
import { isSmall, lerp, smallness } from "../../src/styles/shared/size.js";
import { strokesOf } from "../../src/styles/shared/strokes.js";
import { plainBody, plainPath, plainWork, scaleArt } from "../../src/styles/shared/plain.js";
import { parseSvg } from "../../src/svg/xml.js";
import { LAYERED_ART } from "./cases.js";

describe("size", () => {
    test("smallness is 1 at 16 px and below, 0 from 20 px and without a size", () => {
        expect([undefined, 12, 16, 18, 20, 48].map(smallness)).toEqual([0, 1, 1, 0.5, 0, 0]);
    });
    test("isSmall is 16 px and below", () => {
        expect(isSmall(16)).toBe(true);
        expect(isSmall(17)).toBe(false);
        expect(isSmall(undefined)).toBe(false);
    });
    test("lerp moves from the full value to the small one", () => {
        expect(lerp(2, 1, 0)).toBe(2);
        expect(lerp(2, 1, 1)).toBe(1);
        expect(lerp(2, 1, 0.5)).toBe(1.5);
    });
});

describe("canvas", () => {
    test("nextId counts across kinds", () => {
        const c = newCanvas("s", "p");
        expect(nextId(c, "c")).toBe("p-c0");
        expect(nextId(c, "k")).toBe("p-k1");
    });
    test("finish puts defs first, only when there are any", () => {
        const c = newCanvas("s", "p");
        expect(finish(c, "<g/>")).toBe("<g/>");
        expect(clipDef(c, "M0 0L1 1Z")).toBe("p-c0");
        expect(finish(c, "<g/>")).toBe(
            '<defs><clipPath id="p-c0"><path clip-rule="evenodd" d="M0 0L1 1Z"/></clipPath></defs><g/>',
        );
    });
    test("layered masks the body with clear and draws over on top", () => {
        const c = newCanvas("s", "p");
        const art: Art = {
            clear: [
                [
                    [0, 0],
                    [1, 0],
                    [1, 1],
                ],
            ],
            over: { dots: [[20.5, 3.5, 1]] },
        };
        const out = layered(c, art, "<path/>", (a) => `<over ${a.dots?.length}/>`);
        expect(out).toBe('<g mask="url(#p-k0)"><path/></g><over 1/>');
        const defs = finish(c, "");
        expect(defs).toStartWith('<defs><mask id="p-k0" maskUnits="userSpaceOnUse"');
        expect(defs).toContain('fill="#fff"/><path d="M0 0');
        expect(defs).toContain('fill="#000"/></mask></defs>');
    });
    test("layered skips empty clear regions, and the mask when none is left", () => {
        const c = newCanvas("s", "p");
        expect(layered(c, { clear: [[]] }, "<path/>", () => "x")).toBe("<path/>");
        const out = layered(
            c,
            {
                clear: [
                    [],
                    [
                        [1, 1],
                        [3, 1],
                        [3, 3],
                    ],
                ],
            },
            "<path/>",
            () => "x",
        );
        expect(out).toContain("mask=");
        expect(c.defs.join("")).not.toContain('d=""');
    });

    test("layered without clear or over is the body", () => {
        const c = newCanvas("s", "p");
        expect(layered(c, {}, "<path/>", () => "x")).toBe("<path/>");
    });
});

describe("strokes", () => {
    const ring1: P[] = [
        [0, 0],
        [4, 0],
        [4, 4],
        [0, 4],
    ];
    const ring2: P[] = [
        [1, 1],
        [2, 1],
        [2, 2],
    ];
    const pts: P[] = [
        [0, 0],
        [5, 5],
    ];
    test("bodies' rings, then lines, with widths scaled by wk", () => {
        const s = strokesOf(
            { bodies: [[ring1, ring2]], lines: [{ pts, w: 3 }, { pts }], wk: 0.5 },
            2,
        );
        expect(s.map((x) => [x.closed, x.w, x.body, x.filled])).toEqual([
            [true, 1, true, false],
            [true, 1, true, false],
            [false, 1.5, false, false],
            [false, 1, false, false],
        ]);
        expect(s[0]!.pts).toEqual(ring1);
        expect(s[1]!.pts).toEqual(ring2);
    });
    test("does not descend into over", () => {
        expect(strokesOf({ over: { lines: [{ pts }] } }, 2)).toEqual([]);
    });
});

describe("path", () => {
    test("resampling nothing is nothing", () => {
        expect(resample([], false)).toEqual([]);
        expect(resample([], true)).toEqual([]);
    });
    test("poly", () => {
        expect(
            poly(
                [
                    [0, 0],
                    [1, 2],
                ],
                true,
            ),
        ).toBe("M0 0L1 2Z");
        expect(
            poly(
                [
                    [0, 0],
                    [1.234, 2],
                ],
                false,
            ),
        ).toBe("M0 0L1.23 2");
    });
    test("bbox spans every ring", () => {
        expect(
            bbox([
                [
                    [1, 2],
                    [3, -1],
                ],
                [[-2, 5]],
            ]),
        ).toEqual([-2, -1, 3, 5]);
    });
});

describe("ring distance", () => {
    const diamond: P[] = [
        [12, 2],
        [22, 12],
        [12, 22],
        [2, 12],
    ];
    test("segDist: to the segment, not the line", () => {
        expect(segDist([5, 3], [0, 0], [10, 0])).toBe(3);
        expect(segDist([13, 4], [0, 0], [10, 0])).toBe(5);
        expect(segDist([1, 1], [0, 0], [0, 0])).toBeCloseTo(Math.SQRT2, 12);
    });
    test("ringsWithin: a ring by a slanted edge is near, though far inside the edge's box", () => {
        const slit: P[] = [
            [15, 5.2],
            [17.5, 7.7],
            [17.35, 7.85],
            [14.85, 5.35],
        ];
        expect(ringsWithin(diamond, slit, 1)).toBe(true);
        expect(ringsWithin(diamond, slit, 0.1)).toBe(false);
        const centre: P[] = [
            [11, 11],
            [13, 11],
            [13, 13],
            [11, 13],
        ];
        expect(ringsWithin(diamond, centre, 2)).toBe(false);
        expect(ringsWithin(diamond, [], 100)).toBe(false);
    });
    test("ringsWithin: a vertex of the outer ring near a hole's edge counts", () => {
        // the diamond's top vertex sits 0.5 above the hole's long bottom edge, whose own ends are far from it
        const bar: P[] = [
            [2, 0],
            [22, 0],
            [22, 1.5],
            [2, 1.5],
        ];
        expect(ringsWithin(diamond, bar, 0.6)).toBe(true);
        expect(ringsWithin(diamond, bar, 0.4)).toBe(false);
    });
});

describe("strokes of filled bodies", () => {
    test("the importer's filled marker reaches the strokes", async () => {
        const { readFileSync } = await import("node:fs");
        const { importSvg } = await import("../../src/svg/import.js");
        const text = readFileSync(
            new URL("../../node_modules/@tabler/icons/icons/filled/heart.svg", import.meta.url),
            "utf8",
        );
        const strokes = strokesOf(importSvg(text, { lineWidth: 1.75 }).art, 1.75);
        expect(strokes.length).toBeGreaterThan(0);
        expect(strokes.every((s) => s.body && s.filled)).toBe(true);
    });
    test("only the listed bodies are filled", () => {
        const sq: P[] = [
            [0, 0],
            [4, 0],
            [4, 4],
        ];
        const s = strokesOf({ bodies: [sq, sq], filled: [1] }, 2);
        expect(s.map((x) => x.filled)).toEqual([false, true]);
    });
});

describe("outline", () => {
    test("a straight stroke: one ring within its half width, spanning its length", async () => {
        const { outlineRings, strokeOutline } = await import("../../src/styles/shared/outline.js");
        const rings = outlineRings(
            [
                [0, 0],
                [10, 0],
            ],
            false,
            [1, 1],
        );
        expect(rings.length).toBe(1);
        for (const [, y] of rings[0]!) expect(Math.abs(y)).toBeLessThanOrEqual(1);
        const xs = rings[0]!.map((p) => p[0]);
        expect(Math.min(...xs)).toBe(0);
        expect(Math.max(...xs)).toBe(10);
        // the emitted path, flattened: within the half width (and a little round the ends, where the curve turns)
        const { resample } = await import("../../src/styles/shared/path.js");
        const { flattenPath } = await import("../../src/svg/path.js");
        const line = resample(
            [
                [0, 0],
                [10, 0],
            ],
            false,
            0.45,
        );
        const d = strokeOutline(
            line,
            false,
            line.map(() => 1),
        );
        const flat = flattenPath(d).flatMap((s) => s.pts);
        expect(flat.length).toBeGreaterThan(40);
        for (const [x, y] of flat) {
            // along the body the half width; at the end corners the curve swings out by up to 15 % of it
            expect(Math.abs(y)).toBeLessThanOrEqual(x > 0.5 && x < 9.5 ? 1.02 : 1.15);
            expect(x).toBeGreaterThanOrEqual(-0.1);
            expect(x).toBeLessThanOrEqual(10.1);
        }
    });
    test("a closed square gives two rings; fewer than two points none", async () => {
        const { outlineRings } = await import("../../src/styles/shared/outline.js");
        const sq: P[] = [
            [0, 0],
            [4, 0],
            [4, 4],
            [0, 4],
        ];
        expect(outlineRings(sq, true, [0.5, 0.5, 0.5, 0.5]).length).toBe(2);
        expect(outlineRings([[1, 1]], false, [1])).toEqual([]);
    });
    test("resampleCount is resample's length", async () => {
        const { resample, resampleCount } = await import("../../src/styles/shared/path.js");
        const pts: P[] = [
            [0, 0],
            [3, 1],
            [7, 7],
            [0, 5],
        ];
        for (const closed of [false, true])
            for (const step of [0.45, 0.55, 2])
                expect(resampleCount(pts, closed, step)).toBe(resample(pts, closed, step).length);
        expect(resampleCount([], false)).toBe(0);
    });
});

describe("rings", () => {
    test("a shape whose first ring is empty is a list of rings", async () => {
        const { rings } = await import("../../src/geom/types.js");
        const sq: P[] = [
            [0, 0],
            [1, 0],
            [1, 1],
        ];
        expect(rings([[], sq])).toEqual([[], sq]);
        expect(rings(sq)).toEqual([sq]);
    });
});

describe("hatch", () => {
    const square: P[] = [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
    ];
    test("parallelLines over a 10 × 10 square at angle 0, spacing 2: five horizontal lines", async () => {
        const { parallelLines } = await import("../../src/styles/shared/hatch.js");
        const lines = parallelLines([square], 0, 2);
        expect(lines.length).toBe(5);
        lines.forEach(([a, b], i) => {
            expect(a[1]).toBeCloseTo(1 + 2 * i, 10);
            expect(b[1]).toBeCloseTo(1 + 2 * i, 10);
            // across the box, past it by the margin (1)
            expect(a[0]).toBeCloseTo(-1, 10);
            expect(b[0]).toBeCloseTo(11, 10);
        });
    });
    test("phase and margin move the lines; no spacing or no rings gives none", async () => {
        const { parallelLines } = await import("../../src/styles/shared/hatch.js");
        const lines = parallelLines([square], 0, 2, 0, 3);
        expect(lines[0]![0][1]).toBeCloseTo(0, 10);
        expect(lines[0]![0][0]).toBeCloseTo(-3, 10);
        expect(parallelLines([square], 0, 0)).toEqual([]);
        expect(parallelLines([], 0, 2)).toEqual([]);
    });
    test("at 90 degrees the lines are vertical", async () => {
        const { parallelLines } = await import("../../src/styles/shared/hatch.js");
        const lines = parallelLines([square], 90, 2);
        expect(lines.length).toBe(5);
        for (const [a, b] of lines) expect(Math.abs(a[0] - b[0])).toBeLessThan(1e-9);
    });
});

describe("offsets and tapers", () => {
    test("offsetLine moves a line along its left normal", async () => {
        const { offsetLine } = await import("../../src/styles/shared/outline.js");
        const line: P[] = [
            [0, 0],
            [5, 0],
            [10, 0],
        ];
        for (const [x, y] of offsetLine(line, false, 2)) {
            expect(y).toBeCloseTo(2, 10);
            expect(x === 0 || x === 5 || x === 10).toBe(true);
        }
    });
    test("taperedHalfWidths: even without pressure or taper; thinner at the ends with a taper", async () => {
        const { taperedHalfWidths } = await import("../../src/styles/shared/outline.js");
        const line: P[] = Array.from({ length: 21 }, (_, i): P => [i * 0.5, 0]);
        const rnd = (): number => 0.3;
        expect(new Set(taperedHalfWidths(line, false, 2, 0, 0, rnd))).toEqual(new Set([1]));
        const hw = taperedHalfWidths(line, false, 2, 0, 1, rnd);
        expect(hw[0]).toBeCloseTo(0.25, 10);
        expect(hw.at(-1)).toBeCloseTo(0.25, 10);
        expect(hw[10]).toBe(1);
        // a closed stroke has no tapers
        expect(new Set(taperedHalfWidths(line, true, 2, 0, 1, rnd))).toEqual(new Set([1]));
    });
});

describe("coverage", () => {
    const sq = (x0: number, y0: number, x1: number, y1: number): P[] => [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
    ];
    test("ringIndex tests points even-odd and counts the rings holding them", () => {
        const idx = ringIndex([sq(2, 2, 22, 22), sq(8, 8, 16, 16)]);
        expect(idx.inside([4, 12])).toBe(true);
        expect(idx.inside([12, 12])).toBe(false);
        expect(idx.inside([1, 12])).toBe(false);
        expect(idx.inside([12, 30])).toBe(false);
        expect(idx.depth([4, 12])).toBe(1);
        expect(idx.depth([12, 12])).toBe(2);
        expect(idx.depth([23, 12])).toBe(0);
    });
    test("a query visits one band: the edges crossing its height", () => {
        const idx = ringIndex([sq(2, 2, 22, 22), sq(8, 8, 16, 16)]);
        // two vertical edges of the outer square at y 4; four at y 12
        expect(idx.visits(4)).toBe(2);
        expect(idx.visits(12)).toBe(4);
        expect(idx.visits(40)).toBe(0);
        expect(idx.maxVisits).toBe(4);
    });
    test("the bands follow the rings, clamped to the importer's −48…72 (at most 481 entries an edge)", () => {
        const huge = ringIndex([sq(0, -1e6, 1, 1e6)]);
        expect(huge.size).toBe(1 + 4 + 2 * 481);
        expect(huge.inside([0.5, 12])).toBe(true);
        expect(huge.inside([0.5, 71.9])).toBe(true);
        // a ring past the icon's box is indexed where it lies
        const low = ringIndex([sq(2, 4, 22, 34), sq(5, 7, 17, 32)]);
        expect(low.depth([10, 30])).toBe(2);
        expect(low.depth([20, 33])).toBe(1);
        expect(low.depth([20, 35])).toBe(0);
    });
    test("rows cut heights along the bands, within the index only", () => {
        const idx = ringIndex([sq(2, 2.1, 22, 3)]);
        expect(idx.rows(2.1, 3)).toEqual([
            [2.1, 2.25],
            [2.25, 2.5],
            [2.5, 2.75],
            [2.75, 3],
        ]);
        expect(idx.rows(-10, 2.2)).toEqual([[2, 2.2]]);
        expect(ringIndex([]).rows(0, 10)).toEqual([]);
    });
    test("an empty ring is charged as read", () => {
        expect(ringIndex(Array.from({ length: 100 }, (): P[] => [])).size).toBe(100);
    });
    test("coverageWork charges the build and each sample's visits, a sixteenth each", () => {
        const idx = ringIndex([sq(2, 2, 22, 22)]);
        const build = idx.size;
        expect(coverageWork(idx, [])).toBe(Math.ceil(build / 16));
        expect(coverageWork(idx, [[12, 16]])).toBe(Math.ceil((build + 16 * 3) / 16));
        expect(coverageWork(idx, [[undefined, 16]])).toBe(Math.ceil((build + 16 * 3) / 16));
    });
    test("groups: one even-odd test per group of rings", () => {
        // a square with its hole, and a second square over the hole: the hole is inside the second shape
        const idx = ringIndex([sq(2, 2, 22, 22), sq(8, 8, 16, 16), sq(10, 10, 14, 14)], {
            groups: [0, 0, 1],
        });
        expect(idx.depth([4, 12])).toBe(1);
        expect(idx.depth([9, 12])).toBe(0);
        expect(idx.depth([12, 12])).toBe(1);
    });
});

describe("ink coverage", () => {
    const sq = (x0: number, y0: number, x1: number, y1: number): P[] => [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
    ];
    test("strokes at their width (wk applied), round at their ends; dots as discs", () => {
        const ink = inkCoverage(
            {
                lines: [
                    {
                        pts: [
                            [4, 12],
                            [20, 12],
                        ],
                    },
                    { pts: [[4, 4]], w: 3 },
                ],
                dots: [[20, 20, 1]],
                wk: 0.5,
            },
            2,
        );
        expect(ink([12, 12.49])).toBe(true);
        expect(ink([12, 12.51])).toBe(false);
        expect(ink([3.6, 12.2])).toBe(true);
        expect(ink([3.4, 12])).toBe(false);
        expect(ink([4.5, 4.5])).toBe(true);
        expect(ink([4.6, 4.6])).toBe(false);
        expect(ink([20.6, 20.6])).toBe(true);
        expect(ink([20.8, 20.8])).toBe(false);
    });
    test("fills and filled bodies even-odd per shape; an unfilled body its rings only", () => {
        const art: Art = {
            bodies: [[sq(2, 2, 10, 10)], [sq(14, 2, 22, 10)]],
            filled: [1],
            fills: [[sq(2, 14, 22, 22), sq(8, 16, 16, 20)]],
        };
        const ink = inkCoverage(art, 1);
        expect(ink([6, 6])).toBe(false);
        expect(ink([2.4, 6])).toBe(true);
        expect(ink([18, 6])).toBe(true);
        // a filled body is its region: no stroke past its ring
        expect(ink([13.8, 6])).toBe(false);
        expect(ink([4, 18])).toBe(true);
        expect(ink([12, 18])).toBe(false);
    });
    test("clear erases this level; over inks on top, cleared or not", () => {
        const art: Art = {
            fills: [sq(2, 2, 22, 22)],
            clear: [sq(10, 10, 14, 14)],
            over: { dots: [[12, 12, 1]], clear: [sq(0, 0, 4, 4)] },
        };
        const ink = inkCoverage(art, 2);
        expect(ink([5, 5])).toBe(true);
        expect(ink([10.5, 10.5])).toBe(false);
        expect(ink([12, 12])).toBe(true);
    });
    test("a huge stroke width costs at most 32 × 32 cells a segment, and a query outside the box still finds it", () => {
        const idx = inkIndex(
            {
                lines: [
                    {
                        pts: [
                            [12, 12],
                            [12.5, 12],
                        ],
                        w: 200,
                    },
                ],
            },
            2,
        );
        // the level, the stroke read, the segment and its 1024 entries; two empty region indexes
        expect(idx.size).toBe(16 + 1 + 1 + 1024);
        expect(idx.test([-30, 40])).toBe(true);
        expect(idx.test([120, 12])).toBe(false);
        expect(idx.visits([5, 5])).toBe(2);
    });
    test("minHalf: no stroke or dot thinner than it each side", () => {
        const art: Art = {
            lines: [
                {
                    pts: [
                        [4, 12],
                        [20, 12],
                    ],
                    w: 0.5,
                },
            ],
            dots: [[4, 4, 0.1]],
        };
        expect(inkCoverage(art, 2)([12, 12.3])).toBe(false);
        expect(inkCoverage(art, 2, 0.375)([12, 12.3])).toBe(true);
        expect(inkCoverage(art, 2, 0.375)([4.3, 4])).toBe(true);
        expect(inkCoverage(art, 2, 0.375)([12, 12.4])).toBe(false);
    });
    test("nonzero: a self-crossing ring holds its centre (winding 2), as an SVG path's default fill does", () => {
        const star: P[] = [
            [12, 2],
            [19, 22],
            [2, 9],
            [22, 9],
            [5, 22],
        ];
        expect(ringIndex([star]).depth([12, 12])).toBe(0);
        expect(ringIndex([star], { nonzero: true }).depth([12, 12])).toBe(1);
        expect(ringIndex([star], { nonzero: true }).depth([12, 3])).toBe(1);
        expect(ringIndex([star], { nonzero: true }).depth([3, 3])).toBe(0);
        // the clear region erases its centre
        const ink = inkCoverage({ fills: [sq(0, 0, 24, 24)], clear: [star] }, 2);
        expect(ink([12, 12])).toBe(false);
        expect(ink([1, 1])).toBe(true);
    });
    test("inkCost counts what inkIndex builds and visits, without building it", () => {
        const arts: Art[] = [
            LAYERED_ART,
            {},
            {
                lines: [
                    {
                        pts: [
                            [-30, -30],
                            [60, 50],
                            [12, 12],
                        ],
                        w: 9,
                    },
                ],
                dots: [[30, -10, 2]],
            },
            {
                bodies: [[sq(2, 2, 22, 22), [], sq(8, 8, 16, 16)]],
                filled: [0],
                clear: [[], sq(-60, 0, 90, 4)],
                over: { fills: [sq(4, 4, 8, 8)], over: { lines: [{ pts: [[1, 1]] }] } },
            },
        ];
        const points: P[] = [];
        for (let y = -6; y <= 30; y += 0.7) for (let x = -6; x <= 30; x += 1.3) points.push([x, y]);
        for (const art of arts)
            for (const minHalf of [0, 0.6]) {
                const idx = inkIndex(art, 2, minHalf),
                    cost = inkCost(art, 2, minHalf);
                expect(cost.size).toBe(idx.size);
                for (const p of points) expect(cost.visits(p)).toBe(idx.visits(p));
            }
    });
    test("every level, and every ring read, costs work even when empty", () => {
        const base = inkCost({}, 2).size;
        expect(inkCost({ clear: Array.from({ length: 1000 }, (): P[] => []) }, 2).size).toBe(
            base + 1000,
        );
        let deep: Art = {};
        for (let k = 0; k < 100; k++) deep = { over: deep };
        expect(inkCost(deep, 2).size).toBe(101 * base);
        expect(inkCost(deep, 2).visits([12, 12])).toBe(101);
    });
    test("inkCoverageWork: the index's size and each sample's visits, a sixteenth each", () => {
        const art: Art = {
            lines: [
                {
                    pts: [
                        [2, 12],
                        [22, 12],
                    ],
                },
            ],
            fills: [sq(2, 2, 6, 6)],
        };
        const idx = inkIndex(art, 2);
        const samples: P[] = [
            [12, 12],
            [4, 4],
            [20, 20],
        ];
        const visits = samples.reduce((n, p) => n + 1 + idx.visits(p), 0);
        expect(idx.visits([12, 12])).toBe(2);
        expect(idx.visits([4, 4])).toBe(3);
        expect(inkCoverageWork(art, 2, samples)).toBe(Math.ceil((idx.size + visits) / 16));
        // each box's tests, charged as the busiest query in its box
        const cost = inkCost(art, 2);
        expect(inkCoverageWork(art, 2, samples, 0, [[0, 0, 24, 24, 10]])).toBe(
            Math.ceil((idx.size + visits + 10 * (1 + cost.maxVisitsIn(0, 0, 24, 24))) / 16),
        );
    });
    test("inkCost's maxVisitsIn bounds every query in its box", () => {
        const art: Art = {
            lines: [
                {
                    pts: [
                        [2, 12],
                        [22, 12],
                    ],
                },
                {
                    pts: [
                        [12, 2],
                        [12, 22],
                    ],
                },
            ],
            fills: [sq(2, 2, 6, 6), sq(4, 4, 9, 9)],
            clear: [sq(3, 3, 5, 5)],
            over: { dots: [[12, 12, 3]] },
        };
        const cost = inkCost(art, 2);
        for (const [x0, y0, x1, y1] of [
            [-6, -6, 30, 30],
            [2, 3.1, 9, 3.3],
            [11.5, 0, 12.5, 24],
            [20, 20, 21, 21],
        ] as const) {
            let most = 0;
            for (let y = y0; y <= y1; y += 0.05)
                for (let x = x0; x <= x1; x += 0.05) most = Math.max(most, cost.visits([x, y]));
            expect(cost.maxVisitsIn(x0, y0, x1, y1)).toBeGreaterThanOrEqual(most);
            expect(cost.maxVisitsIn(x0, y0, x1, y1)).toBeLessThanOrEqual(most + 4);
        }
    });
});

describe("compact numbers", () => {
    test("two decimals, no leading zero, a space only where needed", () => {
        expect(nums([0.123, 0.5, -0.25, 1, 0, 1, 0, 0.5, -1.5])).toBe(".12.5-.25 1 0 1 0 .5-1.5");
        expect(nums([1.5, 0.25])).toBe("1.5.25");
        expect(nums([2, 0.25])).toBe("2 .25");
        expect(nums([-0.001])).toBe("0");
    });
});

describe("simplify", () => {
    test("bits counts the doublings from 1 past n", () => {
        expect([0, 1, 2, 3, 4, 7, 8, 1000].map(bits)).toEqual([0, 1, 2, 2, 3, 3, 4, 10]);
    });
    test("a straight 50-point line is its two ends", () => {
        const line = Array.from({ length: 50 }, (_, i): P => [i * 0.4, i * 0.2]);
        expect(simplify(line, 0.85)).toEqual([line[0]!, line[49]!]);
    });
    test("an L with 20 points per leg is its three corners", () => {
        const corner: P[] = [
            ...Array.from({ length: 20 }, (_, i): P => [2, 2 + i]),
            ...Array.from({ length: 21 }, (_, i): P => [2 + i, 22]),
        ];
        expect(simplify(corner, 0.85)).toEqual([
            [2, 2],
            [2, 22],
            [22, 22],
        ]);
    });
    test("a 64-point circle of radius 8 keeps 6 to 16 points at 0.85, none repeated", () => {
        const ring = Array.from({ length: 64 }, (_, i): P => [
            12 + 8 * cos((i / 64) * 2 * PI),
            12 + 8 * sin((i / 64) * 2 * PI),
        ]);
        const key = simplifyRing(ring, 0.85);
        expect(key.length).toBeGreaterThanOrEqual(6);
        expect(key.length).toBeLessThanOrEqual(16);
        expect(new Set(key.map((p) => p.join())).size).toBe(key.length);
        expect(key[0]).toEqual(ring[0]!);
    });
    test("short input is kept as it is", () => {
        expect(simplify([[1, 1]], 1)).toEqual([[1, 1]]);
        expect(
            simplifyRing(
                [
                    [1, 1],
                    [2, 2],
                    [3, 1],
                ],
                5,
            ),
        ).toEqual([
            [1, 1],
            [2, 2],
            [3, 1],
        ]);
    });
    test("a 20 000-point zig-zag does not throw (no recursion)", () => {
        const zig = Array.from({ length: 20000 }, (_, i): P => [i * 0.001, i % 2 === 0 ? 0 : 3]);
        expect(() => simplify(zig, 0.2)).not.toThrow();
        expect(() => simplifyRing(zig, 0.2)).not.toThrow();
    });
    test("a 2 000-point zig-zag stays within its operation cap, then keeps every 4th point", () => {
        const zig = Array.from({ length: 2000 }, (_, i): P => [i * 0.01, i % 2 === 0 ? 0 : 3]);
        simplifyStats.measured = 0;
        simplifyStats.capped = 0;
        const out = simplify(zig, 0.2);
        expect(simplifyStats.measured).toBeLessThanOrEqual(simplifyCap(2000));
        expect(simplifyStats.capped).toBe(1);
        expect(out.length).toBeLessThan(2000);
        expect(out[0]).toEqual(zig[0]!);
        expect(out[out.length - 1]).toEqual(zig[1999]!);
        simplifyStats.measured = 0;
        simplifyRing(zig, 0.2);
        expect(simplifyStats.measured).toBeLessThanOrEqual(simplifyRingCap(2000));
    });
});

describe("simplify review", () => {
    test("a stroke that doubles back along its own line keeps its far end", () => {
        expect(
            simplify(
                [
                    [2, 12],
                    [22, 12],
                    [6, 12],
                ],
                0.2,
            ),
        ).toEqual([
            [2, 12],
            [22, 12],
            [6, 12],
        ]);
    });
    test("no point repeats the one before it; a ring does not repeat its start", () => {
        expect(
            simplify(
                [
                    [5, 5],
                    [5, 5],
                    [5, 5],
                ],
                0.2,
            ),
        ).toEqual([[5, 5]]);
        expect(
            simplifyRing(
                [
                    [5, 5],
                    [12, 5],
                    [5, 5],
                ],
                0.2,
            ),
        ).toEqual([
            [5, 5],
            [12, 5],
        ]);
    });
    test("once the cap is reached, every stretch still open keeps every 4th point", () => {
        const zig = Array.from({ length: 2000 }, (_, i): P => [2 + i * 0.001, i % 2 ? 4 : 1]);
        const tail = Array.from({ length: 13 }, (_, i): P => [6 + i, 20]);
        const out = simplify([...zig, ...tail], 0.2);
        const keys = new Set(out.map((p) => p.join()));
        expect(keys.has("10,20")).toBe(true);
        expect(keys.has("14,20")).toBe(true);
    });
});

describe("plain", () => {
    test("scaleArt scales a line's w and a dot's radius by k, about the centre, then moves", () => {
        const a = scaleArt(
            {
                lines: [
                    {
                        pts: [
                            [2, 12],
                            [22, 12],
                        ],
                        w: 2,
                    },
                    { pts: [[12, 2]] },
                ],
                dots: [[22, 12, 1]],
                bodies: [
                    [
                        [2, 2],
                        [4, 2],
                        [4, 4],
                    ],
                ],
                clear: [
                    [
                        [0, 0],
                        [24, 0],
                        [24, 24],
                    ],
                ],
                filled: [0],
                wk: 0.5,
                hatch: 0.3,
                over: { dots: [[12, 2, 2]] },
            },
            0.5,
            [-1, 0],
        );
        expect(a.lines![0]).toEqual({
            pts: [
                [6, 12],
                [16, 12],
            ],
            w: 1,
        });
        expect(a.lines![1]).toEqual({ pts: [[11, 7]] });
        expect(a.dots).toEqual([[16, 12, 0.5]]);
        expect(a.bodies).toEqual([
            [
                [
                    [6, 7],
                    [7, 7],
                    [7, 8],
                ],
            ],
        ]);
        expect(a.clear).toEqual([
            [
                [5, 6],
                [17, 6],
                [17, 18],
            ],
        ]);
        expect([a.filled, a.wk, a.hatch]).toEqual([[0], 0.5, 0.3]);
        expect(a.over!.dots).toEqual([[11, 7, 1]]);
    });
    test("plainPath: compact relative segments that add up to the points; one point a dot", () => {
        expect(
            plainPath(
                [
                    [1, 2],
                    [3.333, 2.5],
                    [0, 0],
                ],
                true,
            ),
        ).toBe("M1 2l2.33.5l-3.33-2.5Z");
        expect(plainPath([[1, 2]], false)).toBe("M1 2h.01");
        expect(plainPath([], false)).toBe("");
    });
    test("plainBody: solids even-odd, strokes by width, dots in one path, clear and over layered", () => {
        const c = newCanvas("s", "p");
        const body = plainBody(c, LAYERED_ART, 2);
        const n = parseSvg(`<svg>${finish(c, body)}</svg>`);
        const paths: { attrs: Record<string, string> }[] = [];
        const walk = (x: {
            name: string;
            attrs: Record<string, string>;
            children: unknown[];
        }): void => {
            if (x.name === "path") paths.push(x);
            (x.children as (typeof x)[]).forEach(walk);
        };
        walk(n as never);
        expect(paths.some((p) => p.attrs["fill-rule"] === "evenodd")).toBe(true);
        expect(paths.some((p) => p.attrs["stroke-width"] !== undefined)).toBe(true);
        expect(body.startsWith('<g fill="none" stroke="currentColor" stroke-linecap="round"')).toBe(
            true,
        );
        expect(c.defs.length).toBe(1);
    });
    test("layered writes clear regions with the region writer when given", () => {
        const art: Art = {
            clear: [
                [
                    [1, 1],
                    [5, 1],
                    [5, 5],
                ],
            ],
        };
        const c = newCanvas("s", "p");
        layered(
            c,
            art,
            "",
            () => "",
            (r) => plainPath(r, true),
        );
        expect(c.defs[0]).toContain('<path d="M1 1l4 0l0 4Z" fill="#000"/>');
        const d = newCanvas("s", "p");
        layered(d, art, "", () => "");
        expect(d.defs[0]).toContain("C");
    });
    test("plainWork counts every point at least once", () => {
        const n = plainWork(LAYERED_ART);
        let pts = 0;
        for (const b of LAYERED_ART.bodies ?? []) for (const r of rings(b)) pts += r.length;
        for (const l of LAYERED_ART.lines ?? []) pts += l.pts.length;
        expect(n).toBeGreaterThanOrEqual(pts);
    });
});
