import { describe, expect, test } from "bun:test";
import { SvgError, type SvgErrorCode } from "../../src/svg/errors.js";
import {
    IDENTITY,
    applyMatrix,
    compose,
    matrixScale,
    parseTransform,
} from "../../src/svg/transform.js";

function codeOf(f: () => unknown): SvgErrorCode | undefined {
    try {
        f();
    } catch (e) {
        if (e instanceof SvgError) return e.code;
        throw e;
    }
    return undefined;
}

describe("transforms", () => {
    test("a list applies right to left", () => {
        expect(applyMatrix(parseTransform("translate(2 3) scale(2)"), [1, 1])).toEqual([4, 5]);
        expect(applyMatrix(parseTransform("scale(2),translate(2,3)"), [1, 1])).toEqual([6, 8]);
    });

    test("rotate about a point", () => {
        const [x, y] = applyMatrix(parseTransform("rotate(90 12 12)"), [12, 2]);
        expect(Math.abs(x - 22)).toBeLessThan(1e-9);
        expect(Math.abs(y - 12)).toBeLessThan(1e-9);
        const [u, v] = applyMatrix(parseTransform("rotate(30)"), [1, 0]);
        expect(u).toBeCloseTo(Math.sqrt(3) / 2, 15);
        expect(v).toBeCloseTo(0.5, 15);
    });

    test("matrix, skewX, skewY, translate with one argument", () => {
        expect(applyMatrix(parseTransform("matrix(1 0 0 1 5 6)"), [1, 2])).toEqual([6, 8]);
        const [x, y] = applyMatrix(parseTransform("skewX(45)"), [1, 2]);
        expect(x).toBeCloseTo(3, 12);
        expect(y).toBe(2);
        const [u, v] = applyMatrix(parseTransform("skewY(45)"), [2, 1]);
        expect(u).toBe(2);
        expect(v).toBeCloseTo(3, 12);
        expect(applyMatrix(parseTransform("translate(4)"), [1, 1])).toEqual([5, 1]);
        expect(parseTransform("")).toEqual(IDENTITY);
    });

    test("compose applies inner first", () => {
        const m = compose(parseTransform("translate(10 0)"), parseTransform("scale(2)"));
        expect(applyMatrix(m, [1, 1])).toEqual([12, 2]);
    });

    test("bad transforms", () => {
        expect(codeOf(() => parseTransform("scale(2) foo(1)"))).toBe("bad-transform");
        expect(codeOf(() => parseTransform("scale(2"))).toBe("bad-transform");
        expect(codeOf(() => parseTransform("rotate(1 2)"))).toBe("bad-transform");
        expect(codeOf(() => parseTransform("matrix(1 0 0 1 5)"))).toBe("bad-transform");
        expect(codeOf(() => parseTransform("translate(1e999)"))).toBe("bad-transform");
        expect(codeOf(() => parseTransform("skewX(90)"))).toBe("bad-transform");
    });

    test("matrixScale is the square root of the determinant", () => {
        expect(matrixScale(parseTransform("scale(2 8)"))).toBe(4);
        expect(matrixScale(parseTransform("scale(-3)"))).toBe(3);
    });
});

test("names of Object's own properties are unknown functions, never a TypeError", () => {
    for (const n of ["constructor", "toString", "hasOwnProperty"])
        expect(codeOf(() => parseTransform(`${n}(1)`))).toBe("bad-transform");
});

test("stray commas are malformed", () => {
    expect(codeOf(() => parseTransform("scale(,2,,)"))).toBe("bad-transform");
    expect(codeOf(() => parseTransform("scale(2,)"))).toBe("bad-transform");
    expect(codeOf(() => parseTransform("scale(2),"))).toBe("bad-transform");
    expect(applyMatrix(parseTransform(" scale(2) , translate( 1 , 1 ) "), [0, 0])).toEqual([2, 2]);
});

test("matrixScale neither overflows nor underflows", () => {
    expect(matrixScale(parseTransform("scale(1e200)"))).toBe(1e200);
    expect(matrixScale(parseTransform("scale(1e-100)"))).toBe(1e-100);
    expect(matrixScale(parseTransform("matrix(1 5 5 25 0 0)"))).toBe(0);
    expect(matrixScale(parseTransform("scale(1e200 1e-200)"))).toBe(1);
    expect(matrixScale(parseTransform("scale(1 0)"))).toBe(0);
});
