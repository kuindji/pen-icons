// Draws an Art sprayed on: every stroke a firm core line under an airbrush halo of droplets, denser near the line;
// unfilled bodies sprayed on their shaded side, filled shapes solid with a sprayed edge. Ink is currentColor;
// deterministic.
import { type Art, type P, rings, type Shape } from "../../geom/types.js";
import { hypot } from "../../math.js";
import { type Canvas, finish, layered, newCanvas } from "../shared/canvas.js";
import { coverageWork, type RingIndex, ringIndex } from "../shared/coverage.js";
import { bbox, curve, f, nums, resample, resampleCount, wander } from "../shared/path.js";

/** The spray in the art's units, as `spatterForSize` makes it for one size. */
export interface Spatter {
    width: number;
    core: number;
    spread: number;
    density: number;
    drop: number;
    opacity: number;
    body: { density: number; coverage: number };
}

/** A core's resampling step, its drift (at most `CORE_CAP` of its box's longer side) and the drift's inertia. */
const CORE_STEP = 1;
const CORE_DRIFT = 0.06;
const CORE_CAP = 0.05;
/** How far a core's drift can move it off its line (`wander` moves a point up to 3 × its amplitude). */
const CORE_REACH = 3 * CORE_DRIFT;
const INERTIA = 0.85;
/** The smallest droplet, as a share of the largest; sizes skew small (the product of two draws). */
const DROP_MIN = 0.25;
/** Points a droplet writes: a move and two arcs. */
const DROP_WORK = 8;
/** Points tested per droplet of a solid's halo: its centre and eight round its edge. */
const EDGE_TESTS = 9;
const DIAG = Math.sqrt(0.5);
/** The eight directions a solid's droplet's edge is tested in. */
const AROUND: readonly P[] = [
    [1, 0],
    [DIAG, DIAG],
    [0, 1],
    [-DIAG, DIAG],
    [-1, 0],
    [-DIAG, -DIAG],
    [0, -1],
    [DIAG, -DIAG],
];

/** A droplet: centre and radius. */
type Drop = [x: number, y: number, r: number];

/** A bell-shaped draw in [−1, 1]: the mean of three uniform ones. */
const bell = (rnd: () => number): number => ((rnd() + rnd() + rnd()) * 2) / 3 - 1;

/** A droplet radius: `drop` × 0.25–1, skewed small. */
const radius = (rnd: () => number, drop: number): number =>
    drop * (DROP_MIN + (1 - DROP_MIN) * rnd() * rnd());

/** The distance from `q` to the segment from `a` to `b`. */
function segDist([x, y]: P, [ax, ay]: P, [bx, by]: P): number {
    const dx = bx - ax,
        dy = by - ay,
        l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
    return hypot(x - ax - t * dx, y - ay - t * dy);
}

/** A line's length, a closed one's closing segment included. */
function lengthOf(pts: readonly P[], closed: boolean): number {
    let len = 0;
    const n = pts.length;
    for (let i = 0; i < (closed ? n : n - 1); i++) {
        const [ax, ay] = pts[i]!,
            [bx, by] = pts[(i + 1) % n]!;
        len += hypot(bx - ax, by - ay);
    }
    return n > 1 ? len : 0;
}

/** How many droplets a line's halo throws. */
const haloCount = (pts: readonly P[], closed: boolean, p: Spatter): number =>
    Math.round(p.density * lengthOf(pts, closed));

/**
 * A line's halo: `density` droplets per unit of its length, spread evenly along it (one per equal share, at a seeded
 * point in it), each pushed across and along the line by a bell-shaped amount, at most `spread` × `w` in all; when the line is
 * `cored`, one its core hides whatever the core's drift is left out. Nine draws per droplet, whether it is kept or not.
 */
