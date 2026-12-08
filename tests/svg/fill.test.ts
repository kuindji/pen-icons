import { describe, expect, test } from "bun:test";
import type { P } from "../../src/geom/types.js";
import { SvgError } from "../../src/svg/errors.js";
import { type FilledRegion, type Piece, resolveFill, unionPieces } from "../../src/svg/fill.js";

/** An axis-aligned rectangle, clockwise in SVG's y-down coordinates (positive shoelace area). */
const rect = (x0: number, y0: number, x1: number, y1: number): P[] => [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
];
const reversed = (r: P[]): P[] => [...r].reverse();

const shoelace = (r: readonly P[]): number => {
    let a = 0;
    for (let i = 0; i < r.length; i++) {
        const p = r[i]!,
            q = r[(i + 1) % r.length]!;
        a += p[0] * q[1] - q[0] * p[1];
    }
    return a / 2;
};
const filledArea = (g: FilledRegion): number =>
    Math.abs(shoelace(g.outer)) - g.holes.reduce((s, h) => s + Math.abs(shoelace(h)), 0);
const totalArea = (gs: FilledRegion[]): number => gs.reduce((s, g) => s + filledArea(g), 0);
const near = (a: number, b: number): void => expect(Math.abs(a - b)).toBeLessThan(1e-6);
const minX = (g: FilledRegion): number => Math.min(...g.outer.map((p) => p[0]));

