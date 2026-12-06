// SVG text to a plain element tree. Entities stay off in the parser; attribute values are decoded here, once.

import { XMLParser, XMLValidator } from "fast-xml-parser";
import { SvgError } from "./errors.js";

export interface SvgNode {
    name: string;
    attrs: Readonly<Record<string, string>>;
    children: SvgNode[];
}

const ATTRS = ":@";
const PREDEFINED: ReadonlyMap<string, string> = new Map([
    ["lt", "<"],
    ["gt", ">"],
    ["amp", "&"],
    ["quot", '"'],
    ["apos", "'"],
]);

const parser = new XMLParser({
    processEntities: false,
    preserveOrder: true,
    ignoreAttributes: false,
    attributeNamePrefix: "",
});

function decodeRef(ref: string): string {
    const named = PREDEFINED.get(ref);
    if (named !== undefined) return named;
    const m = /^#(?:x([0-9a-fA-F]+)|([0-9]+))$/.exec(ref);
    if (m) {
        const cp = m[1] !== undefined ? parseInt(m[1], 16) : parseInt(m[2] ?? "", 10);
        const valid =
            cp === 0x9 ||
            cp === 0xa ||
            cp === 0xd ||
            (cp >= 0x20 && cp <= 0xd7ff) ||
            (cp >= 0xe000 && cp <= 0xfffd) ||
            (cp >= 0x10000 && cp <= 0x10ffff);
        if (valid) return String.fromCodePoint(cp);
    }
    throw new SvgError("malformed", `unsupported character reference "&${ref};"`);
}

function decodeValue(raw: string): string {
    if (!raw.includes("&")) return raw;
    let out = "";
    let i = 0;
    while (i < raw.length) {
        const amp = raw.indexOf("&", i);
        if (amp < 0) {
            out += raw.slice(i);
            break;
        }
        const semi = raw.indexOf(";", amp);
        if (semi < 0) throw new SvgError("malformed", `a bare "&" in an attribute value`);
        out += raw.slice(i, amp) + decodeRef(raw.slice(amp + 1, semi));
        i = semi + 1;
    }
    return out;
}

/**
 * Checks what lies outside the root element, which the parser drops unseen: the prolog may hold only whitespace,
 * the XML declaration, processing instructions, comments and a DOCTYPE without an internal subset; the epilog
 * only whitespace, comments and processing instructions. Runs after validation, in one pass each way.
 */
function checkOutsideRoot(text: string): void {
    let i = 0;
    for (;;) {
        while (i < text.length && /[\s\uFEFF]/.test(text.charAt(i))) i++;
        if (text.startsWith("<?", i)) {
            const end = text.indexOf("?>", i + 2);
            if (end < 0) break;
            i = end + 2;
        } else if (text.startsWith("<!--", i)) {
            const end = text.indexOf("-->", i + 4);
            if (end < 0) break;
            i = end + 3;
        } else if (text.slice(i, i + 9).toUpperCase() === "<!DOCTYPE") {
            let j = i + 9,
                quote = "";
            for (; j < text.length; j++) {
                const c = text.charAt(j);
                if (quote) {
                    if (c === quote) quote = "";
                } else if (c === '"' || c === "'") quote = c;
                else if (c === "[")
                    throw new SvgError(
                        "malformed",
                        "a DOCTYPE with an internal subset is not supported",
                    );
                else if (c === ">") break;
            }
            i = j + 1;
        } else {
            if (text.charAt(i) !== "<")
                throw new SvgError("malformed", "text before the root element");
            break;
        }
    }
    let end = text.length;
    for (;;) {
        while (end > 0 && /\s/.test(text.charAt(end - 1))) end--;
        const tail = text.slice(0, end);
        if (tail.endsWith("-->")) end = tail.lastIndexOf("<!--");
        else if (tail.endsWith("?>")) end = tail.lastIndexOf("<?");
        else break;
        if (end < 0) throw new SvgError("malformed", "text after the root element");
    }
    if (text.charAt(end - 1) !== ">")
        throw new SvgError("malformed", "text after the root element");
}

function isRecord(v: unknown): v is Record<string, unknown> {
    return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** The element name of one ordered entry, or undefined for text, comments and processing instructions. */
function elementName(entry: Record<string, unknown>): string | undefined {
    for (const key of Object.keys(entry)) {
        if (key === ATTRS || key.startsWith("#") || key.startsWith("?") || key.startsWith("!"))
            continue;
        return key;
    }
    return undefined;
}

function toNode(entry: Record<string, unknown>, name: string): SvgNode {
    const attrs: Record<string, string> = Object.create(null) as Record<string, string>;
    const rawAttrs = entry[ATTRS];
    if (isRecord(rawAttrs)) {
        for (const [k, v] of Object.entries(rawAttrs)) {
            if (typeof v !== "string")
                throw new SvgError("malformed", `attribute "${k}" has no value`);
            if (v.includes("<")) throw new SvgError("malformed", `a raw "<" in attribute "${k}"`);
            attrs[k] = decodeValue(v);
        }
    }
    return { name, attrs, children: toNodes(entry[name]) };
}

function toNodes(list: unknown): SvgNode[] {
    if (!Array.isArray(list)) return [];
    const nodes: SvgNode[] = [];
    for (const entry of list) {
        if (!isRecord(entry)) continue;
        const name = elementName(entry);
        if (name !== undefined) nodes.push(toNode(entry, name));
    }
    return nodes;
}

/** The single root `svg` element of `text`, document order preserved; text, comments and PIs dropped. */
export function parseSvg(text: string): SvgNode {
    const valid = XMLValidator.validate(text);
    if (valid !== true) throw new SvgError("malformed", `not well-formed XML: ${valid.err.msg}`);
    checkOutsideRoot(text);
    let top: unknown;
    try {
        top = parser.parse(text);
    } catch (e) {
        // the parser's own limits and checks: too deep nesting, reserved names, unclosed comments
        throw new SvgError("malformed", `not readable XML: ${e instanceof Error ? e.message : e}`);
    }
    const roots = toNodes(top);
    const root = roots[0];
    if (roots.length !== 1 || root === undefined)
        throw new SvgError("malformed", `expected one top-level element, found ${roots.length}`);
    if (root.name !== "svg") throw new SvgError("not-svg", `the root element is <${root.name}>`);
    return root;
}
