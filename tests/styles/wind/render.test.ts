import { describe, expect, test } from "bun:test";
import { drawIcon, WORK_BUDGET } from "../../../src/draw.js";
import type { P } from "../../../src/geom/types.js";
import { bindStyle } from "../../../src/styles/index.js";
import { inkCoverage } from "../../../src/styles/shared/coverage.js";
import { scaleArt } from "../../../src/styles/shared/plain.js";
import { SHIFT, windBody } from "../../../src/styles/wind/render.js";
import { WIND_DEFAULTS, windForSize } from "../../../src/styles/wind/style.js";
import { importSvg } from "../../../src/svg/import.js";
import type { SvgNode } from "../../../src/svg/xml.js";
import { LAYERED_ART, TABLER_FILLED_HEART, type StyleCase } from "../cases.js";
import { all, drawCase, parseBody, readCase } from "../helpers.js";

const lucide = (name: string): StyleCase => ({
    pack: "lucide",
    name,
    file: `node_modules/lucide-static/icons/${name}.svg`,
});
const MINUS = lucide("minus");
const SETTINGS = lucide("settings");
const RING: StyleCase = { pack: "custom", name: "ring", file: "tests/fixtures/custom/ring.svg" };
const KEYBOARD: StyleCase = {
    pack: "tabler-filled",
    name: "keyboard",
    file: "node_modules/@tabler/icons/icons/filled/keyboard.svg",
};
const drawn = (c: StyleCase, opts: { settings?: object; size?: number } = {}): SvgNode =>
    parseBody(drawCase("wind", c, opts).drawings[0]!.body);
const artOf = (c: StyleCase) => importSvg(readCase(c), { lineWidth: WIND_DEFAULTS.width }).art;

const numbers = (s: string): number[] =>
    [...s.matchAll(/-?(\d+\.?\d*|\.\d+)/g)].map((m) => Number(m[0]));

/** The streaks group: the one with butt caps. */
const streakGroup = (n: SvgNode): SvgNode | undefined =>
    all(n, "g").find((g) => g.attrs["stroke-linecap"] === "butt");

/** Every streak as its start and its step: `M x y` then `h dx`, `v dy` or `l dx dy`. */
function streaks(n: SvgNode): { from: P; by: P; width: number; opacity: number }[] {
    const g = streakGroup(n);
    if (g === undefined) return [];
    const out: { from: P; by: P; width: number; opacity: number }[] = [];
    for (const p of all(g, "path")) {
        const width = Number(p.attrs["stroke-width"]),
            opacity = Number(p.attrs["stroke-opacity"] ?? "1");
        for (const m of p.attrs.d!.matchAll(/M([^Mhvl]+)([hvl])([^M]+)/g)) {
            const [x, y] = numbers(m[1]!),
                step = numbers(m[3]!);
            const by: P =
                m[2] === "h" ? [step[0]!, 0] : m[2] === "v" ? [0, step[0]!] : [step[0]!, step[1]!];
            out.push({ from: [x!, y!], by, width, opacity });
        }
    }
    return out;
}

