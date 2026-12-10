// Draws an Art as bent glass tubes: every stroke outlined hollow, broken where it bends sharply and once on each closed
// loop, over a faint glow; fills and filled bodies are tube outlines round a stronger glow, dots small rings. Ink is
// currentColor; deterministic.
import { type Art, type P, rings, type Shape } from "../../geom/types.js";
import { atan2, hypot, PI } from "../../math.js";
import { type Canvas, finish, layered, newCanvas } from "../shared/canvas.js";
import { offsetLine } from "../shared/outline.js";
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
/** A bend turning at most this much (radians, 160°, give or take round-off) is a seam; a sharper one ends both runs round. */
const MITRE_MAX = (8 * PI) / 9 + 1e-9;
/** The open gap at a seam, between the walls' outer edges. */
const SEAM = 0.35;
/** The open gap where a loop is opened. */
const OPENING = 0.8;
/** Points a run can write beyond its resampled points: caps, extensions, cuts, and the resampling of its cut ends. */
const RUN_EXTRA = 66;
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
            if (out.length === 0 && e > a) out.push(at(p, q, (a - s) / l));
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

/** The unit vector from `a` to `b` ([0, 0] when they meet). */
function unit(a: P, b: P): P {
    const l = hypot(b[0] - a[0], b[1] - a[1]);
    return l > 0 ? [(b[0] - a[0]) / l, (b[1] - a[1]) / l] : [0, 0];
}

/** Where a run meets the next across a sharp bend: the bend's point and the seam's normal (unit, along the way). */
export interface Seam {
    at: P;
    k: P;
    /** A loop's opening: a wider gap. */
    open: boolean;
}

/** One piece of tube: its centre line, and the seam at each end that meets another piece (none: a round end). */
export interface Run {
    pts: P[];
    start: Seam | undefined;
    end: Seam | undefined;
}

/** Calls `visit` with each point's turn (radians, left positive) where the direction can turn: every point of a loop. */
function turns(q: readonly P[], closed: boolean, visit: (i: number, turn: number) => void): void {
    const n = q.length;
    for (let i = closed ? 0 : 1; i < (closed ? n : n - 1); i++) {
        const a = q[(i - 1 + n) % n]!,
            b = q[i]!,
            c = q[(i + 1) % n]!;
        const ux = b[0] - a[0],
            uy = b[1] - a[1],
            vx = c[0] - b[0],
            vy = c[1] - b[1];
        visit(i, atan2(ux * vy - uy * vx, ux * vx + uy * vy));
    }
}

/**
 * The stroke with each tight curve made one sharp corner: a stretch of points turning the same way, each on a radius
 * under `h` (its mean neighbouring step over its turn), that turns more than `limit` in all, as a small rounded tip
 * flattens. The corner is where the lines into and out of the stretch meet (half way across it when they barely
 * meet), so the tube makes one seam there instead of folding its inner side over itself.
 */
function sharpen(q: P[], closed: boolean, limit: number, h: number): P[] {
    const n = q.length;
    const turn: number[] = new Array<number>(n).fill(0);
    const tight: boolean[] = new Array<boolean>(n).fill(false);
    const step = (i: number, j: number): number => hypot(q[j]![0] - q[i]![0], q[j]![1] - q[i]![1]);
    turns(q, closed, (i, t) => {
        turn[i] = t;
        const mean = (step((i - 1 + n) % n, i) + step(i, (i + 1) % n)) / 2;
        tight[i] = t !== 0 && mean < h * Math.abs(t);
    });
    const same = (i: number, j: number): boolean => tight[j]! && turn[i]! * turn[j]! > 0;
    // a loop is walked from a point that no tight stretch runs through
    let from = 0;
    if (closed) {
        from = q.findIndex((_, i) => !same((i - 1 + n) % n, i));
        if (from < 0) return q;
    }
    const corner = new Map<number, P>(),
        drop = new Set<number>();
    for (let m = 0; m < n;) {
        const a = (from + m) % n;
        if (!tight[a]) {
            m++;
            continue;
        }
        let e = m,
            sum = turn[a]!;
        while (e + 1 < n && (closed || from + e + 1 < n) && same(a, (from + e + 1) % n)) {
            e++;
            sum += turn[(from + e) % n]!;
        }
        const b = (from + e) % n;
        if (e > m && Math.abs(sum) > limit) {
            const p1 = q[a]!,
                p2 = q[b]!;
            corner.set(
                a,
                meet(q[(a - 1 + n) % n]!, p1, p2, q[(b + 1) % n]!, 2 * h) ?? [
                    (p1[0] + p2[0]) / 2,
                    (p1[1] + p2[1]) / 2,
                ],
            );
            for (let k = m + 1; k <= e; k++) drop.add((from + k) % n);
        }
        m = e + 1;
    }
    if (!corner.size) return q;
    const out = distinct(
        q.flatMap((p, i) => (drop.has(i) ? [] : [corner.get(i) ?? p])),
        closed,
    );
    // a loop flattened below a triangle, or a line to one point, keeps its curve
    return out.length < (closed ? 3 : 2) ? q : out;
}

