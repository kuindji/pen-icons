import { describe, expect, test } from "bun:test";
import type { Art, P } from "../../../src/geom/types.js";
import { mulberry32, seedOf } from "../../../src/random.js";
import {
    closeDrift,
    dryBrushBody,
    dryBrushWork,
    ensoRun,
    scrubDrift,
} from "../../../src/styles/dry-brush/render.js";
import { DRY_BRUSH_DEFAULTS, dryBrushForSize } from "../../../src/styles/dry-brush/style.js";
import { strokesOf } from "../../../src/styles/shared/strokes.js";
import { flattenPath } from "../../../src/svg/path.js";
import { importSvg } from "../../../src/svg/import.js";
import type { SvgNode } from "../../../src/svg/xml.js";
import { LUCIDE_CALENDAR, TABLER_FILLED_HEART, type StyleCase } from "../cases.js";
import { all, drawCase, numberCount, parseBody, readCase } from "../helpers.js";

const body = (c: StyleCase, opts: { settings?: object; size?: number } = {}): SvgNode =>
    parseBody(drawCase("dry-brush", c, opts).drawings[0]!.body);
const ELLIPSIS: StyleCase = {
    pack: "lucide",
    name: "ellipsis",
    file: "node_modules/lucide-static/icons/ellipsis.svg",
};
const RING: StyleCase = { pack: "custom", name: "ring", file: "tests/fixtures/custom/ring.svg" };
const dashed = (n: SvgNode): SvgNode[] =>
    all(n, "path").filter((p) => p.attrs["stroke-dasharray"] !== undefined);
const len = (pts: readonly P[]): number => {
    let t = 0;
    for (let i = 1; i < pts.length; i++)
        t += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
    return t;
};

describe("ensoRun", () => {
    const circle: P[] = Array.from({ length: 64 }, (_, i): P => [
        12 + 8 * Math.cos((i / 64) * 2 * Math.PI),
        12 + 8 * Math.sin((i / 64) * 2 * Math.PI),
    ]);
    const perimeter = len([...circle, circle[0]!]);
    test("covers 86–94 % of a loop for gap 0.1, starting at a seeded point", () => {
        const starts = new Set<string>();
        for (let s = 0; s < 20; s++) {
            const run = ensoRun(circle, mulberry32(seedOf(`seed${s}`)), 0.1);
            const share = len(run) / perimeter;
            expect(share).toBeGreaterThanOrEqual(0.86);
            expect(share).toBeLessThanOrEqual(0.94);
            starts.add(run[0]!.join(","));
        }
        expect(starts.size).toBeGreaterThan(10);
    });
    test("gap 0 goes the whole way round", () => {
        const run = ensoRun(circle, mulberry32(1), 0);
        expect(len(run) / perimeter).toBeCloseTo(1, 6);
    });
});