describe("wind streaks", () => {
    test("lucide minus at direction 0: every streak starts past the line's right end and runs right", () => {
        const s = streaks(drawn(MINUS));
        expect(s.length).toBeGreaterThan(0);
        // the line ends at x 19, scaled 0.84 about 12 and moved 1.5 left
        const end = 12 + 7 * 0.84 - SHIFT;
        for (const { from, by } of s) {
            expect(from[0]).toBeGreaterThanOrEqual(end - 0.3);
            expect(by[0]).toBeGreaterThan(0);
            expect(by[1]).toBe(0);
        }
    });
    test("direction 180: every streak runs left; 90: down", () => {
        const left = streaks(drawn(MINUS, { settings: { direction: 180 } }));
        expect(left.length).toBeGreaterThan(0);
        for (const { by } of left) {
            expect(by[0]).toBeLessThan(0);
            expect(Math.abs(by[1])).toBeLessThan(0.02);
        }
        const down = streaks(drawn(lucide("chevron-right"), { settings: { direction: 90 } }));
        expect(down.length).toBeGreaterThan(0);
        for (const { by } of down) {
            expect(by[1]).toBeGreaterThan(0);
            expect(Math.abs(by[0])).toBeLessThan(0.02);
        }
    });
    test("a diagonal wind runs along its direction", () => {
        const s = streaks(drawn(SETTINGS, { settings: { direction: 45 } }));
        expect(s.length).toBeGreaterThan(0);
        for (const { by } of s) expect(by[0]).toBeCloseTo(by[1], 1);
    });
    test("density 0: no streak path", () => {
        const n = drawn(SETTINGS, { settings: { streaks: { density: 0 } } });
        expect(streakGroup(n)).toBeUndefined();
    });
    test("streaks keep off the ink they run toward, and stay in the box", () => {
        const p = windForSize(WIND_DEFAULTS, undefined);
        const placed = scaleArt(artOf(SETTINGS), p.scale, [-SHIFT, 0]);
        const ink = inkCoverage(placed, p.width * p.scale);
        const s = streaks(drawn(SETTINGS));
        expect(s.length).toBeGreaterThan(20);
        for (const { from, by } of s) {
            const end: P = [from[0] + by[0], from[1] + by[1]];
            expect(ink(end)).toBe(false);
            expect(end[0]).toBeLessThanOrEqual(24.01);
        }
    });
    test("widths: three levels of the spacing; opacities tenths around the mean", () => {
        const s = streaks(drawn(SETTINGS));
        const widths = new Set(s.map((x) => x.width));
        for (const w of widths) expect([0.25, 0.32, 0.41]).toContain(w);
        for (const { opacity } of s) {
            expect(Math.round(opacity * 10) / 10).toBe(opacity);
            expect(opacity).toBeGreaterThanOrEqual(0.3);
            expect(opacity).toBeLessThanOrEqual(0.9);
        }
        // one path per width and opacity
        const g = streakGroup(drawn(SETTINGS))!;
        const keys = all(g, "path").map(
            (p) => `${p.attrs["stroke-width"]} ${p.attrs["stroke-opacity"]}`,
        );
        expect(new Set(keys).size).toBe(keys.length);
        expect(keys.length).toBeLessThanOrEqual(33);
    });
    test("16 px: streaks start apart from the ink, none shorter than 1.8, none toward other ink", () => {
        const p = windForSize(WIND_DEFAULTS, 16);
        const placed = scaleArt(artOf(SETTINGS), p.scale, [-SHIFT, 0]);
        const ink = inkCoverage(placed, p.width * p.scale);
        const s = streaks(drawn(SETTINGS, { size: 16 }));
        expect(s.length).toBeGreaterThan(0);
        for (const { from, by } of s) {
            expect(ink(from)).toBe(false);
            expect(by[0]).toBeGreaterThanOrEqual(1.79);
            // nothing inked from its start to the box's edge
            for (let x = from[0]; x <= 24; x += 0.1) expect(ink([x, from[1]])).toBe(false);
        }
    });
    test("the seed changes the streaks, not the icon", () => {
        const a = drawCase("wind", SETTINGS).drawings[0]!.body;
        const b = drawCase("wind", SETTINGS, { seed: "other" }).drawings[0]!.body;
        expect(b).not.toBe(a);
        const icon = (body: string) =>
            all(parseBody(body), "g").find((g) => g.attrs["stroke-linecap"] === "round");
        expect(JSON.stringify(icon(b))).toBe(JSON.stringify(icon(a)));
    });
});

