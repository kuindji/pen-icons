import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { ConfigError } from "../src/config/errors.js";
import {
    type DrawRequest,
    drawIcon,
    MARKUP_BUDGET,
    reprefixIds,
    svgDocument,
    validateSizes,
    WORK_BUDGET,
} from "../src/draw.js";
import { SvgError } from "../src/svg/errors.js";
import { importSvg } from "../src/svg/import.js";
import { type BoundStyle, bindStyle } from "../src/styles/index.js";
import { penWork } from "../src/styles/pen/render.js";
import { PEN_DEFAULTS, penForSize } from "../src/styles/pen/style.js";

const ICONS = new URL("../node_modules/", import.meta.url);
const lucide = (name: string): string =>
    readFileSync(new URL(`lucide-static/icons/${name}.svg`, ICONS), "utf8");

const request = (over: Partial<DrawRequest> = {}): DrawRequest => ({
    svg: lucide("calendar"),
    pack: "lucide",
    name: "calendar",
    style: bindStyle("pen", {}),
    seed: "s",
    idPrefix: "p",
    ...over,
});

function thrown(f: () => unknown): unknown {
    try {
        f();
    } catch (e) {
        return e;
    }
    throw new Error("expected a throw");
}
const tooComplex = (f: () => unknown): void => {
    const e = thrown(f);
    expect(e).toBeInstanceOf(SvgError);
    expect((e as SvgError).code).toBe("too-complex");
};

const ids = (body: string): string[] => [...body.matchAll(/\sid="([^"]*)"/g)].map((m) => m[1]!);

describe("drawIcon", () => {
    test("deterministic; the seed changes the drawing", () => {
        const a = drawIcon(request());
        expect(drawIcon(request())).toEqual(a);
        expect(a.pack).toBe("lucide");
        expect(a.name).toBe("calendar");
        expect(a.drawings.length).toBe(1);
        expect(a.drawings[0]!.size).toBeUndefined();
        expect(a.drawings[0]!.idPrefix).toBe("p");
        expect(drawIcon(request({ seed: "t" })).drawings[0]!.body).not.toBe(a.drawings[0]!.body);
    });

    test("sizes are drawn ascending with their own id prefixes", () => {
        const icon = drawIcon(request({ sizes: [24, 16] }));
        expect(icon.drawings.map((d) => d.size)).toEqual([16, 24]);
        expect(icon.drawings.map((d) => d.idPrefix)).toEqual(["p-16", "p-24"]);
        const [small, large] = icon.drawings;
        expect(ids(small!.body).length).toBeGreaterThan(0);
        for (const id of ids(small!.body)) expect(id.startsWith("p-16-")).toBe(true);
        for (const id of ids(large!.body)) expect(id.startsWith("p-24-")).toBe(true);
    });

    test("an override reaches the importer", () => {
        expect(drawIcon(request()).drawings[0]!.body).toContain("<clipPath");
        expect(drawIcon(request({ hatch: "none" })).drawings[0]!.body).not.toContain("<clipPath");
    });

    test("bad sizes are config errors", () => {
        const e = thrown(() => drawIcon(request({ sizes: [] })));
        expect(e).toBeInstanceOf(ConfigError);
        expect((e as ConfigError).path).toBe("sizes");
    });

    test("too much outline work is refused", () => {
        // 20 zig-zags of 900 points between y = -48 and y = 72: under the point limit, far over the work budget
        const lines: string[] = [];
        for (let l = 0; l < 20; l++) {
            const pts: string[] = [];
            for (let i = 0; i < 900; i++) pts.push(`${-48 + (i % 120)} ${i % 2 ? 72 : -48}`);
            lines.push(`<polyline points="${pts.join(" ")}" fill="none" stroke="#000"/>`);
        }
        const svg = `<svg viewBox="0 0 24 24">${lines.join("")}</svg>`;
        tooComplex(() => drawIcon(request({ svg, pack: "custom", name: "zigzag" })));
    });

    test("hatch work counts toward the budget", () => {
        const squares: string[] = [];
        for (let i = 0; i < 60; i++) {
            const x = -48 + (i % 8) * 3,
                y = -48 + Math.floor(i / 8) * 3;
            squares.push(`<path d="M${x} ${y}h48v48h-48Z" fill="#000"/>`);
        }
        const svg = `<svg viewBox="0 0 24 24">${squares.join("")}</svg>`;
        const req = (coverage: number): DrawRequest =>
            request({
                svg,
                pack: "custom",
                name: "squares",
                style: bindStyle("pen", { hatch: { spacing: 0.5, coverage } }),
            });
        // refused on the work estimate, before anything is drawn
        tooComplex(() => drawIcon(req(0.55)));
        expect((thrown(() => drawIcon(req(0.55))) as Error).message).toContain("points");
        // without hatching the work is within budget (the drawing itself is over the markup budget)
        const { art } = importSvg(svg, { lineWidth: 1.75 });
        expect(req(0).style.work(art, undefined)).toBeLessThanOrEqual(WORK_BUDGET);
        expect((thrown(() => drawIcon(req(0))) as Error).message).toContain("characters");
    });
});

