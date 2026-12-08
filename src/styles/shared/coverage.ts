// Point tests against an icon's regions through an index that is cheap to query: Spatter's spray, Pixelate and Wind.
import { type Art, type P, rings, type Shape } from "../../geom/types.js";
import { strokesOf } from "./strokes.js";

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
    /**
     * How many rings contain `p`, each by its own even-odd test (odd: inside the rings filled even-odd); with
     * `groups`, how many groups of rings contain it, each group by one even-odd test over its rings.
     */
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
 * crosses, left out). A query visits one band; a point outside the bands lies in no ring. `groups` gives each ring's
 * group (a shape's rings, filled even-odd together), never decreasing; without it each ring is its own.
 */
export function ringIndex(rings: readonly (readonly P[])[], groups?: readonly number[]): RingIndex {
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
            edges.push({ ax, ay, bx, by, ring: groups?.[ring] ?? ring });
            const [k0, k1] = span(Math.min(ay, by), Math.max(ay, by));
            for (let k = k0; k <= k1; k++) {
                bands[k]!.push(e);
                size++;
            }
        }
    });
    // edges go in ring by ring (groups never decrease), so each band's entries are grouped by ring (or group)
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

/** The stroke cells: 1 unit square over −4…28 (the sampled box and a margin), 32 × 32. */
const CELL_FROM = -4;
const CELLS = 32;
const cellOf = (v: number): number => Math.min(CELLS - 1, Math.max(0, Math.floor(v - CELL_FROM)));

/** A stroke segment (a dot when `a` is `b`) and its squared half width. */
interface Seg {
    ax: number;
    ay: number;
    bx: number;
    by: number;
    h2: number;
}

/** Whether `[x, y]` lies within the segment's half width of it. */
function near(s: Seg, x: number, y: number): boolean {
    const dx = s.bx - s.ax,
        dy = s.by - s.ay,
        l2 = dx * dx + dy * dy;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - s.ax) * dx + (y - s.ay) * dy) / l2));
    const ex = x - (s.ax + t * dx),
        ey = y - (s.ay + t * dy);
    return ex * ex + ey * ey <= s.h2;
}

/** An art's plainly drawn ink as a point test through an index, and what each test visits. */
export interface InkIndex {
    /** Whether the plainly drawn icon inks `p`. */
    test(p: P): boolean;
    /** The index entries a test at `p` visits, at most (every level's cell and bands). */
    visits(p: P): number;
    /** What building the index cost: segments, cell entries, and the region and clear indexes' sizes. */
    readonly size: number;
}

/**
 * The plainly drawn icon's ink as an index: strokes (unfilled body rings and lines, at their width with `wk`) and dots
 * as segments bucketed in 1-unit cells (each over its box grown by its half width, clamped to −4…28, so a segment costs
 * at most 32 × 32 entries and a query clamped the same way finds every segment that can reach it); fills and filled
 * bodies as even-odd regions (one group per shape) and `clear` as regions, in 0.25-unit bands (`ringIndex`). A query
 * visits one cell and one band of each, per level: inked by this level and not cleared, or inked by `over`. No stroke
 * or dot is thinner than `minHalf` each side (a grid's sample spacing, so none slips between its samples).
 */
export function inkIndex(art: Art, width: number, minHalf = 0): InkIndex {
    const segs: Seg[] = [];
    const cells: number[][] = Array.from({ length: CELLS * CELLS }, () => []);
    let size = 0;
    const add = (ax: number, ay: number, bx: number, by: number, half: number): void => {
        const h = Math.max(half, minHalf);
        const k = segs.length;
        segs.push({ ax, ay, bx, by, h2: h * h });
        size++;
        const x0 = cellOf(Math.min(ax, bx) - h),
            x1 = cellOf(Math.max(ax, bx) + h),
            y0 = cellOf(Math.min(ay, by) - h),
            y1 = cellOf(Math.max(ay, by) + h);
        for (let y = y0; y <= y1; y++)
            for (let x = x0; x <= x1; x++) {
                cells[y * CELLS + x]!.push(k);
                size++;
            }
    };
    for (const s of strokesOf(art, width)) {
        size++;
        // a filled body is its region only
        if (s.filled || s.pts.length === 0) continue;
        const n = s.pts.length,
            h = s.w / 2;
        if (n === 1) {
            add(s.pts[0]![0], s.pts[0]![1], s.pts[0]![0], s.pts[0]![1], h);
            continue;
        }
        for (let i = 0; i < (s.closed ? n : n - 1); i++) {
            const [ax, ay] = s.pts[i]!,
                [bx, by] = s.pts[(i + 1) % n]!;
            add(ax, ay, bx, by, h);
        }
    }
    for (const [x, y, r] of art.dots ?? []) add(x, y, x, y, r);
    const regionRings: P[][] = [],
        groups: number[] = [];
    let g = 0;
    const region = (sh: Shape): void => {
        for (const r of rings(sh))
            if (r.length > 0) {
                regionRings.push(r);
                groups.push(g);
            }
        g++;
    };
    const filled = new Set(art.filled ?? []);
    (art.bodies ?? []).forEach((b, i) => {
        if (filled.has(i)) region(b);
    });
    for (const fl of art.fills ?? []) region(fl);
    const regions = ringIndex(regionRings, groups),
        clear = ringIndex((art.clear ?? []).filter((r) => r.length > 0));
    const over = art.over ? inkIndex(art.over, width, minHalf) : undefined;
    size += regions.size + clear.size + (over?.size ?? 0);
    const own = (p: P): boolean => {
        for (const k of cells[cellOf(p[1]) * CELLS + cellOf(p[0])]!)
            if (near(segs[k]!, p[0], p[1])) return true;
        return regions.depth(p) > 0;
    };
    return {
        test: (p) => (own(p) && clear.depth(p) === 0) || (over?.test(p) ?? false),
        visits: (p) =>
            cells[cellOf(p[1]) * CELLS + cellOf(p[0])]!.length +
            regions.visits(p[1]) +
            clear.visits(p[1]) +
            (over?.visits(p) ?? 0),
        size,
    };
}

/** The plainly drawn icon's ink at `width` as a point test (see `inkIndex`). */
export const inkCoverage = (art: Art, width: number, minHalf = 0): ((p: P) => boolean) =>
    inkIndex(art, width, minHalf).test;

/**
 * Work for building the ink index of `art` and testing `samples` against it, in points: the index's size plus, per
 * sample, one and the entries it visits, `TEST_COST` of those to a point.
 */
export function inkCoverageWork(
    art: Art,
    width: number,
    samples: readonly P[],
    minHalf = 0,
): number {
    const index = inkIndex(art, width, minHalf);
    let n = index.size;
    for (const p of samples) n += 1 + index.visits(p);
    return Math.ceil(n / TEST_COST);
}