describe("dry brush", () => {
    test("fibres: dashed strokes, at most `fibres` per stroke; none at 16 px or with fibres 0", () => {
        const { art } = importSvg(readCase(LUCIDE_CALENDAR), { lineWidth: 2.4 });
        const strokes = strokesOf(art, 2.4).length;
        const n = dashed(body(LUCIDE_CALENDAR)).length;
        expect(n).toBeGreaterThan(0);
        expect(n).toBeLessThanOrEqual(5 * strokes);
        expect(dashed(body(LUCIDE_CALENDAR, { size: 16 }))).toEqual([]);
        expect(dashed(body(LUCIDE_CALENDAR, { settings: { fibres: 0 } }))).toEqual([]);
        expect(
            dashed(body(LUCIDE_CALENDAR, { settings: { fibres: 2 } })).length,
        ).toBeLessThanOrEqual(2 * strokes);
    });

    test("a stroke is a filled outline; fibres are stroked, unfilled", () => {
        const n = body(LUCIDE_CALENDAR);
        expect(all(n, "g")[0]!.attrs.fill).toBe("currentColor");
        const fibres = all(n, "g").find((g) => g.attrs.stroke === "currentColor")!;
        expect(fibres.attrs.fill).toBe("none");
        expect(dashed(fibres).length).toBe(dashed(n).length);
    });

    test("dots are rotated ellipse dabs", () => {
        const e = all(body(ELLIPSIS), "ellipse");
        expect(e.length).toBe(3);
        for (const d of e) {
            expect(d.attrs.transform).toStartWith("rotate(");
            expect(Number(d.attrs.rx)).toBeCloseTo(Number(d.attrs.ry) * 1.35, 1);
        }
    });

    test("a filled body is scrubbed in: overlapping strokes clipped to the region (even-odd)", () => {
        const n = body(TABLER_FILLED_HEART);
        const clips = all(n, "clipPath");
        expect(clips.length).toBe(1);
        expect(all(clips[0]!, "path")[0]!.attrs["clip-rule"]).toBe("evenodd");
        const g = all(n, "g").find((x) => x.attrs["clip-path"] === `url(#${clips[0]!.attrs.id})`)!;
        const strokes = flattenPath(all(g, "path")[0]!.attrs.d!).map((s) => s.pts);
        expect(strokes.length).toBeGreaterThan(5);
        // each stroke's outline: one side out, the other back; its direction from the first side
        const widths: number[] = [],
            across: number[] = [];
        const first = strokes[0]!,
            half = first.length / 2;
        const dx = first[half - 1]![0] - first[0]![0],
            dy = first[half - 1]![1] - first[0]![1],
            l = Math.hypot(dx, dy);
        const nx = -dy / l,
            ny = dx / l;
        for (const s of strokes) {
            const h = s.length / 2,
                m = Math.floor(h / 2);
            const a = s[m]!,
                b = s[s.length - 1 - m]!;
            widths.push(Math.hypot(a[0] - b[0], a[1] - b[1]));
            across.push(((a[0] + b[0]) / 2) * nx + ((a[1] + b[1]) / 2) * ny);
        }
        across.sort((x, y) => x - y);
        const gaps = across.slice(1).map((v, i) => v - across[i]!);
        const median = (xs: number[]): number => [...xs].sort((x, y) => x - y)[xs.length >> 1]!;
        expect(median(gaps)).toBeLessThan(median(widths));
    });

    test("custom ring's clip has both rings", () => {
        const clip = all(body(RING), "clipPath")[0]!;
        expect(flattenPath(all(clip, "path")[0]!.attrs.d!).length).toBe(2);
    });

    test("an unfilled body is only its ensō: no clip, no scrub", () => {
        expect(all(body(LUCIDE_CALENDAR), "clipPath")).toEqual([]);
    });
});

describe("dry brush work", () => {
    const p = dryBrushForSize(DRY_BRUSH_DEFAULTS, undefined);
    const sq = (x0: number, y0: number, x1: number, y1: number): P[] => [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
    ];
    test("covers what it draws, with the most fibres", () => {
        const q = { ...p, fibres: 9 };
        const art: Art = {
            fills: [[sq(2, 2, 22, 22), sq(8, 8, 16, 16)]],
            lines: [{ pts: sq(4, 4, 20, 20), closed: true }],
            dots: [[12, 12, 1]],
        };
        const out = dryBrushBody(art, { seed: "s", idPrefix: "p", p: q });
        expect(numberCount(out) / 2).toBeLessThanOrEqual(4 * dryBrushWork(art, q) + 64);
    });
    test("a tiny loop is a dab", () => {
        const art: Art = { lines: [{ pts: sq(11.5, 11.5, 12.5, 12.5), w: 2.4, closed: true }] };
        const n = parseBody(dryBrushBody(art, { seed: "s", idPrefix: "p", p }));
        expect(all(n, "ellipse").length).toBe(1);
        expect(all(n, "path")).toEqual([]);
    });
});

