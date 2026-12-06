// SVG transform lists as 2D affine matrices `a b c d e f`: x' = a·x + c·y + e, y' = b·x + d·y + f.

import type { P } from "../geom/types.js";
import { PI, cos, sin } from "../math.js";
import { SvgError } from "./errors.js";
import { Scanner } from "./number.js";

export type Matrix = readonly [number, number, number, number, number, number];

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** The matrix that applies `inner` first, then `outer`. */
export function compose(outer: Matrix, inner: Matrix): Matrix {
    const [oa, ob, oc, od, oe, of] = outer;
    const [ia, ib, ic, id, ie, iff] = inner;
    return [
        oa * ia + oc * ib,
        ob * ia + od * ib,
        oa * ic + oc * id,
        ob * ic + od * id,
        oa * ie + oc * iff + oe,
        ob * ie + od * iff + of,
    ];
}

export function applyMatrix(m: Matrix, p: P): P {
    return [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];
}

/** `sqrt(|det|)`: the factor stroke widths scale by (exact under uniform scale, an approximation otherwise). */
export function matrixScale(m: Matrix): number {
    // 0 exactly when the determinant is 0 (or underflows to it): a singular transform
    const det = m[0] * m[3] - m[1] * m[2];
    if (Number.isFinite(det)) return Math.sqrt(Math.abs(det));
    // the products overflowed: scale to the largest entry first
    const k = Math.max(Math.abs(m[0]), Math.abs(m[1]), Math.abs(m[2]), Math.abs(m[3]));
    const a = m[0] / k,
        b = m[1] / k,
        c = m[2] / k,
        d = m[3] / k;
    return k * Math.sqrt(Math.abs(a * d - b * c));
}

/** Sine and cosine of an angle in degrees; exact at multiples of 90. */
export function sinCosDeg(deg: number): [number, number] {
    const d = deg % 360;
    const r = d < 0 ? d + 360 : d;
    if (r === 0) return [0, 1];
    if (r === 90) return [1, 0];
    if (r === 180) return [0, -1];
    if (r === 270) return [-1, 0];
    const rad = (r * PI) / 180;
    return [sin(rad), cos(rad)];
}

const ARITY: ReadonlyMap<string, readonly number[]> = new Map([
    ["matrix", [6]],
    ["translate", [1, 2]],
    ["scale", [1, 2]],
    ["rotate", [1, 3]],
    ["skewX", [1]],
    ["skewY", [1]],
]);

function one(name: string, args: readonly number[]): Matrix {
    const [a = 0, b, c, d = 0, e = 0, f = 0] = args;
    switch (name) {
        case "matrix":
            return [a, b ?? 0, c ?? 0, d, e, f];
        case "translate":
            return [1, 0, 0, 1, a, b ?? 0];
        case "scale":
            return [a, 0, 0, b ?? a, 0, 0];
        case "rotate": {
            const [s, k] = sinCosDeg(a);
            const r: Matrix = [k, s, -s, k, 0, 0];
            if (b === undefined || c === undefined) return r;
            return compose([1, 0, 0, 1, b, c], compose(r, [1, 0, 0, 1, -b, -c]));
        }
        case "skewX": {
            const [s, k] = sinCosDeg(a);
            return [1, 0, s / k, 1, 0, 0];
        }
        default: {
            const [s, k] = sinCosDeg(a);
            return [1, s / k, 0, 1, 0, 0];
        }
    }
}

const NAME = /[A-Za-z]+/y;
const LIST_SEPARATOR = /[ \t\n\r\f,]*/y;

export function parseTransform(s: string): Matrix {
    const bad = (why: string): SvgError =>
        new SvgError("bad-transform", `transform "${s}": ${why}`);
    const sc = new Scanner(s);
    let m: Matrix = IDENTITY;
    sc.wsp();
    while (!sc.atEnd()) {
        NAME.lastIndex = sc.pos;
        const name = NAME.exec(s)?.[0];
        const arity = name === undefined ? undefined : ARITY.get(name);
        if (name === undefined || arity === undefined) throw bad("unknown function");
        sc.pos = NAME.lastIndex;
        sc.wsp();
        if (sc.peek() !== "(") throw bad(`expected "(" after ${name}`);
        sc.pos++;
        sc.wsp();
        const args: number[] = [];
        while (sc.startsNumber()) {
            const n = sc.number();
            if (n === undefined) throw bad(`expected a number in ${name}`);
            if (!Number.isFinite(n)) throw bad("non-finite number");
            args.push(n);
            if (sc.sep() && !sc.startsNumber()) throw bad(`a stray comma in ${name}`);
        }
        if (sc.peek() !== ")") throw bad(`expected ")" after ${name}`);
        sc.pos++;
        if (!arity.includes(args.length)) throw bad(`${name} takes ${arity.join(" or ")} values`);
        const t = one(name, args);
        if (!t.every(Number.isFinite)) throw bad(`${name} is degenerate`);
        m = compose(m, t);
        const at = sc.pos;
        LIST_SEPARATOR.lastIndex = at;
        LIST_SEPARATOR.exec(s);
        sc.pos = LIST_SEPARATOR.lastIndex;
        if (sc.atEnd() && s.slice(at).includes(",")) throw bad("a trailing comma");
    }
    return m;
}
