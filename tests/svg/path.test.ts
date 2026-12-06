import { describe, expect, test } from "bun:test";
import type { P } from "../../src/geom/types.js";
import { SvgError, type SvgErrorCode } from "../../src/svg/errors.js";
import { flattenPath, type Subpath } from "../../src/svg/path.js";

function codeOf(f: () => unknown): SvgErrorCode | undefined {
    try {
        f();
    } catch (e) {
        if (e instanceof SvgError) return e.code;
        throw e;
    }
    return undefined;
}

function only(subs: Subpath[]): Subpath {
    expect(subs.length).toBe(1);
    const s = subs[0];
    if (!s) throw new Error("no subpath");
    return s;
}

function expectOnCircle(pts: P[], cx: number, cy: number, r: number): void {
    for (const [x, y] of pts) expect(Math.abs(Math.hypot(x - cx, y - cy) - r)).toBeLessThan(1e-9);
}

function cubic(p0: P, p1: P, p2: P, p3: P, t: number): P {
    const u = 1 - t;
    return [
        u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
        u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ];
}

describe("flattenPath", () => {
    test("a closed square drops its repeated start", () => {
        const s = only(flattenPath("M2 2h4v4h-4v-4z"));
        expect(s.closed).toBe(true);
        expect(s.drawn).toBe(true);
        expect(s.pts).toEqual([
            [2, 2],
            [6, 2],
            [6, 6],
            [2, 6],
        ]);
    });

    test("subpaths split at M; numbers after M are implicit L", () => {
        const two = flattenPath("M0 0L1 1M5 5l1 0");
        expect(two.map((s) => s.closed)).toEqual([false, false]);
        expect(two[1]?.pts).toEqual([
            [5, 5],
            [6, 5],
        ]);
        expect(only(flattenPath("M1 1 2 2 3 3")).pts).toEqual([
            [1, 1],
            [2, 2],
            [3, 3],
        ]);
        expect(only(flattenPath("m1 1 2 2")).pts).toEqual([
            [1, 1],
            [3, 3],
        ]);
    });

    test("compact numbers", () => {
        expect(only(flattenPath("M1.5.5-1-2l1e-3 0")).pts).toEqual([
            [1.5, 0.5],
            [-1, -2],
            [-0.999, -2],
        ]);
    });

    test("Tabler's arc lies on its circle and ends where it should", () => {
        const s = only(flattenPath("M4 7a2 2 0 0 1 2 -2h12"));
        const arc = s.pts.slice(0, -1);
        expect(arc.length).toBeGreaterThan(2);
        expectOnCircle(arc, 6, 7, 2);
        expect(s.pts.at(-2)).toEqual([6, 5]);
        expect(s.pts.at(-1)).toEqual([18, 5]);
    });

    test("arc sweep and large-arc flags", () => {
        const cw = only(flattenPath("M0 0A5 5 0 0 1 10 0")).pts;
        const ccw = only(flattenPath("M0 0A5 5 0 0 0 10 0")).pts;
        expect(cw.length % 2).toBe(1);
        const mid = (pts: P[]): P => pts[(pts.length - 1) / 2] ?? [NaN, NaN];
        expect(mid(cw)[0]).toBeCloseTo(5, 9);
        expect(mid(cw)[1]).toBeCloseTo(-5, 9);
        expect(mid(ccw)[0]).toBeCloseTo(5, 9);
        expect(mid(ccw)[1]).toBeCloseTo(5, 9);
        expectOnCircle(cw, 5, 0, 5);

        const small = only(flattenPath("M0 0A6 6 0 0 1 10 0")).pts;
        const large = only(flattenPath("M0 0A6 6 0 1 1 10 0")).pts;
        expectOnCircle(small, 5, Math.sqrt(11), 6);
        expectOnCircle(large, 5, -Math.sqrt(11), 6);
        expect(Math.min(...small.map((p) => p[1]))).toBeGreaterThan(-6 + Math.sqrt(11) - 1e-9);
        expect(Math.min(...large.map((p) => p[1]))).toBeLessThan(-6 - Math.sqrt(11) + 0.1);
        expect(large.at(-1)).toEqual([10, 0]);
    });

    test("arc flags may touch the next number", () => {
        const s = only(flattenPath("M0 0a1 1 0 017 7"));
        expect(s.pts.at(-1)).toEqual([7, 7]);
    });

    test("a zero radius is a straight line; coincident endpoints draw nothing", () => {
        expect(only(flattenPath("M0 0A0 5 0 0 1 4 0")).pts).toEqual([
            [0, 0],
            [4, 0],
        ]);
        expect(only(flattenPath("M3 3A5 5 0 0 1 3 3")).pts).toEqual([[3, 3]]);
    });

    test("radii too small are scaled up and the arc ends exactly at its endpoint", () => {
        const pts = only(flattenPath("M0 0A1 1 0 0 1 10 0")).pts;
        expect(pts.at(-1)).toEqual([10, 0]);
        expectOnCircle(pts, 5, 0, 5);
    });

    test("cubics take 10 segments, quadratics 8", () => {
        expect(only(flattenPath("M0 0C1 1 2 1 3 0")).pts.length).toBe(11);
        expect(only(flattenPath("M0 0Q1 1 2 0")).pts.length).toBe(9);
    });

    test("S reflects the previous cubic's second control point", () => {
        const pts = only(flattenPath("M0 0C1 1 2 1 3 0S5 -1 6 0")).pts;
        expect(pts.length).toBe(21);
        const expected = cubic([3, 0], [4, -1], [5, -1], [6, 0], 0.1);
        expect(pts[11]?.[0]).toBeCloseTo(expected[0], 12);
        expect(pts[11]?.[1]).toBeCloseTo(expected[1], 12);
    });

    test("S without a previous cubic uses the current point", () => {
        const pts = only(flattenPath("M0 0L3 0S5 -1 6 0")).pts;
        const expected = cubic([3, 0], [3, 0], [5, -1], [6, 0], 0.1);
        expect(pts[2]?.[0]).toBeCloseTo(expected[0], 12);
        expect(pts[2]?.[1]).toBeCloseTo(expected[1], 12);
    });

    test("T reflects the previous quadratic's control point", () => {
        const pts = only(flattenPath("M0 0Q1 2 2 0T4 0")).pts;
        // reflected control (3, -2): the second curve's midpoint is at y = -1
        expect(pts[12]?.[0]).toBeCloseTo(3, 12);
        expect(pts[12]?.[1]).toBeCloseTo(-1, 12);
    });

    test("a command after Z starts a new subpath at the closed one's start", () => {
        const subs = flattenPath("M2 2h4v4zl1 1");
        expect(subs.length).toBe(2);
        expect(subs[0]?.closed).toBe(true);
        expect(subs[1]?.pts).toEqual([
            [2, 2],
            [3, 3],
        ]);
        expect(subs[1]?.closed).toBe(false);
    });

    test("a bare M is kept, not drawn; a zero-length segment is drawn", () => {
        const subs = flattenPath("M2 2H10M20 20");
        expect(subs.length).toBe(2);
        expect(subs[1]).toEqual({ pts: [[20, 20]], closed: false, drawn: false });
        expect(only(flattenPath("M8 8L8 8"))).toEqual({
            pts: [[8, 8]],
            closed: false,
            drawn: true,
        });
    });

    test("malformed or non-finite data", () => {
        expect(codeOf(() => flattenPath("M0 0 L"))).toBe("bad-path");
        expect(codeOf(() => flattenPath("M0 0L1e999 0"))).toBe("bad-path");
        expect(codeOf(() => flattenPath("L1 1"))).toBe("bad-path");
        expect(codeOf(() => flattenPath("M0 0X1 1"))).toBe("bad-path");
        expect(codeOf(() => flattenPath("M0 0A1 1 0 2 1 4 0"))).toBe("bad-path");
        expect(codeOf(() => flattenPath("M1e308 0l1e308 0"))).toBe("bad-path");
        expect(flattenPath("")).toEqual([]);
    });
});