describe("penWork", () => {
    test("Lucide calendar: within 10 % of the drawn points", () => {
        const pen = penForSize(PEN_DEFAULTS, undefined);
        const { art } = importSvg(lucide("calendar"), { lineWidth: 1.75 });
        const body = drawIcon(request()).drawings[0]!.body;
        const drawn = body.replace(/<clipPath[\s\S]*?<\/clipPath>/g, "");
        const points = (drawn.match(/[MC]/g) ?? []).length;
        const work = penWork(art, pen);
        expect(Math.abs(work - points) / points).toBeLessThan(0.1);
    });
});

test("penWork of a hatched body with no spacing is unbounded, without looping", () => {
    const pen = penForSize(PEN_DEFAULTS, undefined);
    const { art } = importSvg(lucide("calendar"), { lineWidth: 1.75 });
    expect(penWork(art, { ...pen, hatch: { ...pen.hatch, sp: 0 } })).toBe(Infinity);
});

test("penWork counts hatch lines as the renderer's loop does", () => {
    // angle 0, spacing 0.6 over a 7.5 box: closed-form counting gives 12 lines, the accumulated loop draws 13
    const pen = penForSize(PEN_DEFAULTS, undefined);
    const hatchPen = { ...pen, second: 0, hatch: { ...pen.hatch, angle: 0, sp: 0.6 } };
    const { art } = importSvg(
        `<svg viewBox="0 0 24 24"><rect x="2" y="1" width="20" height="7.5"/></svg>`,
        { lineWidth: 1.75 },
    );
    const outline = penWork(art, { ...hatchPen, hatch: { ...hatchPen.hatch, frac: 0 } });
    const lines = (penWork(art, hatchPen) - outline) / (Math.round(22 / 1.4) + 1);
    expect(lines).toBe(13);
});

describe("validateSizes", () => {
    test("normalises and checks", () => {
        expect(validateSizes(undefined)).toBeUndefined();
        expect(validateSizes([24, 16, 24])).toEqual([16, 24]);
        const path = (raw: unknown): string =>
            (thrown(() => validateSizes(raw)) as ConfigError).path;
        expect(path([])).toBe("sizes");
        expect(path(16)).toBe("sizes");
        expect(path([16, 7])).toBe("sizes.1");
        expect(path([16.5])).toBe("sizes.0");
        expect(path([300])).toBe("sizes.0");
        expect(path(["16"])).toBe("sizes.0");
        // eslint-disable-next-line no-sparse-arrays
        expect(path([, 16])).toBe("sizes.0");
        const inherited: unknown[] = [, 16];
        Object.setPrototypeOf(inherited, Object.assign(Object.create(Array.prototype), { 0: 24 }));
        expect(path(inherited)).toBe("sizes.0");
    });
});

