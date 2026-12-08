// Draws an Art in graphite: every line and body ring gone over in a few light, slightly offset passes, bodies
// shaded with layered fine strokes on their shaded side, filled shapes solid graphite. Ink is currentColor;
// deterministic.
import { type Art, type P, rings, type Shape } from "../../geom/types.js";
import { hypot } from "../../math.js";
import { type Canvas, clipDef, finish, layered, newCanvas, nextId } from "../shared/canvas.js";
import { parallelLines } from "../shared/hatch.js";
import { bbox, curve, f, poly, resample, resampleCount, wander } from "../shared/path.js";

/** The pencil in the art's units, as `pencilForSize` makes it for one size. */
export interface Pencil {
    width: number;
    passes: number;
    wobble: number;
    shading: {
        angle: number;
        spacing: number;
        layers: number;
        width: number;
        opacity: number;
        coverage: number;
    };
}

/** The first pass is the firmest; the others are lighter. */
const FIRST_PASS = 0.85;
const LATER_PASS = 0.5;
/** A pass's resampling step: coarser than Pen's, its curve stays smooth and its markup small. */
const PASS_STEP = 0.9;
/** Each shading layer turns this many degrees from the one before. */
const LAYER_TURN = 30;
/** Shading strokes: their resampling step (written as straight segments) and their share of the wobble. */
const SHADE_STEP = 1.5;
const SHADE_DRIFT = 0.6;
/** A solid shape's outer edge drifts this share of the wobble, so it stays close to the source's. */
const SOLID_DRIFT = 0.5;

/** A wandered stroke's farthest drift, for `amp` (`wander` moves a point up to 3 × amp). */
const reach = (amp: number): number => 3 * amp;

/** A line or ring's `passes` passes, each its own drift (none for an empty one). */
function passLines(c: Canvas, pts: readonly P[], closed: boolean, p: Pencil): P[][] {
    const out: P[][] = [];
    if (pts.length === 0) return out;
    for (let k = 0; k < p.passes; k++)
        out.push(wander(resample(pts, closed, PASS_STEP), c.rnd, p.wobble));
    return out;
}

/** Passes drawn: the first the firmest, the others lighter. */
const passMarks = (lines: readonly P[][], closed: boolean, w: number): string =>
    lines
        .map(
            (l, k) =>
                `<path d="${curve(l, closed)}" stroke-width="${f(w)}" stroke-opacity="${k === 0 ? FIRST_PASS : LATER_PASS}"/>`,
        )
        .join("");

/** A line or ring gone over `passes` times. */
const passesOf = (c: Canvas, pts: readonly P[], closed: boolean, w: number, p: Pencil): string =>
    passMarks(passLines(c, pts, closed, p), closed, w);

/** The part of a shape's box that is shaded: its right-hand `frac` of the width. */
function shadedBox(
    rs: readonly P[][],
    frac: number,
): [x0: number, y0: number, x1: number, y1: number] {
    const [x0, y0, x1, y1] = bbox(rs as P[][]);
    return [x0 + (1 - frac) * (x1 - x0), y0, x1, y1];
}

/** The box the shading's lines cover: the shaded part, grown by how far the first pass may drift off it. */
function shadeArea(
    rs: readonly P[][],
    frac: number,
    p: Pencil,
): [x0: number, y0: number, x1: number, y1: number] {
    const [sx, y0, x1, y1] = shadedBox(rs, frac),
        r = reach(p.wobble);
    return [sx - r, y0 - r, x1 + r, y1 + r];
}

/**
 * A body's shading: `layers` layers of fine strokes along parallel lines over its shaded part, clipped to the body as
 * its first pass drew it (even-odd), so the shading stays inside the drawn outline, and to its right-hand `frac` of
 * the width.
 */
function shading(
    c: Canvas,
    rs: readonly P[][],
    drawn: readonly P[][],
    frac: number,
    p: Pencil,
): string {
    const h = p.shading;
    const [x0, y0, x1, y1] = bbox(rs as P[][]);
    const [sx] = shadedBox(rs, frac),
        [ax0, ay0, ax1, ay1] = shadeArea(rs, frac, p),
        r = reach(p.wobble);
    // lines only over the shaded part, reaching past it by their drift
    const area: P[] = [
        [ax0, ay0],
        [ax1, ay0],
        [ax1, ay1],
        [ax0, ay1],
    ];
    const amp = p.wobble * SHADE_DRIFT;
    let layers = "";
    for (let i = 0; i < h.layers; i++) {
        const d = parallelLines(
            [area],
            h.angle + LAYER_TURN * i,
            h.spacing,
            c.rnd(),
            1 + reach(amp),
        )
            .map(([a, b]) => poly(wander(resample([a, b], false, SHADE_STEP), c.rnd, amp), false))
            .join("");
        layers += `<path d="${d}" stroke-width="${f(h.width)}" stroke-opacity="${h.opacity}"/>`;
    }
    const id = clipDef(c, drawn.map((l) => curve(l, true)).join(""), "h"),
        sid = nextId(c, "s");
    c.defs.push(
        `<clipPath id="${sid}"><rect x="${f(sx)}" y="${f(y0 - 1 - r)}" width="${f(x1 - x0 + 1 + r)}" height="${f(y1 - y0 + 2 + 2 * r)}"/></clipPath>`,
    );
    return `<g clip-path="url(#${id})"><g clip-path="url(#${sid})">${layers}</g></g>`;
}

