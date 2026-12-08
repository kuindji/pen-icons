import { describe, expect, test } from "bun:test";
import type { Art, P } from "../../../src/geom/types.js";
import { rings } from "../../../src/geom/types.js";
import { ringIndex } from "../../../src/styles/shared/coverage.js";
import { spatterBody, spatterWork } from "../../../src/styles/spatter/render.js";
import { SPATTER_DEFAULTS, spatterForSize } from "../../../src/styles/spatter/style.js";
import { flattenPath } from "../../../src/svg/path.js";
import { importSvg } from "../../../src/svg/import.js";
import type { SvgNode } from "../../../src/svg/xml.js";
import { LUCIDE_CALENDAR, TABLER_FILLED_HEART, type StyleCase } from "../cases.js";
import { all, drawCase, numberCount, parseBody, readCase } from "../helpers.js";

const body = (c: StyleCase, opts: { settings?: object; size?: number } = {}): SvgNode =>
    parseBody(drawCase("spatter", c, opts).drawings[0]!.body);
const CHEVRON: StyleCase = {
    pack: "lucide",
    name: "chevron-right",
    file: "node_modules/lucide-static/icons/chevron-right.svg",
};
const RING: StyleCase = { pack: "custom", name: "ring", file: "tests/fixtures/custom/ring.svg" };
const W = SPATTER_DEFAULTS.width;
const REACH = SPATTER_DEFAULTS.spread * W;
const sq = (x0: number, y0: number, x1: number, y1: number): P[] => [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
];

/** The droplet paths: those with a fill opacity. */
const dropPaths = (n: SvgNode): SvgNode[] =>
    all(n, "path").filter((p) => p.attrs["fill-opacity"] !== undefined);
/** The cores: stroked paths. */
const cores = (n: SvgNode): SvgNode[] =>
    all(n, "path").filter((p) => p.attrs["stroke-width"] !== undefined);

/** Each droplet's centre and radius, read from its subpath (a circle). */
function droplets(n: SvgNode): [number, number, number][] {
    const out: [number, number, number][] = [];
    for (const p of dropPaths(n))
        for (const { pts } of flattenPath(p.attrs.d!)) {
            let x0 = Infinity,
                x1 = -Infinity,
                y = 0;
            for (const [x, py] of pts) {
                x0 = Math.min(x0, x);
                x1 = Math.max(x1, x);
                y += py;
            }
            out.push([(x0 + x1) / 2, y / pts.length, (x1 - x0) / 2]);
        }
    return out;
}

