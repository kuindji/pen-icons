// Draws an Art as cut paper: every body a solid piece torn from paper, turned a little and shifted, over a soft
// shadow; lines, fills and dots inside a piece cut out of it; outside the pieces, lines are torn paper strips, fills
// torn pieces without a shadow, dots torn discs. Ink is currentColor; deterministic.
import { centroid, signedArea } from "../../geom/polygon.js";
import { type Art, type P, rings, type Shape } from "../../geom/types.js";
import { cos, hypot, PI, sin } from "../../math.js";
import { unionPieces } from "../../svg/fill.js";
import { type Canvas, clipDef, finish, layered, maskDef, newCanvas } from "../shared/canvas.js";
import { outlineRings } from "../shared/outline.js";
import { f, nums, resample, resampleCount } from "../shared/path.js";

/** The paper in the art's units, as `cutPaperForSize` makes it for one size. */
export interface Paper {
    width: number;
    tear: number;
    tilt: number;
    shift: number;
    shadow: { x: number; y: number; opacity: number };
}

/** A piece's (and a fill's) rings are resampled at this step before they are torn. */
const PIECE_STEP = 0.35;
/** A strip's centre line is resampled at this step. */
const STRIP_STEP = 0.4;
/** A strip's edges tear this share of `tear`. */
const STRIP_TEAR = 0.4;
/** A line is cut out of the paper this share of its width. */
const CUT = 0.6;
/** A dot is a torn disc of this multiple of its radius, its edge torn by this share of `tear`. */
const DOT = 1.2;
const DOT_TEAR = 0.6;
/** A disc's corners before it is resampled. */
const DISC_CORNERS = 10;
/** Everything outside the pieces: the box (with a margin) the strips' clip starts from. */
const BOX = "M-4 -4H28V28H-4Z";

/** Each point moved by up to `amp / 2` either way on each axis: two draws per point, x then y. */
const torn = (pts: readonly P[], rnd: () => number, amp: number): P[] =>
    pts.map(([x, y]): P => [x + (rnd() - 0.5) * amp, y + (rnd() - 0.5) * amp]);

/** The points turned by `deg` degrees about `o`, then moved by `d`. */
function place(pts: readonly P[], o: P, deg: number, d: P): P[] {
    const a = (deg * PI) / 180,
        ca = cos(a),
        sa = sin(a);
    return pts.map(([x, y]): P => [
        o[0] + (x - o[0]) * ca - (y - o[1]) * sa + d[0],
        o[1] + (x - o[0]) * sa + (y - o[1]) * ca + d[1],
    ]);
}

/** A circle of `r` about `(x, y)` as DISC_CORNERS corners, resampled at the piece step. */
const disc = (x: number, y: number, r: number): P[] =>
    resample(
        Array.from({ length: DISC_CORNERS }, (_, i): P => {
            const a = (i / DISC_CORNERS) * 2 * PI;
            return [x + cos(a) * r, y + sin(a) * r];
        }),
        true,
        PIECE_STEP,
    );

/** Rings as compact path data: each `M` and its points (implicit line-tos), closed. */
const ringsD = (rs: readonly (readonly P[])[]): string =>
    rs
        .filter((r) => r.length > 0)
        .map((r) => `M${nums(r.flat())}Z`)
        .join("");

/** The points with consecutive repeats dropped (and, round a ring, a last point repeating the first). */
function distinct(pts: readonly P[], closed: boolean): P[] {
    const out: P[] = [];
    for (const p of pts) {
        const q = out[out.length - 1];
        if (q === undefined || hypot(p[0] - q[0], p[1] - q[1]) > 1e-6) out.push(p);
    }
    while (closed && out.length > 1) {
        const a = out[0]!,
            z = out[out.length - 1]!;
        if (hypot(a[0] - z[0], a[1] - z[1]) > 1e-6) break;
        out.pop();
    }
    return out;
}

/** The ring wound clockwise on screen (positive area) when `positive`, else the other way. */
const wound = (r: P[], positive: boolean): P[] =>
    signedArea(r) > 0 === positive ? r : [...r].reverse();

/**
 * A torn strip along a line of width `w`, as rings to fill nonzero, all wound one way so that strips crossing each
 * other stay inked: an open line reaches half its width past each end, a closed one is a band (its inner side wound
 * the other way), a line that never moves is a torn disc.
 */
function strip(c: Canvas, pts: readonly P[], closed: boolean, w: number, p: Paper): P[][] {
    const amp = p.tear * STRIP_TEAR;
    let line = distinct(resample(pts, closed, STRIP_STEP), closed);
    const loop = closed && line.length >= 3;
    if (line.length < 2) {
        const [x, y] = line[0] ?? pts[0] ?? [0, 0];
        return [wound(torn(disc(x, y, w / 2), c.rnd, amp), true)];
    }
    if (!loop) {
        const end = (a: P, b: P): P => {
            const l = hypot(a[0] - b[0], a[1] - b[1]);
            return [a[0] + ((a[0] - b[0]) / l) * (w / 2), a[1] + ((a[1] - b[1]) / l) * (w / 2)];
        };
        line = [
            end(line[0]!, line[1]!),
            ...line,
            end(line[line.length - 1]!, line[line.length - 2]!),
        ];
    }
    const rs = outlineRings(
        line,
        loop,
        line.map(() => w / 2),
    ).map((r) => torn(r, c.rnd, amp));
    if (rs.length < 2) return rs.map((r) => wound(r, true));
    const [a, b] = rs as [P[], P[]];
    const aOuter = Math.abs(signedArea(a)) >= Math.abs(signedArea(b));
    return [wound(a, aOuter), wound(b, !aOuter)];
}

