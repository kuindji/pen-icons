// The icon drawn plainly (Wind's ink): strokes at their width with round ends, fills and filled bodies solid, dots as
// discs, `clear` (as straight segments) and `over` through `layered`; and an art scaled about the box's centre to leave room around it.
import { type Art, type Dot, type P, rings, type Shape } from "../../geom/types.js";
import { type Canvas, layered } from "./canvas.js";
import { DISC_WORK, discs, f, nums } from "./path.js";
import { strokesOf } from "./strokes.js";

/** Rounded to two decimals, as `nums` writes it, so relative steps add up to the points exactly. */
const round2 = (n: number): number => Math.round(n * 100) / 100;

/**
 * Straight segments through the points in compact numbers: a move, then each point as a relative `l` from the last
 * (written as rounded, so nothing drifts), `Z` when closed. One point is a short dash, so its round caps make a dot.
 */
export function plainPath(pts: readonly P[], closed: boolean): string {
    if (pts.length === 0) return "";
    let px = round2(pts[0]![0]),
        py = round2(pts[0]![1]);
    let d = `M${nums([px, py])}`;
    if (pts.length === 1) return `${d}h.01`;
    for (let i = 1; i < pts.length; i++) {
        const x = round2(pts[i]![0]),
            y = round2(pts[i]![1]);
        d += `l${nums([x - px, y - py])}`;
        px = x;
        py = y;
    }
    return closed ? d + "Z" : d;
}

/** One level of the plain icon: solids (each shape its own even-odd path), strokes by width, dots in one path. */
function plainLevel(c: Canvas, art: Art, width: number): string {
    const solids: string[] = [];
    const solid = (s: Shape): void => {
        const d = rings(s)
            .map((r) => plainPath(r, true))
            .join("");
        if (d !== "")
            solids.push(`<path fill="currentColor" stroke="none" fill-rule="evenodd" d="${d}"/>`);
    };
    const filled = new Set(art.filled ?? []);
    (art.bodies ?? []).forEach((b, n) => {
        if (filled.has(n)) solid(b);
    });
    for (const fl of art.fills ?? []) solid(fl);
    // strokes of one width share a path, in the order their widths first appear
    const byWidth = new Map<number, string>();
    for (const s of strokesOf(art, width)) {
        if (s.filled || s.pts.length === 0) continue;
        byWidth.set(s.w, (byWidth.get(s.w) ?? "") + plainPath(s.pts, s.closed));
    }
    let out = solids.join("");
    for (const [w, d] of byWidth) out += `<path d="${d}" stroke-width="${f(w)}"/>`;
    const dots = discs(art.dots ?? []);
    if (dots !== "") out += `<path fill="currentColor" stroke="none" d="${dots}"/>`;
    // the clear regions as straight segments too, as the coverage test reads them
    return layered(
        c,
        art,
        out,
        (over) => plainLevel(c, over, width),
        (r) => plainPath(r, true),
    );
}

/**
 * The plainly drawn icon, one group: strokes (unfilled body rings and lines) stroked at their width (`width` for those
 * without one, the level's `wk` applied) with round caps and joins; fills and filled bodies solid, even-odd; dots as
 * discs; `clear` erased and `over` drawn on top through `layered`. It inks what `inkCoverage(art, width)` tests.
 */
export function plainBody(c: Canvas, art: Art, width: number): string {
    return `<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${plainLevel(c, art, width)}</g>`;
}

/** An estimate of the points `plainBody` writes for `art`: every point once, each path's move, dots, masks. */
export function plainWork(art: Art): number {
    let n = 0;
    const shape = (s: Shape): void => {
        for (const r of rings(s)) n += r.length + 1;
    };
    for (const b of art.bodies ?? []) shape(b);
    for (const fl of art.fills ?? []) shape(fl);
    for (const l of art.lines ?? []) n += l.pts.length + 2;
    n += (art.dots?.length ?? 0) * DISC_WORK;
    // the clear mask's box and white rect, then each region
    if (art.clear?.length) n += 8;
    for (const r of art.clear ?? []) n += r.length + 1;
    return n + (art.over ? plainWork(art.over) : 0);
}

/**
 * The art scaled by `k` about the box's centre (12, 12), then moved by `offset`: every point, `clear` region and dot
 * centre; line widths and dot radii scaled by `k` too (a line without its own width takes the caller's width, which the
 * caller scales). `wk`, `filled` and `hatch` are kept.
 */
export function scaleArt(art: Art, k: number, offset: P): Art {
    const m = ([x, y]: P): P => [12 + (x - 12) * k + offset[0], 12 + (y - 12) * k + offset[1]];
    const shape = (s: Shape): Shape => rings(s).map((r) => r.map(m));
    const out: Art = {};
    if (art.bodies) out.bodies = art.bodies.map(shape);
    if (art.fills) out.fills = art.fills.map(shape);
    if (art.lines)
        out.lines = art.lines.map((l) => ({
            ...l,
            pts: l.pts.map(m),
            ...(l.w === undefined ? {} : { w: l.w * k }),
        }));
    if (art.dots) out.dots = art.dots.map(([x, y, r]): Dot => [...m([x, y]), r * k]);
    if (art.clear) out.clear = art.clear.map((r) => r.map(m));
    if (art.filled) out.filled = art.filled;
    if (art.wk !== undefined) out.wk = art.wk;
    if (art.hatch !== undefined) out.hatch = art.hatch;
    if (art.over) out.over = scaleArt(art.over, k, offset);
    return out;
}
