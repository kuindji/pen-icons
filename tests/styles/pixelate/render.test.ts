import { describe, expect, test } from "bun:test";
import { drawIcon, WORK_BUDGET } from "../../../src/draw.js";
import type { P } from "../../../src/geom/types.js";
import { pixelateBody } from "../../../src/styles/pixelate/render.js";
import { PIXELATE_DEFAULTS, pixelateForSize } from "../../../src/styles/pixelate/style.js";
import { bindStyle } from "../../../src/styles/index.js";
import { inkCoverage } from "../../../src/styles/shared/coverage.js";
import { importSvg } from "../../../src/svg/import.js";
import type { SvgNode } from "../../../src/svg/xml.js";
import { LAYERED_ART, TABLER_FILLED_HEART, type StyleCase } from "../cases.js";
import { all, drawCase, parseBody, readCase } from "../helpers.js";

const MINUS: StyleCase = {
    pack: "lucide",
    name: "minus",
    file: "node_modules/lucide-static/icons/minus.svg",
};
const RING: StyleCase = { pack: "custom", name: "ring", file: "tests/fixtures/custom/ring.svg" };
const KEYBOARD: StyleCase = {
    pack: "tabler-filled",
    name: "keyboard",
    file: "node_modules/@tabler/icons/icons/filled/keyboard.svg",
};
const body = (c: StyleCase, opts: { settings?: object; size?: number } = {}): SvgNode =>
    parseBody(drawCase("pixelate", c, opts).drawings[0]!.body);
const artOf = (c: StyleCase) => importSvg(readCase(c), { lineWidth: 2 }).art;

/** The path's rectangles as `[x, y, w, h]`: each `M x y h w v h h −w Z`. */
function rects(n: SvgNode): [number, number, number, number][] {
    const d = all(n, "path")[0]!.attrs.d!;
    return d
        .split("Z")
        .filter((s) => s !== "")
        .map((s) => {
            expect(s).toMatch(/^M[^a-zA-Z]+h[^a-zA-Z]+v[^a-zA-Z]+h[^a-zA-Z]+$/);
            const [x, y, w, h, back] = [...s.matchAll(/-?(\d+\.?\d*|\.\d+)/g)].map((m) =>
                Number(m[0]),
            );
            expect(back).toBe(-w!);
            return [x!, y!, w!, h!];
        });
}
const covers = (rs: [number, number, number, number][], [px, py]: P): boolean =>
    rs.some(([x, y, w, h]) => px >= x && px <= x + w && py >= y && py <= y + h);

describe("inkCoverage on icons", () => {
    test("lucide minus: the line at y 12, two wide", () => {
        const ink = inkCoverage(artOf(MINUS), 2);
        expect(ink([12, 12])).toBe(true);
        expect(ink([12, 12.9])).toBe(true);
        expect(ink([12, 13.2])).toBe(false);
    });
    test("custom ring: its hole is empty, the ring inked", () => {
        const ink = inkCoverage(artOf(RING), 2);
        expect(ink([12, 12])).toBe(false);
        expect(ink([12, 4.5])).toBe(true);
        expect(ink([4.5, 12])).toBe(true);
    });
});

