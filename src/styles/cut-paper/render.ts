// Draws an Art as cut paper: every body a solid piece torn from paper, turned a little and shifted, over a soft
// shadow; lines, fills and dots inside a piece cut out of it; outside the pieces, lines are torn paper strips, fills
// torn pieces without a shadow, dots torn discs. Ink is currentColor; deterministic.
import { centroid, signedArea } from "../../geom/polygon.js";
import { type Art, type P, rings, type Shape } from "../../geom/types.js";
import { cos, hypot, PI, sin } from "../../math.js";
import { SvgError } from "../../svg/errors.js";
import { unionPieces } from "../../svg/fill.js";
import { type Canvas, clipDef, finish, layered, maskDef, newCanvas } from "../shared/canvas.js";
import { outlineRings } from "../shared/outline.js";
import { bbox, f, nums, resample, resampleCount } from "../shared/path.js";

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
const STRIP_TEAR = 0.7;
/** A line is cut out of the paper this share of its width. */
const CUT = 0.6;
/** A dot drawn as a stroke is punched out of the paper at this share of its width. */
const PUNCH = 0.85;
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

/**
 * The points with each one within `gap` of the last kept dropped (and, round a ring, last points within `gap` of the
 * first).
 */
function distinct(pts: readonly P[], closed: boolean, gap = 1e-6): P[] {
    const out: P[] = [];
    for (const p of pts) {
        const q = out[out.length - 1];
        if (q === undefined || hypot(p[0] - q[0], p[1] - q[1]) > gap) out.push(p);
    }
    while (closed && out.length > 1) {
        const a = out[0]!,
            z = out[out.length - 1]!;
        if (hypot(a[0] - z[0], a[1] - z[1]) > gap) break;
        out.pop();
    }
    return out;
}

/** The ring wound clockwise on screen (positive area) when `positive`, else the other way. */
const wound = (r: P[], positive: boolean): P[] =>
    signedArea(r) > 0 === positive ? r : [...r].reverse();

/** Rings enclosing no area (fewer than three points, or all on one line) fill nothing: dropped. */
const withArea = (rs: readonly P[][]): P[][] => rs.filter((r) => Math.abs(signedArea(r)) > 1e-9);

/** The polyline's length. */
function lengthOf(pts: readonly P[], closed: boolean): number {
    let l = 0;
    for (let i = 1; i < pts.length; i++)
        l += hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
    const a = pts[0],
        z = pts[pts.length - 1];
    return closed && a && z ? l + hypot(a[0] - z[0], a[1] - z[1]) : l;
}

/** A closed line that encloses an area is a loop; one that does not (out and back along itself) is drawn open. */
const isLoop = (pts: readonly P[], closed: boolean): boolean =>
    closed && Math.abs(signedArea(distinct(pts, true))) > 1e-9;

/**
 * A torn strip along a line of width `w`, as rings to fill nonzero (its own path, so that another strip's torn
 * folds never cancel it): an open line reaches half its width past each end, a loop is a band (its inner side wound
 * the other way), a line that never moves is a torn disc. A closed line enclosing no area is drawn open.
 */
