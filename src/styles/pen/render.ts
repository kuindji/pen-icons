// Inks an Art in the Pen hand: a seeded drift, double-pass outline and hatching, for a 24-unit icon. Ink is
// currentColor. The output is deterministic. A port of BearingKind's render.ts (commit 5fe4dc210): the PRNG is
// seeded from `seed` as given, ids take `idPrefix` as given, and hypot, sin, cos and PI come from the portable math.
import { type Art, type Line, type P, rings, type Shape } from "../../geom/types.js";
import { cos, hypot, PI, sin } from "../../math.js";
import { mulberry32, seedOf } from "../../random.js";

/**
 * Drift, outline, line and second-pass widths, and hatching, all in the art's units. `second: 0` drops the
 * second pass and `hatch.frac: 0` the hatching.
 */
export interface Pen {
    amp: number;
    outline: number;
    /** The width of a line that sets none. */
    lineW: number;
    /** Scales the lines that set their own width (most do); unset = 1. */
    lineScale?: number;
    second: number;
    hatch: { angle: number; sp: number; w: number; o: number; frac: number };
}
/** The pen the 24-unit icons are drawn with. */
export const ICON_PEN: Pen = {
    amp: 0.2,
    outline: 1.6,
    lineW: 1.75,
    second: 0.7,
    hatch: { angle: 60, sp: 1.5, w: 0.5, o: 0.7, frac: 0.55 },
};

const STEP = 0.55;
function resample(pts: readonly P[], closed: boolean, step = STEP): P[] {
    const out: P[] = [],
        n = pts.length;
    if (n === 1) return [pts[0]!];
    for (let i = 0; i < (closed ? n : n - 1); i++) {
        const [ax, ay] = pts[i]!,
            [bx, by] = pts[(i + 1) % n]!;
        const k = Math.max(1, Math.round(hypot(bx - ax, by - ay) / step));
        for (let j = 0; j < k; j++) out.push([ax + ((bx - ax) * j) / k, ay + ((by - ay) * j) / k]);
    }
    if (!closed) out.push(pts[n - 1]!);
    return out;
}
/** A slow random walk: the pen drifts a little, it does not shake. */
function wander(pts: P[], rnd: () => number, amp: number): P[] {
    let wx = 0,
        wy = 0;
    return pts.map(([x, y]): P => {
        wx = wx * 0.82 + (rnd() * 2 - 1) * 0.18;
        wy = wy * 0.82 + (rnd() * 2 - 1) * 0.18;
        return [x + wx * amp * 3, y + wy * amp * 3];
    });
}
const f = (n: number): string => (Math.round(n * 100) / 100).toString();
function curve(pts: readonly P[], closed: boolean): string {
    if (pts.length === 0) return "";
    if (pts.length === 1) return `M${f(pts[0]![0])} ${f(pts[0]![1])}h0.01`;
    const at = (i: number): P =>
        closed
            ? pts[(i + pts.length) % pts.length]!
            : pts[Math.max(0, Math.min(pts.length - 1, i))]!;
    let d = `M${f(pts[0]![0])} ${f(pts[0]![1])}`;
    const last = closed ? pts.length : pts.length - 1;
    for (let i = 0; i < last; i++) {
        const p0 = at(i - 1),
            p1 = at(i),
            p2 = at(i + 1),
            p3 = at(i + 2);
        d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
    }
    return closed ? d + "Z" : d;
}

/** One drawing in progress: the pen, its random walk, and the defs its clips and masks need, ids prefixed with `uid`. */
interface Ctx {
    pen: Pen;
    rnd: () => number;
    uid: string;
    n: number;
    defs: string[];
}

function shapeD(c: Ctx, s: Shape, amp: number): string {
    return rings(s)
        .map((r) => curve(wander(resample(r, true), c.rnd, amp), true))
        .join("");
}
function lineD(c: Ctx, l: Line, amp: number): string {
    return curve(wander(resample(l.pts, l.closed === true), c.rnd, amp), l.closed === true);
}