describe("resolveFill", () => {
    test("evenodd square with a square hole", () => {
        const gs = resolveFill([rect(2, 2, 22, 22), rect(8, 8, 16, 16)], "evenodd");
        expect(gs.length).toBe(1);
        expect(gs[0]!.holes.length).toBe(1);
        near(totalArea(gs), 400 - 64);
        expect(gs[0]!.outerSources).toEqual([0]);
        expect(gs[0]!.holeSources).toEqual([1]);
    });

    test("nonzero, same direction: no hole", () => {
        const gs = resolveFill([rect(2, 2, 22, 22), rect(8, 8, 16, 16)], "nonzero");
        expect(gs.length).toBe(1);
        expect(gs[0]!.holes.length).toBe(0);
        near(totalArea(gs), 400);
    });

    test("nonzero, opposite direction: a hole", () => {
        const gs = resolveFill([rect(2, 2, 22, 22), reversed(rect(8, 8, 16, 16))], "nonzero");
        expect(gs.length).toBe(1);
        expect(gs[0]!.holes.length).toBe(1);
        near(totalArea(gs), 336);
    });

    test("three concentric rings +, +, − under nonzero: all filled", () => {
        const gs = resolveFill(
            [rect(2, 2, 22, 22), rect(5, 5, 19, 19), reversed(rect(8, 8, 16, 16))],
            "nonzero",
        );
        expect(gs.length).toBe(1);
        expect(gs[0]!.holes.length).toBe(0);
        near(totalArea(gs), 400);
    });

    test("square, hole, island under evenodd: two regions", () => {
        const gs = resolveFill(
            [rect(2, 2, 22, 22), rect(6, 6, 18, 18), rect(10, 10, 14, 14)],
            "evenodd",
        );
        expect(gs.length).toBe(2);
        near(totalArea(gs), 400 - 144 + 16);
        const island = gs.find((g) => g.holes.length === 0)!;
        expect(island.outerSources).toEqual([2]);
    });

    test("overlapping squares of opposite orientation under nonzero: the overlap is empty", () => {
        const gs = resolveFill([rect(2, 2, 14, 14), reversed(rect(10, 10, 22, 22))], "nonzero");
        near(totalArea(gs), 2 * (144 - 16));
        expect(gs.length).toBeGreaterThan(0);
        for (const g of gs) expect(g.outerSources).toEqual([0, 1]);
    });

    test("overlapping squares of the same orientation: their union", () => {
        const gs = resolveFill([rect(2, 2, 14, 14), rect(10, 10, 22, 22)], "nonzero");
        expect(gs.length).toBe(1);
        near(totalArea(gs), 144 + 144 - 16);
        expect(gs[0]!.outerSources).toEqual([0, 1]);
    });

    test("a ring traced twice under evenodd: nothing", () => {
        const r = rect(2, 2, 22, 22);
        expect(resolveFill([r, r], "evenodd")).toEqual([]);
        expect(resolveFill([[...r, ...r]], "evenodd")).toEqual([]);
    });

    for (const rule of ["nonzero", "evenodd"] as const)
        test(`a figure-eight under ${rule}: two simple regions`, () => {
            const gs = resolveFill(
                [
                    [
                        [2, 2],
                        [22, 22],
                        [2, 22],
                        [22, 2],
                    ],
                ],
                rule,
            );
            expect(gs.length).toBe(2);
            for (const g of gs) {
                near(filledArea(g), 100);
                const keys = g.outer.map((p) => `${p[0]},${p[1]}`);
                expect(new Set(keys).size).toBe(keys.length);
                expect(g.outerSources).toEqual([0]);
            }
        });

    test("a vertex on its own contour's edge: split into simple regions", () => {
        for (const rule of ["nonzero", "evenodd"] as const) {
            const gs = resolveFill(
                [
                    [
                        [2, 4],
                        [10, 16],
                        [6, 4],
                        [8, 8],
                        [16, 4],
                    ],
                ],
                rule,
            );
            expect(gs.map(filledArea).sort((a, b) => a - b)).toEqual([20, 24]);
        }
    });

    test("a vertex on its own closing edge, which StrictlySimple alone leaves: split", () => {
        for (const rule of ["nonzero", "evenodd"] as const) {
            const gs = resolveFill(
                [
                    [
                        [11, 9],
                        [1, 4],
                        [4, 12],
                        [3, 5],
                        [8, 12],
                    ],
                ],
                rule,
            );
            expect(gs.map(filledArea).sort((a, b) => a - b)).toEqual([6.5, 18]);
        }
    });

    test("a dense simple contour in one box unit has no self-contacts", () => {
        const ring: P[] = [];
        for (let i = 0; i < 2000; i++) ring.push([0.1 + (0.8 * i) / 2000, 0.2 + 0.45 * (i % 2)]);
        ring.push([0.9, 0.85], [0.1, 0.85]);
        const gs = resolveFill([ring], "nonzero");
        expect(gs.length).toBe(1);
        expect(gs[0]!.outer.length).toBe(ring.length);
    });

    test("a cross of opposite winding under nonzero: four arms, the horizontal ring in all", () => {
        const gs = resolveFill([rect(2, 9, 22, 15), reversed(rect(9, 2, 15, 22))], "nonzero");
        expect(gs.length).toBe(4);
        near(totalArea(gs), 4 * 7 * 6);
        for (const g of gs) {
            expect(g.holes.length).toBe(0);
            expect(g.outerSources).toEqual([0, 1]);
        }
    });

    test("squares touching only at a corner are not each other's sources", () => {
        const gs = resolveFill([rect(2, 2, 10, 10), rect(10, 10, 18, 18)], "nonzero");
        const a = gs.find((g) => minX(g) === 2)!;
        expect(a.outerSources).toEqual([0]);
        const b = gs.find((g) => minX(g) === 10)!;
        expect(b.outerSources).toEqual([1]);
    });

    test("a sliver cut off a triangle keeps the triangle as its source", () => {
        const e = 2 ** -20;
        const tri: P[] = [
            [0, 12],
            [20, 5 + e],
            [20, 19 - e],
        ];
        const gs = resolveFill([tri, rect(1, 0, 2, 24)], "evenodd");
        const left = gs.find((g) => minX(g) === 0)!;
        expect(left.outerSources).toContain(0);
    });

    test("a ring contributing only the middle of a merged edge is a source", () => {
        const gs = resolveFill([rect(2, 2, 12, 12), rect(4, 2, 8, 7)], "nonzero");
        expect(gs.length).toBe(1);
        near(totalArea(gs), 100);
        expect(gs[0]!.outerSources).toEqual([0, 1]);
    });

    const tooComplex = (f: () => unknown): void => {
        let err: unknown;
        try {
            f();
        } catch (e) {
            err = e;
        }
        expect(err).toBeInstanceOf(SvgError);
        expect((err as SvgError).code).toBe("too-complex");
    };

    /** k thin horizontal and k thin vertical strips under evenodd: a lattice touching itself at every corner. */
    const lattice = (k: number): P[][] => {
        const rings: P[][] = [];
        for (let i = 0; i < k; i++) {
            const t = 2 + (i * 20) / k;
            rings.push(rect(2, t, 22, t + 0.1), rect(t, 2, t + 0.1, 22));
        }
        return rings;
    };

    test("more than 20 000 output vertices is too complex", () => {
        // 80 × 80 strips: about 51 000 vertices, refused before the slow self-touch split
        tooComplex(() => resolveFill(lattice(80), "evenodd"));
        const star: P[] = [];
        for (let i = 0; i < 400; i++) {
            const a = (2 * Math.PI * i) / 400,
                r = i % 2 ? 9 : 10;
            star.push([12 + r * Math.cos(a), 12 + r * Math.sin(a)]);
        }
        tooComplex(() => resolveFill([star], "nonzero", 399));
        expect(resolveFill([star], "nonzero", 400).length).toBe(1);
    });

    test("a contour touching itself is split into simple ones, up to a limit", () => {
        const gs = resolveFill(lattice(16), "evenodd");
        for (const g of gs)
            for (const c of [g.outer, ...g.holes]) {
                const keys = c.map((p) => `${p[0]},${p[1]}`);
                expect(new Set(keys).size).toBe(keys.length);
            }
        // past the contact limit the plain union stands: the same area, unsplit
        const big = resolveFill(lattice(24), "evenodd");
        // 48 strips of area 2, less each of the 576 crossings (0.01) twice; 0.1 rounds on the 2^-20 grid
        expect(totalArea(big)).toBeCloseTo(48 * 2 - 2 * 24 * 24 * 0.01, 3);
        expect(big.length).toBeLessThan(24 * 24);
    });

    // review findings, section 3, round 3

    const turnsBack = (c: P[]): boolean =>
        c.some((b, i) => {
            const a = c[(i + c.length - 1) % c.length]!,
                d = c[(i + 1) % c.length]!;
            const ux = b[0] - a[0],
                uy = b[1] - a[1],
                vx = d[0] - b[0],
                vy = d[1] - b[1];
            return ux * vx + uy * vy < 0 && ux * vy - uy * vx === 0;
        });

    test("splitting keeps the filled area and each hole inside its outer", () => {
        const ring: P[] = [
            [16, 8],
            [2, 8],
            [0, 6],
            [14, 10],
            [6, 8],
            [16, 10],
            [0, 12],
        ];
        const gs = resolveFill([ring], "evenodd");
        near(totalArea(gs), 22.144444444444);
        for (const g of gs)
            for (const h of g.holes)
                for (const v of h) {
                    expect(v[1]).toBeGreaterThanOrEqual(Math.min(...g.outer.map((p) => p[1])));
                    expect(v[1]).toBeLessThanOrEqual(Math.max(...g.outer.map((p) => p[1])));
                }
    });

    test("no returned contour is degenerate or turns back on itself", () => {
        const ring: P[] = [
            [16, 14],
            [20, 5],
            [18, 12],
            [6, 21],
            [21, 10],
            [22, 3],
        ].map(([x, y]): P => [x!, y! / 2 ** 20]);
        for (const g of resolveFill([ring], "evenodd"))
            for (const c of [g.outer, ...g.holes]) {
                expect(Math.abs(shoelace(c))).toBeGreaterThan(0);
                expect(turnsBack(c)).toBe(false);
            }
    });

    // review findings, section 3, round 4

    test("a cutout sharing an edge with its outer stays a hole", () => {
        const gs = resolveFill(
            [rect(0, 0, 2, 1), rect(1, 0, 2, 3), rect(0, 0, 4, 2), rect(0, 1, 3, 2)],
            "evenodd",
        );
        near(totalArea(gs), 6);
    });

    test("overlapping collinear rings: the split matches SVG's fill", () => {
        // the even-odd fill of these three rings covers 17 unit cells
        const rings: P[][] = [
            [
                [2, 6],
                [2, 4],
                [5, 4],
                [5, 0],
                [3, 0],
                [3, 3],
                [5, 3],
                [5, 0],
                [0, 0],
                [0, 7],
                [1, 7],
                [1, 1],
                [4, 1],
                [4, 6],
            ],
            [
                [3, 4],
                [1, 4],
                [1, 1],
                [5, 1],
                [5, 5],
                [1, 5],
                [1, 2],
                [3, 2],
            ],
            [
                [4, 1],
                [4, 6],
                [1, 6],
                [1, 3],
                [5, 3],
                [5, 1],
            ],
        ];
        near(totalArea(resolveFill(rings, "evenodd")), 17);
    });

    test("a lattice far past the crossing limit is refused before Clipper builds it", () => {
        const rings: P[][] = [];
        for (let i = 0; i < 500; i++) {
            const t = 2 + 0.04 * i;
            rings.push(rect(1, t, 23, t + 0.02), rect(t, 1, t + 0.02, 23));
        }
        tooComplex(() => resolveFill(rings, "evenodd"));
    });

    // security review: bounded work

    test("many disjoint contours are refused before nesting compares them all", () => {
        const rings: P[][] = [];
        for (let i = 0; i < 7100; i++) {
            const x = 1 + (i % 90) * 0.25,
                y = 1 + Math.floor(i / 90) * 0.25;
            rings.push(rect(x, y, x + 0.125, y + 0.125));
        }
        tooComplex(() => resolveFill(rings, "nonzero", 100_000));
    });

    test("many parallel segments sharing grid cells are refused, not scanned pair by pair", () => {
        // 5000 thin slanted parallelograms in one band: they never cross, but share every cell
        const rings: P[][] = [];
        for (let i = 0; i < 5000; i++) {
            const o = i * 1e-4;
            rings.push([
                [2 + o, 2],
                [2.00005 + o, 2],
                [22.00005 + o, 22],
                [22 + o, 22],
            ]);
        }
        tooComplex(() => resolveFill(rings, "nonzero"));
    });
});

