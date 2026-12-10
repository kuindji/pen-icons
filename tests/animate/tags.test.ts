// Flicker, twinkle and flow: the parts a style tags when it draws its animated body (Tasks 4 and 5).
import { describe, expect, test } from "bun:test";
import type { Art } from "../../src/geom/types.js";
import { bindStyle, type StyleName } from "../../src/index.js";
import { mulberry32, seedOf } from "../../src/random.js";
import { importSvg } from "../../src/svg/import.js";
import { parseSvg, type SvgNode } from "../../src/svg/xml.js";
import { LAYERED_ART, STYLE_GOLDEN_CASES } from "../styles/cases.js";
import { readCase } from "../styles/helpers.js";

/** Every drawing a tagged style is checked on: the golden cases and the layered art, unsized and at 16 px. */
function drawings(style: StyleName): { rest: string; anim: string; what: string }[] {
    const s = bindStyle(style, {});
    const arts: { art: Art; what: string }[] = [
        ...STYLE_GOLDEN_CASES.map((c) => ({
            art: importSvg(readCase(c), { lineWidth: s.lineWidth }).art,
            what: `${c.pack}/${c.name}`,
        })),
        { art: LAYERED_ART, what: "layered" },
    ];
    return arts.flatMap(({ art, what }) =>
        [undefined, 16].map((size) => {
            const ctx = { seed: `tags/${what}`, size, idPrefix: "pi-t" };
            return {
                rest: s.draw(art, ctx),
                anim: s.draw(art, { ...ctx, animated: true }),
                what: `${what} at ${size ?? "no size"}`,
            };
        }),
    );
}

const all = (body: string): SvgNode[] => {
    const out: SvgNode[] = [];
    const walk = (n: SvgNode): void => {
        for (const c of n.children) {
            out.push(c);
            walk(c);
        }
    };
    walk(parseSvg(`<svg>${body}</svg>`));
    return out;
};
const subpaths = (d: string): string[] => d.split(/(?=M)/).filter((s) => s !== "");
const sorted = (xs: string[]): string[] => [...xs].sort();

describe("Neon flicker", () => {
    test("only the glow paths are tagged; nothing else changes", () => {
        for (const { rest, anim, what } of drawings("neon")) {
            expect({ what, body: anim.replaceAll(' data-pi-anim="glow"', "") }).toEqual({
                what,
                body: rest,
            });
            const paths = all(anim).filter((n) => n.name === "path" || n.name === "circle");
            for (const n of paths) {
                const glow = n.name === "path" && n.attrs["stroke-opacity"] !== undefined;
                expect({ what, tagged: n.attrs["data-pi-anim"] ?? null }).toEqual({
                    what,
                    tagged: glow ? "glow" : null,
                });
            }
            expect(rest.includes("stroke-opacity") === anim.includes('data-pi-anim="glow"')).toBe(
                true,
            );
        }
    });
});

describe("Constellation twinkle", () => {
    test("each level keeps its merged star path, tagged, with its stars split into hidden groups", () => {
        let layers = 0;
        for (const { rest, anim, what } of drawings("constellation")) {
            const restStars = all(rest).filter(
                (n) =>
                    n.attrs.fill === "currentColor" &&
                    n.attrs["fill-opacity"] === undefined &&
                    n.name === "path",
            );
            const nodes = all(anim);
            const merged = nodes.filter((n) => n.attrs["data-pi-anim"] === "stars");
            expect({ what, n: merged.length }).toEqual({ what, n: restStars.length });
            merged.forEach((m, i) => {
                expect(m.attrs.d).toBe(restStars[i]?.attrs.d);
                // the groups right after it, in the same parent
                const at = nodes.indexOf(m);
                const groups: SvgNode[] = [];
                for (
                    let j = at + 1;
                    j < nodes.length && /^tw\d$/.test(nodes[j]?.attrs["data-pi-anim"] ?? "");
                    j++
                )
                    groups.push(nodes[j] as SvgNode);
                expect(groups.length).toBeGreaterThan(0);
                for (const g of groups) {
                    expect(g.attrs.opacity).toBe("0");
                    expect(g.attrs.style).toBe("opacity:0");
                    expect(g.attrs.fill).toBe("currentColor");
                }
                expect(sorted(groups.flatMap((g) => subpaths(g.attrs.d ?? "")))).toEqual(
                    sorted(subpaths(m.attrs.d ?? "")),
                );
            });
            if (what.startsWith("layered")) layers = Math.max(layers, merged.length);
            // without the tags and the groups, the animated body is the rest body
            const stripped = anim
                .replaceAll(' data-pi-anim="stars"', "")
                .replace(
                    /<path d="[^"]*" fill="currentColor" stroke="none" opacity="0" style="opacity:0" data-pi-anim="tw\d"\/>/g,
                    "",
                );
            expect({ what, body: stripped }).toEqual({ what, body: rest });
        }
        // the layered art draws stars on two levels (its `over` dot)
        expect(layers).toBe(2);
    });
});