function halo(
    c: Canvas,
    pts: readonly P[],
    closed: boolean,
    w: number,
    p: Spatter,
    out: Drop[],
    cored: boolean,
    keep?: (q: P, r: number) => boolean,
): void {
    const n = haloCount(pts, closed, p),
        m = pts.length;
    if (n === 0) return;
    const len = lengthOf(pts, closed),
        reach = p.spread * w,
        hidden = cored ? (p.core * w) / 2 : 0;
    let i = 0,
        s0 = 0;
    for (let k = 0; k < n; k++) {
        const s = ((k + c.rnd()) * len) / n;
        // the segment holding s: its start a, its end b, its length l
        let a = pts[i]!,
            b = pts[(i + 1) % m]!,
            l = hypot(b[0] - a[0], b[1] - a[1]);
        while (s0 + l < s && i < (closed ? m - 1 : m - 2)) {
            s0 += l;
            i++;
            a = pts[i]!;
            b = pts[(i + 1) % m]!;
            l = hypot(b[0] - a[0], b[1] - a[1]);
        }
        const t = l > 0 ? Math.min(1, Math.max(0, (s - s0) / l)) : 0,
            dx = l > 0 ? (b[0] - a[0]) / l : 0,
            dy = l > 0 ? (b[1] - a[1]) / l : 0;
        let across = bell(c.rnd) * reach,
            along = bell(c.rnd) * reach;
        const r = radius(c.rnd, p.drop);
        // never farther than the reach from the line, at a corner or an end either
        const off = hypot(across, along);
        if (off > reach) {
            across *= reach / off;
            along *= reach / off;
        }
        const q: P = [
            a[0] + (b[0] - a[0]) * t - dy * across + dx * along,
            a[1] + (b[1] - a[1]) * t + dx * across + dy * along,
        ];
        // a droplet the core covers whatever its drift is left out
        if (segDist(q, a, b) + r + CORE_REACH <= hidden) continue;
        if (keep === undefined || keep(q, r)) out.push([q[0], q[1], r]);
    }
}

/** The sprayed part of a body's box: its right-hand `frac` of the width. */
function sprayBox(
    rs: readonly P[][],
    frac: number,
): [x0: number, y0: number, x1: number, y1: number] {
    const [x0, y0, x1, y1] = bbox(rs);
    return [x0 + (1 - frac) * (x1 - x0), y0, x1, y1];
}

/**
 * The spray's rows: the sprayed box cut along the body index's bands, each row given its share of `body.density` ×
 * the box's area (the remainder carried to the next row), as `[y0, y1, n]`.
 */
function sprayRows(
    rs: readonly P[][],
    idx: RingIndex,
    frac: number,
    p: Spatter,
): [y0: number, y1: number, n: number][] {
    const [x0, y0, x1, y1] = sprayBox(rs, frac),
        w = x1 - x0,
        out: [number, number, number][] = [];
    if (!(w > 0 && y1 > y0)) return out;
    let acc = 0.5;
    for (const [r0, r1] of idx.rows(y0, y1)) {
        acc += p.body.density * w * Math.max(0, r1 - r0);
        const n = Math.floor(acc);
        acc -= n;
        out.push([r0, r1, n]);
    }
    return out;
}

/**
 * A body's spray: each row's droplets at seeded points in it (four draws each: x, y, and the radius's two), thinning
 * linearly to none at the sprayed part's left edge (an airbrush's soft shading), kept where they fall inside the body
 * (even-odd).
 */
function spray(c: Canvas, rs: readonly P[][], frac: number, p: Spatter, out: Drop[]): void {
    const idx = ringIndex(rs),
        rows = sprayRows(rs, idx, frac, p);
    if (rows.length === 0) return;
    const [x0, , x1] = sprayBox(rs, frac);
    for (const [y0, y1, n] of rows)
        for (let j = 0; j < n; j++) {
            const q: P = [x0 + Math.sqrt(c.rnd()) * (x1 - x0), y0 + c.rnd() * (y1 - y0)],
                r = radius(c.rnd, p.drop);
            if (idx.inside(q)) out.push([q[0], q[1], r]);
        }
}

/** Rounded to two decimals, as `f` writes it. */
const round2 = (n: number): number => Math.round(n * 100) / 100;

/**
 * The droplets as one path, in compact numbers: each a circle of two relative arcs, moved to from the last one's
 * start.
 */
