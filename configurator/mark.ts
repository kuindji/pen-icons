// The configurator's mark, in BearingKind's icon system: a held glyph over the cradle, with air between them. The
// glyph is the page's own pen nib (filled, with its slit and hole). The cradle is the one BearingKind's drawn app
// icons share, rebuilt here from its numbers in their 120-unit square (one cubic, stroked 7 wide, square ends), so
// this mark's cradle lands where theirs do. No code or drawing comes from BearingKind's repository:
// scripts/configurator-mark.ts draws this with this package's Pen.

/** The brand square's side; MARK_VIEW crops it to the mark, so Pen's 24-unit output holds only the mark. */
export const SQUARE = 120;
/** The part of the square the mark occupies: x, y, side (square, so the drawing is not stretched). */
export const MARK_VIEW = { x: 22, y: 26, side: 76 } as const;

const CRADLE = {
    p0: [32.495, 69.232],
    p1: [40.451, 93.203],
    p2: [79.549, 93.203],
    p3: [87.505, 69.232],
    half: 3.5,
} as const;
const CRADLE_STEPS = 40;

/** The nib in its own 16-unit box (the header's former glyph): body, slit from the tip, hole. */
const NIB = {
    body: [
        [12.5, 2.5],
        [13.5, 3.5],
        [9.5, 11.5],
        [3, 13],
        [4.5, 6.5],
    ],
    tip: [3, 13],
    slitEnd: [7.5, 8.5],
    hole: { c: [8.2, 7.8], r: 1.1 },
} as const;
/** Where the nib goes in the square: its tip's point, and its 16-unit box's side; the angle is the nib's own. */
export interface NibPlace {
    tip: readonly [number, number];
    side: number;
}
/** The nib's tip at the centre, over the cradle's middle; its body reaches up and right. */
export const NIB_PLACE: NibPlace = { tip: [60, 62], side: 30 };

const fmt = (n: number): string => String(Math.round(n * 100) / 100);
const pt = (p: readonly [number, number]): string => `${fmt(p[0])} ${fmt(p[1])}`;

function cubic(t: number): { p: [number, number]; n: [number, number] } {
    const { p0, p1, p2, p3 } = CRADLE;
    const u = 1 - t;
    const at = (i: 0 | 1): number =>
        u * u * u * p0[i] + 3 * u * u * t * p1[i] + 3 * u * t * t * p2[i] + t * t * t * p3[i];
    const d = (i: 0 | 1): number =>
        3 * u * u * (p1[i] - p0[i]) + 6 * u * t * (p2[i] - p1[i]) + 3 * t * t * (p3[i] - p2[i]);
    const dx = d(0);
    const dy = d(1);
    const len = Math.hypot(dx, dy);
    return { p: [at(0), at(1)], n: [-dy / len, dx / len] };
}

/** The arc stroked 7 wide with square ends, as one filled outline (Pen inks a filled shape's edge and hatches it). */
function cradlePath(): string {
    const h = CRADLE.half;
    const side = (sign: 1 | -1): [number, number][] =>
        Array.from({ length: CRADLE_STEPS + 1 }, (_, i) => {
            const { p, n } = cubic(i / CRADLE_STEPS);
            return [p[0] + sign * h * n[0], p[1] + sign * h * n[1]];
        });
    const outer = side(-1);
    const inner = side(1).reverse();
    const [first, ...rest] = [...outer, ...inner];
    return `M${pt(first ?? [0, 0])}${rest.map((p) => `L${pt(p)}`).join("")}Z`;
}

function nibPoint(place: NibPlace, p: readonly [number, number]): [number, number] {
    const xs = NIB.body.map((b) => b[0]);
    const ys = NIB.body.map((b) => b[1]);
    const k =
        place.side / Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    return [place.tip[0] + (p[0] - NIB.tip[0]) * k, place.tip[1] + (p[1] - NIB.tip[1]) * k];
}

function nibPaths(place: NibPlace): { body: string; slit: string } {
    const [first, ...rest] = NIB.body.map((p) => nibPoint(place, p));
    const c = nibPoint(place, NIB.hole.c);
    const edge = nibPoint(place, [NIB.hole.c[0] + NIB.hole.r, NIB.hole.c[1]]);
    const r = edge[0] - c[0];
    const hole = `M${pt([c[0] + r, c[1]])}A${fmt(r)} ${fmt(r)} 0 1 0 ${pt([c[0] - r, c[1]])}A${fmt(r)} ${fmt(r)} 0 1 0 ${pt([c[0] + r, c[1]])}Z`;
    return {
        body: `M${pt(first ?? [0, 0])}${rest.map((p) => `L${pt(p)}`).join("")}Z${hole}`,
        slit: `M${pt(nibPoint(place, NIB.tip))}L${pt(nibPoint(place, NIB.slitEnd))}`,
    };
}

/** The mark as an SVG for Pen, its viewBox MARK_VIEW. */
export function markSource(place: NibPlace = NIB_PLACE): string {
    const nib = nibPaths(place);
    const v = MARK_VIEW;
    return [
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${v.x} ${v.y} ${v.side} ${v.side}" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">`,
        `<path d="${cradlePath()}" fill="currentColor" stroke="none"/>`,
        `<path d="${nib.body}" fill="currentColor" fill-rule="evenodd" stroke="none"/>`,
        `<path d="${nib.slit}"/>`,
        "</svg>",
    ].join("");
}
