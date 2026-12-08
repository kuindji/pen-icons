// Draws an Art as bent glass tubes: every stroke outlined hollow, broken where it bends sharply and once on each closed
// loop, over a faint glow; fills and filled bodies are tube outlines round a stronger glow, dots small rings. Ink is
// currentColor; deterministic.
import { type Art, type P, rings, type Shape } from "../../geom/types.js";
import { atan2, hypot, PI } from "../../math.js";
import { type Canvas, finish, layered, newCanvas } from "../shared/canvas.js";
import { strokeOutline } from "../shared/outline.js";
import { bbox, curve, f, poly, resample, resampleCount } from "../shared/path.js";

/** The tube in the art's units, as `neonForSize` makes it for one size. */
export interface Neon {
    width: number;
    /** The wall before its cap of 0.4 × the tube's width. */
    wall: number;
    /** Degrees. */
    bend: number;
    glow: { width: number; opacity: number };
}

/** A tube's resampling step: the half width is constant, so the outline needs no finer step to stay smooth. */
const TUBE_STEP = 0.7;
/** Each run's ends are pulled back this far, or by `PULL_SHARE` of the run when that is less: the gap between tubes. */
const PULL = 0.4;
const PULL_SHARE = 0.2;
/** The wall is at most this share of the tube's width, so the hollow stays open at any settings. */
const WALL_CAP = 0.4;
/** A filled region's glow is this multiple of the strokes' glow opacity, at most `FILL_GLOW_MAX`. */
const FILL_GLOW = 2;
const FILL_GLOW_MAX = 0.6;
/** A dot's ring has this share of the dot's radius. */
const DOT = 0.8;
/** Points closer than this are one point. */
const SAME = 1e-6;

/** The wall drawn on a tube `w` wide. */
export const effectiveWall = (p: Neon, w: number): number => Math.min(p.wall, WALL_CAP * w);

/** The points with consecutive repeats dropped (and a closed ring's repeated start). */
function distinct(pts: readonly P[], closed: boolean): P[] {
    const out: P[] = [];
    for (const q of pts) {
        const last = out[out.length - 1];
        if (last === undefined || hypot(q[0] - last[0], q[1] - last[1]) > SAME) out.push(q);
    }
    if (closed && out.length > 1) {
        const a = out[0]!,
            z = out[out.length - 1]!;
        if (hypot(a[0] - z[0], a[1] - z[1]) <= SAME) out.pop();
    }
    return out;
}

/** The polyline's length. */
function lengthOf(pts: readonly P[]): number {
    let l = 0;
    for (let i = 1; i < pts.length; i++)
        l += hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
    return l;
}

/** The part of the polyline between `a` and `b` units along it (`0 <= a <= b <= its length`). */
function between(pts: readonly P[], a: number, b: number): P[] {
    const out: P[] = [];
    let s = 0;
    const at = (p: P, q: P, t: number): P => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    for (let i = 1; i < pts.length; i++) {
        const p = pts[i - 1]!,
            q = pts[i]!,
            l = hypot(q[0] - p[0], q[1] - p[1]),
            e = s + l;
        if (l > 0) {
            if (out.length === 0 && e >= a) out.push(at(p, q, (a - s) / l));
            if (out.length > 0) {
                if (e >= b) {
                    out.push(at(p, q, (b - s) / l));
                    return out;
                }
                out.push(q);
            }
        }
        s = e;
    }
    return out.length ? out : [pts[0]!];
}

/** A run with its ends pulled back by 0.4 units each, or 20 % of its length when that is less. */
function pullBack(run: readonly P[]): P[] {
    const l = lengthOf(run);
    if (!(l > 0)) return [run[0]!];
    const cut = Math.min(PULL, PULL_SHARE * l);
    return between(run, cut, l - cut);
}

/**
 * A stroke as the tube's runs: split wherever its direction turns by more than `bendDegrees` (the turn from
 * `atan2(cross, dot)`); a closed stroke with no such point opened once at a seeded point (one draw); each run's ends
 * pulled back by 0.4 units, or 20 % of the run's length when that is less. A stroke of one distinct point is one run
 * of that point; an empty one gives none.
 */
export function tubeRuns(
    pts: readonly P[],
    closed: boolean,
    bendDegrees: number,
    rnd: () => number,
): P[][] {
    const q = distinct(pts, closed),
        n = q.length;
    if (n === 0) return [];
    if (n === 1) return [[q[0]!]];
    const limit = (bendDegrees * PI) / 180;
    const bends: number[] = [];
    for (let i = closed ? 0 : 1; i < (closed ? n : n - 1); i++) {
        const a = q[(i - 1 + n) % n]!,
            b = q[i]!,
            c = q[(i + 1) % n]!;
        const ux = b[0] - a[0],
            uy = b[1] - a[1],
            vx = c[0] - b[0],
            vy = c[1] - b[1];
        if (Math.abs(atan2(ux * vy - uy * vx, ux * vx + uy * vy)) > limit) bends.push(i);
    }
    let line: P[];
    let cuts: number[];
    if (!closed) {
        line = q;
        cuts = bends;
    } else {
        // start the loop at its first bend, or at a seeded point, and come back to it
        const k = bends.length ? bends[0]! : Math.floor(rnd() * n);
        line = [...q.slice(k), ...q.slice(0, k), q[k]!];
        cuts = bends.slice(1).map((i) => i - k);
    }
    const runs: P[][] = [];
    let from = 0;
    for (const i of [...cuts, line.length - 1]) {
        runs.push(pullBack(line.slice(from, i + 1)));
        from = i;
    }
    return runs;
}

