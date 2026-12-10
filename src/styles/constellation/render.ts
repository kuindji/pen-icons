// Draws an Art as constellations: every stroke reduced to its key points, small four-pointed stars at those points
// joined by fine lines; filled shapes a faint tint with stars round their edges; dots larger stars. Ink is
// currentColor; deterministic.
import { type Art, type P, rings, type Shape } from "../../geom/types.js";
import { hypot } from "../../math.js";
import { mulberry32, seedOf } from "../../random.js";
import { type Canvas, finish, layered, newCanvas } from "../shared/canvas.js";
import { bbox, f, nums } from "../shared/path.js";
import { simplify, simplifyCap, simplifyRing, simplifyRingCap } from "../shared/simplify.js";
import { TWINKLE_GROUPS } from "../../animate/css.js";
import { HIDDEN } from "../../animate/draw.js";

/** The constellation in the art's units, as `constellationForSize` makes it for one size. */
export interface Constellation {
    width: number;
    detail: number;
    star: number;
    link: { width: number; opacity: number };
    tint: number;
}

/** A star's inner corners, as a share of its radius. */
const INNER = 0.28;
/** A dot's star, as a multiple of the dot's radius. */
const DOT_STAR = 1.8;
/** A key point's star is seeded between these multiples of `star`. */
const STAR_MIN = 0.75;
const STAR_SPREAD = 0.5;
/** Stars of one stroke closer than this multiple of `star` are one star. */
const STAR_GAP = 1.6;

// the star's eight corners on a unit circle: points up, right, down, left; inner corners between them
const D = Math.sqrt(0.5) * INNER;
const STAR: readonly P[] = [
    [0, -1],
    [D, -D],
    [1, 0],
    [D, D],
    [0, 1],
    [-D, D],
    [-1, 0],
    [-D, -D],
];

/** A four-pointed star of radius `r` at `(x, y)`: one closed subpath of eight corners. */
function star(x: number, y: number, r: number): string {
    const v: number[] = [];
    for (const [sx, sy] of STAR) v.push(x + sx * r, y + sy * r);
    return `M${nums(v)}Z`;
}

/** Straight segments through the points, compactly: `M` and the points (implicit line-tos), `Z` when closed. */
function polyline(pts: readonly P[], closed: boolean): string {
    const v: number[] = [];
    for (const [x, y] of pts) v.push(x, y);
    return `M${nums(v)}${closed ? "Z" : ""}`;
}

/** One level's marks while it is drawn: tints first, links by width, then stars over them. */
interface Marks {
    tints: string[];
    /** Link path data by stroke width (as written). */
    links: Map<string, string[]>;
    stars: string[];
}

/** What a closed stroke is: a stroke, a tinted shape's outer ring (an island) or one of its holes. */
type Role = "stroke" | "island" | "hole";

/** A stroke's key points: joined by a link of `w × link.width` (two or more), a seeded star at each. */
function constellate(
    c: Canvas,
    m: Marks,
    pts: readonly P[],
    closed: boolean,
    w: number,
    wk: number,
    p: Constellation,
    role: Role = "stroke",
): void {
    if (pts.length === 0) return;
    const gap = STAR_GAP * p.star * wk;
    const link = (key: readonly P[]): void => {
        if (key.length < 2 || p.link.opacity <= 0) return;
        const sw = f(w * p.link.width);
        const list = m.links.get(sw) ?? [];
        list.push(polyline(key, closed && key.length > 2));
        m.links.set(sw, list);
    };
    if (closed) {
        // a loop too small for its own stars (within the stroke's width or a star's gap of its box's centre)
        const [x0, y0, x1, y1] = bbox([pts as P[]]);
        const cx = (x0 + x1) / 2,
            cy = (y0 + y1) / 2;
        let reach = 0;
        for (const [x, y] of pts) reach = Math.max(reach, hypot(x - cx, y - cy));
        if (reach <= Math.max(w, gap)) {
            // a stroked one is the dot it looks like; an island keeps its tint and takes one star; a hole stays
            // empty, its outline only
            if (role === "stroke") m.stars.push(star(cx, cy, DOT_STAR * (reach + w / 2)));
            else if (role === "island")
                m.stars.push(star(cx, cy, p.star * wk * (STAR_MIN + c.rnd() * STAR_SPREAD)));
            else link(simplifyRing(pts, p.detail));
            return;
        }
    }
    const key = closed ? simplifyRing(pts, p.detail) : simplify(pts, p.detail);
    link(key);
    // a star closer than the gap to the last one kept is left out; round a ring, the last kept is also kept clear
    // of the first
    const kept: { x: number; y: number; r: number }[] = [];
    for (const [x, y] of key) {
        const r = p.star * wk * (STAR_MIN + c.rnd() * STAR_SPREAD);
        const last = kept[kept.length - 1];
        if (last !== undefined && hypot(x - last.x, y - last.y) < gap) continue;
        kept.push({ x, y, r });
    }
    if (closed)
        while (kept.length > 1) {
            const z = kept[kept.length - 1]!;
            if (hypot(z.x - kept[0]!.x, z.y - kept[0]!.y) >= gap) break;
            kept.pop();
        }
    for (const k of kept) m.stars.push(star(k.x, k.y, k.r));
}

