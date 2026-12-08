// One drawing in progress: its random stream, its id counter and the defs its clips and masks need.
import type { Art, P } from "../../geom/types.js";
import { mulberry32, seedOf } from "../../random.js";
import { curve } from "./path.js";

export interface Canvas {
    /** The drawing's one random stream. */
    rnd: () => number;
    /** The drawing's id prefix. */
    uid: string;
    /** The next id's number, shared by every kind. */
    n: number;
    defs: string[];
}

export function newCanvas(seed: string, idPrefix: string): Canvas {
    return { rnd: mulberry32(seedOf(seed)), uid: idPrefix, n: 0, defs: [] };
}

/** A fresh id: `<idPrefix>-<kind><n>`. */
export function nextId(c: Canvas, kind: string): string {
    return `${c.uid}-${kind}${c.n++}`;
}

/** A clip path of path data `d` (even-odd); returns its id. */
export function clipDef(c: Canvas, d: string, kind = "c"): string {
    const id = nextId(c, kind);
    c.defs.push(`<clipPath id="${id}"><path clip-rule="evenodd" d="${d}"/></clipPath>`);
    return id;
}

/** A mask over the whole icon (and a margin), white except what `content` paints; returns its id. */
export function maskDef(c: Canvas, content: string, kind = "m"): string {
    const id = nextId(c, kind);
    c.defs.push(
        `<mask id="${id}" maskUnits="userSpaceOnUse" x="-4" y="-4" width="32" height="32"><rect x="-4" y="-4" width="32" height="32" fill="#fff"/>${content}</mask>`,
    );
    return id;
}

/**
 * `body` with the art's `clear` regions erased (a mask, kind `k`; each region written by `region`, a smooth curve
 * unless given), then its `over` drawn on top by `recurse`.
 */
export function layered(
    c: Canvas,
    art: Art,
    body: string,
    recurse: (a: Art) => string,
    region: (p: readonly P[]) => string = (p) => curve(p, true),
): string {
    let out = body;
    // an empty region erases nothing
    const clear = (art.clear ?? []).filter((p) => p.length > 0);
    if (clear.length) {
        const id = maskDef(
            c,
            clear.map((p) => `<path d="${region(p)}" fill="#000"/>`).join(""),
            "k",
        );
        out = `<g mask="url(#${id})">${out}</g>`;
    }
    return out + (art.over ? recurse(art.over) : "");
}

/** The drawing's markup: its defs first, when it has any, then `body`. */
export function finish(c: Canvas, body: string): string {
    return `${c.defs.length ? `<defs>${c.defs.join("")}</defs>` : ""}${body}`;
}
