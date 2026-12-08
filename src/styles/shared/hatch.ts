// Parallel lines across a region, as Pen's hatch lays them: Dry brush's scrub, Pencil, Rough and Spatter.
import type { P } from "../../geom/types.js";
import { cos, PI, sin } from "../../math.js";
import { bbox } from "./path.js";

/** The lines' direction and normal, and the extent of the rings' box along each (the latter widened by `margin`). */
function span(
    rings: readonly P[][],
    angle: number,
    margin: number,
): { d: P; nrm: P; lo: number; hi: number; s0: number; s1: number } | undefined {
    const [x0, y0, x1, y1] = bbox(rings);
    if (!(x1 >= x0 && y1 >= y0)) return undefined;
    const a = (angle * PI) / 180,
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
    return {
        d,
        nrm,
        lo: Math.min(...proj),
        hi: Math.max(...proj),
        s0: Math.min(...along) - margin,
        s1: Math.max(...along) + margin,
    };
}

/**
 * Lines across the rings' bounding box at `angle` degrees, `spacing` apart, each as its two ends: the first `phase`
 * of a spacing in from the box's edge, each running `margin` past the box at both ends. None for empty rings or a
 * spacing that is not positive.
 */
export function parallelLines(
    rings: readonly P[][],
    angle: number,
    spacing: number,
    phase = 0.5,
    margin = 1,
): [P, P][] {
    const s = span(rings, angle, margin);
    if (s === undefined || !(spacing > 0)) return [];
    const { d, nrm, lo, hi, s0, s1 } = s;
    const out: [P, P][] = [];
    for (let i = 0, t = lo + spacing * phase; t < hi; t = lo + spacing * (phase + ++i))
        out.push([
            [nrm[0] * t + d[0] * s0, nrm[1] * t + d[1] * s0],
            [nrm[0] * t + d[0] * s1, nrm[1] * t + d[1] * s1],
        ]);
    return out;
}
