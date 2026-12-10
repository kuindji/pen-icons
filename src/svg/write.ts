// An SvgNode tree back to markup: attributes in their order, escaped; childless elements self-closed.

import type { SvgNode } from "./xml.js";

const escapeAttr = (v: string): string =>
    v.replace(/[&<>"]/g, (c) =>
        c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&quot;",
    );

/** One element and its children as markup. */
export function writeSvgNode(n: SvgNode): string {
    const attrs = Object.entries(n.attrs)
        .map(([k, v]) => ` ${k}="${escapeAttr(v)}"`)
        .join("");
    if (n.children.length === 0) return `<${n.name}${attrs}/>`;
    return `<${n.name}${attrs}>${n.children.map(writeSvgNode).join("")}</${n.name}>`;
}