test("an arc whose arithmetic overflows is bad-path, never a RangeError", () => {
    expect(codeOf(() => flattenPath("M1e300 -1A1 1e308 -1 1 1 1e-160 1e154"))).toBe("bad-path");
});

test("a point budget stops expansion", () => {
    expect(flattenPath("M0 0C1 1 2 1 3 0", 11)[0]?.pts.length).toBe(11);
    expect(codeOf(() => flattenPath("M0 0C1 1 2 1 3 0", 10))).toBe("too-complex");
});

describe("review regressions", () => {
    test("T after T reflects the previous T's control point", () => {
        const pts = only(flattenPath("M0 0Q1 2 2 0T4 0 6 0")).pts;
        // controls (1,2), (3,-2), (5,2): the third curve's midpoint is at (5, 1)
        expect(pts[20]?.[0]).toBeCloseTo(5, 12);
        expect(pts[20]?.[1]).toBeCloseTo(1, 12);
    });

    test("Z draws a zero-length subpath; a coincident arc draws nothing; Z after Z starts a subpath", () => {
        expect(flattenPath("M8 8Z")).toEqual([{ pts: [[8, 8]], closed: true, drawn: true }]);
        expect(flattenPath("M8 8A5 5 0 0 1 8 8")).toEqual([
            { pts: [[8, 8]], closed: false, drawn: false },
        ]);
        expect(flattenPath("M8 8ZZ").length).toBe(2);
    });

    test("arc segment counts at exact multiples of 10 degrees", () => {
        expect(only(flattenPath("M0 0A10 10 0 0 1 10 0")).pts.length).toBe(7); // 60°
        expect(only(flattenPath("M0 0A0.03 0.03 0 1 1 0.04 0.2")).pts.length).toBe(19); // scaled up: 180°
        const tiny = only(flattenPath("M0 0A1e-200 1e-200 0 0 1 10 0")).pts;
        expect(tiny.length).toBe(19);
        for (const [x, y] of tiny) expect(Math.abs(Math.hypot(x - 5, y) - 5)).toBeLessThan(1e-9);
    });

    test("stray commas are malformed", () => {
        expect(codeOf(() => flattenPath("M,0,,0,L1,1,"))).toBe("bad-path");
        expect(codeOf(() => flattenPath("M0,0,L1,1"))).toBe("bad-path");
        expect(codeOf(() => flattenPath("M0 0L1 1,"))).toBe("bad-path");
        expect(only(flattenPath(" M0,0 1,1, 2 2 ")).pts.length).toBe(3);
    });

    test("the closing point removed by Z is not charged to the budget", () => {
        expect(flattenPath("M0 0H1H0Z", 2)[0]?.pts.length).toBe(2);
    });
});

test("arcs with very large or very small radii (review round 2)", () => {
    const big = only(flattenPath("M0 0A1e90 1e90 0 0 1 1e90 0")).pts;
    expect(big.length).toBe(7); // 60°
    expect((big[3]?.[1] ?? 0) * 1e-89).toBeCloseTo(-1.3397459621556, 9);
    expect(only(flattenPath("M0 0A1e-310 1e-310 0 0 1 10 0")).pts.length).toBe(19);
    expect(only(flattenPath("M0 0A9.999999999 9.999999999 0 0 1 10 0")).pts.length).toBe(8);
});
