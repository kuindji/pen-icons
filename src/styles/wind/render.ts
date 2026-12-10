// Draws an Art in a gust: the icon drawn plainly, scaled down a little and moved upwind, with streaks trailing
// downwind off every edge where the ink ends. Ink is currentColor; deterministic.
import { mulberry32, seedOf } from "../../random.js";
import type { Art, P } from "../../geom/types.js";
import { cos, hypot, PI, sin } from "../../math.js";
import { type Canvas, finish, newCanvas } from "../shared/canvas.js";
import { type BoxTests, inkCoverage, inkCoverageWork } from "../shared/coverage.js";
import { f, nums } from "../shared/path.js";
import { plainBody, plainWork, scaleArt } from "../shared/plain.js";
import { FLOW_GROUPS } from "../../animate/css.js";
import { HIDDEN } from "../../animate/draw.js";

/** The gust in the art's units, as `windForSize` makes it for one size. */
export interface Wind {
    /** The plain icon's stroke width for a source stroke of 2 (before scaling). */
    width: number;
    /** Where the wind blows toward, degrees (0: left to right, 90: downward). */
    direction: number;
    /** The icon's scale about the box's centre. */
    scale: number;
    /** Between scan rows across the wind. */
    spacing: number;
    /** The chance of a streak at each trailing edge. */
    density: number;
    /** The longest streak. */
    length: number;
    /** The streaks' mean opacity. */
    opacity: number;
    /** The space between an edge and its streak (0: the streak starts at the edge). */
    lead: number;
    /** A streak shorter than this is left out. */
    shortest: number;
    /** Streaks that would reach other ink (inside a hole, between parts) are drawn, part of the way. */
    inner: boolean;
}

/** The box the streaks run in. */
const BOX = 24;
/** The box's half diagonal: rows this far each side of the centre cover it in any direction. */
const REACH = 12 * Math.sqrt(2);
/** How far the icon moves upwind. */
export const SHIFT = 1.5;
/** Samples along a row, this far apart downwind. */
export const STEP = 0.2;
/** Streak widths, as shares of the row spacing. */
const LEVELS = [0.55, 0.7, 0.9];
/** The streaks' opacity spread: the mean ± this. */
const SPREAD = 0.25;
/** The shortest streak, as a share of `length` (the rest seeded, skewed short). */
const SHORTEST = 0.12;
/** A streak stops this far before the next ink along its row. */
export const GAP = 0.8;
/** A streak that would reach other ink (inside a hole, between parts) runs at most this share of the way there. */
const INNER = 0.5;

/** A residue of the trigonometry this small is zero: a cardinal direction's axes are exact. */
const snap = (x: number): number => (Math.abs(x) < 1e-12 ? 0 : x);

/** The wind's unit vector (downwind) and its across vector (a quarter turn clockwise on screen). */
function axes(direction: number): { u: P; v: P } {
    const a = (direction * PI) / 180;
    const c = snap(cos(a)),
        s = snap(sin(a));
    return { u: [c, s], v: [-s, c] };
}

/** One scan row: its offset across the wind and its samples' indices along it (`m × STEP` from the centre). */
interface Row {
    s: number;
    m0: number;
    m1: number;
    /** Where the row leaves the box, downwind from the centre. */
    end: number;
}

/**
 * The scan rows across the box: `spacing` apart, symmetric about the centre, each sampled at the multiples of `STEP`
 * that lie in the box (rows that miss it left out).
 */
export function scanRows(p: Wind): Row[] {
    const { u, v } = axes(p.direction);
    const out: Row[] = [];
    const half = Math.ceil(REACH / p.spacing);
    for (let j = -half; j < half; j++) {
        const s = (j + 0.5) * p.spacing;
        // the stretch of the row inside the box, along u from the centre, axis by axis
        let t0 = -Infinity,
            t1 = Infinity;
        for (const a of [0, 1] as const) {
            const o = s * v[a];
            if (u[a] === 0) {
                if (o < -BOX / 2 || o > BOX / 2) t1 = -Infinity;
                continue;
            }
            const ta = (-BOX / 2 - o) / u[a],
                tb = (BOX / 2 - o) / u[a];
            t0 = Math.max(t0, Math.min(ta, tb));
            t1 = Math.min(t1, Math.max(ta, tb));
        }
        if (!(t1 > t0)) continue;
        const m0 = Math.ceil(t0 / STEP - 1e-9),
            m1 = Math.floor(t1 / STEP + 1e-9);
        if (m1 >= m0) out.push({ s, m0, m1, end: t1 });
    }
    return out;
}

