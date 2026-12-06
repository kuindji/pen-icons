/*
 * ====================================================
 * Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.
 *
 * Developed at SunPro, a Sun Microsystems, Inc. business.
 * Permission to use, copy, modify, and distribute this
 * software is freely granted, provided that this notice
 * is preserved.
 * ====================================================
 */

// Portable trigonometry: ports of fdlibm's sin, cos (kernels as in FreeBSD's msun), atan and atan2, built from
// + - * /, comparisons and Math.sqrt only, so every JavaScript engine returns the same bits (spec, Determinism).
// fdlibm's high-word tests are written as comparisons with the values they stand for. Argument reduction is
// fdlibm's medium-size Cody-Waite branch for every |x| >= pi/4 (without its n = 1 and small-n shortcuts, which
// only save work), its second and third steps run on the same cancellation tests, and |x| < 2^19 * pi/2.

export const PI = Math.PI;

/** `Math.sqrt(x * x + y * y)`: no scaling, which the 24-unit geometry never needs. */
export function hypot(x: number, y: number): number {
    return Math.sqrt(x * x + y * y);
}

const S1 = -1.66666666666666324348e-1,
    S2 = 8.33333333332248946124e-3,
    S3 = -1.98412698298579493134e-4,
    S4 = 2.75573137070700676789e-6,
    S5 = -2.50507602534068634195e-8,
    S6 = 1.58969099521155010221e-10;

/** sin on [-pi/4, pi/4]; `y` is the tail of `x`, used when `iy` is 1. */
function kSin(x: number, y: number, iy: 0 | 1): number {
    const z = x * x,
        w = z * z,
        r = S2 + z * (S3 + z * S4) + z * w * (S5 + z * S6),
        v = z * x;
    if (iy === 0) return x + v * (S1 + z * r);
    return x - (z * (0.5 * y - v * r) - y - v * S1);
}

const C1 = 4.16666666666666019037e-2,
    C2 = -1.38888888888741095749e-3,
    C3 = 2.48015872894767294178e-5,
    C4 = -2.75573143513906633035e-7,
    C5 = 2.0875723212981748279e-9,
    C6 = -1.13596475577881948265e-11;

/** cos on [-pi/4, pi/4]; `y` is the tail of `x`. */
function kCos(x: number, y: number): number {
    const z = x * x;
    let w = z * z;
    const r = z * (C1 + z * (C2 + z * C3)) + w * w * (C4 + z * (C5 + z * C6)),
        hz = 0.5 * z;
    w = 1 - hz;
    return w + (1 - w - hz + (z * r - x * y));
}

const INVPIO2 = 6.36619772367581382433e-1,
    PIO2_1 = 1.57079632673412561417,
    PIO2_1T = 6.07710050650619224932e-11,
    PIO2_2 = 6.0771005063039659766e-11,
    PIO2_2T = 2.02226624879595063154e-21,
    PIO2_3 = 2.0222662487111664558e-21,
    PIO2_3T = 8.47842766036889956997e-32;

/** The largest argument `sin` and `cos` accept, in magnitude: fdlibm's medium-size reduction. */
const MAX_ARG = 524288 * (PI / 2); // 2^19 * pi/2
/** fdlibm's |x| <= pi/4 test on the high word: the first double with a larger high word. */
const PIO4_HI = 0.7853984832763672;

/** The largest power of two not above `t`, for pi/4 <= t < 2^20: fdlibm reads it from the exponent bits. */
function binade(t: number): number {
    let p = 0.5;
    while (p * 2 <= t) p *= 2;
    return p;
}

/**
 * `x - n * pi/2` as the pair `[y0, y1]` (head and tail), and `n`, for pi/4 <= |x| < 2^19 * pi/2. fdlibm's second
 * and third steps run only when the result lost more than 16 (then 49) bits to cancellation, as there.
 */
function remPio2(x: number): [number, number, number] {
    const t = Math.abs(x);
    const n = Math.floor(t * INVPIO2 + 0.5),
        fn = n;
    let r = t - fn * PIO2_1,
        w = fn * PIO2_1T,
        y0 = r - w;
    const p = binade(t);
    if (Math.abs(y0) < p * 1.52587890625e-5) {
        // lost more than 16 bits (2^-16): second step, good to 118 bits
        let u = r;
        w = fn * PIO2_2;
        r = u - w;
        w = fn * PIO2_2T - (u - r - w);
        y0 = r - w;
        if (Math.abs(y0) < p * 1.7763568394002505e-15) {
            // lost more than 49 bits (2^-49): third step, good to 151 bits
            u = r;
            w = fn * PIO2_3;
            r = u - w;
            w = fn * PIO2_3T - (u - r - w);
            y0 = r - w;
        }
    }
    const y1 = r - y0 - w;
    return x < 0 ? [-y0, -y1, -n] : [y0, y1, n];
}

function checkArg(x: number, name: string): void {
    if (!(Math.abs(x) < MAX_ARG)) throw new RangeError(`${name}(${x}): argument out of range`);
}

