import { describe, expect, test } from "bun:test";
import type { Art, P } from "../../../src/geom/types.js";
import { rings } from "../../../src/geom/types.js";
import { cutPaperBody, cutPaperWork, type Paper } from "../../../src/styles/cut-paper/render.js";
import { CUT_PAPER_DEFAULTS, cutPaperForSize } from "../../../src/styles/cut-paper/style.js";
import { resample } from "../../../src/styles/shared/path.js";
import { SvgError } from "../../../src/svg/errors.js";
import { importSvg } from "../../../src/svg/import.js";
import { flattenPath } from "../../../src/svg/path.js";
import type { SvgNode } from "../../../src/svg/xml.js";
import { LUCIDE_CALENDAR, TABLER_FILLED_HEART, type StyleCase } from "../cases.js";
import { all, drawCase, numberCount, parseBody, readCase } from "../helpers.js";

const CHEVRON: StyleCase = {
    pack: "lucide",
    name: "chevron-right",
    file: "node_modules/lucide-static/icons/chevron-right.svg",
};
const RING: StyleCase = { pack: "custom", name: "ring", file: "tests/fixtures/custom/ring.svg" };

const body = (c: StyleCase, opts: { settings?: object; size?: number } = {}): SvgNode =>
    parseBody(drawCase("cut-paper", c, opts).drawings[0]!.body);
const p0 = cutPaperForSize(CUT_PAPER_DEFAULTS, undefined);
const still: Paper = { ...p0, tilt: 0, shift: 0, tear: 0 };
const draw = (art: Art, p = p0): SvgNode =>
    parseBody(cutPaperBody(art, { seed: "s", idPrefix: "p", p }));
const fromSvg = (svg: string, p = p0): { art: Art; n: SvgNode } => {
    const { art } = importSvg(svg, { lineWidth: p.width });
    return { art, n: draw(art, p) };
};

/** The drawn nodes: everything outside defs. */
function drawn(n: SvgNode): SvgNode[] {
    const out: SvgNode[] = [];
    const walk = (x: SvgNode): void => {
        if (x.name === "defs") return;
        out.push(x);
        x.children.forEach(walk);
    };
    walk(n);
    return out;
}
const drawnPaths = (n: SvgNode): SvgNode[] => drawn(n).filter((x) => x.name === "path");
const shadows = (n: SvgNode): SvgNode[] =>
    drawnPaths(n).filter((x) => x.attrs.transform !== undefined);
/** The paper: even-odd, not a shadow, not inside the strips' clip. */
function papers(n: SvgNode): SvgNode[] {
    const clipped = new Set(
        drawn(n)
            .filter((g) => g.attrs["clip-path"] !== undefined)
            .flatMap((g) => all(g, "path")),
    );
    return drawnPaths(n).filter(
        (x) =>
            x.attrs["fill-rule"] === "evenodd" &&
            x.attrs.transform === undefined &&
            !clipped.has(x),
    );
}
/** The strips: the paths inside the clip group, or (without paper) the nonzero paths. */
const clipGroups = (n: SvgNode): SvgNode[] =>
    drawn(n).filter((g) => g.attrs["clip-path"] !== undefined);
const subpaths = (x: SvgNode): P[][] => flattenPath(x.attrs.d!).map((s) => s.pts);
const clipRegion = (n: SvgNode): P[][] => {
    const id = /url\(#(.+)\)/.exec(clipGroups(n)[0]!.attrs["clip-path"]!)![1];
    const clip = all(n, "clipPath").find((c) => c.attrs.id === id)!;
    const path = all(clip, "path")[0]!;
    expect(path.attrs["clip-rule"]).toBe("evenodd");
    return subpaths(path);
};

function crossings(pt: P, r: readonly P[]): { parity: boolean; winding: number } {
    let parity = false,
        winding = 0;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const [xi, yi] = r[i]!,
            [xj, yj] = r[j]!;
        if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) {
            parity = !parity;
            winding += yi > yj ? 1 : -1;
        }
    }
    return { parity, winding };
}
const evenOdd = (pt: P, rs: readonly P[][]): boolean =>
    rs.reduce((a, r) => a !== crossings(pt, r).parity, false);