/** Where the line through `p0`, `p1` meets the line through `p2`, `p3`, ahead of `p1` and within `reach` of both. */
function meet(p0: P, p1: P, p2: P, p3: P, reach: number): P | undefined {
    const ax = p1[0] - p0[0],
        ay = p1[1] - p0[1],
        bx = p3[0] - p2[0],
        by = p3[1] - p2[1],
        cross = ax * by - ay * bx;
    if (!(Math.abs(cross) > 1e-9 * hypot(ax, ay) * hypot(bx, by))) return undefined;
    const s = ((p2[0] - p1[0]) * by - (p2[1] - p1[1]) * bx) / cross;
    const x: P = [p1[0] + ax * s, p1[1] + ay * s];
    return s >= 0 &&
        hypot(x[0] - p1[0], x[1] - p1[1]) <= reach &&
        hypot(x[0] - p2[0], x[1] - p2[1]) <= reach
        ? x
        : undefined;
}

/** The stroke's points as the tube follows them: repeats dropped, tight curves sharpened (`w`: the tube's width). */
const tubePoints = (pts: readonly P[], closed: boolean, limit: number, w: number): P[] =>
    distinct(sharpen(distinct(pts, closed), closed, limit, w / 2), closed);

/** How many runs `tubeRuns` makes of a stroke whose tube points are `q` (two or more). */
function runCount(q: readonly P[], closed: boolean, limit: number): number {
    let bends = 0;
    turns(q, closed, (_, turn) => {
        if (Math.abs(turn) > limit) bends++;
    });
    return closed ? Math.max(1, bends) : bends + 1;
}

/**
 * A stroke as the tube's runs: split wherever its direction turns by more than `bendDegrees` (the turn from
 * `atan2(cross, dot)`); a closed stroke with no such point opened once at a seeded point. A closed stroke draws one
 * number, whether it uses it or not. A bend that turns at most 160° is a seam: both runs reach the bend's point and are
 * cut along its bisector when outlined; a loop's opening is a seam too, with a wider gap. Every other end (a line's
 * own end, a sharper bend) is round, pulled back by 0.4 units, or by 20 % of the run's length when that is less. A
 * stroke of one distinct point is one run of that point; an empty one gives none.
 */
export function tubeRuns(
    pts: readonly P[],
    closed: boolean,
    bendDegrees: number,
    rnd: () => number,
    width = 0,
): Run[] {
    const draw = closed ? rnd() : 0;
    const limit = (bendDegrees * PI) / 180;
    const q = tubePoints(pts, closed, limit, width),
        n = q.length;
    if (n === 0) return [];
    if (n === 1) return [{ pts: [q[0]!], start: undefined, end: undefined }];
    const bends: number[] = [];
    const seams = new Map<number, Seam>();
    /** The seam across the point `i`: the normal halves the turn there. */
    const seam = (i: number, open: boolean): Seam => {
        const b = q[i]!,
            u = unit(q[(i - 1 + n) % n]!, b),
            v = unit(b, q[(i + 1) % n]!);
        return { at: b, k: unit([0, 0], [u[0] + v[0], u[1] + v[1]]), open };
    };
    turns(q, closed, (i, turn) => {
        if (Math.abs(turn) <= limit) return;
        bends.push(i);
        if (Math.abs(turn) <= MITRE_MAX) seams.set(i, seam(i, false));
    });
    let line: P[];
    let cuts: number[];
    let seamAt: (j: number) => Seam | undefined;
    if (!closed) {
        line = q;
        cuts = bends;
        seamAt = (j) => seams.get(j);
    } else {
        // start the loop at its first bend, or open it at a seeded point, and come back to it
        const k = bends.length ? bends[0]! : Math.floor(draw * n);
        if (!bends.length) seams.set(k, seam(k, true));
        line = [...q.slice(k), ...q.slice(0, k), q[k]!];
        cuts = bends.slice(1).map((i) => i - k);
        seamAt = (j) => seams.get((j + k) % n);
    }
    const runs: Run[] = [];
    let from = 0;
    for (const i of [...cuts, line.length - 1]) {
        const run = line.slice(from, i + 1),
            l = lengthOf(run),
            start = from > 0 || closed ? seamAt(from) : undefined,
            end = i < line.length - 1 || closed ? seamAt(i) : undefined;
        if (!(l > 0)) runs.push({ pts: [run[0]!], start: undefined, end: undefined });
        else {
            const cut = Math.min(PULL, PULL_SHARE * l);
            runs.push({
                pts: between(run, start ? 0 : cut, end ? l : l - cut),
                start,
                end,
            });
        }
        from = i;
    }
    return runs;
}