/** The streak's butt-capped rectangle: points along both edges and its centre, every 0.1. */
function footprint(from: P, by: P, width: number): { edge: P[][]; corners: P[] } {
    const len = Math.hypot(by[0], by[1]);
    const u: P = [by[0] / len, by[1] / len],
        v: P = [-u[1], u[0]];
    const edge = [-1, 1].map((side) => {
        const out: P[] = [];
        for (let t = 0; t <= len + 1e-9; t += 0.1)
            out.push([
                from[0] + t * u[0] + (side * width * v[0]) / 2,
                from[1] + t * u[1] + (side * width * v[1]) / 2,
            ]);
        return out;
    });
    const corners = edge.flatMap((e) => [e[0]!, e[e.length - 1]!]);
    return { edge, corners };
}

describe("wind review", () => {
    test("16 px, any direction: no part of a streak touches ink", () => {
        for (const direction of [0, 30, 60, 135, 200, 290]) {
            const p = windForSize({ ...WIND_DEFAULTS, direction }, 16);
            const a = p.direction * (Math.PI / 180);
            for (const c of [MINUS, SETTINGS, TABLER_FILLED_HEART]) {
                const placed = scaleArt(artOf(c), p.scale, [
                    -SHIFT * Math.cos(a),
                    -SHIFT * Math.sin(a),
                ]);
                const ink = inkCoverage(placed, p.width * p.scale);
                const s = streaks(drawn(c, { size: 16, settings: { direction } }));
                for (const { from, by, width } of s)
                    for (const e of footprint(from, by, width).edge)
                        for (const q of e) expect(ink(q)).toBe(false);
            }
        }
    });
    test("full size: past the ink it starts in, neither edge of a streak meets ink", () => {
        const p = windForSize(WIND_DEFAULTS, undefined);
        const placed = scaleArt(artOf(SETTINGS), p.scale, [-SHIFT, 0]);
        const ink = inkCoverage(placed, p.width * p.scale);
        const s = streaks(drawn(SETTINGS));
        expect(s.length).toBeGreaterThan(20);
        for (const { from, by, width } of s)
            for (const e of footprint(from, by, width).edge) {
                let k = 0;
                while (k < e.length && ink(e[k]!)) k++;
                for (; k < e.length; k++) expect(ink(e[k]!)).toBe(false);
            }
    });
    test("a streak's butt end stays in the box; none is written shorter than the shortest", () => {
        for (const [c, size, settings] of [
            [SETTINGS, 16, { direction: 60 }],
            [SETTINGS, undefined, { direction: 60, streaks: { density: 1, length: 12 } }],
            [MINUS, 16, { direction: 45, streaks: { density: 1, length: 9.194 } }],
        ] as const) {
            const s = streaks(drawn(c, { size, settings }));
            expect(s.length).toBeGreaterThan(0);
            const shortest = windForSize(WIND_DEFAULTS, size).shortest;
            for (const { from, by, width } of s) {
                for (const [x, y] of footprint(from, by, width).corners) {
                    expect(x).toBeGreaterThanOrEqual(-0.02);
                    expect(x).toBeLessThanOrEqual(24.02);
                    expect(y).toBeGreaterThanOrEqual(-0.02);
                    expect(y).toBeLessThanOrEqual(24.02);
                }
                expect(Math.hypot(by[0], by[1])).toBeGreaterThanOrEqual(shortest);
            }
        }
    });
    test("a streak whose edges leave it no room is not drawn backward", () => {
        // the second rect sits by the first's trailing edge, so an edge's room ends before the streak starts
        const svg =
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">' +
            '<rect x="5.5" y="10.8" width="6" height=".4" fill="currentColor"/>' +
            '<rect x="11.65" y="11.4" width=".8" height=".65" fill="currentColor"/></svg>';
        const d = drawIcon({
            svg,
            pack: "custom",
            name: "wind",
            style: bindStyle("wind", { scale: 1, streaks: { spacing: 2, density: 1 } }),
            seed: "test",
            idPrefix: "w",
            sizes: [24],
        });
        const s = streaks(parseBody(d.drawings[0]!.body));
        for (const { by } of s) expect(by[0]).toBeGreaterThan(0);
    });
    test("direction 360 draws as 0, 270 as straight up", () => {
        const body = (direction: number) =>
            drawCase("wind", SETTINGS, { settings: { direction } }).drawings[0]!.body;
        expect(body(360)).toBe(body(0));
        for (const { by } of streaks(parseBody(body(270)))) {
            expect(by[0]).toBe(0);
            expect(by[1]).toBeLessThan(0);
        }
    });
    test("a clear region's mask is straight segments, as the coverage reads it", () => {
        const b = bindStyle("wind", {}).draw(LAYERED_ART, {
            seed: "s",
            size: undefined,
            idPrefix: "p",
        });
        const mask = all(parseBody(b), "mask")[0]!;
        const d = all(mask, "path")
            .map((p) => p.attrs.d!)
            .join("");
        expect(d).not.toMatch(/[Cc]/);
        expect(d).toMatch(/^M[^M]*l/);
    });
});