function dropPath(drops: readonly Drop[], opacity: number): string {
    let d = "",
        px = 0,
        py = 0;
    for (const [x, y, r] of drops) {
        const rr = round2(r);
        if (!(rr > 0)) continue;
        const sx = round2(x - rr),
            sy = round2(y);
        d += d === "" ? `M${nums([sx, sy])}` : `m${nums([sx - px, sy - py])}`;
        d += `a${nums([rr, rr, 0, 1, 0, 2 * rr, 0])}a${nums([rr, rr, 0, 1, 0, -2 * rr, 0])}`;
        px = sx;
        py = sy;
    }
    return d === ""
        ? ""
        : `<path d="${d}" fill="currentColor" stroke="none" fill-opacity="${opacity}"/>`;
}

/** A loop's centre (the mean of its points) and its farthest point's distance from it. */
function reachOf(pts: readonly P[]): { c: P; r: number } {
    let x = 0,
        y = 0,
        r = 0;
    for (const [px, py] of pts) {
        x += px;
        y += py;
    }
    const c: P = [x / pts.length, y / pts.length];
    for (const [px, py] of pts) r = Math.max(r, hypot(px - c[0], py - c[1]));
    return { c, r };
}

/**
 * Whether a solid's droplet stays clear of it: its centre outside every ring, and no point round its edge in a hole
 * (inside an even number of rings, two or more). Takes the index the solid's halo builds on its first droplet.
 */
function clearOf(idx: RingIndex, q: P, r: number): boolean {
    if (idx.depth(q) !== 0) return false;
    for (const [dx, dy] of AROUND) {
        const d = idx.depth([q[0] + dx * r, q[1] + dy * r]);
        if (d >= 2 && d % 2 === 0) return false;
    }
    return true;
}

/** A line's core: resampled at 1 unit and drifted a little (less on a small mark, so a dot stays a dot). */
function core(c: Canvas, pts: readonly P[], closed: boolean): string {
    const r = resample(pts, closed, CORE_STEP);
    const [x0, y0, x1, y1] = bbox([r]);
    const amp = Math.min(CORE_DRIFT, CORE_CAP * Math.max(x1 - x0, y1 - y0, 0));
    return curve(wander(r, c.rnd, amp, INERTIA), closed);
}