function segDist([px, py]: P, [ax, ay]: P, [bx, by]: P): number {
    const dx = bx - ax,
        dy = by - ay,
        l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
/** Distance from `p` to the nearest of the polylines (closed ones with their closing segment). */
function distTo(p: P, lines: readonly { pts: readonly P[]; closed: boolean }[]): number {
    let d = Infinity;
    for (const { pts, closed } of lines)
        for (let i = 0; i < (closed ? pts.length : pts.length - 1); i++)
            d = Math.min(d, segDist(p, pts[i]!, pts[(i + 1) % pts.length]!));
    return d;
}

const CHEVRON_PTS: P[] = [
    [9, 18],
    [15, 12],
    [9, 6],
];

describe("spatter", () => {
    test("a line is one core path and one droplet path, density × length droplets", () => {
        const n = body(CHEVRON);
        expect(cores(n).length).toBe(1);
        expect(Number(cores(n)[0]!.attrs["stroke-width"])).toBeCloseTo(0.7 * W, 2);
        const ds = dropPaths(n);
        expect(ds.length).toBe(1);
        expect(ds[0]!.attrs["fill-opacity"]).toBe("0.8");
        const count = (n: SvgNode): number =>
            (dropPaths(n)[0]!.attrs.d!.match(/a/g) ?? []).length / 2;
        const want = SPATTER_DEFAULTS.density * 12 * Math.SQRT2;
        // a thin core hides few droplets; the default core hides some, which are left out
        const thin = count(body(CHEVRON, { settings: { core: 0.3 } }));
        expect(Math.abs(thin - want)).toBeLessThanOrEqual(0.2 * want);
        expect(count(n)).toBeLessThan(thin);
        expect(count(n)).toBeGreaterThan(0.5 * want);
        // the compact path data parses: a subpath per droplet
        expect(flattenPath(ds[0]!.attrs.d!).length).toBe(count(n));
        expect(dropPaths(body(CHEVRON, { settings: { density: 0 } }))).toEqual([]);
        expect(dropPaths(body(CHEVRON, { settings: { opacity: 0 } }))).toEqual([]);
    });

    test("droplets near the line outnumber those far from it", () => {
        const ds = droplets(body(CHEVRON));
        const line = [{ pts: CHEVRON_PTS, closed: false }];
        const near = ds.filter(([x, y]) => distTo([x, y], line) <= REACH * 0.5).length;
        expect(near).toBeGreaterThan(ds.length / 2);
        for (const [x, y] of ds) expect(distTo([x, y], line)).toBeLessThanOrEqual(REACH + 0.01);
    });

    test("droplet radii run from a quarter of `drop` to `drop`, most of them small", () => {
        const rs = droplets(body(CHEVRON)).map(([, , r]) => r);
        for (const r of rs) {
            expect(r).toBeGreaterThanOrEqual(0.25 * SPATTER_DEFAULTS.drop - 0.01);
            expect(r).toBeLessThanOrEqual(SPATTER_DEFAULTS.drop + 0.01);
        }
        const mid = (0.25 + 0.75 / 2) * SPATTER_DEFAULTS.drop;
        expect(rs.filter((r) => r < mid).length).toBeGreaterThan(rs.length / 2);
    });

    test("16 px: a thicker core and fewer, larger droplets", () => {
        const big = body(CHEVRON),
            small = body(CHEVRON, { size: 16 });
        expect(Number(cores(small)[0]!.attrs["stroke-width"])).toBeGreaterThan(
            Number(cores(big)[0]!.attrs["stroke-width"]),
        );
        expect(droplets(small).length).toBeLessThan(droplets(big).length * 0.5);
        const mean = (n: SvgNode): number => {
            const d = droplets(n);
            return d.reduce((s, [, , r]) => s + r, 0) / d.length;
        };
        expect(mean(small)).toBeGreaterThan(mean(big));
    });

    test("an unfilled body is sprayed on its right-hand part; Art.hatch replaces the share", () => {
        const { art } = importSvg(readCase(LUCIDE_CALENDAR), { lineWidth: W });
        const strokes = [
            ...(art.bodies ?? []).flatMap((b) => rings(b).map((pts) => ({ pts, closed: true }))),
            ...(art.lines ?? []).map((l) => ({ pts: l.pts, closed: l.closed === true })),
        ];
        // droplets farther than the halo reaches from every stroke: the spray's
        const sprayed = (n: SvgNode): [number, number, number][] =>
            droplets(n).filter(([x, y]) => distTo([x, y], strokes) > REACH + 0.01);
        const n = body(LUCIDE_CALENDAR);
        const s = sprayed(n);
        expect(s.length).toBeGreaterThan(20);
        // the frame runs from x 3 to 21: the right-hand 55 % starts at 10.9
        for (const [x] of s) expect(x).toBeGreaterThanOrEqual(10.8);
        // inside the frame (even-odd), thinning toward the sprayed part's left edge
        const frame = ringIndex((art.bodies ?? []).flatMap((b) => rings(b)));
        for (const [x, y] of s) expect(frame.inside([x, y])).toBe(true);
        // two strips of equal width, both clear of the strokes' halo: the right one sprayed more densely
        const strip = (a: number, b: number): number => s.filter(([x]) => x > a && x < b).length;
        expect(strip(14.5, 18)).toBeGreaterThan(strip(11, 14.5));
        expect(sprayed(body(LUCIDE_CALENDAR, { settings: { body: { density: 0 } } }))).toEqual([]);
        const p = spatterForSize(SPATTER_DEFAULTS, undefined);
        const all1 = sprayed(
            parseBody(spatterBody({ ...art, hatch: 1 }, { seed: "s", idPrefix: "p", p })),
        );
        expect(all1.filter(([x]) => x < 12).length).toBeGreaterThan(10);
        // the halo is the same: as many droplets within its reach
        const halo = (m: SvgNode): number => droplets(m).length - sprayed(m).length;
        const base = parseBody(spatterBody(art, { seed: "s", idPrefix: "p", p }));
        expect(
            Math.abs(
                halo(
                    parseBody(spatterBody({ ...art, hatch: 1 }, { seed: "s", idPrefix: "p", p })),
                ) - halo(base),
            ),
        ).toBeLessThan(0.3 * halo(base));
    });

    test("a filled body is sprayed solid: a fill, droplets only just outside its rings", () => {
        const { art } = importSvg(readCase(TABLER_FILLED_HEART), { lineWidth: W });
        const n = body(TABLER_FILLED_HEART);
        const solids = all(n, "path").filter(
            (p) => p.attrs.fill === "currentColor" && p.attrs["fill-opacity"] === undefined,
        );
        expect(solids.length).toBe(1);
        expect(cores(n)).toEqual([]);
        const rs = (art.bodies ?? []).flatMap((b) =>
            rings(b).map((pts) => ({ pts, closed: true })),
        );
        const ds = droplets(n);
        expect(ds.length).toBeGreaterThan(20);
        for (const [x, y] of ds) expect(distTo([x, y], rs)).toBeLessThanOrEqual(REACH + 0.01);
        // no core to hide them: the spray starts right at the edge
        expect(ds.filter(([x, y]) => distTo([x, y], rs) < 0.3).length).toBeGreaterThan(5);
        // and lands outside the heart, never on it
        const idx = ringIndex(rs.map((r) => r.pts));
        for (const [x, y] of ds) expect(idx.depth([x, y])).toBe(0);
    });

    test("custom ring's solid keeps its hole: two rings even-odd, no droplet in the hole", () => {
        const n = body(RING);
        const solid = all(n, "path").find(
            (p) => p.attrs.fill === "currentColor" && p.attrs["fill-opacity"] === undefined,
        )!;
        expect(solid.attrs["fill-rule"]).toBe("evenodd");
        expect(flattenPath(solid.attrs.d!).length).toBe(2);
        const ds = droplets(n);
        expect(ds.length).toBeGreaterThan(20);
        // outer radius 10: every droplet lies outside it, no disc reaching the hole (radius 5)
        for (const [x, y, r] of ds) {
            expect(Math.hypot(x - 12, y - 12)).toBeGreaterThan(9.8);
            expect(Math.hypot(x - 12, y - 12) - r).toBeGreaterThan(5);
        }
    });

    test("a loop whose hole would be narrower than its core is a blot, its halo kept", () => {
        const p = spatterForSize(SPATTER_DEFAULTS, undefined);
        const ring = (r: number): P[] =>
            Array.from({ length: 16 }, (_, i): P => [
                12 + r * Math.cos((i * Math.PI) / 8),
                12 + r * Math.sin((i * Math.PI) / 8),
            ]);
        const draw = (r: number): SvgNode =>
            parseBody(
                spatterBody(
                    { lines: [{ pts: ring(r), closed: true, w: W }] },
                    { seed: "s", idPrefix: "p", p },
                ),
            );
        // Tabler's dot: a ring of radius 1 under a stroke of 2
        const dot = draw(1);
        expect(cores(dot)).toEqual([]);
        const c = all(dot, "circle");
        expect(c.length).toBe(1);
        expect(Number(c[0]!.attrs.r)).toBeCloseTo(1 + (p.core * W) / 2, 1);
        expect(droplets(dot).length).toBeGreaterThan(10);
        // a ring with room for its hole stays a ring
        const open = draw(1.5);
        expect(all(open, "circle")).toEqual([]);
        expect(cores(open).length).toBe(1);
    });

    test("dots are discs", () => {
        const p = spatterForSize(SPATTER_DEFAULTS, undefined);
        const c = all(
            parseBody(spatterBody({ dots: [[12, 12, 1]] }, { seed: "s", idPrefix: "p", p })),
            "circle",
        );
        expect(c.length).toBe(1);
        expect(c[0]!.attrs.fill).toBe("currentColor");
    });

    test("an empty ring or line draws nothing", () => {
        const p = spatterForSize(SPATTER_DEFAULTS, undefined);
        for (const art of [
            { bodies: [[]] },
            { lines: [{ pts: [] }] },
            { fills: [[[]]] },
            { bodies: [[[]]] },
            { clear: [[]] },
        ] as Art[]) {
            const out = spatterBody(art, { seed: "s", idPrefix: "p", p });
            expect(out).not.toMatch(/NaN|Infinity|d=""/);
        }
    });
});

describe("spatter review", () => {
    const p = spatterForSize(SPATTER_DEFAULTS, undefined);
    const draw = (art: Art, seed = "s"): SvgNode =>
        parseBody(spatterBody(art, { seed, idPrefix: "p", p }));

    test("a solid's droplet never reaches into a hole behind a thin wall", () => {
        const hole = sq(2.1, 5, 17, 19);
        for (const seed of ["s", "t", "u", "v"]) {
            const ds = droplets(draw({ bodies: [[sq(2, 2, 22, 22), hole]], filled: [0] }, seed));
            expect(ds.length).toBeGreaterThan(20);
            for (const [x, y, r] of ds) {
                // the disc's nearest point to the hole's inside
                const nx = Math.max(2.1, Math.min(17, x)),
                    ny = Math.max(5, Math.min(19, y));
                const inside = x > 2.1 && x < 17 && y > 5 && y < 19;
                expect(inside || Math.hypot(x - nx, y - ny) >= r - 0.02).toBe(true);
                expect(inside).toBe(false);
            }
        }
    });

    test("shapes past the icon's box are tested where they lie", () => {
        // a solid reaching y 34 with a hole to y 32: no droplet in the hole
        const ds = droplets(draw({ bodies: [[sq(2, 4, 22, 34), sq(5, 7, 17, 32)]], filled: [0] }));
        for (const [x, y] of ds) expect(x > 5.5 && x < 16.5 && y > 7.5 && y < 31.5).toBe(false);
        // an unfilled body from y 25 to 33 is sprayed below and above 28
        const n = draw({
            bodies: [sq(4, 25, 20, 33)],
            hatch: 1,
            lines: [],
        });
        const inner = droplets(n).filter(
            ([x, y]) => x > 4 + REACH && x < 20 - REACH && y > 25 + REACH && y < 33 - REACH,
        );
        expect(inner.filter(([, y]) => y > 28.2).length).toBeGreaterThan(5);
    });

    test("a loop's blot does not depend on how it is turned", () => {
        const square = (turn: number): P[] =>
            [0, 1, 2, 3].map((k): P => {
                const a = turn + (k * Math.PI) / 2;
                return [12 + 1.1 * Math.SQRT2 * Math.cos(a), 12 + 1.1 * Math.SQRT2 * Math.sin(a)];
            });
        const blots = (turn: number): number =>
            all(draw({ lines: [{ pts: square(turn), closed: true, w: W }] }), "circle").length;
        expect(blots(Math.PI / 4)).toBe(blots(0));
        expect(blots(0.3)).toBe(blots(0));
    });

    test("a halo never reaches farther than spread × width, at a tip either", () => {
        const { art } = importSvg(readCase(TABLER_FILLED_HEART), { lineWidth: W });
        const rs = (art.bodies ?? []).flatMap((b) =>
            rings(b).map((pts) => ({ pts, closed: true })),
        );
        for (const seed of ["12", "13", "14"]) {
            const ds = droplets(
                parseBody(drawCase("spatter", TABLER_FILLED_HEART, { seed }).drawings[0]!.body),
            );
            for (const [x, y] of ds) expect(distTo([x, y], rs)).toBeLessThanOrEqual(REACH + 0.01);
        }
        const ds = droplets(body(CHEVRON));
        for (const [x, y] of ds)
            expect(distTo([x, y], [{ pts: CHEVRON_PTS, closed: false }])).toBeLessThanOrEqual(
                REACH + 0.01,
            );
    });
});

describe("spatter work", () => {
    test("covers what it draws, at the densest spray", () => {
        const p = spatterForSize(
            {
                ...SPATTER_DEFAULTS,
                density: 24,
                drop: 1,
                spread: 4,
                body: { density: 12, coverage: 1 },
            },
            undefined,
        );
        const art: Art = {
            bodies: [[sq(2, 2, 22, 22), sq(8, 8, 16, 16)], sq(3, 3, 9, 9)],
            filled: [1],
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
        const out = spatterBody(art, { seed: "s", idPrefix: "p", p });
        expect(numberCount(out) / 2).toBeLessThanOrEqual(4 * spatterWork(art, p) + 64);
    });

    test("charges every ring it visits, even an empty one", () => {
        const p = spatterForSize(SPATTER_DEFAULTS, undefined);
        const empty = Array.from({ length: 1000 }, (): P[] => []);
        expect(spatterWork({ bodies: [empty] }, p)).toBeGreaterThanOrEqual(1000);
        expect(spatterWork({ bodies: [empty], filled: [0] }, p)).toBeGreaterThanOrEqual(1000);
        expect(spatterWork({ fills: [empty] }, p)).toBeGreaterThanOrEqual(1000);
    });

    test("charges every spray candidate tried, kept or not", () => {
        const p = spatterForSize(
            { ...SPATTER_DEFAULTS, density: 0, body: { density: 12, coverage: 1 } },
            undefined,
        );
        // a thin diagonal sliver: its box is large, the body tiny, so most candidates miss it
        const sliver: P[] = [
            [2, 2],
            [22, 21.5],
            [22, 22],
        ];
        const w = spatterWork({ bodies: [sliver] }, p);
        // 12 per unit² over a 20 × 20 box, eight points each
        expect(w).toBeGreaterThanOrEqual(12 * 20 * 20 * 8);
    });
});
