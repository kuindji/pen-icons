import { describe, expect, test } from "bun:test";
import { resolveConfig } from "../../../src/config/schema.js";
import { drawIcon } from "../../../src/draw.js";
import { drawRequestFor } from "../../../src/generate/request.js";
import { BRUSH_DEFAULTS, brushForSize } from "../../../src/styles/brush/style.js";
import { brushBody } from "../../../src/styles/brush/render.js";
import { flattenPath } from "../../../src/svg/path.js";
import { importSvg } from "../../../src/svg/import.js";
import type { SvgNode } from "../../../src/svg/xml.js";
import { LUCIDE_CALENDAR, TABLER_FILLED_HEART, type StyleCase } from "../cases.js";
import { all, drawCase, parseBody, readCase } from "../helpers.js";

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