function inkArt(c: Canvas, a: Art, p: Pencil): string {
    const wk = a.wk ?? 1,
        w = p.width * wk;
    const under: string[] = [],
        ink: string[] = [];
    const filled = new Set(a.filled ?? []);
    const frac = p.shading.coverage > 0 ? (a.hatch ?? p.shading.coverage) : 0;
    const shaded = frac > 0 && p.shading.opacity > 0;
    // solid graphite: the outer ring drifted a little, holes as they are (a drift could pinch one shut), the passes
    // round the outer ring only and kept out of the holes
    const solid = (s: Shape): void => {
        const rs = rings(s).filter((r) => r.length > 0);
        const outer = rs[0];
        if (outer === undefined) return;
        const ds = rs.map((r, i) => {
            const pts = resample(r, true);
            return curve(i === 0 ? wander(pts, c.rnd, p.wobble * SOLID_DRIFT) : pts, true);
        });
        const fill = `<path fill="currentColor" stroke="none" fill-rule="evenodd" d="${ds.join("")}"/>`;
        const edge = passesOf(c, outer, true, w, p);
        if (rs.length === 1) {
            under.push(fill);
            ink.push(edge);
            return;
        }
        // where the drifted outer ring crosses a hole, even-odd would paint the hole: the solid is kept out of the
        // holes too
        const id = clipDef(c, `M-4 -4H28V28H-4Z${ds.slice(1).join("")}`);
        under.push(`<g clip-path="url(#${id})">${fill}</g>`);
        ink.push(`<g clip-path="url(#${id})">${edge}</g>`);
    };
    (a.bodies ?? []).forEach((b, n) => {
        if (filled.has(n)) return solid(b);
        const rs = rings(b).filter((r) => r.length > 0);
        if (rs.length === 0) return;
        const passes = rs.map((r) => passLines(c, r, true, p));
        if (shaded)
            under.push(
                shading(
                    c,
                    rs,
                    passes.map((l) => l[0]!),
                    frac,
                    p,
                ),
            );
        for (const l of passes) ink.push(passMarks(l, true, w));
    });
    for (const fl of a.fills ?? []) solid(fl);
    for (const l of a.lines ?? [])
        ink.push(passesOf(c, l.pts, l.closed === true, (l.w ?? p.width) * wk, p));
    for (const [x, y, r] of a.dots ?? [])
        ink.push(
            `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="currentColor" stroke="none"/>`,
        );
    return layered(c, a, under.join("") + ink.join(""), (over) => inkArt(c, over, p));
}

/** The icon's inner markup: defs (ids prefixed `idPrefix`) and the drawn group, seeded from `seed`. */
export function pencilBody(art: Art, opts: { seed: string; idPrefix: string; p: Pencil }): string {
    const c = newCanvas(opts.seed, opts.idPrefix);
    const g = inkArt(c, art, opts.p);
    return finish(
        c,
        `<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${g}</g>`,
    );
}

/** Points a curve through a resampled ring or line writes: its `M` and a cubic (3 points) per point. */
const curveWork = (pts: readonly P[], closed: boolean, step?: number): number =>
    resampleCount(pts, closed, step) * 3 + 1;
/** Points a line's or ring's passes write. */
const passWork = (pts: readonly P[], closed: boolean, p: Pencil): number =>
    p.passes * curveWork(pts, closed, PASS_STEP);

/** Points a body's shading writes: every layer's lines over the shaded box's diagonal, and its clips. */
function shadingWork(rs: readonly P[][], frac: number, p: Pencil): number {
    const h = p.shading;
    const [sx, y0, x1, y1] = shadeArea(rs, frac, p);
    const diag = hypot(x1 - sx, y1 - y0),
        margin = 1 + reach(p.wobble * SHADE_DRIFT);
    const lines = Math.ceil(diag / h.spacing) + 1,
        perLine = Math.round((diag + 2 * margin) / SHADE_STEP) + 2;
    let n = h.layers * lines * perLine + 4;
    for (const r of rs) n += curveWork(r, true, PASS_STEP);
    return n;
}

/** An estimate of the points `pencilBody` writes for `art`. */
export function pencilWork(art: Art, p: Pencil): number {
    let n = 0;
    const filled = new Set(art.filled ?? []);
    const frac = p.shading.coverage > 0 ? (art.hatch ?? p.shading.coverage) : 0;
    const shaded = frac > 0 && p.shading.opacity > 0;
    const solidWork = (s: Shape): number => {
        const rs = rings(s).filter((r) => r.length > 0);
        if (rs.length === 0) return 0;
        // the solid, the passes round its outer ring, the holes' clip
        let k = passWork(rs[0]!, true, p) + 8;
        for (const r of rs) k += curveWork(r, true) * 2;
        return k;
    };
    (art.bodies ?? []).forEach((b, i) => {
        if (filled.has(i)) {
            n += solidWork(b);
            return;
        }
        const rs = rings(b).filter((r) => r.length > 0);
        if (rs.length === 0) return;
        if (shaded) n += shadingWork(rs, frac, p);
        for (const r of rs) n += passWork(r, true, p);
    });
    for (const fl of art.fills ?? []) n += solidWork(fl);
    for (const l of art.lines ?? []) n += passWork(l.pts, l.closed === true, p);
    n += (art.dots?.length ?? 0) * 2;
    // the mask's box and white rect, then each region
    if (art.clear?.length) n += 8;
    for (const c of art.clear ?? []) n += c.length * 3 + 1;
    return n + (art.over ? pencilWork(art.over, p) : 0);
}