/** Hatching clipped to the body, on the right-hand (shaded) `frac` of its width. */
function hatchFor(c: Ctx, s: Shape, clipD: string, frac: number): string {
    const h = c.pen.hatch;
    const all = rings(s).flat();
    const xs = all.map((p) => p[0]),
        ys = all.map((p) => p[1]);
    const x0 = Math.min(...xs),
        x1 = Math.max(...xs),
        y0 = Math.min(...ys),
        y1 = Math.max(...ys);
    const a = (h.angle * PI) / 180,
        d: P = [cos(a), sin(a)],
        nrm: P = [-d[1], d[0]];
    const corners: P[] = [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
    ];
    const proj = corners.map(([x, y]) => x * nrm[0] + y * nrm[1]),
        along = corners.map(([x, y]) => x * d[0] + y * d[1]);
    const lo = Math.min(...proj),
        hi = Math.max(...proj),
        s0 = Math.min(...along) - 1,
        s1 = Math.max(...along) + 1;
    let ds = "";
    for (let t = lo + h.sp * 0.5; t < hi; t += h.sp) {
        const pts: P[] = [
            [nrm[0] * t + d[0] * s0, nrm[1] * t + d[1] * s0],
            [nrm[0] * t + d[0] * s1, nrm[1] * t + d[1] * s1],
        ];
        ds += curve(wander(resample(pts, false, 1.4), c.rnd, c.pen.amp * 0.7), false);
    }
    const id = `${c.uid}-h${c.n++}`,
        sid = `${c.uid}-s${c.n++}`;
    c.defs.push(`<clipPath id="${id}"><path clip-rule="evenodd" d="${clipD}"/></clipPath>`);
    c.defs.push(
        `<clipPath id="${sid}"><rect x="${f(x0 + (1 - frac) * (x1 - x0))}" y="${f(y0 - 1)}" width="${f(x1 - x0 + 1)}" height="${f(y1 - y0 + 2)}"/></clipPath>`,
    );
    return `<g clip-path="url(#${id})"><g clip-path="url(#${sid})"><path d="${ds}" stroke="currentColor" stroke-width="${h.w}" stroke-opacity="${h.o}"/></g></g>`;
}

