import { describe, expect, test } from "bun:test";
import type { Art, P } from "../../../src/geom/types.js";
import { rings } from "../../../src/geom/types.js";
import { constellationBody, constellationWork } from "../../../src/styles/constellation/render.js";
import {
    CONSTELLATION_DEFAULTS,
    constellationForSize,
} from "../../../src/styles/constellation/style.js";
import { flattenPath } from "../../../src/svg/path.js";
import { importSvg } from "../../../src/svg/import.js";
import type { SvgNode } from "../../../src/svg/xml.js";
import { TABLER_FILLED_HEART, type StyleCase } from "../cases.js";
import { all, drawCase, numberCount, parseBody, readCase } from "../helpers.js";

const body = (c: StyleCase, opts: { settings?: object; size?: number } = {}): SvgNode =>
    parseBody(drawCase("constellation", c, opts).drawings[0]!.body);
const CHEVRON: StyleCase = {
    pack: "lucide",
    name: "chevron-right",
    file: "node_modules/lucide-static/icons/chevron-right.svg",
};
const RING: StyleCase = { pack: "custom", name: "ring", file: "tests/fixtures/custom/ring.svg" };
const KEYBOARD: StyleCase = {
    pack: "tabler-filled",
    name: "keyboard",
    file: "node_modules/@tabler/icons/icons/filled/keyboard.svg",
};
/** The star path: filled, without an opacity. */
const starPaths = (n: SvgNode): SvgNode[] =>
    all(n, "path").filter(
        (p) => p.attrs.fill === "currentColor" && p.attrs["fill-opacity"] === undefined,
    );
/** The links: stroked paths with an opacity. */
const links = (n: SvgNode): SvgNode[] =>
    all(n, "path").filter((p) => p.attrs["stroke-opacity"] !== undefined);
const tints = (n: SvgNode): SvgNode[] =>
    all(n, "path").filter((p) => p.attrs["fill-opacity"] !== undefined);
const p0 = constellationForSize(CONSTELLATION_DEFAULTS, undefined);
const draw = (art: Art, p = p0): SvgNode =>
    parseBody(constellationBody(art, { seed: "s", idPrefix: "p", p }));

