// Path helpers every style draws with: number formatting, resampling, the pen's slow drift, and path data.
import type { P } from "../../geom/types.js";
import { hypot } from "../../math.js";

/** A coordinate with at most two decimals, as Pen writes it. */
export const f = (n: number): string => (Math.round(n * 100) / 100).toString();

/**
 * Numbers as compact path data: two decimals, no leading zero, a space only where the next number does not start
 * with `-` or (after a number with a point) with `.`.
 */
export function nums(values: readonly number[]): string {
    let out = "",
        dot = false;
    for (const v of values) {
        const s = f(v).replace(/^(-?)0\./, "$1.");
        if (out !== "" && !(s.startsWith("-") || (dot && s.startsWith(".")))) out += " ";
        out += s;
        dot = s.includes(".");
    }
    return out;
}

/** Rounded to two decimals, as `f` writes it. */
const round2 = (n: number): number => Math.round(n * 100) / 100;

/** Points `discs` writes per circle: a move and two arcs. */
export const DISC_WORK = 8;

/**
 * Circles (centre and radius) as one path's data in compact numbers: each two relative arcs, moved to from the last
 * one's start; a radius that rounds to 0 is left out.
 */
export function discs(circles: readonly (readonly [x: number, y: number, r: number])[]): string {
    let d = "",
        px = 0,
        py = 0;
    for (const [x, y, r] of circles) {
        const rr = round2(r);
        if (!(rr > 0)) continue;
        const sx = round2(x - rr),
            sy = round2(y);
        d += d === "" ? `M${nums([sx, sy])}` : `m${nums([sx - px, sy - py])}`;
        d += `a${nums([rr, rr, 0, 1, 0, 2 * rr, 0])}a${nums([rr, rr, 0, 1, 0, -2 * rr, 0])}`;
        px = sx;
        py = sy;
    }
    return d;
}

/** Pen's resampling step, in art units. */
export const STEP = 0.55;

/** The polyline resampled at about `step` units, its corners kept; closed rings do not repeat their start. */
export function resample(pts: readonly P[], closed: boolean, step = STEP): P[] {
    const out: P[] = [],
        n = pts.length;
    if (n === 0) return [];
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

/** How many points `resample(pts, closed, step)` returns, without making them. */
export function resampleCount(pts: readonly P[], closed: boolean, step = STEP): number {
    const n = pts.length;
    if (n <= 1) return n;
    let k = 0;
    for (let i = 0; i < (closed ? n : n - 1); i++) {
        const [ax, ay] = pts[i]!,
            [bx, by] = pts[(i + 1) % n]!;
        k += Math.max(1, Math.round(hypot(bx - ax, by - ay) / step));
    }
    return closed ? k : k + 1;
}

/**
 * A slow random walk: the pen drifts a little, it does not shake. Each step keeps `inertia` of the last drift and
 * adds the rest as a random kick; two draws per point, x then y.
 */
export function wander(pts: P[], rnd: () => number, amp: number, inertia = 0.82): P[] {
    // Pen's literal kick: 1 - 0.82 is not exactly 0.18 in binary, and Pen's output must not move
    const kick = inertia === 0.82 ? 0.18 : 1 - inertia;
    let wx = 0,
        wy = 0;
    return pts.map(([x, y]): P => {
        wx = wx * inertia + (rnd() * 2 - 1) * kick;
        wy = wy * inertia + (rnd() * 2 - 1) * kick;
        return [x + wx * amp * 3, y + wy * amp * 3];
    });
}

/** A smooth path through the points: Catmull-Rom converted to cubic Béziers. One point is a tiny dash. */
export function curve(pts: readonly P[], closed: boolean): string {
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

/** Straight segments through the points (`M…L…`), closed with `Z` when `closed`. */
export function poly(pts: readonly P[], closed: boolean): string {
    if (pts.length === 0) return "";
    let d = "";
    for (let i = 0; i < pts.length; i++)
        d += `${i === 0 ? "M" : "L"}${f(pts[i]![0])} ${f(pts[i]![1])}`;
    return closed ? d + "Z" : d;
}

/** The distance from `q` to the segment from `a` to `b`. */
export function segDist([x, y]: P, [ax, ay]: P, [bx, by]: P): number {
    const dx = bx - ax,
        dy = by - ay,
        l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
    return hypot(x - ax - t * dx, y - ay - t * dy);
}

/**
 * Whether two closed rings come within `margin` of each other: a vertex of either within `margin` of a segment of
 * the other (two segments that do not cross are nearest at an endpoint). Segment pairs whose boxes, grown by
 * `margin`, miss each other are skipped.
 */
export function ringsWithin(a: readonly P[], b: readonly P[], margin: number): boolean {
    const near = (p: readonly P[], q: readonly P[]): boolean => {
        const [x0, y0, x1, y1] = bbox([p as P[]]);
        for (let j = 0; j < q.length; j++) {
            const s0 = q[j]!,
                s1 = q[(j + 1) % q.length]!;
            if (
                Math.min(s0[0], s1[0]) > x1 + margin ||
                Math.max(s0[0], s1[0]) < x0 - margin ||
                Math.min(s0[1], s1[1]) > y1 + margin ||
                Math.max(s0[1], s1[1]) < y0 - margin
            )
                continue;
            for (const v of p) if (segDist(v, s0, s1) < margin) return true;
        }
        return false;
    };
    return a.length > 0 && b.length > 0 && (near(a, b) || near(b, a));
}

/** The bounding box of every point of the rings: `[x0, y0, x1, y1]`. */
export function bbox(rings: readonly P[][]): [x0: number, y0: number, x1: number, y1: number] {
    let x0 = Infinity,
        y0 = Infinity,
        x1 = -Infinity,
        y1 = -Infinity;
    for (const r of rings)
        for (const [x, y] of r) {
            x0 = Math.min(x0, x);
            y0 = Math.min(y0, y);
            x1 = Math.max(x1, x);
            y1 = Math.max(y1, y);
        }
    return [x0, y0, x1, y1];
}
