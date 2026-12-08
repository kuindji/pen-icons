// Draws an Art as a loose sketch: every stroke gone over in passes that miss each other and overshoot their ends,
// closed loops running on past their start, unfilled bodies scribbled in with one zig-zag, filled shapes solid. Ink
// is currentColor; deterministic.
import { type Art, type P, rings, type Shape } from "../../geom/types.js";
import { hypot } from "../../math.js";
import { type Canvas, clipDef, finish, layered, newCanvas } from "../shared/canvas.js";
import { parallelLines } from "../shared/hatch.js";
import { bbox, curve, f, resample, resampleCount, wander } from "../shared/path.js";

/** The sketch in the art's units, as `roughForSize` makes it for one size. */
export interface Rough {
    width: number;
    /** Multiplies every stroke's width (the small form's one pass is heavier). */
    widthScale: number;
    passes: number;
    roughness: number;
    overshoot: number;
    scribble: { angle: number; spacing: number; width: number; opacity: number };
}

/** A pass's resampling step: coarse, so a pass bends slowly instead of shaking. */
const PASS_STEP = 1.5;
/** The jitter's inertia: each pass drifts slowly off the line, so the passes miss each other. */
const INERTIA = 0.85;
/** A line's jitter amplitude is at most this share of its box's longer side (`wander` moves a point up to 3 × it). */
const JITTER_CAP = 0.1;
/** Each later pass is this share of the first's width. */
const LATER_PASS = 0.7;
/** An open end's overshoot is the setting times a seeded factor in this range. */
const OVERSHOOT_MIN = 0.55;
const OVERSHOOT_SPAN = 0.9;
/** An end overshoots by at most this share of its line's length. */
const OVERSHOOT_CAP = 0.25;
/** A closed loop runs on past its start by this share of its points, each jittered by up to `RUN_ON_JITTER`. */
const RUN_ON = 0.12;
const RUN_ON_JITTER = 0.25;
/** The scribble's resampling step and its share of the roughness. */
const SCRIBBLE_STEP = 1.2;
const SCRIBBLE_DRIFT = 0.5;
/** A scribble's turn falls short of the body's edge by up to this much. */
const TURN_INSET = 0.6;
/** A solid shape's outer ring drifts this share of the roughness, so it stays close to the source's. */
const SOLID_DRIFT = 0.5;

/** How many points a closed loop of `n` points runs on past its start. */
const runOn = (n: number): number => Math.max(2, Math.round(n * RUN_ON));

/** `a` pushed `k` units further along the direction from `b` to `a` (not at all when they meet). */
function push(a: P, b: P, k: number): P {
    const l = hypot(a[0] - b[0], a[1] - b[1]);
    if (!(l > 0)) return a;
    return [a[0] + ((a[0] - b[0]) / l) * k, a[1] + ((a[1] - b[1]) / l) * k];
}

/** The first point of `r` from `i` on, stepping `step`, that is not `r[i]` itself (`r[i]` when there is none). */
function distinctFrom(r: readonly P[], i: number, step: 1 | -1): P {
    const a = r[i]!;
    for (let j = i + step; j >= 0 && j < r.length; j += step) {
        const b = r[j]!;
        if (b[0] !== a[0] || b[1] !== a[1]) return b;
    }
    return a;
}

/**
 * One loose pass over a line or ring: resampled at 1.5 units and jittered (`roughness`, inertia 0.85, the amplitude at
 * most a tenth of the line's box, so a point moves at most 0.3 of it); an open line's ends pushed outward by a seeded
 * overshoot (`overshoot` × 0.55–1.45, at most a quarter of the line's length, along the direction to the nearest
 * distinct point); a closed loop run on past its start by 12 % of its points (each jittered by up to 0.25). The run's
 * points, always drawn open.
 */
export function roughLine(
    pts: readonly P[],
    closed: boolean,
    rnd: () => number,
    roughness: number,
    overshoot: number,
): P[] {
    const r = resample(pts, closed, PASS_STEP),
        n = r.length;
    // a small mark jitters less, so a small loop stays round and a dot stays a dot
    const [x0, y0, x1, y1] = bbox([r]);
    const amp = Math.min(roughness, JITTER_CAP * Math.max(x1 - x0, y1 - y0, 0));
    const out = wander(r, rnd, amp, INERTIA);
    if (n < 2) return out;
    if (!closed) {
        // each end pushed along the source's own end direction, so a jittered neighbour cannot turn it round; a short
        // line overshoots less, so a dot drawn as a tiny line stays a dot
        let len = 0;
        for (let i = 1; i < n; i++) len += hypot(r[i]![0] - r[i - 1]![0], r[i]![1] - r[i - 1]![1]);
        const cap = len * OVERSHOOT_CAP;
        const k0 = Math.min(cap, overshoot * (OVERSHOOT_MIN + rnd() * OVERSHOOT_SPAN)),
            k1 = Math.min(cap, overshoot * (OVERSHOOT_MIN + rnd() * OVERSHOOT_SPAN));
        const d0 = push(r[0]!, distinctFrom(r, 0, 1), k0),
            d1 = push(r[n - 1]!, distinctFrom(r, n - 1, -1), k1);
        out[0] = [out[0]![0] + d0[0] - r[0]![0], out[0]![1] + d0[1] - r[0]![1]];
        out[n - 1] = [out[n - 1]![0] + d1[0] - r[n - 1]![0], out[n - 1]![1] + d1[1] - r[n - 1]![1]];
        return out;
    }
    const k = Math.min(n, runOn(n));
    for (let i = 0; i < k; i++) {
        const [x, y] = out[i]!;
        out.push([x + (rnd() * 2 - 1) * RUN_ON_JITTER, y + (rnd() * 2 - 1) * RUN_ON_JITTER]);
    }
    return out;
}

