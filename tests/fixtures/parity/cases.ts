// Geometry written for this repo (not BearingKind's drawings), each paired with BearingKind's icon pen and two of
// its light pens (light-pens.ts), for the parity test against BearingKind's render.ts.
import type { Art, P } from "../../../src/geom/types.js";
import { cos, PI, sin } from "../../../src/math.js";
import { ICON_PEN, type Pen } from "../../../src/styles/pen/render.js";

export type ParityPen = Pen & { name?: string };
export interface ParityCase {
    id: string;
    art: Art;
    pen: ParityPen;
}

const ring = (cx: number, cy: number, r: number, n = 32): P[] =>
    Array.from({ length: n }, (_, i): P => {
        const a = (i / n) * 2 * PI;
        return [cx + r * cos(a), cy + r * sin(a)];
    });
const box = (x0: number, y0: number, x1: number, y1: number): P[] => [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
];

const GEOMETRY: Record<string, Art> = {
    body: { bodies: [[[4, 6], [19, 4], [20, 18], [6, 20]]] },
    "body-hole": { bodies: [[ring(12, 12, 8), ring(12, 12, 3.5, 20).reverse()]] },
    lines: {
        lines: [
            { pts: [[4, 8], [12, 4], [20, 8]] },
            { pts: [[4, 14], [20, 14]], w: 2 },
            { pts: [[6, 19], [10, 21], [14, 18], [18, 20]], w: 1.5 },
        ],
    },
    "closed-line": { lines: [{ pts: box(5, 5, 19, 19), closed: true, w: 2 }] },
    fill: { fills: [ring(12, 12, 6), [ring(6, 6, 2.5), ring(6, 6, 1, 12)]] },
    dots: { dots: [[6, 12, 1], [12, 12, 1.25], [18, 12, 0.8]] },
    "clear-over": {
        bodies: [box(3, 3, 17, 17)],
        lines: [{ pts: [[5, 10], [15, 10]], w: 2 }],
        clear: [ring(17, 17, 6, 24)],
        over: { bodies: [ring(17, 17, 4.5, 24)], lines: [{ pts: [[15, 17], [19, 17]], w: 2 }], wk: 0.8 },
    },
    wk: {
        wk: 0.7,
        bodies: [ring(12, 10, 6)],
        lines: [{ pts: [[6, 20], [18, 20]], w: 2 }, { pts: [[12, 16], [12, 20]] }],
    },
    "hatch-all": { hatch: 1, bodies: [box(5, 5, 19, 19)] },
};

const LIGHT_A: ParityPen = {
    name: "light-a",
    amp: 0.16,
    outline: 1.15,
    lineW: 1.3,
    lineScale: 1.3 / 1.75,
    second: 0.45,
    hatch: { angle: 60, sp: 2.3, w: 0.42, o: 0.6, frac: 0.5 },
};
const LIGHT_C: ParityPen = {
    name: "light-c",
    amp: 0.16,
    outline: 1.2,
    lineW: 1.35,
    lineScale: 1.35 / 1.75,
    second: 0,
    hatch: { ...ICON_PEN.hatch, frac: 0 },
};

export const PARITY_PENS: readonly ParityPen[] = [ICON_PEN, LIGHT_A, LIGHT_C];

export const PARITY_CASES: ParityCase[] = Object.entries(GEOMETRY).flatMap(([id, art]) =>
    PARITY_PENS.map((pen) => ({ id, art, pen })),
);

/** The fixture key of a case: `<id>/<pen name or "icon">`. */
export const caseKey = (c: ParityCase): string => `${c.id}/${c.pen.name ?? "icon"}`;