/**
 * One side of a tube fitted to the seam at its end: cut where it crosses the line `gap / 2` short of the seam, or
 * carried on along `u` to that line when it stops short of it. Empty when the whole side lies past the line.
 */
function fitEnd(side: P[], s: Seam, u: P, gap: number, reach: number): P[] {
    const depth = (x: P): number => (x[0] - s.at[0]) * s.k[0] + (x[1] - s.at[1]) * s.k[1] + gap / 2;
    let i = side.length - 1;
    if (i < 0) return [];
    let kept: P[], end: P;
    const d = depth(side[i]!);
    if (d <= 0) {
        const t = Math.min(-d / (u[0] * s.k[0] + u[1] * s.k[1]), reach);
        if (!(t > SAME)) return side;
        kept = side;
        end = [side[i]![0] + u[0] * t, side[i]![1] + u[1] * t];
    } else {
        while (i >= 0 && depth(side[i]!) > 0) i--;
        if (i < 0) return [];
        const a = side[i]!,
            b = side[i + 1]!,
            da = depth(a),
            t = da / (da - depth(b));
        kept = side.slice(0, i + 1);
        end = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    }
    // a last step much shorter than the others would bend the curve past the cut: the point before it gives way
    const last = kept[kept.length - 1]!;
    if (kept.length > 1 && hypot(end[0] - last[0], end[1] - last[1]) < TUBE_STEP / 2)
        kept = kept.slice(0, -1);
    return [...kept, end];
}

/** As `fitEnd`, at the side's start. */
const fitStart = (side: P[], s: Seam, u: P, gap: number, reach: number): P[] =>
    fitEnd(
        [...side].reverse(),
        { ...s, k: [-s.k[0], -s.k[1]] },
        [-u[0], -u[1]],
        gap,
        reach,
    ).reverse();

/** Three points of a round end at `e` facing `u`, from the side at `+n` to the side at `-n`, radius `h`. */
function cap(e: P, u: P, n: P, h: number): P[] {
    const r = h * Math.sqrt(0.5);
    return [
        [e[0] + (n[0] + u[0]) * r, e[1] + (n[1] + u[1]) * r],
        [e[0] + u[0] * h, e[1] + u[1] * h],
        [e[0] + (u[0] - n[0]) * r, e[1] + (u[1] - n[1]) * r],
    ];
}

/** The polygon's part on the near side of the seam's line, `gap / 2` short of it (Sutherland–Hodgman). */
function clipToSeam(poly_: readonly P[], s: Seam, gap: number, sign: 1 | -1): P[] {
    const depth = (x: P): number =>
        sign * ((x[0] - s.at[0]) * s.k[0] + (x[1] - s.at[1]) * s.k[1]) + gap / 2;
    const out: P[] = [];
    for (let i = 0; i < poly_.length; i++) {
        const a = poly_[i]!,
            b = poly_[(i + 1) % poly_.length]!,
            da = depth(a),
            db = depth(b);
        if (da <= 0) out.push(a);
        if (da <= 0 !== db <= 0) {
            const t = da / (da - db);
            out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
        }
    }
    return out;
}

/**
 * The side without the points that fold past the cut of the run's start or end seam near it (within `4 h` of the
 * bend: a sharp turn the tube does not break at, just before a seam, can fold its inner side across the next run).
 * The side's own ends, on the cuts, stay.
 */
function unfold(side: P[], run: Run, wall: number, h: number): P[] {
    const past = (x: P, s: Seam | undefined, sign: 1 | -1): boolean =>
        s !== undefined &&
        hypot(x[0] - s.at[0], x[1] - s.at[1]) < 4 * h &&
        sign * ((x[0] - s.at[0]) * s.k[0] + (x[1] - s.at[1]) * s.k[1]) + seamGap(s, wall) / 2 >
            1e-6;
    return side.filter(
        (x, i) =>
            i === 0 || i === side.length - 1 || !(past(x, run.end, 1) || past(x, run.start, -1)),
    );
}