export function sin(x: number): number {
    checkArg(x, "sin");
    if (Math.abs(x) < PIO4_HI) {
        if (Math.abs(x) < 1.4901161193847656e-8) return x; // |x| < 2^-26, keeps -0
        return kSin(x, 0, 0);
    }
    const [y0, y1, n] = remPio2(x);
    switch (n & 3) {
        case 0:
            return kSin(y0, y1, 1);
        case 1:
            return kCos(y0, y1);
        case 2:
            return -kSin(y0, y1, 1);
        default:
            return -kCos(y0, y1);
    }
}

export function cos(x: number): number {
    checkArg(x, "cos");
    if (Math.abs(x) < PIO4_HI) return kCos(x, 0);
    const [y0, y1, n] = remPio2(x);
    switch (n & 3) {
        case 0:
            return kCos(y0, y1);
        case 1:
            return -kSin(y0, y1, 1);
        case 2:
            return -kCos(y0, y1);
        default:
            return kSin(y0, y1, 1);
    }
}

const ATANHI = [
    4.63647609000806093515e-1, 7.85398163397448278999e-1, 9.82793723247329054082e-1,
    1.570796326794896558,
] as const;
const ATANLO = [
    2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17,
    6.12323399573676603587e-17,
] as const;
const AT = [
    3.33333333333329318027e-1, -1.99999999998764832476e-1, 1.42857142725034663711e-1,
    -1.1111110405462355788e-1, 9.09088713343650656196e-2, -7.69187620504482999495e-2,
    6.66107313738753120669e-2, -5.83357013379057348645e-2, 4.97687799461593236017e-2,
    -3.6531572744216915527e-2, 1.62858201153657823623e-2,
] as const;

/** fdlibm's atan on a finite argument. */
function atan(x: number): number {
    const ax = Math.abs(x);
    if (ax >= 73786976294838206464) return x > 0 ? ATANHI[3] + ATANLO[3] : -ATANHI[3] - ATANLO[3]; // 2^66
    let id: -1 | 0 | 1 | 2 | 3;
    let v = x;
    if (ax < 0.4375) {
        if (ax < 1.862645149230957e-9) return x; // 2^-29
        id = -1;
    } else if (ax < 1.1875) {
        if (ax < 0.6875) {
            id = 0;
            v = (2 * ax - 1) / (2 + ax);
        } else {
            id = 1;
            v = (ax - 1) / (ax + 1);
        }
    } else if (ax < 2.4375) {
        id = 2;
        v = (ax - 1.5) / (1 + 1.5 * ax);
    } else {
        id = 3;
        v = -1 / ax;
    }
    const z = v * v,
        w = z * z;
    const s1 = z * (AT[0] + w * (AT[2] + w * (AT[4] + w * (AT[6] + w * (AT[8] + w * AT[10]))))),
        s2 = w * (AT[1] + w * (AT[3] + w * (AT[5] + w * (AT[7] + w * AT[9]))));
    if (id === -1) return v - v * (s1 + s2);
    const r = ATANHI[id] - (v * (s1 + s2) - ATANLO[id] - v);
    return x < 0 ? -r : r;
}

const PI_O_2 = 1.570796326794896558,
    PI_LO = 1.2246467991473531772e-16;

/** fdlibm's atan2 on finite arguments; signed zeros as in fdlibm. */
export function atan2(y: number, x: number): number {
    if (!Number.isFinite(x) || !Number.isFinite(y))
        throw new RangeError(`atan2(${y}, ${x}): arguments must be finite`);
    if (x === 1) return atan(y);
    const yNeg = y < 0 || (y === 0 && 1 / y < 0),
        xNeg = x < 0 || (x === 0 && 1 / x < 0);
    if (y === 0) return xNeg ? (yNeg ? -PI : PI) : y;
    if (x === 0) return yNeg ? -PI_O_2 : PI_O_2;
    // FreeBSD's exponent-difference tests (k > 60, k < -60), written as ratio tests
    const ay = Math.abs(y),
        ax = Math.abs(x);
    if (ay > ax * 1152921504606846976) return yNeg ? -(PI_O_2 + 0.5 * PI_LO) : PI_O_2 + 0.5 * PI_LO; // 2^60
    const z = xNeg && ay < ax * 8.673617379884035e-19 ? 0 : atan(ay / ax); // 2^-60
    if (!xNeg) return yNeg ? -z : z;
    return yNeg ? z - PI_LO - PI : PI - (z - PI_LO);
}

/** Per input, the bit patterns (hex) of `sin(x)`, `cos(x)`, `atan2(x, 1)` and `hypot(x, 1)`, space-separated. */
export function mathBits(inputs: readonly number[]): string[] {
    const view = new DataView(new ArrayBuffer(8));
    const hex = (v: number): string => {
        view.setFloat64(0, v);
        return view.getBigUint64(0).toString(16).padStart(16, "0");
    };
    return inputs.map((x) => [sin(x), cos(x), atan2(x, 1), hypot(x, 1)].map(hex).join(" "));
}