describe("constellation", () => {
    test("chevron-right: one star path with 3 stars of 8 points, one link through the 3 key points", () => {
        const n = body(CHEVRON);
        const s = starPaths(n);
        expect(s.length).toBe(1);
        const stars = flattenPath(s[0]!.attrs.d!);
        expect(stars.length).toBe(3);
        for (const st of stars) {
            expect(st.closed).toBe(true);
            expect(st.pts.length).toBe(8);
        }
        const l = links(n);
        expect(l.length).toBe(1);
        expect(flattenPath(l[0]!.attrs.d!).map((x) => x.pts.length)).toEqual([3]);
        expect(l[0]!.attrs["stroke-opacity"]).toBe(String(CONSTELLATION_DEFAULTS.link.opacity));
        const w1 = Number(l[0]!.attrs["stroke-width"]);
        const w2 = Number(
            links(body(CHEVRON, { settings: { width: 2 } }))[0]!.attrs["stroke-width"],
        );
        expect(w2).toBeCloseTo(2 * w1, 1);
    });

    test("each star sits on a key point, its radius seeded between 0.75 and 1.25 × star", () => {
        const art: Art = {
            lines: [
                {
                    pts: [
                        [2, 2],
                        [12, 2],
                        [12, 12],
                    ],
                },
            ],
        };
        const stars = flattenPath(starPaths(draw(art))[0]!.attrs.d!);
        const centres: P[] = [
            [2, 2],
            [12, 2],
            [12, 12],
        ];
        stars.forEach((st, i) => {
            const top = st.pts[0]!;
            expect(top[0]).toBeCloseTo(centres[i]![0], 1);
            const r = centres[i]![1] - top[1];
            expect(r).toBeGreaterThanOrEqual(0.74);
            expect(r).toBeLessThanOrEqual(1.26);
            // inner corners at 0.28 × the radius
            const inner = st.pts[1]!;
            expect(Math.hypot(inner[0] - centres[i]![0], inner[1] - centres[i]![1])).toBeCloseTo(
                0.28 * r,
                1,
            );
        });
    });

    test("a filled heart: its rings tinted at the tint, even-odd, outlined by links, stars at its key points", () => {
        const n = body(TABLER_FILLED_HEART);
        const t = tints(n);
        expect(t.length).toBe(1);
        expect(t[0]!.attrs["fill-opacity"]).toBe(String(CONSTELLATION_DEFAULTS.tint));
        expect(t[0]!.attrs["fill-rule"]).toBe("evenodd");
        expect(links(n).length).toBe(1);
        expect(starPaths(n).length).toBe(1);
        expect(tints(body(TABLER_FILLED_HEART, { settings: { tint: 0 } }))).toEqual([]);
    });

    test("custom ring: the tint holds both rings, even-odd", () => {
        const t = tints(body(RING));
        expect(t.length).toBe(1);
        expect(t[0]!.attrs["fill-rule"]).toBe("evenodd");
        expect(flattenPath(t[0]!.attrs.d!).length).toBe(2);
    });

    test("filled keyboard at 16 px: the tint keeps every ring of the imported region (each key a hole)", () => {
        const { art } = importSvg(readCase(KEYBOARD), { lineWidth: CONSTELLATION_DEFAULTS.width });
        const shapes = [
            ...(art.fills ?? []),
            ...(art.bodies ?? []).filter((_, i) => art.filled?.includes(i)),
        ];
        const ringCounts = shapes.map((s) => rings(s).filter((r) => r.length > 0).length).sort();
        expect(Math.max(...ringCounts)).toBeGreaterThan(5);
        const t = tints(body(KEYBOARD, { size: 16 }));
        expect(t.map((x) => flattenPath(x.attrs.d!).length).sort()).toEqual(ringCounts);
    });

    test("stars of one stroke closer than 1.6 × star are one; the links keep every key point", () => {
        const art: Art = {
            lines: [
                {
                    pts: [
                        [2, 2],
                        [12, 2],
                        [12.5, 3],
                        [12.5, 12],
                    ],
                },
            ],
        };
        const n = draw(art, { ...p0, detail: 0.2 });
        expect(flattenPath(links(n)[0]!.attrs.d!)[0]!.pts.length).toBe(4);
        expect(flattenPath(starPaths(n)[0]!.attrs.d!).length).toBe(3);
    });

    test("a stroked loop too small for its stars is a dot: one star of 1.8 × (its reach + half its width)", () => {
        const ring = Array.from({ length: 24 }, (_, i): P => [
            12 + Math.cos((i / 24) * 2 * Math.PI),
            12 + Math.sin((i / 24) * 2 * Math.PI),
        ]);
        const n = draw({ lines: [{ pts: ring, closed: true, w: 1 }] });
        expect(links(n)).toEqual([]);
        const s = flattenPath(starPaths(n)[0]!.attrs.d!);
        expect(s.length).toBe(1);
        expect(12 - s[0]!.pts[0]![1]).toBeCloseTo(1.8 * 1.5, 1);
        // a small filled loop keeps its tint and takes one star of the usual size
        const f = draw({ fills: [ring] });
        expect(tints(f).length).toBe(1);
        const fs = flattenPath(starPaths(f)[0]!.attrs.d!);
        expect(fs.length).toBe(1);
        expect(12 - fs[0]!.pts[0]![1]).toBeLessThanOrEqual(1.25 * p0.star + 0.01);
    });

    test("dots are stars of 1.8 × their radius", () => {
        const s = flattenPath(starPaths(draw({ dots: [[12, 12, 1]] }))[0]!.attrs.d!);
        expect(s.length).toBe(1);
        expect(s[0]!.pts[0]![1]).toBeCloseTo(12 - 1.8, 5);
    });

    test("the small form keeps fewer key points and heavier links", () => {
        const art: Art = {
            lines: [
                {
                    pts: Array.from({ length: 64 }, (_, i): P => [
                        12 + 8 * Math.cos((i / 64) * 2 * Math.PI),
                        12 + 8 * Math.sin((i / 64) * 2 * Math.PI),
                    ]),
                    closed: true,
                },
            ],
        };
        const big = draw(art),
            small = draw(art, constellationForSize(CONSTELLATION_DEFAULTS, 16));
        const count = (n: SvgNode): number => flattenPath(starPaths(n)[0]!.attrs.d!).length;
        expect(count(small)).toBeLessThanOrEqual(count(big));
        expect(Number(links(small)[0]!.attrs["stroke-width"])).toBeGreaterThan(
            Number(links(big)[0]!.attrs["stroke-width"]),
        );
        expect(Number(links(small)[0]!.attrs["stroke-opacity"])).toBeCloseTo(0.85, 2);
    });

    test("links of one width share a path; link opacity 0 draws no links", () => {
        const art: Art = {
            lines: [
                {
                    pts: [
                        [2, 2],
                        [22, 2],
                    ],
                },
                {
                    pts: [
                        [2, 8],
                        [22, 8],
                    ],
                },
                {
                    pts: [
                        [2, 14],
                        [22, 14],
                    ],
                    w: 2,
                },
            ],
        };
        expect(links(draw(art)).length).toBe(2);
        expect(links(draw(art, { ...p0, link: { width: 0.5, opacity: 0 } }))).toEqual([]);
    });

    test("an empty ring or line draws nothing; a one-point line is a star", () => {
        for (const art of [
            { bodies: [[]] },
            { lines: [{ pts: [] }] },
            { fills: [[[]]] },
        ] as Art[]) {
            const out = constellationBody(art, { seed: "s", idPrefix: "p", p: p0 });
            expect(out).not.toMatch(/NaN|Infinity|d=""/);
        }
        const n = draw({ lines: [{ pts: [[5, 5]] }] });
        expect(links(n)).toEqual([]);
        expect(flattenPath(starPaths(n)[0]!.attrs.d!).length).toBe(1);
    });
});

