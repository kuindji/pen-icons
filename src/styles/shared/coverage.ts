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

/** Rings as an index of their edges in horizontal bands, for point tests. */
export interface RingIndex {
    /**
     * How many rings contain `p`, each by its own test (even-odd, or nonzero with `nonzero`); with `groups`, how many
     * groups of rings contain it, each group by one test over its rings.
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

export interface RingIndexOptions {
    /** Each ring's group (a shape's rings, filled together), never decreasing; without it each ring is its own. */
    groups?: readonly number[];
    /** Test each ring (or group) by its winding number, as SVG's default fill rule does; even-odd otherwise. */
    nonzero?: boolean;
}

/** The bands over some rings' heights: on the grid of multiples of 0.25, clamped to the importer's −48…72. */
interface Bands {
    lo: number;
    count: number;
    bandOf(y: number): number;
    /** The bands from height `a` to `b`, within the index. */
    span(a: number, b: number): [number, number];
}

function bandsOf(rings: readonly (readonly P[])[]): Bands {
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
    return {
        lo,
        count,
        bandOf,
        span: (a, b) => [Math.max(0, bandOf(a)), Math.min(count - 1, bandOf(b))],
    };
}

/** Each edge a ring index stores (horizontal edges, which a horizontal ray never crosses, left out), ring by ring. */
function eachEdge(
    rings: readonly (readonly P[])[],
    visit: (ax: number, ay: number, bx: number, by: number, ring: number) => void,
): void {
    rings.forEach((r, ring) => {
        for (let i = 0; i < r.length; i++) {
            const [ax, ay] = r[i]!,
                [bx, by] = r[(i + 1) % r.length]!;
            if (ay !== by) visit(ax, ay, bx, by, ring);
        }
    });
}

/**
 * The rings' edges bucketed in 0.25-unit bands over the rings' heights (on the grid of multiples of 0.25, clamped to
 * the importer's −48…72, so an edge costs at most 480 entries; horizontal edges left out). A query visits one band; a
 * point outside the bands lies in no ring.
 */
export function ringIndex(
    rings: readonly (readonly P[])[],
    opts: RingIndexOptions = {},
): RingIndex {
    const { lo, count, bandOf, span } = bandsOf(rings);
    const edges: Edge[] = [];
    const bands: number[][] = Array.from({ length: count }, () => []);
    let size = rings.length;
    for (const r of rings) size += r.length;
    eachEdge(rings, (ax, ay, bx, by, ring) => {
        const e = edges.length;
        edges.push({ ax, ay, bx, by, ring: opts.groups?.[ring] ?? ring });
        const [k0, k1] = span(Math.min(ay, by), Math.max(ay, by));
        for (let k = k0; k <= k1; k++) {
            bands[k]!.push(e);
            size++;
        }
    });
    const holds = opts.nonzero ? (w: number) => w !== 0 : (w: number) => w % 2 !== 0;
    // edges go in ring by ring (groups never decrease), so each band's entries are grouped by ring (or group); the
    // winding number's parity is the crossings' parity, so one sum serves both rules
    const depth = ([x, y]: P): number => {
        const k = bandOf(y);
        if (!(k >= 0 && k < count)) return 0;
        let n = 0,
            ring = -1,
            wind = 0;
        for (const i of bands[k]!) {
            const e = edges[i]!;
            if (e.ring !== ring) {
                if (holds(wind)) n++;
                ring = e.ring;
                wind = 0;
            }
            if (e.ay > y !== e.by > y && x < e.ax + ((y - e.ay) * (e.bx - e.ax)) / (e.by - e.ay))
                wind += e.by > e.ay ? 1 : -1;
        }
        return holds(wind) ? n + 1 : n;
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

/** What a query visits and what building cost, without building: `ringIndex`'s `visits` and `size`, counted. */
interface Cost {
    visits(p: P): number;
    /** At least the most any query in the box from `[x0, y0]` to `[x1, y1]` visits (its busiest cell and band). */
    maxVisitsIn(x0: number, y0: number, x1: number, y1: number): number;
    readonly size: number;
}

/** `ringIndex(rings)`'s size and visits, from each band's entry count (a range update per edge), without its lists. */
function ringCost(rings: readonly (readonly P[])[]): Cost {
    const { count, bandOf, span } = bandsOf(rings);
    const diff = new Int32Array(count + 1);
    let size = rings.length;
    for (const r of rings) size += r.length;
    eachEdge(rings, (_ax, ay, _bx, by) => {
        const [k0, k1] = span(Math.min(ay, by), Math.max(ay, by));
        if (k1 < k0) return;
        diff[k0]!++;
        diff[k1 + 1]!--;
        size += k1 - k0 + 1;
    });
    const perBand = new Int32Array(count);
    for (let k = 0, run = 0; k < count; k++) perBand[k] = run += diff[k]!;
    return {
        visits: ([, y]) => {
            const k = bandOf(y);
            return k >= 0 && k < count ? perBand[k]! : 0;
        },
        maxVisitsIn: (_x0, y0, _x1, y1) => {
            let most = 0;
            const [k0, k1] = span(y0, y1);
            for (let k = k0; k <= k1; k++) most = Math.max(most, perBand[k]!);
            return most;
        },
        size,
    };
}

/** The stroke cells: 1 unit square over −4…28 (the sampled box and a margin), 32 × 32. */
const CELL_FROM = -4;
const CELLS = 32;
const cellOf = (v: number): number => Math.min(CELLS - 1, Math.max(0, Math.floor(v - CELL_FROM)));
/** Setting up a level's index, in tests: its tables and its strokes' and shapes' lists. */
const LEVEL_COST = 16;

/** A stroke segment (a dot when `a` is `b`) and its half width. */
interface Seg {
    ax: number;
    ay: number;
    bx: number;
    by: number;
    h: number;
}

/** Whether `[x, y]` lies within the segment's half width of it. */
function near(s: Seg, x: number, y: number): boolean {
    const dx = s.bx - s.ax,
        dy = s.by - s.ay,
        l2 = dx * dx + dy * dy;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - s.ax) * dx + (y - s.ay) * dy) / l2));
    const ex = x - (s.ax + t * dx),
        ey = y - (s.ay + t * dy);
    return ex * ex + ey * ey <= s.h * s.h;
}