/** The point `m` steps downwind along the row at `s` across. */
const at = (u: P, v: P, s: number, m: number): P => [
    12 + s * v[0] + m * STEP * u[0],
    12 + s * v[1] + m * STEP * u[1],
];

/** The art as drawn: scaled about the centre and moved `SHIFT` upwind; and the stroke width at that scale. */
function placed(art: Art, p: Wind): { art: Art; width: number } {
    const { u } = axes(p.direction);
    return {
        art: scaleArt(art, p.scale, [-SHIFT * u[0], -SHIFT * u[1]]),
        width: p.width * p.scale,
    };
}

/**
 * How far downwind a streak starting at `from`, `w` wide, can run before a corner of its butt end leaves the box.
 */
function boxRoom(u: P, v: P, from: P, w: number): number {
    let t = Infinity;
    for (const a of [0, 1] as const) {
        const h = (w / 2) * Math.abs(v[a]);
        if (u[a] > 0) t = Math.min(t, (BOX - h - from[a]) / u[a]);
        else if (u[a] < 0) t = Math.min(t, (h - from[a]) / u[a]);
    }
    return t;
}

/**
 * Along the line `off` across from `from`, downwind, the first sample (every `STEP`, up to `limit`) where ink begins:
 * after the ink the line starts in when `skip` (a streak's own edge), at once otherwise. Infinity when none.
 */
function inkAhead(
    ink: (p: P) => boolean,
    u: P,
    v: P,
    from: P,
    off: number,
    limit: number,
    skip: boolean,
): number {
    const x0 = from[0] + off * v[0],
        y0 = from[1] + off * v[1];
    let own = skip;
    for (let k = 0; k * STEP <= limit + 1e-9; k++) {
        const t = k * STEP;
        const hit = ink([x0 + t * u[0], y0 + t * u[1]]);
        if (own) own = hit;
        else if (hit) return t;
    }
    return Infinity;
}

/**
 * The streaks: along each row, at every sample that is inked where the next is not (the row's end counts as not
 * inked), with chance `density` a streak from that sample downwind, seeded long (skewed short), wide (one of three
 * levels) and opaque (the mean ± 0.25, to a tenth), stopped short of the next ink on its row (part of the way, or
 * not drawn when small), `GAP` short of ink along either edge, and where its end would leave the box.
 * Streaks of one width and opacity share one path. Draws, per trailing edge: the chance, then when it passes the
 * length (two), the width and the opacity. Each streak's flow group comes from its own PRNG, never the canvas's.
 */
