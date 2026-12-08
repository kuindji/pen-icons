// Draws an Art as a rubber stamp: heavy strokes with worn edges, filled shapes stamped solid, everything masked by
// speckles where the ink missed and one pale patch where the stamp pressed lightly. Ink is currentColor;
// deterministic.
import { type Art, type P, rings, type Shape } from "../../geom/types.js";
import { insideRing } from "../../geom/polygon.js";
import { hypot } from "../../math.js";
import { type Canvas, clipDef, finish, layered, maskDef, newCanvas } from "../shared/canvas.js";
import { bbox, curve, DISC_WORK, discs, f, poly, resample, resampleCount } from "../shared/path.js";

/** The stamp in the art's units, as `stampForSize` makes it for one size. */
export interface Stamp {
    width: number;
    wear: number;
    speckles: number;
    speck: number;
    patch: number;
}

/** The strokes' resampling step: each point is jittered, so the edge is worn every half unit. */
const WEAR_STEP = 0.5;
/** A mark's jitter is at most this share of its box's longer side, so a dot or a tiny loop keeps its shape. */
const WEAR_CAP = 0.25;
/** A dot is stamped this much larger than its radius. */
const DOT_GROW = 1.15;
/** The pale patch: its radii, and the range its centre falls in (both axes). */
const PATCH_RX = 5;
const PATCH_RY = 3.5;
const PATCH_FROM = 4;
const PATCH_SPAN = 16;
/** The smallest speckle, as a share of the largest. */
const SPECK_MIN = 0.55;
/** The box the speckles fall on. */
const BOX = 24;

/**
 * A line or ring resampled at 0.5 units, each point moved by up to ± half the wear on each axis (two draws per
 * point, x then y), the wear capped at a quarter of the mark's box, so a dot stays a dot.
 */
export function worn(pts: readonly P[], closed: boolean, rnd: () => number, wear: number): P[] {
    const r = resample(pts, closed, WEAR_STEP);
    const [x0, y0, x1, y1] = bbox([r]);
    const amp = Math.min(wear, WEAR_CAP * Math.max(x1 - x0, y1 - y0, 0));
    return r.map(([x, y]): P => [x + (rnd() - 0.5) * amp, y + (rnd() - 0.5) * amp]);
}

/** An open line's length. */
function lengthOf(pts: readonly P[]): number {
    let len = 0;
    for (let i = 1; i < pts.length; i++)
        len += hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
    return len;
}

/** A filled disc. */
const disc = (x: number, y: number, r: number): string =>
    `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="currentColor" stroke="none"/>`;

/** The mask's content: the pale patch, then the speckles as one path. Its draws come first in the drawing. */
function maskContent(c: Canvas, p: Stamp): string {
    const px = PATCH_FROM + c.rnd() * PATCH_SPAN,
        py = PATCH_FROM + c.rnd() * PATCH_SPAN,
        turn = c.rnd() * 180;
    const specks: [number, number, number][] = [];
    for (let k = 0; k < p.speckles; k++)
        specks.push([
            c.rnd() * BOX,
            c.rnd() * BOX,
            p.speck * (SPECK_MIN + c.rnd() * (1 - SPECK_MIN)),
        ]);
    let out = "";
    if (p.patch > 0)
        out += `<ellipse cx="${f(px)}" cy="${f(py)}" rx="${PATCH_RX}" ry="${PATCH_RY}" transform="rotate(${f(turn)} ${f(px)} ${f(py)})" fill="#000" fill-opacity="${f(p.patch)}"/>`;
    const d = discs(specks);
    if (d !== "") out += `<path d="${d}" fill="#000"/>`;
    return out;
}

