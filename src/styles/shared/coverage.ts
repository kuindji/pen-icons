// Point tests against an icon's regions through an index that is cheap to query: Spatter's spray, Pixelate and Wind.
import type { P } from "../../geom/types.js";

/** The index covers heights from −4 to 28 (the icon and a margin); a point outside lies in no ring. */
const LO = -4;
const HI = 28;
/** The bands' height: a query visits the edges of one band. */
export const BAND = 0.25;
const BANDS = (HI - LO) / BAND;
/** A crossing or distance test is far cheaper than an emitted point: this many make one point of work. */
export const TEST_COST = 16;

/** The band a height falls in (may be outside the index). */
export const bandOf = (y: number): number => Math.floor((y - LO) / BAND);

/** The height range of band `k`. */
export const bandSpan = (k: number): [y0: number, y1: number] => [
    LO + k * BAND,
    LO + (k + 1) * BAND,
];

/** The bands a box's heights cover, clamped to the index: `[first, last]` (empty when last < first). */
export function bandsOf(y0: number, y1: number): [first: number, last: number] {
    return [Math.max(0, bandOf(y0)), Math.min(BANDS - 1, bandOf(y1))];
}

interface Edge {
    ax: number;
    ay: number;
    bx: number;
    by: number;
    ring: number;
}

/** Rings as an index of their edges in horizontal bands, for even-odd point tests. */
export interface RingIndex {
    /** How many rings contain `p`, each by its own even-odd test (odd: inside the rings filled even-odd). */
    depth(p: P): number;
    /** Inside the rings filled even-odd. */
    inside(p: P): boolean;
    /** The edges a query at height `y` visits. */
    visits(y: number): number;
    /** The most edges any query visits. */
    readonly maxVisits: number;
    /** What building the index cost: the points read and the band entries made. */
    readonly size: number;
}

/**
 * The rings' edges bucketed in 0.25-unit bands (horizontal edges, which a horizontal ray never crosses, left out;
 * insertion clamped to heights −4…28, so an edge costs at most 128 entries). A query visits one band.
 */
export function ringIndex(rings: readonly (readonly P[])[]): RingIndex {
    const edges: Edge[] = [];
    const bands: number[][] = Array.from({ length: BANDS }, () => []);
    let size = 0;
    rings.forEach((r, ring) => {
        size += r.length;
        for (let i = 0; i < r.length; i++) {
            const [ax, ay] = r[i]!,
                [bx, by] = r[(i + 1) % r.length]!;
            if (ay === by) continue;
            const e = edges.length;
            edges.push({ ax, ay, bx, by, ring });
            const [k0, k1] = bandsOf(Math.min(ay, by), Math.max(ay, by));
            for (let k = k0; k <= k1; k++) {
                bands[k]!.push(e);
                size++;
            }
        }
    });
    // edges go in ring by ring, so each band's entries are grouped by ring
    const depth = ([x, y]: P): number => {
        const k = bandOf(y);
        if (!(k >= 0 && k < BANDS)) return 0;
        let n = 0,
            ring = -1,
            odd = false;
        for (const i of bands[k]!) {
            const e = edges[i]!;
            if (e.ring !== ring) {
                if (odd) n++;
                ring = e.ring;
                odd = false;
            }
            if (e.ay > y !== e.by > y && x < e.ax + ((y - e.ay) * (e.bx - e.ax)) / (e.by - e.ay))
                odd = !odd;
        }
        return odd ? n + 1 : n;
    };
    let maxVisits = 0;
    for (const b of bands) maxVisits = Math.max(maxVisits, b.length);
    return {
        depth,
        inside: (p) => depth(p) % 2 === 1,
        visits: (y) => {
            const k = bandOf(y);
            return k >= 0 && k < BANDS ? bands[k]!.length : 0;
        },
        maxVisits,
        size,
    };
}

/**
 * Work for building `index` and testing samples against it, in points: each row is `n` samples at height `y` (at the
 * busiest band when `y` is undefined); a sample costs one plus the edges it visits, and `TEST_COST` of those make a
 * point.
 */
export function coverageWork(
    index: RingIndex,
    rows: readonly (readonly [y: number | undefined, n: number])[],
): number {
    let n = index.size;
    for (const [y, k] of rows) n += k * (1 + (y === undefined ? index.maxVisits : index.visits(y)));
    return Math.ceil(n / TEST_COST);
}