/** The gap a seam leaves between the walls' outer edges, for a wall `wall` wide. */
const seamGap = (s: Seam, wall: number): number => (s.open ? OPENING : SEAM) + wall;

/**
 * A run's tube as outline path data, half width `h`: its two sides, round where the run ends and cut straight along
 * a seam (`seamGap` short of it). A run too short for its seams is the polygon of its sides carried past each seam
 * and clipped to it, straight-edged, so it never crosses its neighbour; nothing when no part of it is left. None for
 * a run of one point.
 */
function tubeOutline(run: Run, h: number, wall: number): string {
    const line = resample(run.pts, false, TUBE_STEP),
        n = line.length;
    if (n < 2) return "";
    const u0 = unit(line[0]!, line[1]!),
        u1 = unit(line[n - 2]!, line[n - 1]!);
    const left = offsetLine(line, false, h),
        right = offsetLine(line, false, -h);
    const endCap = run.end ? [] : cap(line[n - 1]!, u1, [-u1[1], u1[0]], h),
        startCap = run.start ? [] : cap(line[0]!, [-u0[0], -u0[1]], [u0[1], -u0[0]], h);
    let l = left,
        r = right;
    if (run.end) {
        l = fitEnd(l, run.end, u1, seamGap(run.end, wall), h);
        r = fitEnd(r, run.end, u1, seamGap(run.end, wall), h);
    }
    if (run.start) {
        l = fitStart(l, run.start, u0, seamGap(run.start, wall), h);
        r = fitStart(r, run.start, u0, seamGap(run.start, wall), h);
    }
    // a loop with one seam starts and ends there: its two ends lie on either side of the one cut
    const shared = run.start !== undefined && run.start === run.end;
    if (!shared) {
        l = unfold(l, run, wall, h);
        r = unfold(r, run, wall, h);
    }
    if (l.length < 2 || r.length < 2) {
        if (shared) {
            // too short to open: the tube's outer side only, a closed ring (its inner side would cross itself)
            const ring = line.slice(0, -1),
                a = offsetLine(ring, true, h),
                b = offsetLine(ring, true, -h),
                size = (pts: P[]): number => {
                    const [x0, y0, x1, y1] = bbox([pts]);
                    return x1 - x0 + (y1 - y0);
                };
            return curve(size(a) >= size(b) ? a : b, true);
        }
        // too short for its seams: carry the sides past each seam (at most `h`), then clip the polygon to the seams
        const past = (pts: P[], s: Seam | undefined, u: P, atEnd: boolean): P[] => {
            if (s === undefined) return pts;
            const k = Math.min(
                (2 * h + seamGap(s, wall)) / Math.max(u[0] * s.k[0] + u[1] * s.k[1], 0.5),
                h,
            );
            const e = atEnd ? pts[pts.length - 1]! : pts[0]!,
                x: P = atEnd
                    ? [e[0] + u[0] * k, e[1] + u[1] * k]
                    : [e[0] - u[0] * k, e[1] - u[1] * k];
            return atEnd ? [...pts, x] : [x, ...pts];
        };
        const side = (pts: P[]): P[] => past(past(pts, run.end, u1, true), run.start, u0, false);
        let shape = [...side(left), ...endCap, ...side(right).reverse(), ...startCap];
        if (run.end) shape = clipToSeam(shape, run.end, seamGap(run.end, wall), 1);
        if (run.start) shape = clipToSeam(shape, run.start, seamGap(run.start, wall), -1);
        return shape.length < 3 ? "" : poly(shape, true);
    }
    const back = r.reverse();
    if (!run.start && !run.end) return curve([...l, ...endCap, ...back, ...startCap], true);
    // a seam is a straight edge: the outline is open curves joined by straight lines, closed by one
    if (!run.start) return curve([...back, ...startCap, ...l], false) + "Z";
    if (!run.end) return curve([...l, ...endCap, ...back], false) + "Z";
    return `${curve(l, false)}${curve(back, false).replace(/^M/, "L")}Z`;
}

/** A loop whose box is no wider than the tube `w`: its ring's centre and radius (none when it is wider or empty). */
function tiny(pts: readonly P[], w: number): [x: number, y: number, r: number] | undefined {
    if (pts.length === 0) return undefined;
    const [x0, y0, x1, y1] = bbox([pts as P[]]),
        size = Math.max(x1 - x0, y1 - y0);
    return size <= w ? [(x0 + x1) / 2, (y0 + y1) / 2, (size + w) / 2] : undefined;
}