/** One width's tubes: their glow (centre lines) and their outlines. */
interface Tubes {
    w: number;
    glow: string[];
    tube: string[];
}

function inkArt(c: Canvas, a: Art, p: Neon): string {
    const wk = a.wk ?? 1;
    const groups = new Map<string, Tubes>();
    const regions: string[] = [],
        circles: string[] = [];
    const tubes = (w: number): Tubes => {
        const key = f(w);
        let g = groups.get(key);
        if (g === undefined) groups.set(key, (g = { w, glow: [], tube: [] }));
        return g;
    };
    /** A ring circle stroked at the tube's wall. */
    const ring = (x: number, y: number, r: number, w: number): void => {
        circles.push(
            `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" stroke-width="${f(effectiveWall(p, w))}"/>`,
        );
    };
    const stroke = (pts: readonly P[], closed: boolean, w: number): void => {
        if (closed) {
            // a loop no wider than the tube is one small ring: its outline would cross itself
            const [x0, y0, x1, y1] = bbox([pts as P[]]),
                size = Math.max(x1 - x0, y1 - y0);
            if (pts.length > 0 && size <= w) {
                const x = (x0 + x1) / 2,
                    y = (y0 + y1) / 2;
                ring(x, y, (size + w) / 2, w);
                tubes(w).glow.push(curve([[x, y]], false));
                return;
            }
        }
        const g = tubes(w);
        for (const run of tubeRuns(pts, closed, p.bend, c.rnd)) {
            if (run.length < 2) {
                const [x, y] = run[0]!;
                ring(x, y, w / 2, w);
                g.glow.push(curve(run, false));
                continue;
            }
            const line = resample(run, false, TUBE_STEP);
            g.glow.push(curve(line, false));
            g.tube.push(
                strokeOutline(
                    line,
                    false,
                    line.map(() => w / 2),
                ),
            );
        }
    };
    const region = (s: Shape): void => {
        const o = Math.min(FILL_GLOW * p.glow.opacity, FILL_GLOW_MAX);
        const d = rings(s)
            .map((r) => poly(r, true))
            .join("");
        if (o > 0 && d !== "")
            regions.push(
                `<path stroke="none" fill="currentColor" fill-opacity="${f(o)}" fill-rule="evenodd" d="${d}"/>`,
            );
    };
    const width = p.width * wk;
    const filled = new Set(a.filled ?? []);
    (a.bodies ?? []).forEach((b, n) => {
        if (filled.has(n)) region(b);
        for (const r of rings(b)) stroke(r, true, width);
    });
    for (const fl of a.fills ?? []) {
        region(fl);
        for (const r of rings(fl)) stroke(r, true, width);
    }
    for (const l of a.lines ?? []) stroke(l.pts, l.closed === true, (l.w ?? p.width) * wk);
    for (const [x, y, r] of a.dots ?? []) ring(x, y, r * DOT, width);
    const glows: string[] = [],
        outlines: string[] = [];
    for (const g of groups.values()) {
        if (p.glow.opacity > 0 && g.glow.length)
            glows.push(
                `<path stroke-width="${f(p.glow.width * g.w)}" stroke-opacity="${f(p.glow.opacity)}" d="${g.glow.join("")}"/>`,
            );
        if (g.tube.length)
            outlines.push(
                `<path stroke-width="${f(effectiveWall(p, g.w))}" d="${g.tube.join("")}"/>`,
            );
    }
    return layered(c, a, [...regions, ...glows, ...outlines, ...circles].join(""), (over) =>
        inkArt(c, over, p),
    );
}

/** The icon's inner markup: defs (ids prefixed `idPrefix`) and the tubes, seeded from `seed`. */
export function neonBody(art: Art, opts: { seed: string; idPrefix: string; p: Neon }): string {
    const c = newCanvas(opts.seed, opts.idPrefix);
    const g = inkArt(c, art, opts.p);
    return finish(
        c,
        `<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${g}</g>`,
    );
}

/**
 * Points a stroke writes, at most: every resampled point of every run (a run's cut ends add up to two each, and there
 * are at most as many runs as points) on both sides of the outline and once in the glow, a cubic (3 points) each;
 * the bend test visits each point once.
 */
const strokeWork = (pts: readonly P[], closed: boolean): number =>
    (resampleCount(pts, closed, TUBE_STEP) + 3 * (pts.length + 1)) * 9 + pts.length + 4;
/** Points a filled region writes. */
const regionWork = (s: Shape): number => rings(s).reduce((n, r) => n + r.length + 1, 0);

/** An estimate of the points `neonBody` writes for `art`. */
export function neonWork(art: Art, p: Neon): number {
    let n = 0;
    for (const b of art.bodies ?? []) {
        n += regionWork(b);
        for (const r of rings(b)) n += strokeWork(r, true);
    }
    for (const fl of art.fills ?? []) {
        n += regionWork(fl);
        for (const r of rings(fl)) n += strokeWork(r, true);
    }
    for (const l of art.lines ?? []) n += strokeWork(l.pts, l.closed === true);
    n += (art.dots?.length ?? 0) * 3;
    // the mask's box and white rect, then each region
    if (art.clear?.length) n += 8;
    for (const c of art.clear ?? []) n += c.length * 3 + 1;
    return n + (art.over ? neonWork(art.over, p) : 0);
}
