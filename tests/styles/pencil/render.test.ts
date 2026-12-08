import { describe, expect, test } from "bun:test";
import type { Art, P } from "../../../src/geom/types.js";
import { rings } from "../../../src/geom/types.js";
import { pencilBody, pencilWork } from "../../../src/styles/pencil/render.js";
import { PENCIL_DEFAULTS, pencilForSize } from "../../../src/styles/pencil/style.js";
import { bbox } from "../../../src/styles/shared/path.js";
import { flattenPath } from "../../../src/svg/path.js";
import { importSvg } from "../../../src/svg/import.js";
import type { SvgNode } from "../../../src/svg/xml.js";
import { LUCIDE_CALENDAR, TABLER_FILLED_HEART, type StyleCase } from "../cases.js";
import { all, drawCase, numberCount, parseBody, readCase } from "../helpers.js";

const body = (c: StyleCase, opts: { settings?: object; size?: number } = {}): SvgNode =>
    parseBody(drawCase("pencil", c, opts).drawings[0]!.body);
const CHEVRON: StyleCase = {
    pack: "lucide",
    name: "chevron-right",
    file: "node_modules/lucide-static/icons/chevron-right.svg",
};
const RING: StyleCase = { pack: "custom", name: "ring", file: "tests/fixtures/custom/ring.svg" };
const opacities = (n: SvgNode): string[] =>
    all(n, "path")
        .map((p) => p.attrs["stroke-opacity"])
        .filter((o): o is string => o !== undefined);

/** The shading's right-hand clip rect and the shading layers under it. */
function shadingOf(n: SvgNode): { rect: SvgNode; layers: SvgNode[] } {
    const rect = all(n, "rect")[0]!;
    const sid = all(n, "clipPath").find((c) => all(c, "rect").length > 0)!.attrs.id;
    const g = all(n, "g").find((x) => x.attrs["clip-path"] === `url(#${sid})`)!;
    return { rect, layers: all(g, "path") };
}

describe("pencil", () => {
    test("each line is gone over in passes: 0.85, then 0.5", () => {
        expect(opacities(body(CHEVRON))).toEqual(["0.85", "0.5", "0.5"]);
        expect(opacities(body(CHEVRON, { size: 16 }))).toEqual(["0.85", "0.5"]);
        expect(opacities(body(CHEVRON, { settings: { passes: 1 } }))).toEqual(["0.85"]);
    });

    test("a body is shaded on its right-hand side, under a body clip; Art.hatch replaces the share", () => {
        const { art } = importSvg(readCase(LUCIDE_CALENDAR), { lineWidth: 0.85 });
        const b = art.bodies![0]!;
        const [x0, , x1] = bbox(rings(b));
        const n = body(LUCIDE_CALENDAR);
        const { rect, layers } = shadingOf(n);
        expect(Number(rect.attrs.x)).toBeCloseTo(x0 + 0.4 * (x1 - x0), 1);
        expect(layers.length).toBe(2);
        // the body clip (the body's rings, even-odd) wraps the right-hand clip
        const inner = all(n, "g").find((g) =>
            g.children.some(
                (x) =>
                    x.attrs["clip-path"] ===
                    `url(#${all(n, "clipPath").find((c) => all(c, "rect").length > 0)!.attrs.id})`,
            ),
        )!;
        const bodyClip = all(n, "clipPath").find(
            (c) => inner.attrs["clip-path"] === `url(#${c.attrs.id})`,
        )!;
        expect(all(bodyClip, "path")[0]!.attrs["clip-rule"]).toBe("evenodd");
        const p = pencilForSize(PENCIL_DEFAULTS, undefined);
        const all1 = parseBody(pencilBody({ ...art, hatch: 1 }, { seed: "s", idPrefix: "p", p }));
        expect(Number(shadingOf(all1).rect.attrs.x)).toBeCloseTo(x0, 1);
        expect(shadingOf(body(LUCIDE_CALENDAR, { size: 16 })).layers.length).toBe(1);
        expect(
            all(body(LUCIDE_CALENDAR, { settings: { shading: { coverage: 0 } } }), "rect"),
        ).toEqual([]);
    });

    test("a filled body is solid graphite: a fill, no opacity, no shading", () => {
        const n = body(TABLER_FILLED_HEART);
        const solids = all(n, "path").filter((p) => p.attrs.fill === "currentColor");
        expect(solids.length).toBe(1);
        expect(solids[0]!.attrs["fill-opacity"]).toBeUndefined();
        expect(all(n, "rect")).toEqual([]);
        expect(all(n, "clipPath")).toEqual([]);
    });

    test("custom ring's solid keeps its hole: two rings, even-odd; its passes kept out of the hole", () => {
        const n = body(RING);
        const solid = all(n, "path").find((p) => p.attrs.fill === "currentColor")!;
        expect(solid.attrs["fill-rule"]).toBe("evenodd");
        expect(flattenPath(solid.attrs.d!).length).toBe(2);
        expect(all(n, "clipPath").length).toBe(1);
    });

    test("dots are discs", () => {
        const art: Art = { dots: [[12, 12, 1]] };
        const p = pencilForSize(PENCIL_DEFAULTS, undefined);
        const c = all(parseBody(pencilBody(art, { seed: "s", idPrefix: "p", p })), "circle");
        expect(c.length).toBe(1);
        expect(c[0]!.attrs.fill).toBe("currentColor");
    });

    test("an empty ring or line draws nothing", () => {
        const p = pencilForSize(PENCIL_DEFAULTS, undefined);
        for (const art of [
            { bodies: [[]] },
            { lines: [{ pts: [] }] },
            { fills: [[[]]] },
        ] as Art[]) {
            const out = pencilBody(art, { seed: "s", idPrefix: "p", p });
            expect(out).not.toMatch(/NaN|Infinity|d=""/);
        }
    });
});