describe("Wind flow", () => {
    test("each streak path keeps its merged path, tagged, with its streaks split into hidden groups", () => {
        let tagged = 0;
        for (const { rest, anim, what } of drawings("wind")) {
            const restStreaks = all(rest).filter(
                (n) =>
                    n.name === "path" &&
                    n.attrs["stroke-width"] !== undefined &&
                    /[hvl]/.test(n.attrs.d ?? ""),
            );
            const nodes = all(anim);
            const merged = nodes.filter((n) => n.attrs["data-pi-anim"] === "streaks");
            merged.forEach((m, i) => {
                tagged++;
                expect(m.attrs.d).toBe(restStreaks[i]?.attrs.d);
                const at = nodes.indexOf(m);
                const groups: SvgNode[] = [];
                for (
                    let j = at + 1;
                    j < nodes.length && /^flow\d$/.test(nodes[j]?.attrs["data-pi-anim"] ?? "");
                    j++
                )
                    groups.push(nodes[j] as SvgNode);
                expect(groups.length).toBeGreaterThan(0);
                for (const g of groups) {
                    expect(g.attrs.opacity).toBe("0");
                    expect(g.attrs.style).toBe("opacity:0");
                    expect(g.attrs["stroke-width"]).toBe(m.attrs["stroke-width"]);
                    expect(g.attrs["stroke-opacity"]).toBe(m.attrs["stroke-opacity"]);
                }
                expect(sorted(groups.flatMap((g) => subpaths(g.attrs.d ?? "")))).toEqual(
                    sorted(subpaths(m.attrs.d ?? "")),
                );
            });
            // the streaks sit in the butt-capped group, so a dash never paints past a streak's own ends
            const root = parseSvg(`<svg>${anim}</svg>`);
            const capped = (n: SvgNode, butt: boolean): void => {
                const here =
                    n.attrs["stroke-linecap"] === undefined
                        ? butt
                        : n.attrs["stroke-linecap"] === "butt";
                if (/^flow\d$/.test(n.attrs["data-pi-anim"] ?? ""))
                    expect({ what, butt: here }).toEqual({ what, butt: true });
                for (const k of n.children) capped(k, here);
            };
            capped(root, false);
            const stripped = anim
                .replaceAll(' data-pi-anim="streaks"', "")
                .replace(
                    /<path d="[^"]*" stroke-width="[^"]*"( stroke-opacity="[^"]*")? opacity="0" style="opacity:0" data-pi-anim="flow\d"\/>/g,
                    "",
                );
            expect({ what, body: stripped }).toEqual({ what, body: rest });
        }
        expect(tagged).toBeGreaterThan(0);
    });
});

describe("phase groups follow their own seeded sequence, in emission order", () => {
    /** Each tagged merged path's subpaths dealt into `n` groups by the `<seed>/<name>` PRNG, level after level. */
    function expectedGroups(anim: string, tag: string, n: number, seed: string): string[][] {
        const rnd = mulberry32(seedOf(seed));
        return all(anim)
            .filter((m) => m.attrs["data-pi-anim"] === tag)
            .map((m) => {
                const groups: string[] = new Array<string>(n).fill("");
                for (const s of subpaths(m.attrs.d ?? "")) groups[Math.floor(rnd() * n)] += s;
                return groups;
            });
    }
    /** The phase paths after each merged path: group index → d ("" when omitted). */
    function actualGroups(anim: string, tag: string, prefix: string, n: number): string[][] {
        const nodes = all(anim);
        return nodes
            .filter((m) => m.attrs["data-pi-anim"] === tag)
            .map((m) => {
                const groups: string[] = new Array<string>(n).fill("");
                for (let j = nodes.indexOf(m) + 1; j < nodes.length; j++) {
                    const t = nodes[j]?.attrs["data-pi-anim"] ?? "";
                    if (!t.startsWith(prefix)) break;
                    groups[Number(t.slice(prefix.length))] = nodes[j]?.attrs.d ?? "";
                }
                return groups;
            });
    }
    for (const [style, tag, prefix, n, name] of [
        ["constellation", "stars", "tw", 4, "twinkle"],
        ["wind", "streaks", "flow", 3, "flow"],
    ] as const)
        test(style, () => {
            let checked = 0;
            for (const d of drawings(style)) {
                const what = d.what.replace(/ at .*$/, "");
                const groups = expectedGroups(d.anim, tag, n, `tags/${what}/${name}`);
                checked += groups.length;
                expect({ what: d.what, groups: actualGroups(d.anim, tag, prefix, n) }).toEqual({
                    what: d.what,
                    groups,
                });
            }
            expect(checked).toBeGreaterThan(0);
        });
});