/** One width's tubes: their glow (centre lines) and their outlines. */
interface Tubes {
    w: number;
    glow: string[];
    tube: string[];
}

function inkArt(c: Canvas, a: Art, p: Neon, animated: boolean): string {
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
    /** A ring circle stroked at the tube's wall, never wider than its radius, so its middle stays open. */
    const ring = (x: number, y: number, r: number, w: number): void => {
        circles.push(
            `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" stroke-width="${f(Math.min(effectiveWall(p, w), r))}"/>`,
        );
    };
    const stroke = (pts: readonly P[], closed: boolean, w: number): void => {
        // a loop no wider than the tube is one small ring, like a dot: its outline would cross itself
        const small = closed ? tiny(pts, w) : undefined;
        if (small !== undefined) {
            if (closed) c.rnd(); // the draw a loop makes, so the loops after it open where they would
            ring(small[0], small[1], small[2], w);
            return;
        }
        const g = tubes(w),
            wall = effectiveWall(p, w);
        for (const run of tubeRuns(pts, closed, p.bend, c.rnd, w)) {
            if (run.pts.length < 2) {
                const [x, y] = run.pts[0]!;
                ring(x, y, w / 2, w);
                continue;
            }
            g.glow.push(curve(resample(run.pts, false, TUBE_STEP), false));
            const d = tubeOutline(run, w / 2, wall);
            if (d !== "") g.tube.push(d);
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
                `<path stroke-width="${f(p.glow.width * g.w)}" stroke-opacity="${f(p.glow.opacity)}" d="${g.glow.join("")}"${animated ? ' data-pi-anim="glow"' : ""}/>`,
            );
        if (g.tube.length)
            outlines.push(
                `<path stroke-width="${f(effectiveWall(p, g.w))}" d="${g.tube.join("")}"/>`,
            );
    }
    return layered(c, a, [...regions, ...glows, ...outlines, ...circles].join(""), (over) =>
        inkArt(c, over, p, animated),
    );
}

/**
 * The icon's inner markup: defs (ids prefixed `idPrefix`) and the tubes, seeded from `seed`. `animated` tags each
 * glow path `data-pi-anim="glow"` (flicker) and changes nothing else.
 */
export function neonBody(
    art: Art,
    opts: { seed: string; idPrefix: string; p: Neon; animated?: boolean },
): string {
    const c = newCanvas(opts.seed, opts.idPrefix);
    const g = inkArt(c, art, opts.p, opts.animated === true);
    return finish(
        c,
        `<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${g}</g>`,
    );
}

/**
 * Points a stroke writes, at most: a small ring for a stroke no wider than the tube (after the box scan); otherwise
 * every resampled point of the sharpened stroke on both sides of the outline and once in the glow, a cubic (3 points)
 * each, and each run's caps, cuts and extensions; the bend tests and sharpening visit each point a few times.
 */
function strokeWork(pts: readonly P[], closed: boolean, w: number, p: Neon): number {
    if (pts.length === 0) return 1;
    if (closed && tiny(pts, w) !== undefined) return pts.length + 4;
    // the points the tube follows: sharpening moves corners, so it is resampled from these
    const limit = (p.bend * PI) / 180,
        q = tubePoints(pts, closed, limit, w);
    return (
        resampleCount(q, closed, TUBE_STEP) * 9 +
        runCount(q, closed, limit) * RUN_EXTRA +
        4 * pts.length +
        4
    );
}
/** Points a filled region writes. */
const regionWork = (s: Shape): number => rings(s).reduce((n, r) => n + r.length + 1, 0);

/** An estimate of the points `neonBody` writes for `art`. */
export function neonWork(art: Art, p: Neon): number {
    const wk = art.wk ?? 1,
        width = p.width * wk;
    let n = 0;
    for (const b of art.bodies ?? []) {
        n += regionWork(b);
        for (const r of rings(b)) n += strokeWork(r, true, width, p);
    }
    for (const fl of art.fills ?? []) {
        n += regionWork(fl);
        for (const r of rings(fl)) n += strokeWork(r, true, width, p);
    }
    for (const l of art.lines ?? [])
        n += strokeWork(l.pts, l.closed === true, (l.w ?? p.width) * wk, p);
    n += (art.dots?.length ?? 0) * 3;
    // the mask's box and white rect, then each region
    if (art.clear?.length) n += 8;
    for (const c of art.clear ?? []) n += c.length * 3 + 1;
    return n + (art.over ? neonWork(art.over, p) : 0);
}