describe("wind plain icon", () => {
    test("scale 1: the plain icon's points are the art's, moved 1.5 upwind", () => {
        const n = drawn(MINUS, { settings: { scale: 1, streaks: { density: 0 } } });
        const paths = all(n, "path");
        expect(paths.length).toBe(1);
        // lucide minus is M5 12h14
        expect(paths[0]!.attrs.d).toBe("M3.5 12l14 0");
        expect(paths[0]!.attrs["stroke-width"]).toBe("1.8");
    });
    test("scaled: the stroke width scales with the icon", () => {
        const n = drawn(MINUS, { settings: { streaks: { density: 0 } } });
        expect(all(n, "path")[0]!.attrs["stroke-width"]).toBe("1.51");
    });
    test("tabler filled heart: a solid even-odd fill, and streaks", () => {
        const n = drawn(TABLER_FILLED_HEART);
        const solids = all(n, "path").filter(
            (p) => p.attrs.fill === "currentColor" && p.attrs["fill-rule"] === "evenodd",
        );
        expect(solids.length).toBe(1);
        expect(streaks(n).length).toBeGreaterThan(0);
    });
    test("custom ring keeps its hole: two rings in one even-odd path, no streak in the hole at 16 px", () => {
        const n = drawn(RING);
        const solid = all(n, "path").find((p) => p.attrs["fill-rule"] === "evenodd");
        expect(solid!.attrs.fill).toBe("currentColor");
        expect(solid!.attrs.d!.match(/M/g)!.length).toBe(2);
        for (const { from } of streaks(drawn(RING, { size: 16 })))
            expect(Math.abs(from[0] - (12 - SHIFT)) + Math.abs(from[1] - 12)).toBeGreaterThan(2);
    });
    test("LAYERED_ART: the clear region through a mask, the over level on top", () => {
        const b = bindStyle("wind", {}).draw(LAYERED_ART, {
            seed: "s",
            size: undefined,
            idPrefix: "p",
        });
        const n = parseBody(b);
        expect(all(n, "mask").length).toBe(1);
        expect(all(n, "mask")[0]!.attrs.id).toBe("p-k0");
        expect(all(n, "g").some((g) => g.attrs.mask === "url(#p-k0)")).toBe(true);
    });
    test("windBody draws nothing but its plain group for an empty art", () => {
        const b = windBody(
            {},
            { seed: "s", idPrefix: "p", p: windForSize(WIND_DEFAULTS, undefined) },
        );
        expect(parseBody(b).children.map((c) => c.name)).toEqual(["g"]);
    });
});

describe("wind budget", () => {
    test("tabler filled keyboard at defaults, sizes 16 and 24, draws", () => {
        const style = bindStyle("wind", {});
        const art = importSvg(readCase(KEYBOARD), { lineWidth: style.lineWidth }).art;
        for (const size of [16, 24]) expect(style.work(art, size)).toBeLessThan(WORK_BUDGET);
        const d = drawIcon({
            svg: readCase(KEYBOARD),
            pack: KEYBOARD.pack,
            name: KEYBOARD.name,
            style,
            seed: "s",
            idPrefix: "k",
            sizes: [16, 24],
        });
        expect(d.drawings.length).toBe(2);
    });
});
