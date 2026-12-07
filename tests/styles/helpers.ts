// Drawing the style cases, and the checks every style's markup passes (the conformance suite and its extremes).

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { type DrawnIcon, drawIcon } from "../../src/draw.js";
import { markupTree } from "../../src/generate/markup.js";
import { bindStyle, type StyleName } from "../../src/styles/index.js";
import { flattenPath } from "../../src/svg/path.js";
import { parseSvg, type SvgNode } from "../../src/svg/xml.js";
import { STYLE_GOLDEN_CASES, type StyleCase } from "./cases.js";

const ROOT = new URL("../../", import.meta.url);

export const readCase = (c: StyleCase): string => readFileSync(new URL(c.file, ROOT), "utf8");

export const casePrefix = (c: StyleCase): string => `pi-${c.pack}-${c.name}`;

/** The case drawn in `style` through `drawIcon`: seed `golden` unless given; `size` alone draws `sizes: [size]`. */
export function drawCase(
    style: StyleName,
    c: StyleCase,
    opts: { size?: number; settings?: unknown; seed?: string; sizes?: number[] } = {},
): DrawnIcon {
    const sizes = opts.sizes ?? (opts.size === undefined ? undefined : [opts.size]);
    return drawIcon({
        svg: readCase(c),
        pack: c.pack,
        name: c.name,
        style: bindStyle(style, opts.settings ?? {}),
        seed: opts.seed ?? "golden",
        idPrefix: casePrefix(c),
        ...(sizes === undefined ? {} : { sizes }),
    });
}

/** A drawing's body as a tree under an `svg` root. */
export const parseBody = (body: string): SvgNode => parseSvg(`<svg>${body}</svg>`);

/** Every node under `node` (itself included), depth-first; only those called `name` when given. */
export function all(node: SvgNode, name?: string): SvgNode[] {
    const out: SvgNode[] = [];
    const walk = (n: SvgNode): void => {
        if (name === undefined || n.name === name) out.push(n);
        n.children.forEach(walk);
    };
    walk(node);
    return out;
}

/** The golden table's key: `<style>/<pack>-<name>`, `@16` for the 16 px drawing. */
export const goldenKey = (style: string, c: StyleCase, size: number | undefined): string =>
    `${style}/${c.pack}-${c.name}${size === undefined ? "" : `@${size}`}`;

/** One drawing the golden table pins. */
export interface GoldenEntry {
    key: string;
    style: StyleName;
    case: StyleCase;
    size: number | undefined;
}

/** The golden table's entries of these styles: each case at no size and at 16 px. */
export const styleGoldenEntries = (styles: readonly StyleName[]): GoldenEntry[] =>
    styles.flatMap((style) =>
        STYLE_GOLDEN_CASES.flatMap((c) =>
            [undefined, 16].map((size) => ({
                key: goldenKey(style, c, size),
                style,
                case: c,
                size,
            })),
        ),
    );

/** The entry's body: the case's one drawing, or its 16 px drawing among sizes 16 and 24. */
export function drawGoldenEntry(e: GoldenEntry): string {
    if (e.size === undefined) return drawCase(e.style, e.case).drawings[0]!.body;
    return drawCase(e.style, e.case, { sizes: [16, 24] }).drawings.find((d) => d.size === e.size)!
        .body;
}

export const sha256 = (body: string): string => createHash("sha256").update(body).digest("hex");

/** The elements a style may emit, and the attributes (Global Constraints). */
export const ELEMENTS = new Set([
    "defs",
    "g",
    "path",
    "circle",
    "ellipse",
    "rect",
    "clipPath",
    "mask",
]);
export const ATTRIBUTES = new Set([
    "id",
    "d",
    "cx",
    "cy",
    "r",
    "rx",
    "ry",
    "x",
    "y",
    "width",
    "height",
    "transform",
    "fill",
    "fill-rule",
    "fill-opacity",
    "stroke",
    "stroke-width",
    "stroke-opacity",
    "stroke-linecap",
    "stroke-linejoin",
    "stroke-dasharray",
    "opacity",
    "clip-path",
    "clip-rule",
    "mask",
    "maskUnits",
]);
const SHAPES = new Set(["path", "circle", "ellipse", "rect"]);

/**
 * What is wrong with a drawing's body, as messages (none when it conforms): ids prefixed and unique, references
 * resolved, elements, attributes and paint allowed, no NaN, Infinity or undefined, something drawn, every `d` a
 * path the parser reads, and markup the React and React Native targets convert.
 */
export function bodyProblems(body: string, idPrefix: string): string[] {
    const out: string[] = [];
    for (const bad of ["NaN", "Infinity", "undefined"])
        if (body.includes(bad)) out.push(`the body contains ${bad}`);
    let root: SvgNode;
    try {
        root = parseBody(body);
    } catch (e) {
        return [...out, `the body does not parse: ${(e as Error).message}`];
    }
    const ids: string[] = [];
    let drawn = 0;
    const walk = (n: SvgNode, inDefs: boolean, inMask: boolean): void => {
        if (!ELEMENTS.has(n.name)) out.push(`element <${n.name}>`);
        if (SHAPES.has(n.name) && !inDefs) drawn++;
        for (const [name, value] of Object.entries(n.attrs)) {
            if (!ATTRIBUTES.has(name)) out.push(`attribute ${name} on <${n.name}>`);
            if (name === "id") ids.push(value);
            if (
                (name === "fill" || name === "stroke") &&
                value !== "none" &&
                value !== "currentColor" &&
                !(inMask && (value === "#fff" || value === "#000"))
            )
                out.push(`${name}="${value}" on <${n.name}>${inMask ? " in a mask" : ""}`);
            if (name === "d")
                try {
                    flattenPath(value);
                } catch (e) {
                    out.push(`d="${value.slice(0, 40)}…" does not parse: ${(e as Error).message}`);
                }
        }
        for (const c of n.children)
            walk(c, inDefs || n.name === "defs", inMask || n.name === "mask");
    };
    for (const c of root.children) walk(c, false, false);
    if (drawn === 0) out.push("nothing is drawn");
    for (const id of ids)
        if (!id.startsWith(`${idPrefix}-`)) out.push(`id "${id}" is not prefixed`);
    if (new Set(ids).size !== ids.length) out.push("ids repeat");
    for (const m of body.matchAll(/url\(#([^)]*)\)/g))
        if (!ids.includes(m[1]!)) out.push(`url(#${m[1]}) names no id in the drawing`);
    for (const mode of ["react", "react-native"] as const)
        try {
            markupTree(body, { mode, idPrefix, idVar: "id" });
        } catch (e) {
            out.push(`${mode}: ${(e as Error).message}`);
        }
    return out;
}

/** The numbers a body writes in its attributes (ids and references aside). */
export function numberCount(body: string): number {
    let n = 0;
    for (const node of all(parseBody(body)))
        for (const [name, value] of Object.entries(node.attrs))
            if (name !== "id" && !value.includes("url(#"))
                n += value.match(/-?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?/gi)?.length ?? 0;
    return n;
}
