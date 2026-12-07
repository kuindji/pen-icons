// An art level as the strokes a style redraws: body rings first, then lines.
import { type Art, type P, rings } from "../../geom/types.js";

export interface Stroke {
    pts: P[];
    closed: boolean;
    /** The stroke's width, the level's `wk` applied. */
    w: number;
    /** A ring of a body (an outline the importer would hatch). */
    body: boolean;
    /** A ring of a body that came from a filled region. */
    filled: boolean;
}

/** The strokes of one level of `art` (not its `over`): each body ring, then each line; `width` for lines without one. */
export function strokesOf(art: Art, width: number): Stroke[] {
    const wk = art.wk ?? 1,
        out: Stroke[] = [];
    const filled = new Set(art.filled ?? []);
    (art.bodies ?? []).forEach((b, n) => {
        for (const r of rings(b))
            out.push({ pts: r, closed: true, w: width * wk, body: true, filled: filled.has(n) });
    });
    for (const l of art.lines ?? [])
        out.push({
            pts: l.pts,
            closed: l.closed === true,
            w: (l.w ?? width) * wk,
            body: false,
            filled: false,
        });
    return out;
}