const nonzero = (pt: P, rs: readonly P[][]): boolean =>
    rs.reduce((a, r) => a + crossings(pt, r).winding, 0) !== 0;
/** Inked by any of the paths, each filled nonzero on its own. */
const inked = (pt: P, paths: readonly SvgNode[]): boolean =>
    paths.some((x) => nonzero(pt, subpaths(x)));

describe("cut paper", () => {
    test("lucide calendar: a shadow and a paper path, a mask cutting every line, strips in a clip", () => {
        const n = body(LUCIDE_CALENDAR);
        const s = shadows(n);
        expect(s.length).toBe(1);
        expect(s[0]!.attrs.transform).toBe("translate(0.7 0.9)");
        expect(s[0]!.attrs["fill-opacity"]).toBe("0.25");
        expect(s[0]!.attrs["fill-rule"]).toBe("evenodd");
        expect(papers(n).length).toBe(1);
        // shadow and paper inside one masked group
        const masked = drawn(n).filter((g) => g.attrs.mask !== undefined);
        expect(masked.length).toBe(1);
        expect(all(masked[0]!, "path").length).toBe(2);
        const { art } = importSvg(readCase(LUCIDE_CALENDAR), { lineWidth: p0.width });
        const lines = art.lines ?? [];
        expect(lines.length).toBe(3);
        const mask = all(n, "mask")[0]!;
        const cuts = all(mask, "path").filter((x) => x.attrs.stroke === "#000");
        expect(cuts.every((x) => x.attrs["stroke-linecap"] === "square")).toBe(true);
        expect(cuts.flatMap(subpaths).length).toBe(lines.length);
        expect(Number(cuts[0]!.attrs["stroke-width"])).toBeCloseTo(0.6 * p0.width, 2);
        // every line a strip, inside the clip
        const g = clipGroups(n);
        expect(g.length).toBe(1);
        const strips = all(g[0]!, "path");
        expect(strips.length).toBe(lines.length);
        for (const x of strips) expect(subpaths(x).length).toBe(1);
    });

    test("lucide calendar, still paper: the paper is the frame grown by half its stroke; the tabs above it are strips", () => {
        const { art, n } = fromSvg(readCase(LUCIDE_CALENDAR), still);
        const frame = resample(rings(art.bodies![0]!)[0]!, true, 0.35);
        const paper = subpaths(papers(n)[0]!);
        expect(paper.length).toBe(1);
        const toFrame = ([x, y]: P): number =>
            Math.min(
                ...frame.map((a, i) => {
                    const b = frame[(i + 1) % frame.length]!;
                    const dx = b[0] - a[0],
                        dy = b[1] - a[1];
                    const t = Math.max(
                        0,
                        Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)),
                    );
                    return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
                }),
            );
        for (const pt of paper[0]!) {
            expect(toFrame(pt)).toBeGreaterThan(still.width / 2 - 0.02);
            expect(toFrame(pt)).toBeLessThan(still.width / 2 + 0.01);
        }
        const clip = clipRegion(n);
        const strips = all(clipGroups(n)[0]!, "path");
        for (const tab of [
            [8, 1.5],
            [16, 1.5],
        ] as P[]) {
            expect(evenOdd(tab, clip)).toBe(true);
            expect(inked(tab, strips)).toBe(true);
        }
        // inside the frame: outside the clip
        expect(evenOdd([12, 15], clip)).toBe(false);
    });

    test("two overlapping filled squares: their overlap is paper, and outside the strips' clip", () => {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M3 3H15V15H3Z" fill="#000"/><path d="M21 9H9V21H21Z" fill="#000"/><path d="M2 23H22" stroke="#000" stroke-width="1" fill="none"/></svg>`;
        const { art, n } = fromSvg(svg);
        expect(art.bodies?.length).toBe(2);
        expect(art.filled).toEqual([0, 1]);
        const overlap: P = [12, 12];
        expect(evenOdd(overlap, clipRegion(n))).toBe(false);
        const paper = papers(n);
        expect(paper.length).toBe(1);
        expect(evenOdd(overlap, subpaths(paper[0]!))).toBe(true);
        expect(evenOdd([5, 5], subpaths(paper[0]!))).toBe(true);
        expect(evenOdd([19, 5], subpaths(paper[0]!))).toBe(false);
    });

    test("lucide chevron-right (no body): strips only, no mask, no clip", () => {
        const n = body(CHEVRON);
        expect(all(n, "mask")).toEqual([]);
        expect(all(n, "clipPath")).toEqual([]);
        const paths = drawnPaths(n);
        expect(paths.length).toBe(1);
        expect(paths[0]!.attrs["fill-rule"]).toBeUndefined();
        expect(paths[0]!.attrs.transform).toBeUndefined();
    });

    test("custom ring: the paper has both rings, even-odd (the hole stays a hole)", () => {
        const n = body(RING);
        const paper = papers(n);
        expect(paper.length).toBe(1);
        expect(paper[0]!.attrs["fill-rule"]).toBe("evenodd");
        const rs = subpaths(paper[0]!);
        expect(rs.length).toBe(2);
        expect(evenOdd([12, 12], rs)).toBe(false);
        expect(evenOdd([12, 4.5], rs)).toBe(true);
        expect(shadows(n).length).toBe(1);
    });

    test("tabler filled heart: a torn paper piece over its shadow", () => {
        const n = body(TABLER_FILLED_HEART);
        expect(papers(n).length).toBe(1);
        expect(shadows(n).length).toBe(1);
        // no lines: nothing to cut, nothing clipped
        expect(all(n, "mask")).toEqual([]);
        expect(all(n, "clipPath")).toEqual([]);
    });

    test("a piece is turned within ±tilt/2 and shifted within ±shift/2, its edge torn within ±tear/2", () => {
        const square: P[] = [
            [6, 6],
            [18, 6],
            [18, 18],
            [6, 18],
        ];
        // filled: the piece is the square itself (an outlined one grows by half the width)
        const art: Art = { bodies: [square], filled: [0] };
        const toEdge = ([x, y]: P): number =>
            Math.min(
                ...square.map((a, i) => {
                    const b = square[(i + 1) % 4]!;
                    const t = Math.max(
                        0,
                        Math.min(
                            1,
                            ((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / 144,
                        ),
                    );
                    return Math.hypot(x - a[0] - t * (b[0] - a[0]), y - a[1] - t * (b[1] - a[1]));
                }),
            );
        // tear alone: every point within tear/2 of the edge on each axis
        const torn = subpaths(papers(draw(art, { ...still, tear: 0.4 }))[0]!)[0]!;
        for (const pt of torn) expect(toEdge(pt)).toBeLessThanOrEqual(0.2 * Math.SQRT2 + 1e-6);
        expect(torn.some((pt) => toEdge(pt) > 0.02)).toBe(true);
        // turned and shifted: no point moves further than the corner's chord at tilt/2, plus the shift
        const reach =
            2 * 6 * Math.SQRT2 * Math.sin((10 / 4) * (Math.PI / 180)) + (Math.SQRT2 * 1) / 2 + 0.01;
        const turned = subpaths(papers(draw(art, { ...still, tilt: 10, shift: 1 }))[0]!)[0]!;
        for (const pt of turned) expect(toEdge(pt)).toBeLessThanOrEqual(reach);
        expect(turned.some((pt) => toEdge(pt) > 0.05)).toBe(true);
    });

    test("fills: torn solid pieces without a shadow; dots: torn discs at 1.2 × radius", () => {
        const art: Art = {
            fills: [
                [
                    [2, 2],
                    [8, 2],
                    [8, 8],
                    [2, 8],
                ],
            ],
            dots: [[18, 18, 1.5]],
        };
        const n = draw(art);
        expect(shadows(n)).toEqual([]);
        const fill = drawnPaths(n).filter((x) => x.attrs["fill-rule"] === "evenodd");
        expect(fill.length).toBe(1);
        expect(evenOdd([5, 5], subpaths(fill[0]!))).toBe(true);
        const disc = drawnPaths(n).find((x) => x.attrs["fill-rule"] === undefined)!;
        const pts = subpaths(disc)[0]!;
        expect(pts.length).toBeGreaterThanOrEqual(10);
        const tear = p0.tear * 0.6;
        for (const [x, y] of pts) {
            const d = Math.hypot(x - 18, y - 18);
            expect(d).toBeGreaterThan(1.8 * Math.cos(Math.PI / 10) - tear);
            expect(d).toBeLessThan(1.8 + tear);
        }
    });

    test("a dot inside a piece is cut out of the paper and drawn as a disc outside it only", () => {
        const art: Art = {
            bodies: [
                [
                    [4, 4],
                    [20, 4],
                    [20, 20],
                    [4, 20],
                ],
            ],
            dots: [[12, 12, 1]],
        };
        const n = draw(art, still);
        const mask = all(n, "mask")[0]!;
        expect(all(mask, "circle").filter((c) => c.attrs.fill === "#000").length).toBe(1);
        expect(evenOdd([12, 12], clipRegion(n))).toBe(false);
    });

    test("a dot drawn as a stroke is punched out round, at 0.85 × its width; a longer line is cut at 0.6 ×", () => {
        const art: Art = {
            bodies: [
                [
                    [4, 4],
                    [20, 4],
                    [20, 20],
                    [4, 20],
                ],
            ],
            lines: [
                {
                    pts: [
                        [12, 8],
                        [12.01, 8],
                    ],
                },
                {
                    pts: [
                        [8, 14],
                        [16, 14],
                    ],
                },
            ],
        };
        const mask = all(draw(art, still), "mask")[0]!;
        const punch = all(mask, "circle");
        expect(punch.length).toBe(1);
        expect(Number(punch[0]!.attrs.cx)).toBeCloseTo(12, 1);
        expect(Number(punch[0]!.attrs.r)).toBeCloseTo((0.85 * still.width) / 2, 2);
        const cuts = all(mask, "path").filter((x) => x.attrs.stroke === "#000");
        expect(cuts.flatMap(subpaths).length).toBe(1);
        expect(Number(cuts[0]!.attrs["stroke-width"])).toBeCloseTo(0.6 * still.width, 2);
    });

    test("strips drawn in opposite directions stay inked where they cross; a closed strip is a band", () => {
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
                        [12, 22],
                        [12, 2],
                    ],
                },
                {
                    pts: [
                        [4, 4],
                        [8, 4],
                        [8, 8],
                        [4, 8],
                    ],
                    closed: true,
                },
            ],
        };
        const strips = drawnPaths(draw(art, still));
        expect(strips.length).toBe(3);
        expect(inked([12, 12], strips)).toBe(true);
        expect(inked([2.5, 12], strips)).toBe(true);
        // an open end reaches half the strip's width past its point
        expect(inked([1.3, 12], strips)).toBe(true);
        // a closed strip is a band: its middle is empty
        expect(inked([4, 6], strips)).toBe(true);
        expect(inked([6, 6], strips)).toBe(false);
    });

    test("pieces whose rings cross too often fail as too complex", () => {
        const comb: P[] = [];
        for (let i = 0; i < 130; i++)
            comb.push([0.1 * i, 0], [0.1 * i, 20], [0.1 * i + 0.05, 20], [0.1 * i + 0.05, 0]);
        const art: Art = { bodies: [comb, comb.map(([x, y]): P => [y, x])] };
        let err: unknown;
        try {
            draw(art, still);
        } catch (e) {
            err = e;
        }
        expect(err).toBeInstanceOf(SvgError);
        expect((err as SvgError).code).toBe("too-complex");
    });

    test("work covers what the calendar and the ring write", () => {
        for (const c of [LUCIDE_CALENDAR, RING, TABLER_FILLED_HEART, CHEVRON]) {
            const { art } = importSvg(readCase(c), { lineWidth: p0.width });
            const out = cutPaperBody(art, { seed: "s", idPrefix: "p", p: p0 });
            expect(numberCount(out) / 2).toBeLessThanOrEqual(cutPaperWork(art, p0) * 4 + 64);
        }
    });
});