function strip(c: Canvas, pts: readonly P[], closed: boolean, w: number, p: Paper): P[][] {
    const amp = p.tear * STRIP_TEAR;
    const loop = isLoop(pts, closed);
    let line = distinct(resample(pts, loop, STRIP_STEP), loop);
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

/** A bevel's apex is pulled this share of the half width past its corner. */
const APEX = 0.1;

/**
 * The band a stroke of half width `h` covers along a closed ring, as small polygons to unite under nonzero (each
 * wound clockwise): a quad along each edge, and at each corner a bevel on either side, filling the wedge between
 * two quads on the corner's outer side (without it each corner is a slit reaching the ring).
 */
function bandPolygons(r: readonly P[], h: number): P[][] {
    const n = r.length;
    const nm: P[] = r.map((a, i) => {
        const b = r[(i + 1) % n]!;
        const l = hypot(b[0] - a[0], b[1] - a[1]);
        return [(-(b[1] - a[1]) / l) * h, ((b[0] - a[0]) / l) * h];
    });
    const out: P[][] = [];
    for (let i = 0; i < n; i++) {
        const [ax, ay] = r[i]!,
            [bx, by] = r[(i + 1) % n]!,
            [nx, ny] = nm[i]!;
        out.push(
            wound(
                [
                    [ax + nx, ay + ny],
                    [bx + nx, by + ny],
                    [bx - nx, by - ny],
                    [ax - nx, ay - ny],
                ],
                true,
            ),
        );
        const [px, py] = nm[(i - 1 + n) % n]!;
        for (const k of [1, -1])
            out.push(
                wound(
                    [
                        // the apex pulled a little to the other side, so the bevel overlaps both quads
                        [ax - (px + nx) * k * APEX, ay - (py + ny) * k * APEX],
                        [ax + px * k, ay + py * k],
                        [ax + nx * k, ay + ny * k],
                    ],
                    true,
                ),
            );
    }
    return out;
}

/**
 * An outlined body's area as the source draws it: its rings filled even-odd, united with the band a stroke of width
 * `w` covers along each ring, resampled at the piece step with points closer than half a step dropped. A ring of
 * fewer than three distinct points has no band.
 */
function grown(rs: readonly P[][], w: number): P[][] {
    const band = rs
        .map((r) => distinct(r, true))
        .filter((r) => r.length >= 3)
        .flatMap((r) => bandPolygons(r, w / 2));
    return unionPieces([
        { rings: rs, rule: "evenodd" },
        { rings: band, rule: "nonzero" },
    ]).map((r) => distinct(resample(r, true, PIECE_STEP), true, PIECE_STEP / 2));
}

function inkArt(c: Canvas, a: Art, p: Paper): string {
    const wk = a.wk ?? 1;
    const lines = a.lines ?? [],
        fills = a.fills ?? [],
        dots = a.dots ?? [];
    const filled = new Set(a.filled ?? []);
    // each body a piece: an outlined body grown to its stroke's outer edge (a filled one as it is), its rings
    // resampled and torn, turned about its outer ring's centre and shifted
    const pieces = (a.bodies ?? []).map((b, i) => {
        const rs = rings(b)
            .filter((r) => r.length > 0)
            .map((r) => resample(r, true, PIECE_STEP));
        // a solid ring without area fills nothing (torn, it would)
        const deg = (c.rnd() - 0.5) * p.tilt;
        const d: P = [(c.rnd() - 0.5) * p.shift, (c.rnd() - 0.5) * p.shift];
        const o = centroid(rs[0] ?? []);
        const shape = filled.has(i) ? withArea(rs) : grown(rs, p.width * wk);
        return shape.map((r) => place(torn(r, c.rnd, p.tear), o, deg, d));
    });
    const paper =
        pieces.length > 0
            ? unionPieces(pieces.map((rs) => ({ rings: rs, rule: "evenodd" as const })))
            : [];
    // the union written three times may not outgrow what work charged for it (thin crossing pieces make many holes)
    const count = (rs: readonly P[][]): number => rs.reduce((n, r) => n + r.length, 0);
    const charged = (a.bodies ?? []).reduce(
        (n, b, i) => n + piecePoints(b, !filled.has(i)).written,
        0,
    );
    if (count(pieces.flat()) + count(paper) > 4 * charged + 32)
        throw new SvgError(
            "too-complex",
            "its paper's outline has far more points than its pieces (thin pieces crossing)",
        );
    const paperD = ringsD(paper);

    // strips, torn fills and torn discs
    const strips: string[] = [];
    const cuts = new Map<string, string[]>();
    const cutShapes: string[] = [];
    for (const l of lines) {
        // a line without points draws nothing
        if (l.pts.length === 0) continue;
        const w = (l.w ?? p.width) * wk,
            closed = isLoop(l.pts, l.closed === true);
        strips.push(`<path d="${ringsD(strip(c, l.pts, l.closed === true, w, p))}"/>`);
        const key = f(w * CUT);
        const line = distinct(l.pts, closed);
        // a dot drawn as a stroke (no longer than half its width): a round punch, wider than a cut
        const [x0, y0, x1, y1] = bbox([line]);
        if (line.length < 2 || lengthOf(line, closed) <= w / 2) {
            cutShapes.push(
                `<circle cx="${f((x0 + x1) / 2)}" cy="${f((y0 + y1) / 2)}" r="${f((w * PUNCH) / 2)}" fill="#000"/>`,
            );
            continue;
        }
        const list = cuts.get(key) ?? [];
        list.push(`M${nums(line.flat())}${closed ? "Z" : ""}`);
        cuts.set(key, list);
    }
    const solids: string[] = [];
    for (const fl of fills) {
        const rs = withArea(rings(fl));
        if (rs.length === 0) continue;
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
        ...strips,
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

/**
 * Points a piece computes and writes: its rings resampled; for an outlined body also its band's polygons (four
 * points an edge, three a bevel), and the grown outline (at most two points an edge, as the band's sides give them,
 * with a third where they cross).
 */
function piecePoints(s: Shape, outlined: boolean): { computed: number; written: number } {
    const k = shapePoints(s);
    if (!outlined) return { computed: k, written: k };
    // the band is built on the resampled rings: k edges
    return { computed: k * 11, written: k * 3 };
}

/** Points a disc of radius `r` writes. */
const discPoints = (r: number): number => disc(0, 0, r).length;

/**
 * An estimate of the points `cutPaperBody` writes for `art`: the pieces (an outlined body with its band) three
 * times (paper, shadow, clip) and once more for computing their union (its crossing count is guarded before
 * Clipper runs); each strip's two sides (or its disc) and its cut; each fill torn and cut; each dot's disc.
 */
export function cutPaperWork(art: Art, p: Paper): number {
    const wk = art.wk ?? 1;
    let n = 0;
    const filled = new Set(art.filled ?? []);
    let computed = 0,
        written = 0;
    (art.bodies ?? []).forEach((b, i) => {
        const pc = piecePoints(b, !filled.has(i));
        computed += pc.computed;
        written += pc.written;
    });
    if (computed > 0) n += computed + written * 3 + 16;
    // each body, even an empty one, is visited (and draws three numbers)
    n += art.bodies?.length ?? 0;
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