function inkArt(c: Canvas, a: Art, p: Stamp): string {
    const wk = a.wk ?? 1;
    const solids: string[] = [],
        dots: string[] = [];
    // strokes of one width share a path (in the order their widths first appear), so an overlap paints once whatever
    // lies between them in the source
    const byWidth = new Map<number, string>();
    const stroke = (pts: readonly P[], closed: boolean, width: number): void => {
        if (pts.length === 0) return;
        // a dot drawn as a stroke: a round disc, not the square its caps would make
        if (!closed && lengthOf(pts) <= width / 2) {
            const [x0, y0, x1, y1] = bbox([pts as P[]]);
            dots.push(disc((x0 + x1) / 2, (y0 + y1) / 2, (width / 2) * DOT_GROW));
            return;
        }
        byWidth.set(
            width,
            (byWidth.get(width) ?? "") + curve(worn(pts, closed, c.rnd, p.wear), closed),
        );
    };
    // a solid: the outer ring worn; every other ring exact (wear could pinch a hole shut). The rings inside the outer
    // one (holes, and islands within them, even-odd) are clipped out too, so the worn ring cannot ink a hole; a ring
    // outside it is an island and stays.
    const solid = (s: Shape): void => {
        const rs = rings(s).filter((r) => r.length > 0);
        const outer = rs[0];
        if (outer === undefined) return;
        const rest = rs.slice(1);
        const fill = `<path fill="currentColor" stroke="none" fill-rule="evenodd" d="${curve(worn(outer, true, c.rnd, p.wear), true)}${rest.map((r) => poly(r, true)).join("")}"/>`;
        const inner = rest.filter((r) => insideRing(r[0]!, outer));
        if (inner.length === 0) return void solids.push(fill);
        const id = clipDef(c, `M-4 -4H28V28H-4Z${inner.map((r) => poly(r, true)).join("")}`);
        solids.push(`<g clip-path="url(#${id})">${fill}</g>`);
    };
    const filled = new Set(a.filled ?? []);
    (a.bodies ?? []).forEach((b, n) => {
        if (filled.has(n)) return solid(b);
        for (const r of rings(b)) stroke(r, true, p.width * wk);
    });
    for (const fl of a.fills ?? []) solid(fl);
    for (const l of a.lines ?? []) stroke(l.pts, l.closed === true, (l.w ?? p.width) * wk);
    for (const [x, y, r] of a.dots ?? []) dots.push(disc(x, y, r * DOT_GROW));
    let marks = "";
    for (const [w, d] of byWidth) marks += `<path d="${d}" stroke-width="${f(w)}"/>`;
    return layered(c, a, solids.join("") + marks + dots.join(""), (over) => inkArt(c, over, p));
}

/** The icon's inner markup: defs (ids prefixed `idPrefix`) and the stamped group, seeded from `seed`. */
export function stampBody(art: Art, opts: { seed: string; idPrefix: string; p: Stamp }): string {
    const c = newCanvas(opts.seed, opts.idPrefix);
    const content = maskContent(c, opts.p);
    const mask = content === "" ? "" : ` mask="url(#${maskDef(c, content)})"`;
    const g = inkArt(c, art, opts.p);
    return finish(
        c,
        `<g${mask} fill="none" stroke="currentColor" stroke-linecap="square" stroke-linejoin="miter">${g}</g>`,
    );
}

/** Points a curve through `n` points writes: its `M` and a cubic (3 points) per point. */
const curveOf = (n: number): number => n * 3 + 1;

/** An estimate of the points `stampBody` writes for `art`, its mask included. */
export function stampWork(art: Art, p: Stamp): number {
    // the mask's box, the patch and each speckle
    return 16 + p.speckles * DISC_WORK + inkWork(art);
}

function inkWork(art: Art): number {
    let n = 0;
    const filled = new Set(art.filled ?? []);
    // every ring is visited, an empty one too; the outer ring resampled, worn and written once; every other ring
    // written exactly, twice when clipped, and tested against the outer ring (charged ÷ 16, like the other styles' tests)
    const solidWork = (s: Shape): number => {
        const rs = rings(s);
        let k = rs.length + 8;
        const outer = rs.find((r) => r.length > 0);
        if (outer === undefined) return k;
        k += curveOf(resampleCount(outer, true, WEAR_STEP));
        for (const r of rs)
            if (r !== outer && r.length > 0) k += 2 * r.length + 1 + outer.length / 16;
        return k;
    };
    (art.bodies ?? []).forEach((b, i) => {
        if (filled.has(i)) return void (n += solidWork(b));
        for (const r of rings(b)) n += 1 + curveOf(resampleCount(r, true, WEAR_STEP));
    });
    for (const fl of art.fills ?? []) n += solidWork(fl);
    for (const l of art.lines ?? [])
        n += 2 + curveOf(resampleCount(l.pts, l.closed === true, WEAR_STEP));
    n += (art.dots?.length ?? 0) * 2;
    // the clear mask's box and white rect, then each region
    if (art.clear?.length) n += 8;
    for (const r of art.clear ?? []) n += r.length * 3 + 1;
    return n + (art.over ? inkWork(art.over) : 0);
}
