// Inks an Art with an ink brush: strokes swell and taper under drifting pressure, bodies get a pale wash under a
// brushed outline, fills and filled bodies are solid under a brushed edge. Ink is currentColor; deterministic.
import { type Art, type P, rings, type Shape } from "../../geom/types.js";
import { hypot } from "../../math.js";
import { type Canvas, clipDef, finish, layered, newCanvas } from "../shared/canvas.js";
import { strokeOutline } from "../shared/outline.js";
import { bbox, curve, f, resample, resampleCount, wander } from "../shared/path.js";

/** The brush in the art's units, as `brushForSize` makes it for one size. */
export interface Brush {
    width: number;
    pressure: number;
    taper: number;
    wobble: number;
    wash: number;
    /** Multiplies every stroke's width (the small form thins the brush). */
    widthScale: number;
}

/** A stroke's resampling step: finer than Pen's, so the outline's swell is smooth. */
const STROKE_STEP = 0.45;
/** The end taper is this much longer than the start's. */
const END_TAPER = 1.6;
/** A tapered end keeps this fraction of the width, so a short stroke never tapers to nothing. */
const TIP = 0.25;
/** The tapers take at most this fraction of a stroke's length together. */
const TAPER_SHARE = 0.8;
/** The brushed edge round a solid shape, as a fraction of the stroke width: thin, so holes in it stay open. */
const EDGE = 0.45;
/** A solid shape drifts this much of the brush's wobble, so its outline stays close to the source's. */
const SOLID_DRIFT = 0.6;
/** Dots are drawn a little larger than their source, as a brush dab. */
const DOT = 1.15;

/**
 * Half widths along a stroke: the width under a slow pressure drift (one draw per point), and on an open stroke the
 * tapers at both ends.
 */