describe("pixelate", () => {
    test("a filled square over the box: 16 rows, one run each", () => {
        const art = importSvg(
            `<svg viewBox="0 0 24 24"><rect x="0" y="0" width="24" height="24"/></svg>`,
            { lineWidth: 2 },
        ).art;
        const n = parseBody(
            pixelateBody(art, {
                seed: "s",
                idPrefix: "p",
                p: pixelateForSize(PIXELATE_DEFAULTS, undefined),
            }),
        );
        const rs = rects(n);
        expect(rs.length).toBe(16);
        rs.forEach(([x, y, w, h], j) => expect([x, y, w, h]).toEqual([0, j * 1.5, 24, 1.5]));
    });
    test("lucide minus (on a cell boundary at y 12): rows 7 and 8, one run each", () => {
        const rs = rects(body(MINUS));
        expect(rs.length).toBe(2);
        expect(rs.map(([, y]) => y)).toEqual([10.5, 12]);
    });
    test("custom ring: the hole's centre cell empty, a cell on the ring inked", () => {
        const rs = rects(body(RING));
        expect(covers(rs, [12.75, 12.75])).toBe(false);
        expect(covers(rs, [12.75, 3.75])).toBe(true);
        expect(covers(rs, [3.75, 12.75])).toBe(true);
    });
    test("LAYERED_ART: the clear region's cells are empty, the over dot's cell inked", () => {
        const b = bindStyle("pixelate", {}).draw(LAYERED_ART, {
            seed: "s",
            size: undefined,
            idPrefix: "p",
        });
        const rs = rects(parseBody(b));
        // the cells wholly inside the clear square 2…7 (columns and rows 2 and 3) hold the stroked body's corner
        for (const c of [3.75, 5.25])
            for (const r of [3.75, 5.25]) expect(covers(rs, [c, r])).toBe(false);
        expect(covers(rs, [18.75, 6.75])).toBe(true);
        // the body's other corners are inked
        expect(covers(rs, [20.25, 20.25])).toBe(true);
    });
    test("one path, no defs; the seed changes nothing", () => {
        const a = drawCase("pixelate", TABLER_FILLED_HEART).drawings[0]!.body;
        const b = drawCase("pixelate", TABLER_FILLED_HEART, { seed: "other" }).drawings[0]!.body;
        expect(b).toBe(a);
        const n = parseBody(a);
        expect(n.children.map((c) => c.name)).toEqual(["path"]);
        expect(all(n, "defs")).toEqual([]);
        expect(n.children[0]!.attrs.fill).toBe("currentColor");
    });
    test("tabler filled heart: solid, its middle row one run", () => {
        const rs = rects(body(TABLER_FILLED_HEART));
        const row = rs.filter(([, y]) => y === 9);
        expect(row.length).toBe(1);
        expect(row[0]![2]).toBeGreaterThan(15);
    });
    test("grid 8: cells 3 units wide", () => {
        const rs = rects(body(MINUS, { settings: { grid: 8 } }));
        for (const [x, y, w, h] of rs) {
            expect(x % 3).toBe(0);
            expect(y % 3).toBe(0);
            expect(w % 3).toBe(0);
            expect(h).toBe(3);
        }
        expect(rs.length).toBeGreaterThan(0);
    });
    test("grid 13: neighbouring rows share their edge exactly", () => {
        const rs = rects(body(RING, { settings: { grid: 13 } }));
        const ys = [...new Set(rs.map(([, y, , h]) => `${y}:${h}`))]
            .map((s) => s.split(":").map(Number) as [number, number])
            .sort((a, b) => a[0] - b[0]);
        for (let k = 1; k < ys.length; k++)
            if (ys[k]![0] - ys[k - 1]![0] < 2)
                expect(ys[k - 1]![0] + ys[k - 1]![1]).toBeCloseTo(ys[k]![0], 10);
    });
    test("coverage: more of a cell must be inked to ink it", () => {
        const loose = rects(body(RING, { settings: { coverage: 0.1 } })),
            tight = rects(body(RING, { settings: { coverage: 0.9 } }));
        const area = (rs: [number, number, number, number][]): number =>
            rs.reduce((n, [, , w, h]) => n + w * h, 0);
        expect(area(loose)).toBeGreaterThan(area(tight));
    });
    test("a thin icon at the highest coverage still inks its best-covered cells", () => {
        const rs = rects(body(MINUS, { settings: { width: 0.5, coverage: 0.9 } }));
        expect(rs.length).toBeGreaterThan(0);
        // drawn at least 0.53 each side, it reaches two samples of rows 7 and 8, never five: those with the most
        expect(rs.map(([, y]) => y)).toEqual([10.5, 12]);
    });
    test("a tiny dot between the samples is still drawn (every mark reaches a sample)", () => {
        const p = pixelateForSize(PIXELATE_DEFAULTS, undefined);
        for (const dot of [
            [12, 12.75, 0.2],
            [12.75, 12, 0.05],
            [3, 0.75, 0.01],
        ] as const) {
            const b = pixelateBody({ dots: [[...dot]] }, { seed: "s", idPrefix: "p", p });
            expect(rects(parseBody(b)).length).toBeGreaterThan(0);
        }
    });
    test("a stroke too dense for the budget is refused before its index is built", () => {
        const pts: P[] = Array.from({ length: 19_998 }, (_, k): P =>
            k % 2 ? [71, 70] : [-47, -47],
        );
        const svg = `<svg viewBox="0 0 24 24"><polyline fill="none" stroke="#000" stroke-width="2" points="${pts.map((q) => q.join(",")).join(" ")}"/></svg>`;
        const t = performance.now();
        expect(() =>
            drawIcon({
                svg,
                pack: "custom",
                name: "dense",
                style: bindStyle("pixelate", { grid: 48 }),
                seed: "s",
                idPrefix: "p",
            }),
        ).toThrow(/budget/);
        expect(performance.now() - t).toBeLessThan(2000);
    });
    test("budget regression: tabler filled keyboard draws at defaults, at 16 and 24 px", () => {
        const art = importSvg(readCase(KEYBOARD), { lineWidth: 2 }).art;
        const style = bindStyle("pixelate", {});
        for (const size of [16, 24]) expect(style.work(art, size)).toBeLessThan(WORK_BUDGET);
        const d = drawCase("pixelate", KEYBOARD, { sizes: [16, 24] });
        expect(d.drawings.length).toBe(2);
        // at 48 cells too
        expect(bindStyle("pixelate", { grid: 48 }).work(art, 24)).toBeLessThan(WORK_BUDGET);
    });
});
