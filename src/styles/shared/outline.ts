// A stroke of varying width as filled outline polygons, on the portable math: Brush, Dry brush, Neon and Cut paper.
import type { P } from "../../geom/types.js";
import { hypot } from "../../math.js";
import { curve } from "./path.js";

/**
 * The unit normal at each point (the direction from the previous point to the next, turned left); a point whose
 * neighbours coincide has none ([0, 0]).
 */
export function normals(pts: readonly P[], closed: boolean): P[] {
    const n = pts.length;
    const out: P[] = [];
    for (let i = 0; i < n; i++) {
        const a = pts[closed ? (i - 1 + n) % n : Math.max(0, i - 1)]!,
            b = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)]!;
        const l = hypot(b[0] - a[0], b[1] - a[1]);
        const dx = l > 0 ? (b[0] - a[0]) / l : 0,
            dy = l > 0 ? (b[1] - a[1]) / l : 0;
        out.push([-dy, dx]);
    }
    return out;
}

/** The line moved sideways by `off` along its normals (a negative `off` moves it to the right). */
export function offsetLine(pts: readonly P[], closed: boolean, off: number): P[] {
    const nm = normals(pts, closed);
    return pts.map(([x, y], i) => [x + nm[i]![0] * off, y + nm[i]![1] * off]);
}

/**
 * The polygon(s) of a stroke through `pts` with half width `halfWidths[i]` at point i: each point offset left and
 * right along its averaged normal (the direction from the previous point to the next). An open stroke gives one ring
 * (left side, then the right side back); a closed one two rings (left, and right reversed), to be filled nonzero.
 * Fewer than two points give none.
 */
export function outlineRings(
    pts: readonly P[],
    closed: boolean,
    halfWidths: readonly number[],
): P[][] {
    const n = pts.length;
    if (n < 2) return [];
    const nm = normals(pts, closed);
    const left: P[] = [],
        right: P[] = [];
    for (let i = 0; i < n; i++) {
        const [nx, ny] = nm[i]!,
            w = halfWidths[i] ?? 0,
            [x, y] = pts[i]!;
        left.push([x + nx * w, y + ny * w]);
        right.push([x - nx * w, y - ny * w]);
    }
    right.reverse();
    return closed ? [left, right] : [[...left, ...right]];
}

/** The outline's path data: each ring a smooth closed curve. */
export function strokeOutline(
    pts: readonly P[],
    closed: boolean,
    halfWidths: readonly number[],
): string {
    return outlineRings(pts, closed, halfWidths)
        .map((r) => curve(r, true))
        .join("");
}

/** The end taper is this much longer than the start's. */
const END_TAPER = 1.6;
/** A tapered end keeps this fraction of the width, so a short stroke never tapers to nothing. */
const TIP = 0.25;
/** The tapers take at most this fraction of a stroke's length together. */
const TAPER_SHARE = 0.8;

/**
 * Half widths along a brushed stroke: `width` under a slow pressure drift (`pressure` 0: even; one draw per point),
 * and on an open stroke tapers at both ends, `taper` units at the start and 1.6 times that at the end, shrunk on a
 * short stroke so that together they take at most 80 % of it.
 */
export function taperedHalfWidths(
    pts: readonly P[],
    closed: boolean,
    width: number,
    pressure: number,
    taper: number,
    rnd: () => number,
): number[] {
    const n = pts.length;
    const along: number[] = [0];
    for (let i = 1; i < n; i++)
        along.push(along[i - 1]! + hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
    const total = along[n - 1] ?? 0;
    const fit = taper > 0 ? Math.min(1, (TAPER_SHARE * total) / (taper * (1 + END_TAPER))) : 0;
    const start = taper * fit,
        end = taper * END_TAPER * fit;
    let drift = 0;
    return pts.map((_, i) => {
        drift = drift * 0.85 + (rnd() * 2 - 1) * 0.15;
        let w = width * (1 + pressure * 0.5 * drift);
        if (!closed && start > 0) {
            const ramp = Math.min(1, along[i]! / start, (total - along[i]!) / end);
            w *= TIP + (1 - TIP) * Math.sqrt(Math.max(0, ramp));
        }
        return w / 2;
    });
}
