import { describe, expect, test } from "bun:test";
import type { Art, P } from "../../../src/geom/types.js";
import { mulberry32 } from "../../../src/random.js";
import { roughBody, roughLine, roughWork } from "../../../src/styles/rough/render.js";
import { ROUGH_DEFAULTS, roughForSize } from "../../../src/styles/rough/style.js";
import { flattenPath } from "../../../src/svg/path.js";
import type { SvgNode } from "../../../src/svg/xml.js";
import { LUCIDE_CALENDAR, TABLER_FILLED_HEART, type StyleCase } from "../cases.js";
import { all, drawCase, numberCount, parseBody } from "../helpers.js";

const body = (c: StyleCase, opts: { settings?: object; size?: number } = {}): SvgNode =>
    parseBody(drawCase("rough", c, opts).drawings[0]!.body);
const CHEVRON: StyleCase = {
    pack: "lucide",
    name: "chevron-right",
    file: "node_modules/lucide-static/icons/chevron-right.svg",
};
const RING: StyleCase = { pack: "custom", name: "ring", file: "tests/fixtures/custom/ring.svg" };
const stroked = (n: SvgNode): SvgNode[] =>
    all(n, "path").filter((p) => p.attrs["stroke-width"] !== undefined);
const sq = (x0: number, y0: number, x1: number, y1: number): P[] => [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
];
/** The scribble: the one path with a stroke opacity. */
const scribbles = (n: SvgNode): SvgNode[] =>
    all(n, "path").filter((p) => p.attrs["stroke-opacity"] !== undefined);

describe("rough", () => {
    test("each stroke is doubled, the second pass at 0.7 × the first's width; one pass at 16 px", () => {
        const two = stroked(body(CHEVRON));
        expect(two.length).toBe(2);
        expect(Number(two[1]!.attrs["stroke-width"])).toBeCloseTo(
            0.7 * Number(two[0]!.attrs["stroke-width"]),
            1,
        );
        expect(stroked(body(CHEVRON, { size: 16 })).length).toBe(1);
        expect(stroked(body(CHEVRON, { settings: { passes: 3 } })).length).toBe(3);
    });

    test("roughLine overshoots an open line's ends by 0.3–0.8 units at the default overshoot", () => {
        for (let seed = 1; seed <= 20; seed++) {
            const out = roughLine(
                [
                    [0, 0],
                    [10, 0],
                ],
                false,
                mulberry32(seed),
                0,
                ROUGH_DEFAULTS.overshoot,
            );
            const a = out[0]!,
                z = out[out.length - 1]!;
            expect(-a[0]).toBeGreaterThanOrEqual(0.3);
            expect(-a[0]).toBeLessThanOrEqual(0.8);
            expect(z[0] - 10).toBeGreaterThanOrEqual(0.3);
            expect(z[0] - 10).toBeLessThanOrEqual(0.8);
            expect(a[1]).toBe(0);
            expect(z[1]).toBe(0);
        }
    });

    test("roughLine runs a closed loop on past its start", () => {
        const ring = sq(0, 0, 10, 10);
        const out = roughLine(ring, true, mulberry32(7), 0, ROUGH_DEFAULTS.overshoot);
        // the ring resampled at 1 unit is 40 points; the run covers them all and more
        expect(out.length).toBeGreaterThan(41);
        expect(out[0]).toEqual([0, 0]);
        const z = out[out.length - 1]!;
        // past the start along the top edge, by a few units, within its jitter
        expect(z[0]).toBeGreaterThan(2);
        expect(Math.abs(z[1])).toBeLessThanOrEqual(0.25);
    });

    test("an unfilled body: one scribble path inside a body clip, under the passes", () => {
        const n = body(LUCIDE_CALENDAR);
        const s = scribbles(n);
        expect(s.length).toBe(1);
        const g = all(n, "g").find((x) => x.children.includes(s[0]!))!;
        const id = /url\(#(.+)\)/.exec(g.attrs["clip-path"]!)![1];
        const clip = all(n, "clipPath").find((c) => c.attrs.id === id)!;
        expect(all(clip, "path")[0]!.attrs["clip-rule"]).toBe("evenodd");
        // the scribble comes before every pass
        const paths = all(n, "path").filter((p) => !all(clip, "path").includes(p));
        expect(paths.indexOf(s[0]!)).toBe(0);
        expect(
            scribbles(body(LUCIDE_CALENDAR, { settings: { scribble: { opacity: 0 } } })),
        ).toEqual([]);
    });

    test("a filled body is solid: a fill and no scribble", () => {
        const n = body(TABLER_FILLED_HEART);
        const solids = all(n, "path").filter((p) => p.attrs.fill === "currentColor");
        expect(solids.length).toBe(1);
        expect(scribbles(n)).toEqual([]);
        expect(all(n, "clipPath")).toEqual([]);
    });

    test("custom ring's solid keeps its hole: two rings, even-odd, its passes kept out of the hole", () => {
        const n = body(RING);
        const solid = all(n, "path").find((p) => p.attrs.fill === "currentColor")!;
        expect(solid.attrs["fill-rule"]).toBe("evenodd");
        expect(flattenPath(solid.attrs.d!).length).toBe(2);
        const clips = all(n, "clipPath");
        expect(clips.length).toBe(1);
        expect(all(clips[0]!, "path")[0]!.attrs.d).toStartWith("M-4 -4H28V28H-4Z");
    });

    test("dots are discs", () => {
        const p = roughForSize(ROUGH_DEFAULTS, undefined);
        const c = all(
            parseBody(roughBody({ dots: [[12, 12, 1]] }, { seed: "s", idPrefix: "p", p })),
            "circle",
        );
        expect(c.length).toBe(1);
        expect(c[0]!.attrs.fill).toBe("currentColor");
    });

    test("an empty ring or line draws nothing", () => {
        const p = roughForSize(ROUGH_DEFAULTS, undefined);
        for (const art of [
            { bodies: [[]] },
            { lines: [{ pts: [] }] },
            { fills: [[[]]] },
            { bodies: [[[]]] },
        ] as Art[]) {
            const out = roughBody(art, { seed: "s", idPrefix: "p", p });
            expect(out).not.toMatch(/NaN|Infinity|d=""/);
        }
    });
});

describe("rough work", () => {
    test("covers what it draws, with the most passes and the closest scribble", () => {
        const p = roughForSize(
            {
                ...ROUGH_DEFAULTS,
                passes: 3,
                roughness: 1,
                overshoot: 2,
                scribble: { ...ROUGH_DEFAULTS.scribble, spacing: 0.5 },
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
        const out = roughBody(art, { seed: "s", idPrefix: "p", p });
        expect(numberCount(out) / 2).toBeLessThanOrEqual(4 * roughWork(art, p) + 64);
    });
});
