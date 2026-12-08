import { describe, expect, test } from "bun:test";
import { resolveConfig } from "../../../src/config/schema.js";
import type { Art, P } from "../../../src/geom/types.js";
import { drawIcon } from "../../../src/draw.js";
import { drawRequestFor } from "../../../src/generate/request.js";
import { BRUSH_DEFAULTS, brushForSize } from "../../../src/styles/brush/style.js";
import { brushBody, brushWork } from "../../../src/styles/brush/render.js";
import { flattenPath } from "../../../src/svg/path.js";
import { importSvg } from "../../../src/svg/import.js";
import type { SvgNode } from "../../../src/svg/xml.js";
import { LUCIDE_CALENDAR, TABLER_FILLED_HEART, type StyleCase } from "../cases.js";
import { all, drawCase, numberCount, parseBody, readCase } from "../helpers.js";

const body = (c: StyleCase, settings: object = {}): SvgNode =>
    parseBody(drawCase("brush", c, { settings }).drawings[0]!.body);
const CHEVRON: StyleCase = {
    pack: "lucide",
    name: "chevron-right",
    file: "node_modules/lucide-static/icons/chevron-right.svg",
};
const washes = (n: SvgNode): SvgNode[] =>
    all(n, "path").filter((p) => p.attrs["fill-opacity"] !== undefined);

describe("brush", () => {
    test("an open line is one filled path, no stroke", () => {
        const paths = all(body(CHEVRON), "path");
        expect(paths.length).toBe(1);
        expect(Object.keys(paths[0]!.attrs)).toEqual(["d"]);
        expect(all(body(CHEVRON), "g")[0]!.attrs.fill).toBe("currentColor");
        expect(JSON.stringify(all(body(CHEVRON)).map((n) => n.attrs))).not.toContain("stroke");
    });

    test("without pressure, taper or wobble the outline's width is constant", () => {
        const { art } = importSvg(readCase(CHEVRON), { lineWidth: 2.2 });
        const p = { ...brushForSize(BRUSH_DEFAULTS, undefined), pressure: 0, taper: 0, wobble: 0 };
        const d = all(parseBody(brushBody(art, { seed: "s", idPrefix: "p", p })), "path")[0]!.attrs
            .d!;
        // one ring: the left side, then the right side back, each point a curve end point
        const pts = [...d.matchAll(/(?:M|C(?:[^C]*? ){4})(-?[\d.]+) (-?[\d.]+)/g)].map(
            (m): [number, number] => [Number(m[1]), Number(m[2])],
        );
        const w = art.lines![0]!.w!;
        // the closing segment returns to the start
        const ring = pts.slice(0, -1);
        expect(ring.length % 2).toBe(0);
        expect(ring.length).toBeGreaterThan(10);
        for (let i = 0; i < ring.length / 2; i++) {
            const l = ring[i]!,
                r = ring[ring.length - 1 - i]!;
            expect(Math.abs(Math.hypot(l[0] - r[0], l[1] - r[1]) - w)).toBeLessThanOrEqual(0.02);
        }
    });

    test("a stroked body gets a wash; wash 0 gives none", () => {
        const w = washes(body(LUCIDE_CALENDAR));
        expect(w.length).toBe(1);
        expect(w[0]!.attrs["fill-opacity"]).toBe("0.22");
        expect(w[0]!.attrs["fill-rule"]).toBe("evenodd");
        expect(washes(body(LUCIDE_CALENDAR, { wash: 0 }))).toEqual([]);
    });

    test("a filled body is solid, with no wash", () => {
        const n = body(TABLER_FILLED_HEART);
        expect(washes(n)).toEqual([]);
        const solid = all(n, "path").filter((p) => p.attrs["fill-rule"] === "evenodd");
        expect(solid.length).toBe(1);
    });

    test("custom ring's solid keeps its hole: both rings in one even-odd path", () => {
        const ring: StyleCase = {
            pack: "custom",
            name: "ring",
            file: "tests/fixtures/custom/ring.svg",
        };
        const solid = all(body(ring), "path").filter((p) => p.attrs["fill-rule"] === "evenodd");
        expect(solid.length).toBe(1);
        expect(flattenPath(solid[0]!.attrs.d!).length).toBe(2);
    });

    test("dots are discs a little larger than their source", () => {
        const ellipsis: StyleCase = {
            pack: "lucide",
            name: "ellipsis",
            file: "node_modules/lucide-static/icons/ellipsis.svg",
        };
        const { art } = importSvg(readCase(ellipsis), { lineWidth: 2.2 });
        const circles = all(body(ellipsis), "circle");
        expect(circles.length).toBe(art.dots!.length);
        expect(Number(circles[0]!.attrs.r)).toBeCloseTo(art.dots![0]![2] * 1.15, 2);
    });

    test("a config override reaches the body treatment", () => {
        const config = resolveConfig({
            style: "brush",
            seed: "s",
            overrides: { "lucide/calendar": { hatch: "none" } },
        });
        const icon = drawIcon(
            drawRequestFor(config, "lucide", "calendar", readCase(LUCIDE_CALENDAR)),
        );
        expect(washes(parseBody(icon.drawings[0]!.body))).toEqual([]);
    });
});