/** Even-odd: is the point inside the contours? */
const insideAll = (pt: P, contours: readonly P[][]): boolean => {
    let inside = false;
    for (const r of contours)
        for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
            const [xi, yi] = r[i]!,
                [xj, yj] = r[j]!;
            if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi)
                inside = !inside;
        }
    return inside;
};
const contourArea = (cs: readonly P[][]): number =>
    Math.abs(cs.reduce((a, r) => a + shoelace(r), 0));

const eo = (rings: P[][]): Piece => ({ rings, rule: "evenodd" });

describe("unionPieces", () => {
    test("a nonzero piece's overlapping rings, wound one way, stay one area", () => {
        const u = unionPieces([
            { rings: [rect(2, 2, 14, 14), rect(8, 8, 20, 20)], rule: "nonzero" },
        ]);
        expect(insideAll([11, 11], u)).toBe(true);
        near(contourArea(u), 144 + 144 - 36);
    });

    test("two overlapping pieces, wound either way: their overlap stays covered (nonzero union, not parity)", () => {
        const u = unionPieces([eo([rect(2, 2, 14, 14)]), eo([reversed(rect(8, 8, 20, 20))])]);
        expect(insideAll([11, 11], u)).toBe(true);
        expect(insideAll([4, 4], u)).toBe(true);
        expect(insideAll([18, 18], u)).toBe(true);
        expect(insideAll([18, 4], u)).toBe(false);
        near(contourArea(u), 144 + 144 - 36);
    });

    test("a piece's own rings are filled even-odd: its hole stays a hole, whatever their winding", () => {
        const u = unionPieces([eo([rect(2, 2, 22, 22), rect(8, 8, 16, 16)])]);
        expect(insideAll([12, 12], u)).toBe(false);
        expect(insideAll([4, 12], u)).toBe(true);
        near(contourArea(u), 400 - 64);
        // another piece laid over the hole fills it
        const v = unionPieces([
            eo([rect(2, 2, 22, 22), rect(8, 8, 16, 16)]),
            eo([rect(10, 10, 14, 14)]),
        ]);
        expect(insideAll([12, 12], v)).toBe(true);
        expect(insideAll([9, 9], v)).toBe(false);
    });

    test("no pieces, or only empty rings: nothing", () => {
        expect(unionPieces([])).toEqual([]);
        expect(unionPieces([eo([[]])])).toEqual([]);
    });

    test("pieces whose rings cross too often fail as too complex before Clipper runs", () => {
        // two combs of thin teeth laid across each other: 260 × 260 crossings
        const comb = (vertical: boolean): P[] => {
            const r: P[] = [];
            for (let i = 0; i < 130; i++) {
                const a = 0.1 * i;
                const tooth: P[] = [
                    [a, 0],
                    [a, 20],
                    [a + 0.05, 20],
                    [a + 0.05, 0],
                ];
                r.push(...tooth);
            }
            return vertical ? r : r.map(([x, y]): P => [y, x]);
        };
        let err: unknown;
        try {
            unionPieces([eo([comb(true)]), eo([comb(false)])]);
        } catch (e) {
            err = e;
        }
        expect(err).toBeInstanceOf(SvgError);
        expect((err as SvgError).code).toBe("too-complex");
    });
});