function halfWidths(
    pts: readonly P[],
    closed: boolean,
    width: number,
    p: Brush,
    rnd: () => number,
): number[] {
    const n = pts.length;
    const along: number[] = [0];
    for (let i = 1; i < n; i++)
        along.push(along[i - 1]! + hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
    const total = along[n - 1] ?? 0;
    // the tapers shrink on a short stroke so that together they take at most TAPER_SHARE of it
    const fit = p.taper > 0 ? Math.min(1, (TAPER_SHARE * total) / (p.taper * (1 + END_TAPER))) : 0;
    const start = p.taper * fit,
        end = p.taper * END_TAPER * fit;
    let drift = 0;
    return pts.map((_, i) => {
        drift = drift * 0.85 + (rnd() * 2 - 1) * 0.15;
        let w = width * (1 + p.pressure * 0.5 * drift);
        if (!closed && start > 0) {
            const ramp = Math.min(1, along[i]! / start, (total - along[i]!) / end);
            w *= TIP + (1 - TIP) * Math.sqrt(Math.max(0, ramp));
        }
        return w / 2;
    });
}

/** One brushed stroke as a filled outline path. */
function brushStroke(
    c: Canvas,
    pts: readonly P[],
    closed: boolean,
    width: number,
    p: Brush,
    step = STROKE_STEP,
): string {
    const line = wander(resample(pts, closed, step), c.rnd, p.wobble);
    const hw = halfWidths(line, closed, width, p, c.rnd);
    if (line.length < 2) {
        const [x, y] = line[0] ?? [0, 0];
        return line.length === 0 ? "" : `<circle cx="${f(x)}" cy="${f(y)}" r="${f(hw[0] ?? 0)}"/>`;
    }
    if (closed) {
        // a loop no wider than the brush is a blot: its outline would retrace itself or leave a hole in the middle
        const [x0, y0, x1, y1] = bbox([line]),
            size = Math.max(x1 - x0, y1 - y0),
            half = Math.max(...hw);
        if (size <= 2 * half)
            return `<circle cx="${f((x0 + x1) / 2)}" cy="${f((y0 + y1) / 2)}" r="${f(size / 2 + half)}"/>`;
    }
    return `<path d="${strokeOutline(line, closed, hw)}"/>`;
}

/** A shape's rings drifted, each ring's path data. */
const ringDs = (c: Canvas, s: Shape, amp: number): string[] =>
    rings(s).map((r) => curve(wander(resample(r, true), c.rnd, amp), true));

/** Whether a hole of `s` comes within `margin` of its outer ring's box: an edge round the outer ring may reach it. */
function holeNearEdge(s: Shape, margin: number): boolean {
    const [outer, ...holes] = rings(s);
    if (outer === undefined || holes.length === 0) return false;
    const [x0, y0, x1, y1] = bbox([outer]);
    return holes.some((h) => {
        const [hx0, hy0, hx1, hy1] = bbox([h]);
        return hx0 < x0 + margin || hy0 < y0 + margin || hx1 > x1 - margin || hy1 > y1 - margin;
    });
}

function inkArt(c: Canvas, a: Art, p: Brush): string {
    const wk = a.wk ?? 1,
        width = p.width * p.widthScale;
    const under: string[] = [],
        edges: string[] = [],
        strokes: string[] = [];
    const filled = new Set(a.filled ?? []);
    // a solid shape: its rings filled even-odd with less drift, a brushed edge round its outer ring only (an edge
    // on a hole would close up the detail inside a filled shape)
    const solid = (s: Shape): void => {
        const ds = ringDs(c, s, p.wobble * SOLID_DRIFT);
        under.push(`<path fill-rule="evenodd" d="${ds.join("")}"/>`);
        const outer = rings(s)[0];
        if (outer === undefined) return;
        const edgeW = width * wk * EDGE;
        const edge = brushStroke(c, outer, true, edgeW, p);
        // a hole close to the outer ring stays open: the edge is clipped to everything but the holes
        const reach = (edgeW / 2) * (1 + 0.5 * p.pressure) + 3 * p.wobble + 0.1;
        if (holeNearEdge(s, reach)) {
            const id = clipDef(c, `M-4 -4H28V28H-4Z${ds.slice(1).join("")}`);
            edges.push(`<g clip-path="url(#${id})">${edge}</g>`);
        } else edges.push(edge);
    };
    (a.bodies ?? []).forEach((b, n) => {
        if (filled.has(n)) return solid(b);
        // a wash under a stroked body's brushed rings
        if (p.wash > 0)
            under.push(
                `<path fill-rule="evenodd" fill-opacity="${p.wash}" d="${ringDs(c, b, p.wobble).join("")}"/>`,
            );
        for (const r of rings(b)) strokes.push(brushStroke(c, r, true, width * wk, p));
    });
    for (const fl of a.fills ?? []) solid(fl);
    for (const l of a.lines ?? [])
        strokes.push(
            brushStroke(c, l.pts, l.closed === true, (l.w ?? p.width) * p.widthScale * wk, p),
        );
    for (const [x, y, r] of a.dots ?? [])
        strokes.push(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(r * DOT)}"/>`);
    return layered(c, a, [...under, ...edges, ...strokes].join(""), (over) => inkArt(c, over, p));
}

/** The icon's inner markup: defs (ids prefixed `idPrefix`) and the inked group, seeded from `seed`. */
export function brushBody(art: Art, opts: { seed: string; idPrefix: string; p: Brush }): string {
    const c = newCanvas(opts.seed, opts.idPrefix);
    const g = inkArt(c, art, opts.p);
    return finish(c, `<g fill="currentColor">${g}</g>`);
}

/** Points an outlined stroke writes: both sides of every resampled point, a cubic (3 points) each. */
const strokeWork = (pts: readonly P[], closed: boolean): number =>
    resampleCount(pts, closed, STROKE_STEP) * 2 * 3 + 3;
/** Points a solid or washed shape writes. */
const shapeWork = (s: Shape): number =>
    rings(s).reduce((n, r) => n + resampleCount(r, true) * 3 + 1, 0);

/** An estimate of the points `brushBody` writes for `art`. */
export function brushWork(art: Art, p: Brush): number {
    let n = 0;
    for (const b of art.bodies ?? []) {
        n += shapeWork(b) * 2 + 4;
        for (const r of rings(b)) n += strokeWork(r, true);
    }
    for (const fl of art.fills ?? []) {
        // the solid, and the clip its holes may need
        n += shapeWork(fl) * 2 + 4;
        for (const r of rings(fl)) n += strokeWork(r, true);
    }
    for (const l of art.lines ?? []) n += strokeWork(l.pts, l.closed === true);
    n += (art.dots?.length ?? 0) * 3;
    // the mask's box and white rect, then each region
    if (art.clear?.length) n += 8;
    for (const c of art.clear ?? []) n += c.length * 3 + 1;
    return n + (art.over ? brushWork(art.over, p) : 0);
}