function inkArt(c: Ctx, a: Art): string {
    const wk = a.wk ?? 1,
        amp = c.pen.amp,
        out: string[] = [],
        outlines: string[] = [];
    const frac = c.pen.hatch.frac > 0 ? (a.hatch ?? c.pen.hatch.frac) : 0;
    for (const b of a.bodies ?? []) {
        const d = shapeD(c, b, amp);
        if (frac > 0) out.push(hatchFor(c, b, d, frac));
        outlines.push(
            `<path d="${d}" stroke="currentColor" stroke-width="${f(c.pen.outline * wk)}"/>`,
        );
        // the pen went round twice: a fainter second pass that does not quite follow the first
        if (c.pen.second > 0)
            for (const r of rings(b))
                outlines.push(
                    `<path d="${lineD(c, { pts: r, closed: true }, amp)}" stroke="currentColor" stroke-width="${f(c.pen.second * wk)}" stroke-opacity="0.45"/>`,
                );
    }
    for (const fl of a.fills ?? [])
        out.push(`<path fill-rule="evenodd" d="${shapeD(c, fl, amp * 0.6)}" fill="currentColor"/>`);
    out.push(...outlines);
    for (const l of a.lines ?? [])
        out.push(
            `<path d="${lineD(c, l, amp)}" stroke="currentColor" stroke-width="${f((l.w === undefined ? c.pen.lineW : l.w * (c.pen.lineScale ?? 1)) * wk)}"/>`,
        );
    for (const [x, y, r] of a.dots ?? [])
        out.push(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="currentColor"/>`);
    let body = out.join("");
    if (a.clear?.length) {
        const id = `${c.uid}-k${c.n++}`;
        c.defs.push(
            `<mask id="${id}" maskUnits="userSpaceOnUse" x="-4" y="-4" width="32" height="32"><rect x="-4" y="-4" width="32" height="32" fill="#fff"/>${a.clear.map((p) => `<path d="${curve(p, true)}" fill="#000"/>`).join("")}</mask>`,
        );
        body = `<g mask="url(#${id})">${body}</g>`;
    }
    return body + (a.over ? inkArt(c, a.over) : "");
}

/**
 * The icon's inner markup: defs (ids prefixed `idPrefix`) and the inked group. The pen's wobble is seeded from
 * `seed`, used as given.
 */
export function penBody(art: Art, opts: { seed: string; idPrefix: string; pen: Pen }): string {
    const c: Ctx = {
        pen: opts.pen,
        rnd: mulberry32(seedOf(opts.seed)),
        uid: opts.idPrefix,
        n: 0,
        defs: [],
    };
    const g = inkArt(c, art);
    return `${c.defs.length ? `<defs>${c.defs.join("")}</defs>` : ""}<g fill="none" stroke-linecap="round" stroke-linejoin="round">${g}</g>`;
}

// ---- Work estimate (not part of the port; kept apart from the parity-tested code above) ----

/** Resampled points of one contour or line, plus its `M`: what `curve(wander(resample(…)))` draws. */
function contourWork(pts: readonly P[], closed: boolean, step = STEP): number {
    const n = pts.length;
    if (n <= 1) return n;
    let k = 0;
    for (let i = 0; i < (closed ? n : n - 1); i++) {
        const [ax, ay] = pts[i]!,
            [bx, by] = pts[(i + 1) % n]!;
        k += Math.max(1, Math.round(hypot(bx - ax, by - ay) / step));
    }
    return k + 1;
}

/** Points of the hatching `hatchFor` draws for one body, over the same loop bounds. */
function hatchWork(s: Shape, pen: Pen): number {
    const h = pen.hatch;
    const all = rings(s).flat();
    if (all.length === 0) return 0;
    const xs = all.map((p) => p[0]),
        ys = all.map((p) => p[1]);
    const x0 = Math.min(...xs),
        x1 = Math.max(...xs),
        y0 = Math.min(...ys),
        y1 = Math.max(...ys);
    const a = (h.angle * PI) / 180,
        d: P = [cos(a), sin(a)],
        nrm: P = [-d[1], d[0]];
    const corners: P[] = [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
    ];
    const proj = corners.map(([x, y]) => x * nrm[0] + y * nrm[1]),
        along = corners.map(([x, y]) => x * d[0] + y * d[1]);
    const lo = Math.min(...proj),
        hi = Math.max(...proj),
        len = Math.max(...along) + 1 - (Math.min(...along) - 1);
    const perLine = Math.max(1, Math.round(len / 1.4)) + 1;
    if (!(h.sp > 0)) return Infinity; // the renderer's loop would never end
    // past this many lines the estimate is over any budget anyway: no need to count them one by one
    const approx = Math.ceil((hi - lo - h.sp * 0.5) / h.sp);
    if (approx > 1_000_000) return approx * perLine;
    // the renderer's own accumulated loop, so the count matches it exactly
    let n = 0;
    for (let t = lo + h.sp * 0.5; t < hi; t += h.sp) n += perLine;
    return n;
}

/**
 * An estimate of the points `penBody` draws for `art`: every contour and line resampled, body rings twice when
 * the pen makes a second pass, and the hatching. A budget, not an exact count.
 */
export function penWork(art: Art, pen: Pen): number {
    let n = 0;
    const hatched = pen.hatch.frac > 0 && (art.hatch ?? pen.hatch.frac) > 0;
    for (const b of art.bodies ?? []) {
        for (const r of rings(b)) n += contourWork(r, true) * (pen.second > 0 ? 2 : 1);
        if (hatched) n += hatchWork(b, pen);
    }
    for (const fl of art.fills ?? []) for (const r of rings(fl)) n += contourWork(r, true);
    for (const l of art.lines ?? []) n += contourWork(l.pts, l.closed === true);
    for (const c of art.clear ?? []) n += c.length + 1;
    return n + (art.over ? penWork(art.over, pen) : 0);
}