describe("brush review (section 2)", () => {
    const p = (over: object = {}) => ({ ...brushForSize(BRUSH_DEFAULTS, undefined), ...over });
    const draw = (art: Art, over: object = {}): string =>
        brushBody(art, { seed: "s", idPrefix: "p", p: p(over) });
    const sq = (x0: number, y0: number, x1: number, y1: number): P[] => [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
    ];

    test("an edge near a hole is clipped to keep the hole open; a hole far inside needs no clip", () => {
        const near: Art = { fills: [[sq(3, 3, 21, 21), sq(6, 3.15, 18, 3.7)]] };
        const n = parseBody(draw(near, { width: 4, wobble: 0, pressure: 0 }));
        const clip = all(n, "clipPath")[0]!;
        // the clip is everything but the hole
        expect(flattenPath(all(clip, "path")[0]!.attrs.d!).length).toBe(2);
        const clipped = all(n, "g").filter((g) => g.attrs["clip-path"] !== undefined);
        expect(clipped.length).toBe(1);
        expect(all(clipped[0]!, "path").length).toBe(1);
        const far: Art = { fills: [[sq(3, 3, 21, 21), sq(9, 9, 15, 15)]] };
        expect(all(parseBody(draw(far)), "clipPath")).toEqual([]);
    });

    test("a hole near a slanted edge is clipped too, though far from the outer ring's box", () => {
        const diamond: P[] = [
            [12, 2],
            [22, 12],
            [12, 22],
            [2, 12],
        ];
        const slit: P[] = [
            [15, 5.2],
            [17.5, 7.7],
            [17.35, 7.85],
            [14.85, 5.35],
        ];
        const n = parseBody(draw({ fills: [[diamond, slit]] }, { wobble: 0 }));
        expect(all(n, "clipPath").length).toBe(1);
        expect(all(n, "g").filter((g) => g.attrs["clip-path"] !== undefined).length).toBe(1);
    });

    test("a closed loop no wider than the brush is a blot", () => {
        const tiny: Art = {
            lines: [
                {
                    pts: [
                        [11.9, 12],
                        [12.1, 12],
                    ],
                    w: 2.2,
                    closed: true,
                },
            ],
        };
        const circles = all(parseBody(draw(tiny)), "circle");
        expect(circles.length).toBe(1);
        expect(Number(circles[0]!.attrs.r)).toBeGreaterThanOrEqual(1);
        const square: Art = { lines: [{ pts: sq(11.5, 11.5, 12.5, 12.5), w: 2.2, closed: true }] };
        expect(all(parseBody(draw(square, { wobble: 0, pressure: 0 })), "circle").length).toBe(1);
    });

    test("a shape whose first ring is empty still draws its other rings", () => {
        const art: Art = { fills: [[[], sq(3, 3, 21, 21)]] };
        const solid = all(parseBody(draw(art)), "path")[0]!;
        expect(solid.attrs.d).not.toBe("");
        expect(Number.isFinite(brushWork(art, p()))).toBe(true);
    });

    test("work covers empty clear layers", () => {
        let art: Art = { dots: [[12, 12, 1]] };
        for (let i = 0; i < 200; i++) art = { clear: [[]], over: art };
        expect(numberCount(draw(art)) / 2).toBeLessThanOrEqual(4 * brushWork(art, p()) + 64);
    });

    test("a small wash keeps its opacity", () => {
        const w = washes(
            parseBody(
                drawCase("brush", LUCIDE_CALENDAR, { settings: { wash: 0.004 } }).drawings[0]!.body,
            ),
        );
        expect(w[0]!.attrs["fill-opacity"]).toBe("0.004");
    });
});
