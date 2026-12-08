// Point tests against an icon's regions through an index that is cheap to query: Spatter's spray, Pixelate and Wind.
import type { P } from "../../geom/types.js";

/** The bands' height: a query visits the edges of one band. */
export const BAND = 0.25;
/** The heights the importer accepts: an index never spans more (at most 480 bands). */
const MIN_Y = -48;
const MAX_Y = 72;
/** A crossing or distance test is far cheaper than an emitted point: this many make one point of work. */
export const TEST_COST = 16;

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
    /** The heights from `y0` to `y1` cut along the bands, each slice `[from, to]` (never empty), within the index only. */
    rows(y0: number, y1: number): [from: number, to: number][];
    /** The most edges any query visits. */
    readonly maxVisits: number;
    /** What building the index cost: the rings and points read and the band entries made. */
    readonly size: number;
}

/**
 * The rings' edges bucketed in 0.25-unit bands over the rings' heights (on the grid of multiples of 0.25, clamped to
 * the importer's −48…72, so an edge costs at most 480 entries; horizontal edges, which a horizontal ray never
 * crosses, left out). A query visits one band; a point outside the bands lies in no ring.
 */
export function ringIndex(rings: readonly (readonly P[])[]): RingIndex {
    let y0 = Infinity,
        y1 = -Infinity;
    for (const r of rings)
        for (const [, y] of r) {
            y0 = Math.min(y0, y);
            y1 = Math.max(y1, y);
        }
    const lo = Math.max(MIN_Y, Math.floor(y0 / BAND) * BAND),
        hi = Math.min(MAX_Y, y1);
    const count = hi >= lo ? Math.floor((hi - lo) / BAND) + 1 : 0;
    const bandOf = (y: number): number => Math.floor((y - lo) / BAND);
    const span = (a: number, b: number): [number, number] => [
        Math.max(0, bandOf(a)),
        Math.min(count - 1, bandOf(b)),
    ];
    const edges: Edge[] = [];
    const bands: number[][] = Array.from({ length: count }, () => []);
    let size = rings.length;
    rings.forEach((r, ring) => {
        size += r.length;
        for (let i = 0; i < r.length; i++) {
            const [ax, ay] = r[i]!,
                [bx, by] = r[(i + 1) % r.length]!;
            if (ay === by) continue;
            const e = edges.length;
            edges.push({ ax, ay, bx, by, ring });
            const [k0, k1] = span(Math.min(ay, by), Math.max(ay, by));
            for (let k = k0; k <= k1; k++) {
                bands[k]!.push(e);
                size++;
            }
        }
    });
    // edges go in ring by ring, so each band's entries are grouped by ring
    const depth = ([x, y]: P): number => {
        const k = bandOf(y);
        if (!(k >= 0 && k < count)) return 0;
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
            return k >= 0 && k < count ? bands[k]!.length : 0;
        },
        rows: (a, b) => {
            const out: [number, number][] = [];
            const [k0, k1] = span(a, b);
            for (let k = k0; k <= k1; k++) {
                const from = Math.max(a, lo + k * BAND),
                    to = Math.min(b, lo + (k + 1) * BAND);
                if (to > from) out.push([from, to]);
            }
            return out;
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
