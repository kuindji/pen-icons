// A stroke of varying width as filled outline polygons, on the portable math: Brush, Dry brush, Neon and Cut paper.
import type { P } from "../../geom/types.js";
import { hypot } from "../../math.js";
import { curve } from "./path.js";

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
    const left: P[] = [],
        right: P[] = [];
    for (let i = 0; i < n; i++) {
        const a = pts[closed ? (i - 1 + n) % n : Math.max(0, i - 1)]!,
            b = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)]!;
        const l = hypot(b[0] - a[0], b[1] - a[1]);
        // a point with no direction (its neighbours coincide) is not offset
        const dx = l > 0 ? (b[0] - a[0]) / l : 0,
            dy = l > 0 ? (b[1] - a[1]) / l : 0;
        const w = halfWidths[i] ?? 0,
            [x, y] = pts[i]!;
        left.push([x - dy * w, y + dx * w]);
        right.push([x + dy * w, y - dx * w]);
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
