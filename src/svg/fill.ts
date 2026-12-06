// The area SVG fills for a set of rings under a fill rule, as simple regions with holes, each traced back to the
// source rings that draw its contours.

import ClipperLib from "clipper-lib";
import type { P } from "../geom/types.js";
import { SvgError } from "./errors.js";

export interface FilledRegion {
    outer: P[];
    holes: P[][];
    /** Indices into the input rings: rings sharing a stretch of the outer contour. */
    outerSources: number[];
    /** Same for any of the holes. */
    holeSources: number[];
}

/** Output vertices one icon may produce. */
export const MAX_FILL_VERTICES = 20_000;
/**
 * Points where a contour of the plain union touches itself. Splitting them (Clipper's StrictlySimple) costs
 * roughly their cube: 1000 take under 0.1 s, 3000 several seconds.
 */
export const MAX_SELF_TOUCHES = 1000;

const SCALE = 2 ** 20;
/** In scaled units: how far apart two segments may be, and how long their shared stretch must be. */
const TOL = 2;
/** Grid cell for the source-segment index, in scaled units (one box unit). */
const CELL = SCALE;
/** A segment whose box spans more cells than this goes to a list checked against every edge. */
const MAX_CELLS = 64;

type IntPath = ClipperLib.IntPoint[];

interface Seg {
    ax: number;
    ay: number;
    bx: number;
    by: number;
    ring: number;
    /** Index of the edge in its ring: from point `edge` to the next. */
    edge: number;
}

const toInt = (r: readonly P[]): IntPath =>
    r.map(([x, y]) => ({ X: Math.round(x * SCALE), Y: Math.round(y * SCALE) }));
const fromInt = (r: IntPath): P[] => r.map((p): P => [p.X / SCALE, p.Y / SCALE]);

/**
 * True when contour edge a→b and source segment c→d share a stretch longer than TOL: the projection of c→d on
 * the edge's direction overlaps the edge by more than TOL, and at both ends of that overlap the two segments are
 * within TOL of each other.
 */
function overlaps(a: [number, number], b: [number, number], s: Seg): boolean {
    const ex = b[0] - a[0],
        ey = b[1] - a[1];
    const len = Math.sqrt(ex * ex + ey * ey);
    if (len === 0) return false;
    const ux = ex / len,
        uy = ey / len;
    const tc = (s.ax - a[0]) * ux + (s.ay - a[1]) * uy,
        td = (s.bx - a[0]) * ux + (s.by - a[1]) * uy;
    if (tc === td) return false;
    const lo = Math.max(0, Math.min(tc, td)),
        hi = Math.min(len, Math.max(tc, td));
    if (hi - lo <= TOL) return false;
    const close = (t: number): boolean => {
        const k = (t - tc) / (td - tc);
        const dx = s.ax + (s.bx - s.ax) * k - (a[0] + ux * t),
            dy = s.ay + (s.by - s.ay) * k - (a[1] + uy * t);
        return dx * dx + dy * dy <= TOL * TOL;
    };
    return close(lo) && close(hi);
}

/** Source segments bucketed by grid cell, so each contour edge meets only its neighbours. */
class SegmentIndex {
    private readonly cells = new Map<number, Seg[]>();
    private readonly wide: Seg[] = [];

    constructor(rings: readonly IntPath[]) {
        rings.forEach((r, ring) => {
            for (let i = 0; i < r.length; i++) {
                const p = r[i]!,
                    q = r[(i + 1) % r.length]!;
                if (p.X === q.X && p.Y === q.Y) continue;
                const s: Seg = { ax: p.X, ay: p.Y, bx: q.X, by: q.Y, ring, edge: i };
                const [cx0, cy0, cx1, cy1] = cellBox(p.X, p.Y, q.X, q.Y);
                if ((cx1 - cx0 + 1) * (cy1 - cy0 + 1) > MAX_CELLS) {
                    this.wide.push(s);
                    continue;
                }
                for (let cx = cx0; cx <= cx1; cx++)
                    for (let cy = cy0; cy <= cy1; cy++) {
                        const key = cellKey(cx, cy);
                        const list = this.cells.get(key);
                        if (list) list.push(s);
                        else this.cells.set(key, [s]);
                    }
            }
        });
    }

    /** Segments that may lie within TOL of the segment from (ax, ay) to (bx, by). */
    *near(ax: number, ay: number, bx: number, by: number): Generator<Seg> {
        yield* this.wide;
        const [cx0, cy0, cx1, cy1] = cellBox(ax, ay, bx, by);
        for (let cx = cx0; cx <= cx1; cx++)
            for (let cy = cy0; cy <= cy1; cy++) yield* this.cells.get(cellKey(cx, cy)) ?? [];
    }
}

const cellBox = (
    ax: number,
    ay: number,
    bx: number,
    by: number,
): [number, number, number, number] => [
    Math.floor((Math.min(ax, bx) - TOL) / CELL),
    Math.floor((Math.min(ay, by) - TOL) / CELL),
    Math.floor((Math.max(ax, bx) + TOL) / CELL),
    Math.floor((Math.max(ay, by) + TOL) / CELL),
];
// points lie in [-48, 72] box units, so cells lie in [-49, 73]
const cellKey = (cx: number, cy: number): number => (cx + 256) * 1024 + (cy + 256);

