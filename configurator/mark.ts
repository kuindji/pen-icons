// The configurator's mark, in BearingKind's icon system: a held glyph over the cradle, with air between them. The
// glyph is an upright fountain pen nib (flared shoulders, breather hole, slit, and solid collar base). The cradle
// is the one BearingKind's drawn app icons share, rebuilt here from its numbers in their 120-unit square (one
// cubic, stroked 7 wide, square ends), so this mark's cradle lands where theirs do. No code or drawing comes from
// BearingKind's repository: scripts/configurator-mark.ts draws this with this package's Pen.

/** The brand square's side; MARK_VIEW crops it to the mark, so Pen's 24-unit output holds only the mark. */
export const SQUARE = 120;
/** The part of the square the mark occupies: x, y, side (square, so the drawing is not stretched). */
export const MARK_VIEW = { x: 22, y: 20, side: 76 } as const;

type Pt = readonly [number, number];

const CRADLE = {
    p0: [32.495, 69.232],
    p1: [40.451, 93.203],
    p2: [79.549, 93.203],
    p3: [87.505, 69.232],
    half: 3.5,
} as const;
const CRADLE_STEPS = 40;

/** Symmetrical upright fountain pen nib centred on x = 60, hovering above the cradle. */
const NIB = {
    cx: 60,
    waistY: 54.0,
    waistW: 9.2,
    shoulderY: 43.0,
    shoulderW: 14.8,
    tipY: 23.0,
    hole: { y: 41.2, r: 3.6 },
    slit: { fromY: 23.8, toY: 37.6, width: 2.8 },
    collar: { halfW: 11.2, y0: 58.2, y1: 65.2, r: 2.0 },
} as const;

const fmt = (n: number): string => String(Math.round(n * 100) / 100);
const pt = (p: Pt): string => `${fmt(p[0])} ${fmt(p[1])}`;

function polyPath(pts: readonly Pt[]): string {
    const [first, ...rest] = pts;
    return `M${pt(first ?? [0, 0])}${rest.map((p) => `L${pt(p)}`).join("")}Z`;
}

function sampleCubic(p0: Pt, p1: Pt, p2: Pt, p3: Pt, steps: number): [number, number][] {
    const out: [number, number][] = [];
    for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const u = 1 - t;
        out.push([
            u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
            u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
        ]);
    }
    return out;
}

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
    return polyPath([...side(-1), ...side(1).reverse()]);
}

function nibPaths(): { body: string; slit: string; collar: string } {
    const { cx, waistY, waistW, shoulderY, shoulderW, tipY, hole, slit, collar } = NIB;
    const neck = waistY - shoulderY;
    const blade = shoulderY - tipY;

    const rNeck = sampleCubic(
        [cx + waistW, waistY],
        [cx + waistW * 1.04, waistY - neck * 0.45],
        [cx + shoulderW, shoulderY + neck * 0.25],
        [cx + shoulderW, shoulderY],
        10,
    );
    const rBlade = sampleCubic(
        [cx + shoulderW, shoulderY],
        [cx + shoulderW * 0.82, shoulderY - blade * 0.4],
        [cx + shoulderW * 0.26, tipY + blade * 0.28],
        [cx, tipY],
        14,
    );
    const lBlade = sampleCubic(
        [cx, tipY],
        [cx - shoulderW * 0.26, tipY + blade * 0.28],
        [cx - shoulderW * 0.82, shoulderY - blade * 0.4],
        [cx - shoulderW, shoulderY],
        14,
    );
    const lNeck = sampleCubic(
        [cx - shoulderW, shoulderY],
        [cx - shoulderW, shoulderY + neck * 0.25],
        [cx - waistW * 1.04, waistY - neck * 0.45],
        [cx - waistW, waistY],
        10,
    );

    const contour = [...rNeck, ...rBlade.slice(1), ...lBlade.slice(1), ...lNeck.slice(1)];
    const r = hole.r;
    const holePath = `M${pt([cx + r, hole.y])}A${fmt(r)} ${fmt(r)} 0 1 0 ${pt([cx - r, hole.y])}A${fmt(r)} ${fmt(r)} 0 1 0 ${pt([cx + r, hole.y])}Z`;

    const collarPts: [number, number][] = [];
    const corner = (ox: number, oy: number, a0: number, a1: number): void => {
        const steps = 5;
        for (let i = 0; i <= steps; i++) {
            const a = a0 + ((a1 - a0) * i) / steps;
            collarPts.push([ox + Math.cos(a) * collar.r, oy + Math.sin(a) * collar.r]);
        }
    };
    const x0 = cx - collar.halfW;
    const x1 = cx + collar.halfW;
    corner(x1 - collar.r, collar.y0 + collar.r, -Math.PI / 2, 0);
    corner(x1 - collar.r, collar.y1 - collar.r, 0, Math.PI / 2);
    corner(x0 + collar.r, collar.y1 - collar.r, Math.PI / 2, Math.PI);
    corner(x0 + collar.r, collar.y0 + collar.r, Math.PI, (3 * Math.PI) / 2);

    return {
        body: `${polyPath(contour)}${holePath}`,
        slit: `M${pt([cx, slit.fromY])}L${pt([cx, slit.toY])}`,
        collar: polyPath(collarPts),
    };
}

/** The mark as an SVG for Pen, its viewBox MARK_VIEW. */
export function markSource(): string {
    const nib = nibPaths();
    const v = MARK_VIEW;
    return [
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${v.x} ${v.y} ${v.side} ${v.side}" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">`,
        `<path d="${cradlePath()}" fill="currentColor" stroke="none"/>`,
        `<path d="${nib.body}" fill="currentColor" fill-rule="evenodd" stroke="none"/>`,
        `<path d="${nib.slit}" stroke-width="${NIB.slit.width}"/>`,
        `<path d="${nib.collar}" fill="currentColor" stroke="none"/>`,
        "</svg>",
    ].join("");
}