function streaks(
    c: Canvas,
    art: Art,
    width: number,
    p: Wind,
    phase: (() => number) | null,
): string {
    const { u, v } = axes(p.direction);
    const ink = inkCoverage(art, width);
    const paths = new Map<string, { w: number; o: number; d: string; parts: string[] }>();
    for (const row of scanRows(p)) {
        const inked: boolean[] = [];
        for (let m = row.m0; m <= row.m1; m++) inked.push(ink(at(u, v, row.s, m)));
        // the next inked sample after each index (the row's end when none)
        const next: number[] = new Array<number>(inked.length);
        for (let i = inked.length - 1, n = Infinity; i >= 0; i--) {
            next[i] = n;
            if (inked[i]) n = i;
        }
        for (let i = 0; i < inked.length; i++) {
            if (!inked[i] || inked[i + 1] === true) continue;
            if (!(c.rnd() < p.density)) continue;
            const r1 = c.rnd(),
                r2 = c.rnd();
            const level = LEVELS[Math.min(LEVELS.length - 1, Math.floor(c.rnd() * LEVELS.length))]!;
            const o =
                Math.round(
                    Math.min(1, Math.max(0, p.opacity + (c.rnd() - 0.5) * 2 * SPREAD)) * 10,
                ) / 10;
            const w = p.spacing * level;
            const from = at(u, v, row.s, row.m0 + i + p.lead / STEP);
            // other ink ahead on the row: part of the way there when inner streaks are drawn, none otherwise
            const ahead = next[i]! === Infinity ? Infinity : (next[i]! - i) * STEP - p.lead;
            const room =
                ahead === Infinity ? Infinity : p.inner ? Math.min(ahead - GAP, ahead * INNER) : 0;
            let len = Math.min(
                p.length * (SHORTEST + (1 - SHORTEST) * r1 * r2),
                room,
                boxRoom(u, v, from, w),
            );
            if (!(len >= p.shortest) || o <= 0) continue;
            // the streak's two edges keep GAP off other ink too (the ink an edge starts in is its own edge's,
            // drawn over it, when the streak starts at its edge)
            for (const side of [-1, 1]) {
                const hit = inkAhead(ink, u, v, from, (side * w) / 2, len + GAP, p.inner);
                len = Math.min(len, hit - GAP);
            }
            if (!(len > 0)) continue; // an edge's room ends before the streak starts
            const dx = Math.round(len * u[0] * 100) / 100,
                dy = Math.round(len * u[1] * 100) / 100;
            if (!(hypot(dx, dy) >= p.shortest)) continue;
            const key = `${f(w)} ${o}`;
            const [x, y] = from;
            const step =
                dy === 0 ? `h${nums([dx])}` : dx === 0 ? `v${nums([dy])}` : `l${nums([dx, dy])}`;
            const entry = paths.get(key) ?? { w, o, d: "", parts: [] };
            const part = `M${nums([x, y])}${step}`;
            entry.d += part;
            entry.parts.push(part);
            paths.set(key, entry);
        }
    }
    let out = "";
    for (const { w, o, d, parts } of paths.values()) {
        const paint = `stroke-width="${f(w)}"${o < 1 ? ` stroke-opacity="${o}"` : ""}`;
        if (phase === null) {
            out += `<path d="${d}" ${paint}/>`;
            continue;
        }
        // at rest only the merged path paints (translucent overlaps as without animation); playing, the groups do
        out += `<path d="${d}" ${paint} data-pi-anim="streaks"/>`;
        const groups: string[] = new Array<string>(FLOW_GROUPS).fill("");
        for (const part of parts) groups[Math.floor(phase() * FLOW_GROUPS)] += part;
        groups.forEach((g, k) => {
            if (g !== "") out += `<path d="${g}" ${paint} ${HIDDEN} data-pi-anim="flow${k}"/>`;
        });
    }
    return out === ""
        ? ""
        : `<g fill="none" stroke="currentColor" stroke-linecap="butt">${out}</g>`;
}

/**
 * The icon's inner markup: the streaks under the plain icon, seeded from `seed`. `animated`: each streak path is
 * tagged and also split into flow groups, from a PRNG of their own.
 */
export function windBody(
    art: Art,
    opts: { seed: string; idPrefix: string; p: Wind; animated?: boolean },
): string {
    const c = newCanvas(opts.seed, opts.idPrefix);
    const { art: a, width } = placed(art, opts.p);
    const phase = opts.animated === true ? mulberry32(seedOf(`${opts.seed}/flow`)) : null;
    const s = streaks(c, a, width, opts.p, phase);
    return finish(c, s + plainBody(c, a, width));
}

/**
 * An estimate of the points `windBody` writes and of its coverage tests: the plain icon, a streak (two points) at
 * every other sample at most, the ink index's tests at every sample, and each streak's edge tests.
 */
export function windWork(art: Art, p: Wind): number {
    const { u, v } = axes(p.direction);
    const { art: a, width } = placed(art, p);
    const samples: P[] = [];
    const edges: BoxTests[] = [];
    let streakWork = 0;
    // the edges lie within the widest level's half width of their row, from its start to a gap past its end
    const across = (p.spacing * LEVELS[LEVELS.length - 1]!) / 2;
    for (const row of scanRows(p)) {
        const n = row.m1 - row.m0 + 1,
            most = Math.ceil(n / 2);
        for (let m = row.m0; m <= row.m1; m++) samples.push(at(u, v, row.s, m));
        streakWork += 2 * most;
        // a row's streaks never overlap (each stops short of the next ink, the next starts past it) and stay on the
        // row, so each edge tests the row's length once, plus the gap and a sample or two per streak
        const a = at(u, v, row.s, row.m0),
            b = at(u, v, row.s, row.m1 + (GAP + p.lead) / STEP + 1);
        const dx = across * Math.abs(v[0]),
            dy = across * Math.abs(v[1]);
        edges.push([
            Math.min(a[0], b[0]) - dx,
            Math.min(a[1], b[1]) - dy,
            Math.max(a[0], b[0]) + dx,
            Math.max(a[1], b[1]) + dy,
            2 * (n + 1 + most * (Math.floor((GAP + p.lead) / STEP) + 2)),
        ]);
    }
    return 8 + plainWork(a) + streakWork + inkCoverageWork(a, width, samples, 0, edges);
}
