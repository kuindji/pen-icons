import { describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { atan2, cos, mathBits, sin } from "../src/math.js";
import { mulberry32 } from "../src/random.js";

const BITS_FILE = new URL("./fixtures/math-bits.json", import.meta.url);

/** Distance in units in the last place between two finite doubles. */
function ulps(a: number, b: number): bigint {
    const view = new DataView(new ArrayBuffer(8));
    const ordered = (v: number): bigint => {
        view.setFloat64(0, v);
        const i = view.getBigInt64(0);
        return i < 0n ? -(i & 0x7fffffffffffffffn) : i;
    };
    const d = ordered(a) - ordered(b);
    return d < 0n ? -d : d;
}

describe("portable math", () => {
    const rnd = mulberry32(20261202);
    const inputs = Array.from({ length: 100_000 }, () => rnd() * 100 - 50);

    test("sin and cos are within 2 ulp of Math.sin and Math.cos on [-50, 50]", () => {
        let worst = 0n;
        for (const x of inputs) {
            const ds = ulps(sin(x), Math.sin(x)),
                dc = ulps(cos(x), Math.cos(x));
            if (ds > worst) worst = ds;
            if (dc > worst) worst = dc;
        }
        expect(worst).toBeLessThanOrEqual(2n);
    });

    test("atan2 is within 2 ulp of Math.atan2", () => {
        let worst = 0n;
        for (let i = 0; i + 1 < inputs.length; i += 2) {
            const y = inputs[i]!,
                x = inputs[i + 1]!;
            const d = ulps(atan2(y, x), Math.atan2(y, x));
            if (d > worst) worst = d;
        }
        expect(worst).toBeLessThanOrEqual(2n);
    });

    test("special cases are exact", () => {
        expect(sin(0)).toBe(0);
        expect(cos(0)).toBe(1);
        expect(atan2(0, -1)).toBe(Math.PI);
        expect(atan2(1, 0)).toBe(Math.PI / 2);
        expect(atan2(-1, 0)).toBe(-Math.PI / 2);
        expect(Object.is(sin(-0), -0)).toBe(true);
        expect(Object.is(atan2(-0, 1), -0)).toBe(true);
    });

    test("atan2 takes fdlibm's branches for extreme ratios", () => {
        expect(atan2(1, -(2 ** -70))).toBe(Math.PI / 2);
        expect(atan2(-1, -(2 ** -70))).toBe(-Math.PI / 2);
        expect(atan2(2 ** -70, -1)).toBe(Math.PI);
        expect(atan2(-(2 ** -70), -1)).toBe(-Math.PI);
    });

    test("arguments outside the supported range throw", () => {
        expect(() => sin(1e6)).toThrow(RangeError);
        expect(() => cos(Number.NaN)).toThrow(RangeError);
        expect(() => atan2(Number.POSITIVE_INFINITY, 1)).toThrow(RangeError);
    });

    test("bit patterns match the committed fixture", () => {
        const fixture = JSON.parse(readFileSync(BITS_FILE, "utf8")) as {
            inputs: number[];
            bits: string[];
        };
        expect(fixture.inputs.length).toBe(64);
        const bits = mathBits(fixture.inputs);
        if (process.env.UPDATE_MATH_BITS === "1")
            writeFileSync(BITS_FILE, JSON.stringify({ ...fixture, bits }, null, 4) + "\n");
        else expect(bits).toEqual(fixture.bits);
    });
});
