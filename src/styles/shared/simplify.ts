// A polyline reduced to its key points (Ramer–Douglas–Peucker), iteratively and with a bounded number of operations.
import type { P } from "../../geom/types.js";
import { hypot } from "../../math.js";

/** The number of doublings from 1 to reach `n + 1`: an integer `log2`, without `Math.log2`. */
export function bits(n: number): number {
    let k = 0;
    for (let v = 1; v < n + 1; v *= 2) k++;
    return k;
}

/** The point distances `simplify` measures on `n` points before it falls back to keeping every 4th point. */
export const simplifyCap = (n: number): number => 16 * n * bits(n);

/** Every `FALLBACK`th remaining point is kept once the cap is reached. */
const FALLBACK = 4;

/** Test-only: the distances measured, and how many simplifications fell back to decimation, since the last reset. */
export const simplifyStats = { measured: 0, capped: 0 };

/** The points without any that repeats the one before it. */
function distinct(pts: readonly P[]): P[] {
    const out: P[] = [];
    for (const p of pts) {
        const q = out[out.length - 1];
        if (q === undefined || q[0] !== p[0] || q[1] !== p[1]) out.push(p);
    }
    return out;
}

/**
 * Ramer–Douglas–Peucker on `pts` (ends kept, repeats kept): a point is kept when it lies farther than `tol` from the
 * chord of its stretch (as a segment, so a stroke doubling back along its own line keeps its far end).
 */
function rdp(pts: readonly P[], tol: number): P[] {
    const n = pts.length;
    if (n < 3) return pts.slice();
    const keep = new Uint8Array(n);
    keep[0] = 1;
    keep[n - 1] = 1;
    let budget = simplifyCap(n),
        capped = false;
    // stretches [a, b] still to split, ends already kept
    const stack: number[] = [0, n - 1];
    while (stack.length > 0) {
        const b = stack.pop()!,
            a = stack.pop()!;
        if (b - a < 2) continue;
        if (capped || budget < b - a - 1) {
            // out of operations: every 4th point of each stretch still open, counted from its start
            capped = true;
            for (let i = a + FALLBACK; i < b; i += FALLBACK) keep[i] = 1;
            continue;
        }
        budget -= b - a - 1;
        simplifyStats.measured += b - a - 1;
        const [ax, ay] = pts[a]!,
            [bx, by] = pts[b]!;
        const dx = bx - ax,
            dy = by - ay,
            len2 = dx * dx + dy * dy;
        let far = -1,
            max = 0;
        for (let i = a + 1; i < b; i++) {
            const [px, py] = pts[i]!;
            // the distance to the segment: to its nearer end past either end
            const t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
            const d =
                t <= 0
                    ? hypot(px - ax, py - ay)
                    : t >= 1
                      ? hypot(px - bx, py - by)
                      : Math.abs(dy * (px - ax) - dx * (py - ay)) / Math.sqrt(len2);
            if (d > max) {
                max = d;
                far = i;
            }
        }
        if (far < 0 || max <= tol) continue;
        keep[far] = 1;
        // the first half is split first (pushed last)
        stack.push(far, b, a, far);
    }
    if (capped) simplifyStats.capped++;
    const out: P[] = [];
    for (let i = 0; i < n; i++) if (keep[i] === 1) out.push(pts[i]!);
    return out;
}

/**
 * The polyline's key points within `tol` of it (Ramer–Douglas–Peucker): its ends, and each point farther than `tol`
 * from the chord of the stretch it lies in; no point repeats the one before it. Iterative (an explicit stack). Once
 * it has measured `simplifyCap(pts.length)` distances, every stretch still open keeps every 4th of its points instead.
 */
export function simplify(pts: readonly P[], tol: number): P[] {
    return distinct(rdp(pts, tol));
}

/** The ring's points without repeats, nor a last point that repeats its first. */
function distinctRing(pts: readonly P[]): P[] {
    const out = distinct(pts);
    const a = out[0],
        z = out[out.length - 1];
    if (out.length > 1 && a![0] === z![0] && a![1] === z![1]) out.pop();
    return out;
}

/**
 * A closed ring's key points, not repeating its start nor any point the one before it: split at its farthest point
 * from its first, each half simplified as a polyline. A ring of fewer than 4 points keeps its points.
 */
export function simplifyRing(ring: readonly P[], tol: number): P[] {
    const n = ring.length;
    if (n < 4) return distinctRing(ring);
    const [ax, ay] = ring[0]!;
    let far = 0,
        fd = -1;
    for (let i = 0; i < n; i++) {
        const d = hypot(ring[i]![0] - ax, ring[i]![1] - ay);
        if (d > fd) {
            fd = d;
            far = i;
        }
    }
    const first = rdp(ring.slice(0, far + 1), tol);
    const second = rdp([...ring.slice(far), ring[0]!], tol);
    return distinctRing([...first.slice(0, -1), ...second.slice(0, -1)]);
}

/** The distances `simplifyRing` measures at most on a ring of `n` points (both halves together). */
export const simplifyRingCap = (n: number): number => (n < 4 ? 0 : 16 * (n + 2) * bits(n + 1));