describe("markup helpers", () => {
    test("svgDocument wraps a body in the 24 box", () => {
        expect(svgDocument("<g/>")).toBe(
            '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><g/></svg>',
        );
    });

    test("reprefixIds moves every id and reference", () => {
        const body = drawIcon(request()).drawings[0]!.body;
        const before = ids(body);
        expect(before.length).toBeGreaterThan(0);
        const moved = reprefixIds(body, "p", "q");
        expect(moved).not.toMatch(/id="p-/);
        expect(moved).not.toMatch(/url\(#p-/);
        expect(ids(moved).length).toBe(before.length);
        for (const id of ids(moved)) expect(id.startsWith("q-")).toBe(true);
        expect(reprefixIds(moved, "q", "p")).toBe(body);
        expect(reprefixIds('<clipPath id="p-h0"/><g clip-path="url(#p-h0)"/>', "p", "q$1")).toBe(
            '<clipPath id="q$1-h0"/><g clip-path="url(#q$1-h0)"/>',
        );
    });
});

describe("the markup budget", () => {
    /** A style that draws `k` characters for 1 point of work. */
    const sized = (k: number): BoundStyle => ({
        name: "pen",
        settings: {},
        animation: null,
        lineWidth: 1.75,
        draw: () => "x".repeat(k),
        work: () => 1,
    });
    test("a body of exactly the budget draws", () => {
        const icon = drawIcon(request({ style: sized(MARKUP_BUDGET) }));
        expect(icon.drawings[0]!.body.length).toBe(MARKUP_BUDGET);
    });
    test("one character over fails the icon as too complex", () => {
        const e = thrown(() => drawIcon(request({ style: sized(MARKUP_BUDGET + 1) })));
        expect(e).toBeInstanceOf(SvgError);
        expect((e as SvgError).code).toBe("too-complex");
        expect((e as SvgError).message).toContain("262144");
        expect((e as SvgError).message).not.toContain(" px");
    });
    test("with sizes, the message names the size", () => {
        const e = thrown(() =>
            drawIcon(request({ style: sized(MARKUP_BUDGET + 1), sizes: [16, 24] })),
        );
        expect((e as SvgError).code).toBe("too-complex");
        expect((e as SvgError).message).toContain("at 16 px");
    });
});

describe("work reporting", () => {
    test("onWork is called once per drawing, in order, with positive work", () => {
        const calls: [number | undefined, number][] = [];
        const icon = drawIcon(
            request({ sizes: [24, 16], onWork: (size, work) => calls.push([size, work]) }),
        );
        expect(calls.map(([size]) => size)).toEqual(icon.drawings.map((d) => d.size));
        expect(calls.map(([size]) => size)).toEqual([16, 24]);
        for (const [, work] of calls) expect(work).toBeGreaterThan(0);
        const unsized: (number | undefined)[] = [];
        drawIcon(request({ onWork: (size) => unsized.push(size) }));
        expect(unsized).toEqual([undefined]);
    });

    test("an icon over the budget reports its work before it is refused", () => {
        const lines: string[] = [];
        for (let l = 0; l < 20; l++) {
            const pts: string[] = [];
            for (let i = 0; i < 900; i++) pts.push(`${-48 + (i % 120)} ${i % 2 ? 72 : -48}`);
            lines.push(`<polyline points="${pts.join(" ")}" fill="none" stroke="#000"/>`);
        }
        const svg = `<svg viewBox="0 0 24 24">${lines.join("")}</svg>`;
        const works: number[] = [];
        tooComplex(() =>
            drawIcon(
                request({ svg, pack: "custom", name: "zigzag", onWork: (_s, w) => works.push(w) }),
            ),
        );
        expect(works.length).toBe(1);
        expect(works[0]).toBeGreaterThan(WORK_BUDGET);
    });
});
