import { describe, expect, test } from "bun:test";
import { drawIconWith } from "../../src/draw.js";
import {
    ANIMATE_DEFAULTS,
    type AnimateSettings,
    animationWarnings,
    bindStyle,
    type DrawnIcon,
    drawIcon,
    STYLE_NAMES,
    type StyleName,
} from "../../src/index.js";
import { STYLE_GOLDEN_CASES, type StyleCase } from "../styles/cases.js";
import { casePrefix, readCase } from "../styles/helpers.js";
import { parseSvg, type SvgNode } from "../../src/svg/xml.js";
import { flattenPath } from "../../src/svg/path.js";

const BOIL: readonly StyleName[] = [
    "pen",
    "pencil",
    "brush",
    "dry-brush",
    "rough",
    "spatter",
    "stamp",
    "cut-paper",
];

function draw(
    style: StyleName,
    c: StyleCase,
    animate?: AnimateSettings,
    sizes: number[] = [16, 24],
): DrawnIcon {
    return drawIcon({
        svg: readCase(c),
        pack: c.pack,
        name: c.name,
        style: bindStyle(style, {}),
        seed: "golden",
        idPrefix: casePrefix(c),
        sizes,
        ...(animate === undefined ? {} : { animate }),
    });
}

const tree = (body: string): SvgNode => parseSvg(`<svg>${body}</svg>`);
function all(n: SvgNode, out: SvgNode[] = []): SvgNode[] {
    for (const c of n.children) {
        out.push(c);
        all(c, out);
    }
    return out;
}
const idsOf = (body: string): string[] =>
    all(tree(body)).flatMap((n) => (n.attrs.id === undefined ? [] : [n.attrs.id]));
const refsOf = (body: string): string[] =>
    [...body.matchAll(/url\(#([^)]*)\)/g)].map((m) => m[1] ?? "");

describe("animated drawings", () => {
    for (const style of STYLE_NAMES)
        test(`${style}: the rest body never changes`, () => {
            for (const c of STYLE_GOLDEN_CASES) {
                const plain = draw(style, c);
                const anim = draw(style, c, ANIMATE_DEFAULTS);
                expect(Object.hasOwn(plain, "animation")).toBe(false);
                expect(anim.drawings.map((d) => d.body)).toEqual(plain.drawings.map((d) => d.body));
                for (const d of plain.drawings) {
                    expect("animated" in d).toBe(false);
                    expect("animationDropped" in d).toBe(false);
                }
            }
        });

    for (const style of BOIL)
        test(`${style}: boil frames with their own ids, hidden until played`, () => {
            for (const c of STYLE_GOLDEN_CASES) {
                const icon = draw(style, c, ANIMATE_DEFAULTS);
                expect(icon.animation?.kind).toBe("boil");
                expect(icon.animation?.key).toBe("boil-250-1000");
                for (const d of icon.drawings) {
                    const a = d.animated ?? "";
                    expect(a.startsWith(`<g data-pi-anim="f0">${d.body}</g>`)).toBe(true);
                    const groups = tree(a).children;
                    expect(groups.map((g) => g.attrs["data-pi-anim"])).toEqual(["f0", "f1", "f2"]);
                    expect(groups.map((g) => g.attrs.opacity)).toEqual([undefined, "0", "0"]);
                    // a page's own CSS can't show a hidden frame: the inline style beats it
                    expect(groups.map((g) => g.attrs.style)).toEqual([
                        undefined,
                        "opacity:0",
                        "opacity:0",
                    ]);
                    const ids = idsOf(a);
                    expect(new Set(ids).size).toBe(ids.length);
                    for (const r of refsOf(a)) expect(ids).toContain(r);
                    for (const id of ids) expect(id.startsWith(`${d.idPrefix}-`)).toBe(true);
                }
            }
        });

    test("Pixelate doesn't animate", () => {
        const icon = draw("pixelate", STYLE_GOLDEN_CASES[0] as StyleCase, ANIMATE_DEFAULTS);
        expect(icon.animation).toBeUndefined();
        for (const d of icon.drawings) expect(d.animated).toBeUndefined();
    });

    test("strength 0: frames hold the rest geometry", () => {
        const icon = draw("pen", STYLE_GOLDEN_CASES[0] as StyleCase, { strength: 0, speed: 1 });
        for (const d of icon.drawings) {
            const [f0, f1] = tree(d.animated ?? "").children;
            // outside clip paths: a clip rect becomes a path in the frames even at strength 0
            const paths = (g: SvgNode | undefined): string[] =>
                all({
                    name: "g",
                    attrs: {},
                    children: (g?.children ?? []).map((n) =>
                        n.name === "defs"
                            ? { ...n, children: n.children.filter((k) => k.name !== "clipPath") }
                            : n,
                    ),
                })
                    .filter((n) => n.name === "path")
                    .map((n) => n.attrs.d ?? "");
            const a = paths(f0).map((p) => flattenPath(p)),
                b = paths(f1).map((p) => flattenPath(p));
            expect(b.length).toBe(a.length);
            a.forEach((subs, i) =>
                subs.forEach((s, j) =>
                    s.pts.forEach((p, k) => {
                        const q = b[i]?.[j]?.pts[k];
                        expect(q?.[0]).toBeCloseTo(p[0], 9);
                        expect(q?.[1]).toBeCloseTo(p[1], 9);
                    }),
                ),
            );
        }
    });

    test("normalized settings: one bucket, one key, one CSS, the same frames", () => {
        const c = STYLE_GOLDEN_CASES[0] as StyleCase;
        const a = draw("pen", c, { strength: 0.2501, speed: 1 });
        const b = draw("pen", c, { strength: 0.2504, speed: 1 });
        expect(a.animation).toEqual(b.animation);
        expect(a.drawings.map((d) => d.animated)).toEqual(b.drawings.map((d) => d.animated));
    });

    test("deterministic", () => {
        const c = STYLE_GOLDEN_CASES[3] as StyleCase;
        expect(draw("stamp", c, ANIMATE_DEFAULTS)).toEqual(draw("stamp", c, ANIMATE_DEFAULTS));
    });
});

describe("the animated markup budget", () => {
    test("a drawing over it drops its animation only, with a warning naming its size", () => {
        const c = STYLE_GOLDEN_CASES[0] as StyleCase;
        const full = draw("pen", c, ANIMATE_DEFAULTS);
        const [small, large] = full.drawings.map((d) => d.animated?.length ?? 0);
        expect(small).toBeLessThan(large ?? 0);
        const icon = drawIconWith(
            {
                svg: readCase(c),
                pack: c.pack,
                name: c.name,
                style: bindStyle("pen", {}),
                seed: "golden",
                idPrefix: casePrefix(c),
                sizes: [16, 24],
                animate: ANIMATE_DEFAULTS,
            },
            { markupBudget: small ?? 0 },
        );
        const [d16, d24] = icon.drawings;
        expect(d16?.animated).toBe(full.drawings[0]?.animated);
        expect(d24?.animated).toBeUndefined();
        expect(d24?.animationDropped).toContain(`${large} characters`);
        expect(d24?.body).toBe(full.drawings[1]?.body);
        expect(icon.animation?.kind).toBe("boil");
        expect(animationWarnings(icon)).toEqual([
            `${c.pack}/${c.name} at 24 px: ${d24?.animationDropped}`,
        ]);
    });
});