function inkArt(c: Canvas, a: Art, p: Spatter): string {
    const wk = a.wk ?? 1,
        w = p.width * wk;
    const solids: string[] = [],
        drops: Drop[] = [];
    // cores of one width go in one path
    const cores = new Map<string, string>();
    const blots: string[] = [];
    const stroke = (pts: readonly P[], closed: boolean, sw: number): void => {
        if (pts.length === 0) return;
        const cw = sw * p.core;
        // a loop that fits within its core's width of its centre is a blot: a ring would leave a hole narrower than
        // the core (a dot drawn as a tiny ring)
        const blot = closed ? reachOf(pts) : undefined;
        if (blot !== undefined && blot.r < cw)
            blots.push(
                `<circle cx="${f(blot.c[0])}" cy="${f(blot.c[1])}" r="${f(blot.r + cw / 2)}" fill="currentColor" stroke="none"/>`,
            );
        else {
            const key = f(cw);
            cores.set(key, (cores.get(key) ?? "") + core(c, pts, closed));
        }
        halo(c, pts, closed, sw, p, drops, true);
    };
    const filled = new Set(a.filled ?? []);
    const frac = p.body.coverage > 0 ? (a.hatch ?? p.body.coverage) : 0;
    const sprayed = frac > 0 && p.body.density > 0;
    // solid: the rings filled even-odd, their halo's droplets kept only outside every ring and clear of the holes
    const solid = (s: Shape): void => {
        const rs = rings(s).filter((r) => r.length > 0);
        if (rs.length === 0) return;
        solids.push(
            `<path fill="currentColor" stroke="none" fill-rule="evenodd" d="${rs.map((r) => curve(resample(r, true), true)).join("")}"/>`,
        );
        if (p.density === 0) return;
        let idx: RingIndex | undefined;
        for (const r of rs)
            halo(c, r, true, w, p, drops, false, (q, rr) =>
                clearOf((idx ??= ringIndex(rs)), q, rr),
            );
    };
    (a.bodies ?? []).forEach((b, n) => {
        if (filled.has(n)) return solid(b);
        const rs = rings(b).filter((r) => r.length > 0);
        for (const r of rs) stroke(r, true, w);
        if (sprayed && rs.length > 0) spray(c, rs, frac, p, drops);
    });
    for (const fl of a.fills ?? []) solid(fl);
    for (const l of a.lines ?? []) stroke(l.pts, l.closed === true, (l.w ?? p.width) * wk);
    let out = solids.join("") + (p.opacity > 0 ? dropPath(drops, p.opacity) : "");
    for (const [sw, d] of cores) out += `<path d="${d}" stroke-width="${sw}"/>`;
    out += blots.join("");
    for (const [x, y, r] of a.dots ?? [])
        out += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="currentColor" stroke="none"/>`;
    return layered(c, a, out, (over) => inkArt(c, over, p));
}

/** The icon's inner markup: defs (ids prefixed `idPrefix`) and the drawn group, seeded from `seed`. */
export function spatterBody(
    art: Art,
    opts: { seed: string; idPrefix: string; p: Spatter },
): string {
    const c = newCanvas(opts.seed, opts.idPrefix);
    const g = inkArt(c, art, opts.p);
    return finish(
        c,
        `<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${g}</g>`,
    );
}

/** Points a curve through `n` points writes: its `M` and a cubic (3 points) per point. */
const curveOf = (n: number): number => n * 3 + 1;

/** Points a line writes and walks: its core, its halo's droplets, its segments. */
const strokeWork = (pts: readonly P[], closed: boolean, p: Spatter): number =>
    curveOf(resampleCount(pts, closed, CORE_STEP)) +
    haloCount(pts, closed, p) * DROP_WORK +
    pts.length;

/** An estimate of the points `spatterBody` writes for `art`, and of the point tests it makes. */
export function spatterWork(art: Art, p: Spatter): number {
    let n = 0;
    const filled = new Set(art.filled ?? []);
    const frac = p.body.coverage > 0 ? (art.hatch ?? p.body.coverage) : 0;
    const sprayed = frac > 0 && p.body.density > 0;
    // the solid, its halo, and each halo droplet's tests (at the busiest band); the index is built on a first droplet
    const solidWork = (s: Shape): number => {
        const rs = rings(s).filter((r) => r.length > 0);
        let k = rings(s).length;
        if (rs.length === 0) return k;
        let drops = 0;
        for (const r of rs) {
            k += curveOf(resampleCount(r, true));
            if (p.density > 0) {
                drops += haloCount(r, true, p);
                k += r.length;
            }
        }
        if (drops === 0) return k;
        const idx: RingIndex = ringIndex(rs);
        return k + drops * DROP_WORK + coverageWork(idx, [[undefined, drops * EDGE_TESTS]]);
    };
    (art.bodies ?? []).forEach((b, i) => {
        if (filled.has(i)) {
            n += solidWork(b);
            return;
        }
        n += rings(b).length;
        const rs = rings(b).filter((r) => r.length > 0);
        for (const r of rs) n += strokeWork(r, true, p);
        if (!sprayed || rs.length === 0) return;
        // the index, and every candidate tried: its droplet if kept, its test against the band it falls in
        const idx = ringIndex(rs),
            rows = sprayRows(rs, idx, frac, p);
        let tried = 0;
        for (const [, , k] of rows) tried += k;
        n +=
            tried * DROP_WORK +
            coverageWork(
                idx,
                rows.map(([y0, y1, k]) => [(y0 + y1) / 2, k]),
            );
    });
    for (const fl of art.fills ?? []) n += solidWork(fl);
    for (const l of art.lines ?? []) n += strokeWork(l.pts, l.closed === true, p);
    n += (art.dots?.length ?? 0) * 2;
    // the mask's box and white rect, then each region
    if (art.clear?.length) n += 8;
    for (const c of art.clear ?? []) n += c.length * 3 + 1;
    return n + (art.over ? spatterWork(art.over, p) : 0);
}