describe("constellation work", () => {
    const sq = (x0: number, y0: number, x1: number, y1: number): P[] => [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
    ];
    test("covers what it draws, with the finest detail", () => {
        const p = constellationForSize({ ...CONSTELLATION_DEFAULTS, detail: 0.2 }, undefined);
        const zig = Array.from({ length: 200 }, (_, i): P => [1 + i * 0.11, i % 2 === 0 ? 4 : 6]);
        const art: Art = {
            bodies: [[sq(2, 2, 22, 22), sq(8, 8, 16, 16)], sq(3, 3, 9, 9)],
            filled: [1],
            fills: [[sq(2, 2, 22, 22), sq(8, 8, 16, 16)]],
            lines: [{ pts: sq(4, 4, 20, 20), closed: true }, { pts: zig }],
            dots: [[12, 12, 1]],
            clear: [sq(1, 1, 3, 3)],
            over: { dots: [[20, 20, 1]] },
        };
        const out = constellationBody(art, { seed: "s", idPrefix: "p", p });
        expect(numberCount(out) / 2).toBeLessThanOrEqual(4 * constellationWork(art, p) + 64);
    });
    test("charges the simplification's operation cap: a 20 000-point stroke is over the budget", () => {
        const zig = Array.from({ length: 20000 }, (_, i): P => [i * 0.001, i % 2 === 0 ? 4 : 6]);
        expect(constellationWork({ lines: [{ pts: zig }] }, p0)).toBeGreaterThan(200_000);
    });
});

describe("constellation review", () => {
    const sq = (x0: number, y0: number, x1: number, y1: number): P[] => [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
    ];
    /** Every star's centre: the mean of its outer corners. */
    const centres = (n: SvgNode): P[] =>
        flattenPath(starPaths(n)[0]?.attrs.d ?? "M0 0").map((s) => {
            const o = [s.pts[0]!, s.pts[2]!, s.pts[4]!, s.pts[6]!];
            return [o.reduce((a, q) => a + q[0], 0) / 4, o.reduce((a, q) => a + q[1], 0) / 4];
        });
    test("a filled shape's small hole stays empty: no star inside it", () => {
        const hole = sq(11.4, 11.4, 12.6, 12.6);
        const n = draw({ fills: [[sq(4, 4, 20, 20), hole]] }, { ...p0, star: 3 });
        for (const [x, y] of centres(n))
            expect(x > 11.4 && x < 12.6 && y > 11.4 && y < 12.6).toBe(false);
        // its outline still drawn
        expect(flattenPath(links(n)[0]!.attrs.d!).length).toBe(2);
    });
    test("a small loop is a dot whatever points its edges carry", () => {
        const rect = sq(10.6, 11.1, 13.4, 12.9);
        const extra: P[] = [
            [10.6, 11.1],
            [13.4, 11.1],
            ...Array.from({ length: 8 }, (_, i): P => [13.4, 11.3 + 0.2 * i]),
            [13.4, 12.9],
            [10.6, 12.9],
        ];
        for (const pts of [rect, extra]) {
            const n = draw({ lines: [{ pts, closed: true, w: 1 }] });
            const c = centres(n);
            expect(c.length).toBe(1);
            expect(c[0]![0]).toBeCloseTo(12, 1);
            expect(c[0]![1]).toBeCloseTo(12, 1);
        }
    });
    test("round a ring, the last star kept is no closer than the gap to the first", () => {
        const pts: P[] = [
            [2, 2],
            [22, 2],
            [22, 22],
            [2, 22],
            [2.8, 3],
            [2, 2.4],
        ];
        const n = draw({ lines: [{ pts, closed: true, w: 1 }] }, { ...p0, detail: 0.2 });
        const c = centres(n);
        const gap = 1.6 * p0.star;
        const [a, b] = [c[0]!, c[c.length - 1]!];
        expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeGreaterThanOrEqual(gap - 0.01);
        expect(flattenPath(links(n)[0]!.attrs.d!)[0]!.pts.length).toBe(6);
    });
    test("empty rings and lines are charged", () => {
        const empties: Art = {
            bodies: Array.from({ length: 10 }, () => []),
            lines: Array.from({ length: 10 }, () => ({ pts: [] })),
        };
        expect(constellationWork(empties, p0)).toBeGreaterThanOrEqual(20);
    });
});
