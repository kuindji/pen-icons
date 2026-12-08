// Inks an Art in fast dry-brush gestures: each stroke a tapering brush stroke that splits into bristle fibres toward
// its end, closed loops left open like an ensō, dots as dabs, filled shapes scrubbed in with dense strokes. Ink is
// currentColor; deterministic.
import { type Art, type P, rings, type Shape } from "../../geom/types.js";
import { hypot } from "../../math.js";
import { type Canvas, clipDef, finish, layered, newCanvas } from "../shared/canvas.js";
import { parallelLines } from "../shared/hatch.js";
import { offsetLine, outlineRings, strokeOutline, taperedHalfWidths } from "../shared/outline.js";
import { bbox, curve, f, poly, resample, resampleCount, wander } from "../shared/path.js";
import { type Stroke, strokesOf } from "../shared/strokes.js";

/** The dry brush in the art's units, as `dryBrushForSize` makes it for one size. */
export interface DryBrush {
    width: number;
    /** Bristle fibres per stroke (0: none). */
    fibres: number;
    dryness: number;
    /** The fraction of a closed loop left open. */
    gap: number;
    wobble: number;
    /** The start taper's length in units (the end's is 1.6 times longer). */
    taper: number;
}

/** A gesture's resampling step. */
const STEP = 0.6;
/** A stroke's loaded part is this much of its width. */
const BODY = 0.8;
/** The pressure drift along a stroke. */
const PRESSURE = 0.55;
/** The seeded spread of a closed loop's gap (never more than the gap). */
const GAP_JITTER = 0.04;
/** Fibres spread across this much of the stroke's width, a little past its loaded part. */
const FIBRE_SPREAD = 1.05;
/** A gesture shorter than this many units has no fibres: on a short stroke they are only noise. */
const FIBRE_RUN = 4;
/** A dab is this much wider than tall. */
const DAB = 1.35;
/** The scrub's strokes: their resampling step, their spacing (a fraction of their width), their drift. */
const SCRUB_STEP = 1.6;
const SCRUB_SPACING = 0.55;
const SCRUB_DRIFT = 0.5;
/** The clip round a scrubbed shape is resampled this coarsely: its curves stay smooth, its markup small. */
const CLIP_STEP = 1;
/** The scrub's direction: this many degrees, plus up to SCRUB_TURN more (seeded per shape). */
const SCRUB_ANGLE = 30;
const SCRUB_TURN = 30;

const dist = (a: P, b: P): number => hypot(b[0] - a[0], b[1] - a[1]);

/**
 * A closed ring as one open run round it: resampled, starting at a seeded point, and covering `1 − gap` of the loop
 * (±0.04 seeded, never past the whole loop). Two draws, the start then the length.
 */
export function ensoRun(ring: readonly P[], rnd: () => number, gap: number): P[] {
    const pts = resample(ring, true, STEP);
    const at = rnd(),
        spread = rnd();
    const n = pts.length;
    if (n < 2) return pts;
    const k = Math.floor(at * n);
    const loop = [...pts.slice(k), ...pts.slice(0, k), pts[k]!];
    let total = 0;
    for (let i = 1; i < loop.length; i++) total += dist(loop[i - 1]!, loop[i]!);
    const want =
        total * Math.min(1, 1 - gap + (spread * 2 - 1) * Math.min(GAP_JITTER, Math.max(0, gap)));
    const out: P[] = [loop[0]!];
    let acc = 0;
    for (let i = 1; i < loop.length; i++) {
        const a = loop[i - 1]!,
            b = loop[i]!,
            seg = dist(a, b);
        if (acc + seg >= want) {
            const t = seg > 0 ? (want - acc) / seg : 0;
            if (t > 1e-9) out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
            break;
        }
        out.push(b);
        acc += seg;
    }
    return out;
}

/** A drawing's marks, each kind drawn in its own layer. */
interface Marks {
    /** Scrubbed-in solids, under everything. */
    under: string[];
    /** Loaded strokes (filled outlines) and dabs. */
    ink: string[];
    /** Fibres (dashed strokes), on top. */
    fibres: string[];
}

/**
 * The scrub's drift, in the units `wander` takes: `wobble` × SCRUB_DRIFT, but never so much that two neighbouring
 * strokes (each drifting up to 3 × amp) part: their overlap is `bw × (1 − SCRUB_SPACING)`.
 */
export function scrubDrift(bw: number, wobble: number): number {
    return Math.min(wobble * SCRUB_DRIFT, (bw * (1 - SCRUB_SPACING)) / 6);
}

/**
 * A loop run round the whole ring (gap 0) drifted by `wander` would end away from where it starts: take the drift
 * back along the run, linearly, so its two ends meet again.
 */
export function closeDrift(run: readonly P[], line: P[]): P[] {
    const n = line.length;
    if (n < 3 || dist(run[0]!, run[n - 1]!) > 1e-6) return line;
    const dx = line[n - 1]![0] - run[n - 1]![0] - (line[0]![0] - run[0]![0]),
        dy = line[n - 1]![1] - run[n - 1]![1] - (line[0]![1] - run[0]![1]);
    return line.map(([x, y], i): P => [x - (dx * i) / (n - 1), y - (dy * i) / (n - 1)]);
}