/** Indices of the rings that share a stretch of `contour`, ascending. */
function sourcesOf(contour: IntPath, index: SegmentIndex): number[] {
    const found = new Set<number>();
    for (let i = 0; i < contour.length; i++) {
        const p = contour[i]!,
            q = contour[(i + 1) % contour.length]!;
        const a: [number, number] = [p.X, p.Y],
            b: [number, number] = [q.X, q.Y];
        for (const s of index.near(p.X, p.Y, q.X, q.Y))
            if (!found.has(s.ring) && overlaps(a, b, s)) found.add(s.ring);
    }
    return [...found].sort((x, y) => x - y);
}

function union(
    paths: IntPath[],
    fill: ClipperLib.PolyFillType,
    strict: boolean,
): ClipperLib.PolyTree {
    const clipper = new ClipperLib.Clipper();
    clipper.StrictlySimple = strict;
    clipper.AddPaths(paths, ClipperLib.PolyType.ptSubject, true);
    const tree = new ClipperLib.PolyTree();
    clipper.Execute(ClipperLib.ClipType.ctUnion, tree, fill, fill);
    return tree;
}

function* contours(node: ClipperLib.PolyNode): Generator<IntPath> {
    for (const child of node.Childs()) {
        yield child.Contour();
        yield* contours(child);
    }
}

function checkVertices(tree: ClipperLib.PolyTree, maxVertices: number): void {
    let vertices = 0;
    for (const c of contours(tree)) vertices += c.length;
    if (vertices > maxVertices)
        throw new SvgError(
            "too-complex",
            `the filled region has more than ${maxVertices} vertices`,
        );
}

/** True when integer point v lies strictly inside segment s (on it, between its ends). */
function onSegmentInterior(vx: number, vy: number, s: Seg): boolean {
    if (s.ax !== s.bx) {
        if (!(Math.min(s.ax, s.bx) < vx && vx < Math.max(s.ax, s.bx))) return false;
    } else if (!(Math.min(s.ay, s.by) < vy && vy < Math.max(s.ay, s.by))) return false;
    // the cross product, exact: products of scaled coordinates can pass 2^53
    const cross = (s.bx - s.ax) * (vy - s.ay) - (s.by - s.ay) * (vx - s.ax);
    if (Math.abs(cross) >= 1024) return false;
    return BigInt(s.bx - s.ax) * BigInt(vy - s.ay) - BigInt(s.by - s.ay) * BigInt(vx - s.ax) === 0n;
}

/**
 * Points where a contour touches itself: a vertex repeated, or a vertex on the interior of another of its edges
 * (Clipper's plain union leaves both; StrictlySimple splits them).
 */
function selfTouches(tree: ClipperLib.PolyTree): number {
    let n = 0;
    for (const c of contours(tree)) {
        const seen = new Set<string>();
        for (const p of c) {
            const key = `${p.X},${p.Y}`;
            if (seen.has(key)) n++;
            else seen.add(key);
        }
        const index = new SegmentIndex([c]);
        c.forEach((p, i) => {
            const before = (i + c.length - 1) % c.length;
            for (const s of index.near(p.X, p.Y, p.X, p.Y))
                if (s.edge !== i && s.edge !== before && onSegmentInterior(p.X, p.Y, s)) {
                    n++;
                    break;
                }
        });
    }
    return n;
}

/**
 * The region `rings` fill under `rule`, exactly as SVG fills it: each outer contour with its direct holes; an
 * island inside a hole is a region of its own. Throws `too-complex` past `maxVertices` output vertices.
 */
export function resolveFill(
    rings: readonly P[][],
    rule: "nonzero" | "evenodd",
    maxVertices = MAX_FILL_VERTICES,
): FilledRegion[] {
    const paths = rings.map(toInt);
    const fill =
        rule === "nonzero"
            ? ClipperLib.PolyFillType.pftNonZero
            : ClipperLib.PolyFillType.pftEvenOdd;
    // The plain union is fast and exact but may return a contour that touches itself (a figure-eight as one
    // contour). Only then is it redone in StrictlySimple mode, which splits such contours but is slow.
    let tree = union(paths, fill, false);
    checkVertices(tree, maxVertices);
    const touches = selfTouches(tree);
    if (touches > MAX_SELF_TOUCHES)
        throw new SvgError(
            "too-complex",
            `the filled region touches itself at more than ${MAX_SELF_TOUCHES} points`,
        );
    if (touches > 0) {
        tree = union(paths, fill, true);
        checkVertices(tree, maxVertices);
    }

    const outers: { outer: IntPath; holes: IntPath[] }[] = [];
    const visitOuter = (node: ClipperLib.PolyNode): void => {
        const outer = node.Contour();
        const entry = { outer, holes: [] as IntPath[] };
        outers.push(entry);
        for (const hole of node.Childs()) {
            entry.holes.push(hole.Contour());
            for (const island of hole.Childs()) visitOuter(island);
        }
    };
    for (const node of tree.Childs()) visitOuter(node);
    if (outers.length === 0) return [];

    const index = new SegmentIndex(paths);
    return outers.map(({ outer, holes }) => {
        const holeSources = new Set<number>();
        for (const h of holes) for (const s of sourcesOf(h, index)) holeSources.add(s);
        return {
            outer: fromInt(outer),
            holes: holes.map(fromInt),
            outerSources: sourcesOf(outer, index),
            holeSources: [...holeSources].sort((x, y) => x - y),
        };
    });
}