/** A line or ring's passes, the first at `w`, the later ones at 0.7 × `w`; the first pass's run is returned too. */
function passes(
    c: Canvas,
    pts: readonly P[],
    closed: boolean,
    w: number,
    p: Rough,
): { marks: string; first: P[] } {
    let marks = "",
        first: P[] = [];
    if (pts.length === 0) return { marks, first };
    for (let k = 0; k < p.passes; k++) {
        const run = roughLine(pts, closed, c.rnd, p.roughness, p.overshoot);
        if (k === 0) first = run;
        marks += `<path d="${curve(run, false)}" stroke-width="${f(k === 0 ? w : w * LATER_PASS)}"/>`;
    }
    return { marks, first };
}

/**
 * Where the line from `a` to `b` first and last crosses the rings, as fractions of the way from `a` to `b`; undefined
 * when it misses them.
 */
function chord(rs: readonly P[][], a: P, b: P): [number, number] | undefined {
    const dx = b[0] - a[0],
        dy = b[1] - a[1];
    let lo = Infinity,
        hi = -Infinity;
    for (const r of rs)
        for (let i = 0; i < r.length; i++) {
            const [px, py] = r[i]!,
                [qx, qy] = r[(i + 1) % r.length]!;
            const ex = qx - px,
                ey = qy - py;
            const den = dx * ey - dy * ex;
            if (den === 0) continue;
            const t = ((px - a[0]) * ey - (py - a[1]) * ex) / den,
                u = ((px - a[0]) * dy - (py - a[1]) * dx) / den;
            if (u < 0 || u > 1) continue;
            lo = Math.min(lo, t);
            hi = Math.max(hi, t);
        }
    return hi > lo ? [lo, hi] : undefined;
}

/**
 * A body's scribble: one zig-zag through the body, its turns on alternate sides, each where a line across the body
 * (half a spacing from the last, at the scribble's angle) meets its rings, pulled in by up to `TURN_INSET`; wandered,
 * clipped (even-odd) to the rings as their first passes drew them.
 */
function scribble(c: Canvas, rs: readonly P[][], drawn: readonly P[][], p: Rough): string {
    const s = p.scribble;
    const zz: P[] = [];
    let side = 0;
    for (const [a, b] of parallelLines(rs, s.angle, s.spacing / 2, c.rnd(), 0)) {
        const t = chord(rs, a, b);
        if (t === undefined) continue;
        const len = hypot(b[0] - a[0], b[1] - a[1]),
            inset = (c.rnd() * TURN_INSET) / len,
            k = side++ % 2 === 0 ? t[0] + inset : t[1] - inset;
        zz.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]);
    }
    if (zz.length < 2) return "";
    const d = curve(
        wander(resample(zz, false, SCRIBBLE_STEP), c.rnd, p.roughness * SCRIBBLE_DRIFT),
        false,
    );
    const id = clipDef(c, drawn.map((l) => curve(l, true)).join(""), "s");
    return `<g clip-path="url(#${id})"><path d="${d}" stroke-width="${f(s.width)}" stroke-opacity="${s.opacity}"/></g>`;
}