/** A brush dab: an ellipse at a seeded angle (one draw). */
function dab(c: Canvas, x: number, y: number, r: number): string {
    return `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(r * DAB)}" ry="${f(r)}" transform="rotate(${f(c.rnd() * 180)} ${f(x)} ${f(y)})"/>`;
}

/** The fibres of a gesture: thin dashed strokes across its width over its latter part, more broken when drier. */
function fibresOf(
    c: Canvas,
    line: readonly P[],
    at: readonly number[],
    w: number,
    p: DryBrush,
): string[] {
    const out: string[] = [],
        total = at[at.length - 1]!;
    // the first point at or past a share of the length
    const index = (share: number): number => {
        let i = 0;
        while (i < at.length && at[i]! < share * total) i++;
        return i;
    };
    const broken = 0.4 + 1.2 * p.dryness;
    for (let k = 0; k < p.fibres; k++) {
        // a lone fibre runs along an edge: down the middle the loaded stroke would hide it
        const off =
            p.fibres === 1 ? (w * FIBRE_SPREAD) / 2 : (k / (p.fibres - 1) - 0.5) * w * FIBRE_SPREAD;
        // a drier brush splits earlier
        const from = 0.65 - 0.3 * p.dryness + (c.rnd() * 2 - 1) * 0.15,
            to = 0.8 + c.rnd() * 0.2;
        const width = w * (0.135 + c.rnd() * 0.085);
        const dash = [
            1 + c.rnd() * 3,
            (0.3 + c.rnd() * 0.8) * broken,
            0.5 + c.rnd() * 2,
            (0.4 + c.rnd()) * broken,
        ];
        // every other point: a thin dashed fibre needs no more
        const seg = line
            .slice(index(from), index(to))
            .filter((_, i, all) => i % 2 === 0 || i === all.length - 1);
        if (seg.length < 2) continue;
        out.push(
            `<path d="${curve(offsetLine(seg, false, off), false)}" stroke-width="${f(width)}" stroke-dasharray="${dash.map(f).join(" ")}"/>`,
        );
    }
    return out;
}

/** One gesture: a closed stroke opened into an ensō, drifted, inked as a tapering outline with its fibres. */
function gesture(c: Canvas, s: Stroke, p: DryBrush, m: Marks, fibres = true): void {
    const bw = s.w * BODY;
    if (s.pts.length === 0) return;
    const [x0, y0, x1, y1] = bbox([s.pts]),
        size = Math.max(x1 - x0, y1 - y0);
    // a loop no wider than the stroke is a dab: its gesture would only smudge round itself
    if (s.closed && size <= s.w) {
        m.ink.push(dab(c, (x0 + x1) / 2, (y0 + y1) / 2, ((size + bw) / 2) * 0.85));
        return;
    }
    // an open stroke that never moves is a dot
    if (!s.closed && size === 0) {
        m.ink.push(dab(c, x0, y0, bw / 2));
        return;
    }
    const run = s.closed ? ensoRun(s.pts, c.rnd, p.gap) : resample(s.pts, false, STEP);
    const line = closeDrift(run, wander(run, c.rnd, p.wobble));
    if (line.length < 2) {
        const [x, y] = line[0] ?? [0, 0];
        if (line.length === 1) m.ink.push(dab(c, x, y, bw / 2));
        return;
    }
    const hw = taperedHalfWidths(line, false, bw, PRESSURE, p.taper, c.rnd);
    m.ink.push(`<path d="${strokeOutline(line, false, hw)}"/>`);
    if (!fibres) return;
    const at = [0];
    for (let i = 1; i < line.length; i++) at.push(at[i - 1]! + dist(line[i - 1]!, line[i]!));
    if (at[at.length - 1]! >= FIBRE_RUN) m.fibres.push(...fibresOf(c, line, at, s.w, p));
}

/**
 * A filled shape scrubbed in: dense brush strokes along parallel lines at a seeded angle, spaced closer than their
 * width, clipped to the shape (even-odd, so holes stay empty), with the outer ring's gesture on top, kept out of
 * the holes.
 */
