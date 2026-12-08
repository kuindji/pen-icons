// Plane geometry on rings: area, containment and crossings. Plain arithmetic only, so results agree across runtimes.

import type { P } from "./types.js";

/** Signed shoelace area: positive for a ring clockwise on screen (y down). */
export function signedArea(ring: readonly P[]): number {
    let a = 0;
    for (let i = 0; i < ring.length; i++) {
        const p = ring[i]!,
            q = ring[(i + 1) % ring.length]!;
        a += p[0] * q[1] - q[0] * p[1];
    }
    return a / 2;
}

/** Even-odd ray casting; a point on an edge may land either way. */
export function insideRing(pt: P, ring: readonly P[]): boolean {
    const [x, y] = pt;
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i]!,
            [xj, yj] = ring[j]!;
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
}

const cross = (ax: number, ay: number, bx: number, by: number): number => ax * by - ay * bx;

/** Parameters along p→q (in [0, 1]) where it meets segment a→b: one for a crossing or touch, two ends for an overlap. */
function meetings(p: P, q: P, a: P, b: P, out: number[]): void {
    const rx = q[0] - p[0],
        ry = q[1] - p[1],
        sx = b[0] - a[0],
        sy = b[1] - a[1];
    const apx = a[0] - p[0],
        apy = a[1] - p[1];
    const denom = cross(rx, ry, sx, sy);
    if (denom !== 0) {
        const t = cross(apx, apy, sx, sy) / denom,
            u = cross(apx, apy, rx, ry) / denom;
        if (t >= 0 && t <= 1 && u >= 0 && u <= 1) out.push(t);
        return;
    }
    if (cross(apx, apy, rx, ry) !== 0) return; // parallel, apart
    const rr = rx * rx + ry * ry;
    if (rr === 0) return;
    for (const e of [a, b]) {
        const t = ((e[0] - p[0]) * rx + (e[1] - p[1]) * ry) / rr;
        if (t >= 0 && t <= 1) out.push(t);
    }
}

/**
 * How far either side of a boundary stretch `ringInsideRegion` looks for ink: far above rounding at 24 units
 * (about 4e-15), below any gap a drawing could mean.
 */
const SIDE = 1e-9;

/** True when `pt` is inside `ring` (even-odd) or on one of its edges. */
export function pointInOrOnRing(pt: P, ring: readonly P[]): boolean {
    return onRing(pt, ring) || insideRing(pt, ring);
}

/** True when `pt` lies on an edge of `ring`, within 1e-12. */
function onRing(pt: P, ring: readonly P[]): boolean {
    for (let i = 0; i < ring.length; i++) {
        const a = ring[i]!,
            b = ring[(i + 1) % ring.length]!;
        const dx = b[0] - a[0],
            dy = b[1] - a[1];
        const len2 = dx * dx + dy * dy;
        const t =
            len2 === 0
                ? 0
                : Math.max(0, Math.min(1, ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / len2));
        const ex = a[0] + dx * t - pt[0],
            ey = a[1] + dy * t - pt[1];
        if (ex * ex + ey * ey <= 1e-24) return true;
    }
    return false;
}

/**
 * True when `ring` lies wholly inside the region `outer` minus `holes`: its vertices are, and so is every stretch
 * of its edges between the points where they meet the region's contours (an edge passing through a hole's
 * corners leaves the region; one touching its boundary does not).
 */
export function ringInsideRegion(
    ring: readonly P[],
    outer: readonly P[],
    holes: readonly P[][],
): boolean {
    const contours = [outer, ...holes];
    const strictly = (pt: P): boolean =>
        insideRing(pt, outer) && !holes.some((h) => insideRing(pt, h));
    const onBoundary = (pt: P): boolean => contours.some((c) => onRing(pt, c));
    // a vertex on the boundary touches it; the stretches either side of it are checked below
    if (!ring.every((v) => onBoundary(v) || strictly(v))) return false;
    for (let i = 0; i < ring.length; i++) {
        const p = ring[i]!,
            q = ring[(i + 1) % ring.length]!;
        const ts = [0, 1];
        for (const c of contours)
            for (let j = 0; j < c.length; j++) meetings(p, q, c[j]!, c[(j + 1) % c.length]!, ts);
        ts.sort((x, y) => x - y);
        for (let k = 1; k < ts.length; k++) {
            const t0 = ts[k - 1]!,
                t1 = ts[k]!;
            if (t1 <= t0) continue;
            const m = (t0 + t1) / 2;
            const mid: P = [p[0] + (q[0] - p[0]) * m, p[1] + (q[1] - p[1]) * m];
            if (!onBoundary(mid)) {
                if (!strictly(mid)) return false;
                continue;
            }
            // a stretch along the boundary: in the ink when the ink lies on one side of it (a hole's edge), not
            // when neither side is (a retraced spur, which encloses nothing)
            const ex = q[0] - p[0],
                ey = q[1] - p[1];
            const len = Math.sqrt(ex * ex + ey * ey);
            const nx = (-(q[1] - p[1]) / len) * SIDE,
                ny = ((q[0] - p[0]) / len) * SIDE;
            if (!strictly([mid[0] + nx, mid[1] + ny]) && !strictly([mid[0] - nx, mid[1] - ny]))
                return false;
        }
    }
    return true;
}

/** The mean of the ring's points. */
export function centroid(pts: readonly P[]): P {
    let x = 0,
        y = 0;
    for (const p of pts) {
        x += p[0];
        y += p[1];
    }
    return pts.length ? [x / pts.length, y / pts.length] : [0, 0];
}