function inkArt(c: Canvas, a: Art, p: Rough): string {
    const wk = (a.wk ?? 1) * p.widthScale,
        w = p.width * wk;
    const under: string[] = [],
        ink: string[] = [];
    const filled = new Set(a.filled ?? []);
    const scribbled = p.scribble.opacity > 0;
    // a solid: the outer ring drifted a little, holes as they are (a drift could pinch one shut), the passes round
    // the outer ring only, and both kept out of the holes where the drifted ring could cross one
    const solid = (s: Shape): void => {
        const rs = rings(s).filter((r) => r.length > 0);
        const outer = rs[0];
        if (outer === undefined) return;
        const ds = rs.map((r, i) => {
            const pts = resample(r, true);
            return curve(
                i === 0 ? wander(pts, c.rnd, p.roughness * SOLID_DRIFT, INERTIA) : pts,
                true,
            );
        });
        const fill = `<path fill="currentColor" stroke="none" fill-rule="evenodd" d="${ds.join("")}"/>`;
        const edge = passes(c, outer, true, w, p).marks;
        if (rs.length === 1) {
            under.push(fill);
            ink.push(edge);
            return;
        }
        const id = clipDef(c, `M-4 -4H28V28H-4Z${ds.slice(1).join("")}`);
        under.push(`<g clip-path="url(#${id})">${fill}</g>`);
        ink.push(`<g clip-path="url(#${id})">${edge}</g>`);
    };
    (a.bodies ?? []).forEach((b, n) => {
        if (filled.has(n)) return solid(b);
        const rs = rings(b).filter((r) => r.length > 0);
        if (rs.length === 0) return;
        const ps = rs.map((r) => passes(c, r, true, w, p));
        if (scribbled)
            under.push(
                scribble(
                    c,
                    rs,
                    // the first pass without its run-on: the ring as it was drawn
                    ps.map((x, i) => x.first.slice(0, resampleCount(rs[i]!, true, PASS_STEP))),
                    p,
                ),
            );
        for (const x of ps) ink.push(x.marks);
    });
    for (const fl of a.fills ?? []) solid(fl);
    for (const l of a.lines ?? [])
        ink.push(passes(c, l.pts, l.closed === true, (l.w ?? p.width) * wk, p).marks);
    for (const [x, y, r] of a.dots ?? [])
        ink.push(
            `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="currentColor" stroke="none"/>`,
        );
    return layered(c, a, under.join("") + ink.join(""), (over) => inkArt(c, over, p));
}

/** The icon's inner markup: defs (ids prefixed `idPrefix`) and the drawn group, seeded from `seed`. */
export function roughBody(art: Art, opts: { seed: string; idPrefix: string; p: Rough }): string {
    const c = newCanvas(opts.seed, opts.idPrefix);
    const g = inkArt(c, art, opts.p);
    return finish(
        c,
        `<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${g}</g>`,
    );
}

/** Points a curve through `n` points writes: its `M` and a cubic (3 points) per point. */
const curveOf = (n: number): number => n * 3 + 1;
/** Points a line's or ring's passes write: each pass's run (a closed loop's run-on too). */
function passWork(pts: readonly P[], closed: boolean, p: Rough): number {
    const n = resampleCount(pts, closed, PASS_STEP);
    return p.passes * curveOf(closed && n >= 2 ? n + Math.min(n, runOn(n)) : n);
}

/**
 * Points a body's scribble writes: the zig-zag through its turns, half a spacing apart over the box's diagonal, each
 * leg at most the diagonal and a spacing long; its clip; and the crossings it tests (every line against every ring
 * segment), so a dense body fails the budget instead of stalling.
 */
function scribbleWork(rs: readonly P[][], p: Rough): number {
    const [x0, y0, x1, y1] = bbox(rs as P[][]),
        s = p.scribble;
    const diag = hypot(x1 - x0, y1 - y0);
    const lines = Math.ceil(diag / (s.spacing / 2)) + 1,
        perLeg = (diag + s.spacing) / SCRIBBLE_STEP + 2;
    let n = curveOf(Math.ceil(lines * perLeg) + 1) + 4;
    for (const r of rs) n += curveOf(resampleCount(r, true, PASS_STEP)) + lines * r.length;
    return n;
}

/** An estimate of the points `roughBody` writes for `art`. */
export function roughWork(art: Art, p: Rough): number {
    let n = 0;
    const filled = new Set(art.filled ?? []);
    // every ring is visited, an empty one too
    const solidWork = (s: Shape): number => {
        const rs = rings(s).filter((r) => r.length > 0);
        if (rs.length === 0) return rings(s).length;
        // the solid, the passes round its outer ring, the holes' clip
        let k = passWork(rs[0]!, true, p) + 8 + rings(s).length;
        for (const r of rs) k += curveOf(resampleCount(r, true)) * 2;
        return k;
    };
    (art.bodies ?? []).forEach((b, i) => {
        if (filled.has(i)) {
            n += solidWork(b);
            return;
        }
        n += rings(b).length;
        const rs = rings(b).filter((r) => r.length > 0);
        if (rs.length === 0) return;
        if (p.scribble.opacity > 0) n += scribbleWork(rs, p);
        for (const r of rs) n += passWork(r, true, p);
    });
    for (const fl of art.fills ?? []) n += solidWork(fl);
    for (const l of art.lines ?? []) n += passWork(l.pts, l.closed === true, p);
    n += (art.dots?.length ?? 0) * 2;
    // the mask's box and white rect, then each region
    if (art.clear?.length) n += 8;
    for (const c of art.clear ?? []) n += c.length * 3 + 1;
    return n + (art.over ? roughWork(art.over, p) : 0);
}