function inkArt(c: Canvas, a: Art, p: Paper): string {
    const wk = a.wk ?? 1;
    const lines = a.lines ?? [],
        fills = a.fills ?? [],
        dots = a.dots ?? [];
    // each body a piece: its rings resampled and torn, turned about its outer ring's centre and shifted
    const pieces = (a.bodies ?? []).map((b) => {
        const rs = rings(b)
            .filter((r) => r.length > 0)
            .map((r) => resample(r, true, PIECE_STEP));
        const deg = (c.rnd() - 0.5) * p.tilt;
        const d: P = [(c.rnd() - 0.5) * p.shift, (c.rnd() - 0.5) * p.shift];
        const o = centroid(rs[0] ?? []);
        return rs.map((r) => place(torn(r, c.rnd, p.tear), o, deg, d));
    });
    const paper = pieces.length > 0 ? unionPieces(pieces) : [];
    const paperD = ringsD(paper);

    // strips, torn fills and torn discs
    const strips: P[][] = [];
    const cuts = new Map<string, string[]>();
    const cutShapes: string[] = [];
    for (const l of lines) {
        const w = (l.w ?? p.width) * wk,
            closed = l.closed === true;
        strips.push(...strip(c, l.pts, closed, w, p));
        const key = f(w * CUT);
        const line = distinct(l.pts, closed);
        if (line.length < 2) {
            const [x, y] = line[0] ?? [0, 0];
            cutShapes.push(
                `<circle cx="${f(x)}" cy="${f(y)}" r="${f((w * CUT) / 2)}" fill="#000"/>`,
            );
            continue;
        }
        const list = cuts.get(key) ?? [];
        list.push(`M${nums(line.flat())}${closed && line.length >= 3 ? "Z" : ""}`);
        cuts.set(key, list);
    }
    const solids: string[] = [];
    for (const fl of fills) {
        const rs = rings(fl).filter((r) => r.length > 0);
        solids.push(
            `<path fill-rule="evenodd" d="${ringsD(rs.map((r) => torn(resample(r, true, PIECE_STEP), c.rnd, p.tear)))}"/>`,
        );
        cutShapes.push(`<path fill-rule="evenodd" fill="#000" d="${ringsD(rs)}"/>`);
    }
    const discs: P[][] = [];
    for (const [x, y, r] of dots) {
        discs.push(torn(disc(x, y, r * DOT), c.rnd, p.tear * DOT_TEAR));
        cutShapes.push(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="#000"/>`);
    }
    const marks = [
        ...(strips.length ? [`<path d="${ringsD(strips)}"/>`] : []),
        ...solids,
        ...(discs.length ? [`<path d="${ringsD(discs)}"/>`] : []),
    ].join("");

    let out = "";
    if (paperD !== "") {
        let sheet = "";
        if (p.shadow.opacity > 0)
            sheet += `<path fill-rule="evenodd" fill-opacity="${f(p.shadow.opacity)}" transform="translate(${f(p.shadow.x)} ${f(p.shadow.y)})" d="${paperD}"/>`;
        sheet += `<path fill-rule="evenodd" d="${paperD}"/>`;
        // the lines, fills and dots are cut out of the paper and its shadow
        const cutMarks = [
            ...[...cuts].map(
                ([w, ds]) =>
                    `<path d="${ds.join("")}" fill="none" stroke="#000" stroke-width="${w}" stroke-linecap="square"/>`,
            ),
            ...cutShapes,
        ].join("");
        out += cutMarks === "" ? sheet : `<g mask="url(#${maskDef(c, cutMarks)})">${sheet}</g>`;
        // and drawn outside the pieces only
        if (marks !== "") out += `<g clip-path="url(#${clipDef(c, BOX + paperD)})">${marks}</g>`;
    } else out += marks;
    return layered(c, a, out, (over) => inkArt(c, over, p));
}

/** The icon's inner markup: defs (ids prefixed `idPrefix`) and the paper group, seeded from `seed`. */
export function cutPaperBody(art: Art, opts: { seed: string; idPrefix: string; p: Paper }): string {
    const c = newCanvas(opts.seed, opts.idPrefix);
    const g = inkArt(c, art, opts.p);
    return finish(c, `<g fill="currentColor">${g}</g>`);
}

/** Points a shape's rings give once resampled at the piece step. */
const shapePoints = (s: Shape): number =>
    rings(s).reduce((n, r) => n + (r.length > 0 ? resampleCount(r, true, PIECE_STEP) : 0), 0);
/** Points a disc of radius `r` writes. */
const discPoints = (r: number): number => disc(0, 0, r).length;

/**
 * An estimate of the points `cutPaperBody` writes for `art`: the pieces' union three times (paper, shadow, clip)
 * and once more for computing it (its crossing count is guarded before Clipper runs); each strip's two sides (or its
 * disc) and its cut; each fill torn and cut; each dot's disc.
 */
export function cutPaperWork(art: Art, p: Paper): number {
    const wk = art.wk ?? 1;
    let n = 0;
    const piece = (art.bodies ?? []).reduce((s, b) => s + shapePoints(b), 0);
    if (piece > 0) n += piece * 4 + 16;
    for (const l of art.lines ?? []) {
        const w = (l.w ?? p.width) * wk;
        n += Math.max(
            (resampleCount(l.pts, l.closed === true, STRIP_STEP) + 2) * 2,
            discPoints(w / 2),
        );
        n += l.pts.length + 2;
    }
    for (const fl of art.fills ?? []) n += shapePoints(fl) * 2 + 4;
    for (const [, , r] of art.dots ?? []) n += discPoints(r * DOT) + 3;
    // the mask's box and white rect, then each region
    if (art.clear?.length) n += 8;
    for (const cl of art.clear ?? []) n += cl.length * 3 + 1;
    return n + (art.over ? cutPaperWork(art.over, p) : 0);
}
