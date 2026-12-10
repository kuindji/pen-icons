// An SvgNode tree back to markup: attributes in their order, escaped; childless elements self-closed.

import type { SvgNode } from "./xml.js";

const ESCAPES: Readonly<Record<string, string>> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "\t": "&#9;",
    "\n": "&#10;",
    "\r": "&#13;",
};

/** Escaped so parseSvg reads back the same value: markup characters, and whitespace the parser would normalize. */
const escapeAttr = (v: string): string =>
    v.replace(/[&<>"\t\n\r]/g, (c) => ESCAPES[c] ?? c).replace(/^ | $/g, "&#32;");

/** One element and its children as markup. */
export function writeSvgNode(n: SvgNode): string {
    const attrs = Object.entries(n.attrs)
        .map(([k, v]) => ` ${k}="${escapeAttr(v)}"`)
        .join("");
    if (n.children.length === 0) return `<${n.name}${attrs}/>`;
    return `<${n.name}${attrs}>${n.children.map(writeSvgNode).join("")}</${n.name}>`;
}