describe("cut paper review", () => {
    const tooComplex = (f: () => unknown): boolean => {
        try {
            f();
        } catch (e) {
            if (e instanceof SvgError && e.code === "too-complex") return true;
            throw e;
        }
        return false;
    };

    test("a union with far more points than its pieces fails as too complex; work covers what it writes", () => {
        const bar = (x0: number, y0: number, x1: number, y1: number): P[] => [
            [x0, y0],
            [x1, y0],
            [x1, y1],
            [x0, y1],
        ];
        const bodies: P[][] = [];
        for (let i = 0; i < 24; i++) {
            const a = 2 + 0.03 * i;
            bodies.push(bar(a, 2, a + 0.01, 2.72), bar(2, a, 2.72, a + 0.01));
        }
        const art: Art = { bodies, filled: bodies.map((_, i) => i), dots: [[12, 12, 0.5]] };
        let out = "";
        if (!tooComplex(() => (out = cutPaperBody(art, { seed: "s", idPrefix: "p", p: still }))))
            expect(numberCount(out) / 2).toBeLessThanOrEqual(cutPaperWork(art, still) * 4 + 64);
    });

    test("every body is charged, even an empty one", () => {
        const art: Art = { bodies: Array.from({ length: 100 }, (): P[] => []) };
        expect(cutPaperWork(art, p0)).toBeGreaterThanOrEqual(100);
    });

    test("a closed stroke of two points is an open strip: its middle stays inked", () => {
        const art: Art = {
            lines: [
                {
                    pts: [
                        [5, 12],
                        [19, 12],
                    ],
                    closed: true,
                },
            ],
        };
        const strips = drawnPaths(draw(art, still)).flatMap(subpaths);
        expect(nonzero([12, 12], strips)).toBe(true);
    });

    test("each strip is its own path, so a torn strip's folds never erase another strip", () => {
        const art: Art = {
            lines: [
                {
                    pts: [
                        [4, 12],
                        [20, 12],
                    ],
                },
                {
                    pts: [
                        [12, 20],
                        [12, 4],
                    ],
                },
            ],
        };
        const paths = drawnPaths(draw(art, { ...p0, width: 0.5, tear: 1.5 }));
        expect(paths.length).toBe(2);
    });

    test("the punch is decided by the stroke's length, not its box", () => {
        const art: Art = {
            bodies: [
                [
                    [4, 4],
                    [20, 4],
                    [20, 20],
                    [4, 20],
                ],
            ],
            lines: [
                {
                    pts: [
                        [12, 8],
                        [12.8, 8],
                        [12.8, 8.5],
                    ],
                },
            ],
        };
        const mask = all(draw(art, still), "mask")[0]!;
        expect(all(mask, "circle")).toEqual([]);
        expect(all(mask, "path").filter((x) => x.attrs.stroke === "#000").length).toBe(1);
    });

    test("an empty line draws nothing and writes no NaN", () => {
        const square: P[] = [
            [4, 4],
            [20, 4],
            [20, 20],
            [4, 20],
        ];
        const alone = cutPaperBody(
            { lines: [{ pts: [] }], dots: [[12, 12, 1]] },
            { seed: "s", idPrefix: "p", p: p0 },
        );
        expect(drawnPaths(parseBody(alone)).length).toBe(1);
        const onPaper = cutPaperBody(
            { bodies: [square], lines: [{ pts: [] }] },
            { seed: "s", idPrefix: "p", p: p0 },
        );
        expect(onPaper).not.toContain("NaN");
        expect(all(parseBody(onPaper), "mask")).toEqual([]);
    });

    test("a filled ring without area makes no paper", () => {
        const art: Art = {
            bodies: [
                [
                    [5, 12],
                    [19, 12],
                ],
            ],
            filled: [0],
        };
        expect(papers(draw(art))).toEqual([]);
    });
});
