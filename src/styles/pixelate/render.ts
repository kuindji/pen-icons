// Draws an Art on a grid of square cells: a cell is inked when enough of its sample points lie in the plainly drawn
// icon. Every inked cell in one path, each row's runs of cells one rectangle. Ink is currentColor; the seed varies
// nothing.
import type { Art, P } from "../../geom/types.js";
import { inkCoverage, inkCoverageWork } from "../shared/coverage.js";
import { nums } from "../shared/path.js";

/** The grid in the art's units, as `pixelateForSize` makes it. */
export interface Pixelate {
    /** The plain icon's stroke width for a source stroke of 2. */
    width: number;
    /** Cells per side. */
    grid: number;
    /** The share of a cell's sample points that must be inked. */
    coverage: number;
}

/** The box the grid covers. */
const BOX = 24;
/** A cell's sample points, as shares of its side: the quarter points and the centre. */
const SAMPLES: readonly P[] = [
    [0.25, 0.25],
    [0.75, 0.25],
    [0.25, 0.75],
    [0.75, 0.75],
    [0.5, 0.5],
];
/** Points a row run writes: `M x y h w v c h −w Z` is five numbers. */
const RUN_WORK = 3;

/** Rounded to two decimals, as the path writes it, so neighbouring cells share their edges exactly. */
const round2 = (n: number): number => Math.round(n * 100) / 100;

/** The sample points of the cell in column `i`, row `j`, cells `cs` wide. */
const cellSamples = (i: number, j: number, cs: number): P[] =>
    SAMPLES.map(([u, v]): P => [(i + u) * cs, (j + v) * cs]);

/**
 * Each stroke and dot reaches at least this far each side: the farthest any point lies from a sample (a cell edge's
 * midpoint, a quarter cell from two samples each way; a hair more, so rounding cannot lose one), so no mark slips
 * between the samples.
 */
const minHalf = (cs: number): number => (cs * Math.sqrt(2)) / 4 + 1e-9;

/** How many of a cell's samples must be inked: `coverage` of them, at least one. */
export const needed = (coverage: number): number =>
    Math.max(1, Math.ceil(coverage * SAMPLES.length - 1e-9));

/**
 * The rows' inked cells, each row's runs as `[row, first column, columns]`: the cells with `coverage` of their samples
 * inked; when no cell has that many but some sample is inked, the cells with the most (a thin icon at a high
 * `coverage` is not left blank).
 */
export function inkedRuns(art: Art, p: Pixelate): [j: number, i: number, k: number][] {
    const n = p.grid,
        cs = BOX / n;
    const ink = inkCoverage(art, p.width, minHalf(cs));
    const hits: number[] = [];
    let most = 0;
    for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
            let h = 0;
            for (const q of cellSamples(i, j, cs)) if (ink(q)) h++;
            hits.push(h);
            most = Math.max(most, h);
        }
    const need = Math.min(needed(p.coverage), Math.max(1, most));
    const out: [number, number, number][] = [];
    for (let j = 0; j < n; j++) {
        let from = -1;
        for (let i = 0; i <= n; i++) {
            const on = i < n && hits[j * n + i]! >= need;
            if (on && from < 0) from = i;
            if (!on && from >= 0) {
                out.push([j, from, i - from]);
                from = -1;
            }
        }
    }
    return out;
}

/** The icon's inner markup: one path of the inked cells (nothing when none is inked). */
export function pixelateBody(
    art: Art,
    opts: { seed: string; idPrefix: string; p: Pixelate },
): string {
    const cs = BOX / opts.p.grid;
    let d = "";
    for (const [j, i, k] of inkedRuns(art, opts.p)) {
        const x0 = round2(i * cs),
            x1 = round2((i + k) * cs),
            y0 = round2(j * cs),
            y1 = round2((j + 1) * cs);
        const w = round2(x1 - x0);
        d += `M${nums([x0, y0])}h${nums([w])}v${nums([round2(y1 - y0)])}h${nums([-w])}Z`;
    }
    return d === "" ? "" : `<path fill="currentColor" stroke="none" d="${d}"/>`;
}

/** An estimate of the points `pixelateBody` writes (every row's most runs) and of its coverage tests. */
export function pixelateWork(art: Art, p: Pixelate): number {
    const n = p.grid,
        cs = BOX / n;
    const samples: P[] = [];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) samples.push(...cellSamples(i, j, cs));
    return n * Math.ceil(n / 2) * RUN_WORK + inkCoverageWork(art, p.width, samples, minHalf(cs));
}