/** The cells a segment can reach: its box grown by its half width, clamped to the cells. */
function cellBox(s: Seg): [x0: number, x1: number, y0: number, y1: number] {
    return [
        cellOf(Math.min(s.ax, s.bx) - s.h),
        cellOf(Math.max(s.ax, s.bx) + s.h),
        cellOf(Math.min(s.ay, s.by) - s.h),
        cellOf(Math.max(s.ay, s.by) + s.h),
    ];
}

/** One level of an art as what its index holds: stroke and dot segments, region rings and their groups, clear rings. */
interface LevelMarks {
    segs: Seg[];
    regions: P[][];
    groups: number[];
    clear: P[][];
    /** The strokes, shapes and rings read, empty ones too. */
    read: number;
}

function levelMarks(art: Art, width: number, minHalf: number): LevelMarks {
    const segs: Seg[] = [];
    const seg = (ax: number, ay: number, bx: number, by: number, half: number): void =>
        void segs.push({ ax, ay, bx, by, h: Math.max(half, minHalf) });
    let read = 0;
    for (const s of strokesOf(art, width)) {
        read++;
        // a filled body is its region only
        if (s.filled || s.pts.length === 0) continue;
        const n = s.pts.length,
            h = s.w / 2;
        if (n === 1) {
            seg(s.pts[0]![0], s.pts[0]![1], s.pts[0]![0], s.pts[0]![1], h);
            continue;
        }
        for (let i = 0; i < (s.closed ? n : n - 1); i++) {
            const [ax, ay] = s.pts[i]!,
                [bx, by] = s.pts[(i + 1) % n]!;
            seg(ax, ay, bx, by, h);
        }
    }
    for (const [x, y, r] of art.dots ?? []) seg(x, y, x, y, r);
    const regions: P[][] = [],
        groups: number[] = [];
    let g = 0;
    const region = (sh: Shape): void => {
        read++;
        for (const r of rings(sh)) {
            read++;
            if (r.length === 0) continue;
            regions.push(r);
            groups.push(g);
        }
        g++;
    };
    const filled = new Set(art.filled ?? []);
    (art.bodies ?? []).forEach((b, i) => {
        if (filled.has(i)) region(b);
    });
    for (const fl of art.fills ?? []) region(fl);
    read += art.clear?.length ?? 0;
    // an empty region erases nothing
    const clear = (art.clear ?? []).filter((r) => r.length > 0);
    return { segs, regions, groups, clear, read };
}

/** An art's plainly drawn ink as a point test through an index, and what each test visits. */
export interface InkIndex {
    /** Whether the plainly drawn icon inks `p`. */
    test(p: P): boolean;
    /** What a test at `p` visits, at most: one for each level, and each level's cell and band entries. */
    visits(p: P): number;
    /** What building the index cost: each level's setup, marks read, segments, cell entries and ring indexes. */
    readonly size: number;
}

/**
 * The plainly drawn icon's ink as an index: strokes (unfilled body rings and lines, at their width with `wk`) and dots
 * as segments bucketed in 1-unit cells (each over its box grown by its half width, clamped to −4…28, so a segment costs
 * at most 32 × 32 entries and a query clamped the same way finds every segment that can reach it); fills and filled
 * bodies as even-odd regions (one group per shape) and `clear` as nonzero regions (as `layered`'s mask erases), in
 * 0.25-unit bands (`ringIndex`). A query visits one cell and one band of each, per level: inked by this level and not
 * cleared, or inked by `over`. No stroke or dot is thinner than `minHalf` each side (a grid's sample spacing, so none
 * slips between its samples).
 */