/** Each star's twinkle group comes from its own PRNG, never the canvas's. */
function inkArt(c: Canvas, a: Art, p: Constellation, phase: (() => number) | null): string {
    const wk = a.wk ?? 1,
        w = p.width * wk;
    const m: Marks = { tints: [], links: new Map(), stars: [] };
    const filled = new Set(a.filled ?? []);
    // a filled shape: its rings as they are, tinted even-odd (small holes survive any detail), and constellated
    const solid = (s: Shape): void => {
        const rs = rings(s).filter((r) => r.length > 0);
        if (rs.length === 0) return;
        if (p.tint > 0)
            m.tints.push(
                `<path d="${rs.map((r) => polyline(r, true)).join("")}" fill="currentColor" fill-opacity="${f(p.tint)}" fill-rule="evenodd" stroke="none"/>`,
            );
        rs.forEach((r, i) => constellate(c, m, r, true, w, wk, p, i === 0 ? "island" : "hole"));
    };
    (a.bodies ?? []).forEach((b, n) => {
        if (filled.has(n)) return solid(b);
        for (const r of rings(b)) constellate(c, m, r, true, w, wk, p);
    });
    for (const fl of a.fills ?? []) solid(fl);
    for (const l of a.lines ?? [])
        constellate(c, m, l.pts, l.closed === true, (l.w ?? p.width) * wk, wk, p);
    for (const [x, y, r] of a.dots ?? []) m.stars.push(star(x, y, r * DOT_STAR));
    let out = m.tints.join("");
    for (const [sw, ds] of m.links)
        out += `<path d="${ds.join("")}" stroke-width="${sw}" stroke-opacity="${f(p.link.opacity)}"/>`;
    if (m.stars.length > 0 && phase === null)
        out += `<path d="${m.stars.join("")}" fill="currentColor" stroke="none"/>`;
    else if (m.stars.length > 0 && phase !== null) {
        // at rest only the merged path paints (translucent overlaps as without animation); playing, the groups do
        out += `<path d="${m.stars.join("")}" fill="currentColor" stroke="none" data-pi-anim="stars"/>`;
        const groups: string[][] = Array.from({ length: TWINKLE_GROUPS }, () => []);
        for (const s of m.stars) groups[Math.floor(phase() * TWINKLE_GROUPS)]?.push(s);
        groups.forEach((g, k) => {
            if (g.length > 0)
                out += `<path d="${g.join("")}" fill="currentColor" stroke="none" ${HIDDEN} data-pi-anim="tw${k}"/>`;
        });
    }
    return layered(c, a, out, (over) => inkArt(c, over, p, phase));
}

/** The icon's inner markup: defs (ids prefixed `idPrefix`) and the drawn group, seeded from `seed`. */
export function constellationBody(
    art: Art,
    opts: { seed: string; idPrefix: string; p: Constellation; animated?: boolean },
): string {
    const c = newCanvas(opts.seed, opts.idPrefix);
    // `animated`: each level's stars also as twinkle groups, from a PRNG of their own
    const phase = opts.animated === true ? mulberry32(seedOf(`${opts.seed}/twinkle`)) : null;
    const g = inkArt(c, art, opts.p, phase);
    return finish(
        c,
        `<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${g}</g>`,
    );
}

/** Points a star writes. */
const STAR_POINTS = 8;
/** The simplification's distances count as this many per point written (as the coverage index's visits). */
const DISTANCES_PER_POINT = 16;

/**
 * A stroke's work: its simplification's operation cap, and at most every point a key point (its link point and its
 * star).
 */
function strokeWork(n: number, closed: boolean): number {
    // an empty stroke is still visited
    if (n === 0) return 1;
    const cap = closed ? simplifyRingCap(n) + n : simplifyCap(n);
    return Math.ceil(cap / DISTANCES_PER_POINT) + n * (1 + STAR_POINTS) + 2;
}

/** An estimate of the points `constellationBody` writes for `art`, and the simplifications it runs. */
export function constellationWork(art: Art, p: Constellation): number {
    let n = 0;
    const filled = new Set(art.filled ?? []);
    const solidWork = (s: Shape): number => {
        let k = 0;
        for (const r of rings(s)) if (r.length > 0) k += strokeWork(r.length, true) + r.length + 1;
        return k;
    };
    (art.bodies ?? []).forEach((b, i) => {
        if (filled.has(i)) n += solidWork(b);
        else for (const r of rings(b)) n += strokeWork(r.length, true);
    });
    for (const fl of art.fills ?? []) n += solidWork(fl);
    for (const l of art.lines ?? []) n += strokeWork(l.pts.length, l.closed === true);
    n += (art.dots?.length ?? 0) * STAR_POINTS;
    // the mask's box and white rect, then each region
    if (art.clear?.length) n += 8;
    for (const c of art.clear ?? []) n += c.length * 3 + 1;
    return n + (art.over ? constellationWork(art.over, p) : 0);
}