function scrub(c: Canvas, s: Shape, w: number, p: DryBrush, m: Marks): void {
    const rs = rings(s).filter((r) => r.length > 0);
    const outer = rs[0];
    if (outer === undefined) return;
    const bw = w * BODY,
        amp = scrubDrift(bw, p.wobble);
    const angle = SCRUB_ANGLE + c.rnd() * SCRUB_TURN;
    // the strokes are clipped to the shape, so they need no tapers and only just pass its edge
    const reach = bw;
    const strokes = parallelLines(rs, angle, bw * SCRUB_SPACING, 0.5, reach).map(([a, b]) => {
        const line = wander(resample([a, b], false, SCRUB_STEP), c.rnd, amp);
        // straight segments: the scrub is clipped and overlaps, curves would only cost markup
        return outlineRings(line, false, taperedHalfWidths(line, false, bw, PRESSURE, 0, c.rnd))
            .map((r) => poly(r, true))
            .join("");
    });
    // the outer edge drifts; holes keep their shape, so a drift can never pinch one shut
    const region = rs.map((r, i) => {
        const pts = resample(r, true, CLIP_STEP);
        return curve(i === 0 ? wander(pts, c.rnd, amp) : pts, true);
    });
    const id = clipDef(c, region.join(""));
    const scrubbed = `<g clip-path="url(#${id})"><path d="${strokes.join("")}"/></g>`;
    if (rs.length === 1) {
        m.under.push(scrubbed);
        return gesture(c, { pts: outer, closed: true, w, body: true, filled: true }, p, m, false);
    }
    // the outer gesture is clipped to everything but the holes, and so is the scrub: where the drifted outer ring
    // crosses a hole, the even-odd region would let it into the hole
    const edge: Marks = { under: [], ink: [], fibres: [] };
    gesture(c, { pts: outer, closed: true, w, body: true, filled: true }, p, edge, false);
    const hid = clipDef(c, `M-4 -4H28V28H-4Z${region.slice(1).join("")}`);
    m.under.push(`<g clip-path="url(#${hid})">${scrubbed}</g>`);
    m.ink.push(`<g clip-path="url(#${hid})">${edge.ink.join("")}</g>`);
}

function inkArt(c: Canvas, a: Art, p: DryBrush): string {
    const m: Marks = { under: [], ink: [], fibres: [] };
    const w = p.width * (a.wk ?? 1);
    const filled = new Set(a.filled ?? []);
    (a.bodies ?? []).forEach((b, n) => {
        if (filled.has(n)) scrub(c, b, w, p, m);
    });
    for (const fl of a.fills ?? []) scrub(c, fl, w, p, m);
    for (const s of strokesOf(a, p.width)) if (!s.filled) gesture(c, s, p, m);
    for (const [x, y, r] of a.dots ?? []) m.ink.push(dab(c, x, y, r));
    const fibres = m.fibres.length
        ? `<g fill="none" stroke="currentColor" stroke-linecap="round">${m.fibres.join("")}</g>`
        : "";
    return layered(c, a, m.under.join("") + m.ink.join("") + fibres, (over) => inkArt(c, over, p));
}

/** The icon's inner markup: defs (ids prefixed `idPrefix`) and the inked group, seeded from `seed`. */
export function dryBrushBody(
    art: Art,
    opts: { seed: string; idPrefix: string; p: DryBrush },
): string {
    const c = newCanvas(opts.seed, opts.idPrefix);
    const g = inkArt(c, art, opts.p);
    return finish(c, `<g fill="currentColor">${g}</g>`);
}

/** Points a gesture writes: both sides of its outline, a cubic (3 points) each, and its fibres. */
function gestureWork(pts: readonly P[], closed: boolean, p: DryBrush): number {
    const k = resampleCount(pts, closed, STEP) + (closed ? 2 : 0);
    return k * 2 * 3 + 3 + p.fibres * (k * 3 + 6);
}

/** Points a scrubbed shape writes: its strokes over the box's diagonal at any angle, its clips and its edge. */
function scrubWork(s: Shape, w: number, p: DryBrush): number {
    const rs = rings(s).filter((r) => r.length > 0);
    const outer = rs[0];
    if (outer === undefined) return 0;
    const bw = w * BODY,
        spacing = bw * SCRUB_SPACING;
    const [x0, y0, x1, y1] = bbox(rs),
        diag = hypot(x1 - x0, y1 - y0);
    // spacing is never zero for a validated width; a hand-built art with wk 0 draws no strokes
    const lines = spacing > 0 ? Math.ceil(diag / spacing) + 2 : 0;
    const perLine = Math.round((diag + 2 * bw) / SCRUB_STEP) + 2;
    let n = lines * (perLine * 2 * 3 + 3) + 4;
    for (const r of rs) n += resampleCount(r, true, CLIP_STEP) * 3 + 1;
    // the holes' clip
    if (rs.length > 1)
        n += 8 + rs.reduce((t, r) => t + resampleCount(r, true, CLIP_STEP) * 3 + 1, 0);
    return n + gestureWork(outer, true, { ...p, fibres: 0 });
}

/** An estimate of the points `dryBrushBody` writes for `art`. */
export function dryBrushWork(art: Art, p: DryBrush): number {
    let n = 0;
    const w = p.width * (art.wk ?? 1);
    const filled = new Set(art.filled ?? []);
    (art.bodies ?? []).forEach((b, i) => {
        if (filled.has(i)) n += scrubWork(b, w, p);
    });
    for (const fl of art.fills ?? []) n += scrubWork(fl, w, p);
    for (const s of strokesOf(art, p.width)) if (!s.filled) n += gestureWork(s.pts, s.closed, p);
    n += (art.dots?.length ?? 0) * 4;
    // the mask's box and white rect, then each region
    if (art.clear?.length) n += 8;
    for (const c of art.clear ?? []) n += c.length * 3 + 1;
    return n + (art.over ? dryBrushWork(art.over, p) : 0);
}