export function inkIndex(art: Art, width: number, minHalf = 0): InkIndex {
    const m = levelMarks(art, width, minHalf);
    const cells = new Map<number, number[]>();
    let size = LEVEL_COST + m.read + m.segs.length;
    m.segs.forEach((s, k) => {
        const [x0, x1, y0, y1] = cellBox(s);
        for (let y = y0; y <= y1; y++)
            for (let x = x0; x <= x1; x++) {
                const key = y * CELLS + x;
                const list = cells.get(key);
                if (list === undefined) cells.set(key, [k]);
                else list.push(k);
                size++;
            }
    });
    const regions = ringIndex(m.regions, { groups: m.groups }),
        clear = ringIndex(m.clear, { nonzero: true });
    const over = art.over ? inkIndex(art.over, width, minHalf) : undefined;
    size += regions.size + clear.size + (over?.size ?? 0);
    const cellAt = (p: P): readonly number[] =>
        cells.get(cellOf(p[1]) * CELLS + cellOf(p[0])) ?? [];
    const own = (p: P): boolean => {
        for (const k of cellAt(p)) if (near(m.segs[k]!, p[0], p[1])) return true;
        return regions.depth(p) > 0;
    };
    return {
        test: (p) => (own(p) && clear.depth(p) === 0) || (over?.test(p) ?? false),
        visits: (p) =>
            1 +
            cellAt(p).length +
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
 * `inkIndex(art, width, minHalf)`'s size and visits, counted without building it (each segment's cells and each
 * edge's bands a range update), so a drawing too dense for the budget is refused before its index is built.
 */
export function inkCost(art: Art, width: number, minHalf = 0): Cost {
    const m = levelMarks(art, width, minHalf);
    const side = CELLS + 1;
    const diff = new Int32Array(side * side);
    let size = LEVEL_COST + m.read + m.segs.length;
    for (const s of m.segs) {
        const [x0, x1, y0, y1] = cellBox(s);
        diff[y0 * side + x0]!++;
        diff[y0 * side + x1 + 1]!--;
        diff[(y1 + 1) * side + x0]!--;
        diff[(y1 + 1) * side + x1 + 1]!++;
        size += (x1 - x0 + 1) * (y1 - y0 + 1);
    }
    // prefix sums along each row, then down each column: each cell's segment count
    for (let y = 0; y < side; y++)
        for (let x = 1; x < side; x++) diff[y * side + x]! += diff[y * side + x - 1]!;
    for (let y = 1; y < side; y++)
        for (let x = 0; x < side; x++) diff[y * side + x]! += diff[(y - 1) * side + x]!;
    const regions = ringCost(m.regions),
        clear = ringCost(m.clear);
    const over = art.over ? inkCost(art.over, width, minHalf) : undefined;
    size += regions.size + clear.size + (over?.size ?? 0);
    return {
        maxVisitsIn: (x0, y0, x1, y1) => {
            let cell = 0;
            for (let y = cellOf(y0); y <= cellOf(y1); y++)
                for (let x = cellOf(x0); x <= cellOf(x1); x++)
                    cell = Math.max(cell, diff[y * side + x]!);
            return (
                1 +
                cell +
                regions.maxVisitsIn(x0, y0, x1, y1) +
                clear.maxVisitsIn(x0, y0, x1, y1) +
                (over?.maxVisitsIn(x0, y0, x1, y1) ?? 0)
            );
        },
        visits: (p) =>
            1 +
            diff[cellOf(p[1]) * side + cellOf(p[0])]! +
            regions.visits(p) +
            clear.visits(p) +
            (over?.visits(p) ?? 0),
        size,
    };
}

/** Tests somewhere in a box (`[x0, y0, x1, y1]`), `n` of them: each charged as the busiest query in the box. */
export type BoxTests = readonly [x0: number, y0: number, x1: number, y1: number, n: number];

/**
 * Work for building the ink index of `art` and testing `samples` against it, in points: the index's size plus, per
 * sample, one and what it visits, `TEST_COST` of those to a point (counted, not built: `inkCost`); and each box's
 * tests, each charged one and the most a query in its box visits.
 */
export function inkCoverageWork(
    art: Art,
    width: number,
    samples: readonly P[],
    minHalf = 0,
    boxes: readonly BoxTests[] = [],
): number {
    const cost = inkCost(art, width, minHalf);
    let n = cost.size;
    for (const [x0, y0, x1, y1, k] of boxes) n += k * (1 + cost.maxVisitsIn(x0, y0, x1, y1));
    for (const p of samples) n += 1 + cost.visits(p);
    return Math.ceil(n / TEST_COST);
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