describe("dry brush review", () => {
    const p = dryBrushForSize(DRY_BRUSH_DEFAULTS, undefined);
    const draw = (art: Art, q = p, seed = "s"): string =>
        dryBrushBody(art, { seed, idPrefix: "p", p: q });
    test("an empty ring draws nothing, not NaN", () => {
        for (const art of [{ bodies: [[]] }, { lines: [{ pts: [], closed: true }] }] as Art[]) {
            const out = draw(art);
            expect(out).not.toMatch(/NaN|Infinity/);
            expect(all(parseBody(out), "ellipse")).toEqual([]);
        }
    });
    test("an open stroke that never moves is a dab", () => {
        const out = parseBody(
            draw(
                {
                    lines: [
                        {
                            pts: [
                                [6, 6],
                                [6, 6],
                            ],
                        },
                    ],
                },
                { ...p, wobble: 0 },
            ),
        );
        expect(all(out, "ellipse").length).toBe(1);
        expect(all(out, "path")).toEqual([]);
    });
    test("neighbouring scrub strokes never drift apart; the defaults are untouched", () => {
        for (const w of [0.5, 1, 2.4, 4])
            for (const wobble of [0, 0.22, 1]) {
                const bw = w * 0.8;
                expect(6 * scrubDrift(bw, wobble)).toBeLessThanOrEqual(bw * (1 - 0.55) + 1e-12);
            }
        expect(scrubDrift(2.4 * 0.8, 0.22)).toBe(0.22 * 0.5);
    });
    test("a hole keeps its shape in the clip, so a drift cannot pinch it shut", () => {
        const art: Art = {
            fills: [
                [
                    [
                        [2, 2],
                        [22, 2],
                        [22, 22],
                        [2, 22],
                    ],
                    [
                        [7, 11.75],
                        [17, 11.75],
                        [17, 12.25],
                        [7, 12.25],
                    ],
                ],
            ],
        };
        const clip = all(parseBody(draw(art, { ...p, wobble: 1 })), "clipPath")[0]!;
        expect(all(clip, "path")[0]!.attrs.d).toContain("M7 11.75C");
    });
    test("gap 0: the drifted run ends where it starts", () => {
        const run: P[] = [
            [0, 0],
            [4, 0],
            [4, 4],
            [0, 4],
            [0, 0],
        ];
        const line = closeDrift(
            run,
            run.map(([x, y], i): P => [x + i * 0.3, y - i * 0.2]),
        );
        expect(line[0]).toEqual([0, 0]);
        expect(line[4]![0]).toBeCloseTo(0, 12);
        expect(line[4]![1]).toBeCloseTo(0, 12);
        // an open run (a gap) is left as drawn
        const open = run.slice(0, 4);
        const drifted = open.map(([x, y]): P => [x + 1, y]);
        expect(closeDrift(open, drifted)).toBe(drifted);
    });
    test("fibres start by length, not by point count", () => {
        const pts: P[] = [[2, 12]];
        for (let i = 1; i <= 100; i++) pts.push([2 + i * 0.01, 12]);
        pts.push([22, 12]);
        const q = { ...p, fibres: 9, dryness: 0, wobble: 0 };
        const fibres = dashed(parseBody(draw({ lines: [{ pts }] }, q)));
        expect(fibres.length).toBeGreaterThan(0);
        for (const fb of fibres) {
            const x = Number(/^M(-?[\d.]+)/.exec(fb.attrs.d!)![1]);
            // the earliest start for dryness 0 is 0.5 of the length (x 12), less a point's step
            expect(x).toBeGreaterThan(11.3);
        }
    });
    test("a lone fibre runs off the stroke's middle, where the loaded stroke would hide it", () => {
        const q = { ...p, fibres: 1, wobble: 0 };
        const fibres = dashed(
            parseBody(
                draw(
                    {
                        lines: [
                            {
                                pts: [
                                    [2, 12],
                                    [22, 12],
                                ],
                            },
                        ],
                    },
                    q,
                ),
            ),
        );
        expect(fibres.length).toBe(1);
        const y = Number(/^M-?[\d.]+ (-?[\d.]+)/.exec(fibres[0]!.attrs.d!)![1]);
        expect(Math.abs(y - 12)).toBeCloseTo((2.4 * 1.05) / 2, 6);
    });
});

describe("dry brush: holes", () => {
    test("the scrub is kept out of the holes, where its drifted outer ring could cross one", () => {
        const sq = (x0: number, y0: number, x1: number, y1: number): P[] => [
            [x0, y0],
            [x1, y0],
            [x1, y1],
            [x0, y1],
        ];
        const p = dryBrushForSize({ ...DRY_BRUSH_DEFAULTS, wobble: 1 }, undefined);
        const art: Art = { fills: [[sq(2, 2, 22, 22), sq(2.1, 5, 18, 19)]] };
        const n = parseBody(dryBrushBody(art, { seed: "samples", idPrefix: "p", p }));
        const holes = all(n, "clipPath").find((c) =>
            all(c, "path")[0]!.attrs.d!.startsWith("M-4 -4H28V28H-4Z"),
        )!;
        const outer = all(n, "g").filter((g) => g.attrs["clip-path"] === `url(#${holes.attrs.id})`);
        // the scrub (itself clipped to the region) and the edge
        expect(outer.length).toBe(2);
        expect(outer.some((g) => g.children[0]?.attrs["clip-path"] !== undefined)).toBe(true);
    });
});