describe("pencil work", () => {
    const sq = (x0: number, y0: number, x1: number, y1: number): P[] => [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
    ];
    test("covers what it draws, with the most passes and layers and the closest shading", () => {
        const p = pencilForSize(
            {
                ...PENCIL_DEFAULTS,
                passes: 4,
                shading: { ...PENCIL_DEFAULTS.shading, layers: 3, spacing: 0.4, coverage: 1 },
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
            ],
            dots: [[12, 12, 1]],
        };
        const out = pencilBody(art, { seed: "s", idPrefix: "p", p });
        expect(numberCount(out) / 2).toBeLessThanOrEqual(4 * pencilWork(art, p) + 64);
    });
});

describe("pencil review", () => {
    const p = pencilForSize({ ...PENCIL_DEFAULTS, wobble: 1 }, undefined);
    const sq = (x0: number, y0: number, x1: number, y1: number): P[] => [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
    ];
    const clipD = (n: SvgNode, g: SvgNode): string => {
        const id = /url\(#(.+)\)/.exec(g.attrs["clip-path"]!)![1];
        return all(
            all(n, "clipPath").find((c) => c.attrs.id === id)!,
            "path",
        )[0]!.attrs.d!;
    };
    test("a solid with a hole is kept out of the hole, where its drifted outer ring could cross it", () => {
        const art: Art = { fills: [[sq(2, 2, 22, 22), sq(2.1, 5, 18, 19)]] };
        const n = parseBody(pencilBody(art, { seed: "samples", idPrefix: "p", p }));
        const g = all(n, "g").find((x) =>
            x.children.some((ch) => ch.name === "path" && ch.attrs.fill === "currentColor"),
        )!;
        expect(g.attrs["clip-path"]).toBeDefined();
        expect(clipD(n, g)).toStartWith("M-4 -4H28V28H-4Z");
    });
    test("the shading is clipped to the body as its first pass drew it", () => {
        const art: Art = { bodies: [sq(4, 4, 20, 20)] };
        const n = parseBody(pencilBody(art, { seed: "samples", idPrefix: "p", p }));
        const first = all(n, "path").find((x) => x.attrs["stroke-opacity"] === "0.85")!;
        const bodyClip = all(n, "clipPath").find((c) => all(c, "rect").length === 0)!;
        expect(all(bodyClip, "path")[0]!.attrs.d).toBe(first.attrs.d);
    });
});
