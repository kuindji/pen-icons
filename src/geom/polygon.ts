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

const orient = (a: P, b: P, c: P): number =>
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

/** True when segments ab and cd cross at a single point interior to both (touching does not count). */
export function segmentsCross(a: P, b: P, c: P, d: P): boolean {
    const d1 = orient(c, d, a),
        d2 = orient(c, d, b),
        d3 = orient(a, b, c),
        d4 = orient(a, b, d);
    return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

/** True when some edge of ring `a` crosses some edge of ring `b`. */
export function ringsCross(a: readonly P[], b: readonly P[]): boolean {
    for (let i = 0; i < a.length; i++) {
        const p = a[i]!,
            q = a[(i + 1) % a.length]!;
        for (let j = 0; j < b.length; j++)
            if (segmentsCross(p, q, b[j]!, b[(j + 1) % b.length]!)) return true;
    }
    return false;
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
