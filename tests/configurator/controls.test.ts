import { describe, expect, test } from "bun:test";
import {
    clampValue,
    controlsFor,
    labelOf,
    newSeed,
    parseSizes,
    snapValue,
    valueAt,
    withValue,
} from "../../configurator/src/controls.js";
import { PEN_DEFAULTS, STYLE_NAMES, STYLE_SETTINGS } from "../../src/index.js";

/** Every leaf of a range tree, depth-first in key order, as dotted paths. */
function leaves(tree: unknown, prefix = ""): string[] {
    const out: string[] = [];
    for (const [key, v] of Object.entries(tree as Record<string, unknown>)) {
        const path = prefix === "" ? key : `${prefix}.${key}`;
        if (Array.isArray(v)) out.push(path);
        else out.push(...leaves(v, path));
    }
    return out;
}

describe("controlsFor", () => {
    for (const style of STYLE_NAMES)
        test(`${style}: one control per range, integers marked, defaults in range`, () => {
            const info = STYLE_SETTINGS[style];
            const controls = controlsFor(info);
            expect(controls.map((c) => c.path)).toEqual(leaves(info.ranges));
            for (const c of controls) {
                expect(c.integer).toBe(info.integers.includes(c.path));
                const v = valueAt(info.defaults, c.path);
                expect(v).toBeGreaterThanOrEqual(c.min);
                expect(v).toBeLessThanOrEqual(c.max);
                expect(c.step).toBeGreaterThan(0);
                if (c.integer) expect(c.step).toBe(1);
                else expect(c.step).toBeLessThanOrEqual((c.max - c.min) / 200);
            }
        });

    test("steps are the power of ten at or below a 200th of the range", () => {
        const pen = controlsFor(STYLE_SETTINGS.pen);
        const step = (path: string): number | undefined => pen.find((c) => c.path === path)?.step;
        expect(step("wobble")).toBe(0.001); // [0, 1]
        expect(step("hatch.angle")).toBe(0.1); // [0, 180]
        expect(step("lineWidth")).toBe(0.01); // [0.2, 4]
        const pixelate = controlsFor(STYLE_SETTINGS.pixelate);
        expect(pixelate.map((c) => c.path)).toEqual(["width", "grid", "coverage"]);
        expect(pixelate.find((c) => c.path === "grid")?.step).toBe(1);
    });

    test("labels split camel humps and lower-case them", () => {
        expect(labelOf("lineWidth")).toBe("line width");
        expect(labelOf("hatch.angle")).toBe("angle");
        expect(labelOf("secondPass")).toBe("second pass");
        expect(controlsFor(STYLE_SETTINGS.pen).find((c) => c.path === "lineWidth")?.label).toBe(
            "line width",
        );
    });
});

describe("valueAt / withValue", () => {
    test("withValue changes only that value and leaves the input untouched", () => {
        const before = JSON.parse(JSON.stringify(PEN_DEFAULTS));
        const after = withValue(PEN_DEFAULTS, "hatch.angle", 30);
        expect(PEN_DEFAULTS).toEqual(before);
        expect(valueAt(after, "hatch.angle")).toBe(30);
        expect(after).toEqual({ ...before, hatch: { ...before.hatch, angle: 30 } });
        expect(withValue(PEN_DEFAULTS, "wobble", 0.5)).toEqual({ ...before, wobble: 0.5 });
    });

    test("valueAt reads nested values; a missing path throws", () => {
        expect(valueAt(PEN_DEFAULTS, "hatch.spacing")).toBe(PEN_DEFAULTS.hatch.spacing);
        expect(() => valueAt(PEN_DEFAULTS, "hatch.nope")).toThrow();
        expect(() => withValue(PEN_DEFAULTS, "nope.angle", 1)).toThrow();
    });
});

describe("clampValue / snapValue", () => {
    const wobble = { path: "wobble", label: "wobble", min: 0, max: 1, step: 0.001, integer: false };
    const grid = { path: "grid", label: "grid", min: 8, max: 48, step: 1, integer: true };

    test("clampValue keeps a value in range and rounds integers", () => {
        expect(clampValue(wobble, 3)).toBe(1);
        expect(clampValue(wobble, -1)).toBe(0);
        expect(clampValue(wobble, 0.12345)).toBe(0.12345);
        expect(clampValue(grid, 16.6)).toBe(17);
        expect(clampValue(grid, 2)).toBe(8);
        expect(clampValue(grid, Number.NaN)).toBeNaN();
    });

    test("snapValue also drops float noise below the step", () => {
        expect(snapValue(wobble, 0.30000000000000004)).toBe(0.3);
        expect(snapValue(wobble, 0.1234567)).toBe(0.123);
        expect(snapValue(grid, 16.4)).toBe(16);
    });
});

describe("parseSizes", () => {
    test("a list of sizes; empty is unsized; anything else is an error", () => {
        expect(parseSizes("16, 24")).toEqual({ sizes: [16, 24], error: null });
        expect(parseSizes(" 24 16 16 ")).toEqual({ sizes: [16, 24], error: null });
        expect(parseSizes("")).toEqual({ sizes: undefined, error: null });
        expect(parseSizes("   ")).toEqual({ sizes: undefined, error: null });
        for (const bad of ["abc", "16, x", "4", "16.5", "300", "16,,24"]) {
            const r = parseSizes(bad);
            expect(r.sizes).toBeUndefined();
            expect(r.error ?? "").not.toBe("");
        }
    });
});

describe("newSeed", () => {
    test("8 base36 characters, different each time", () => {
        const seeds = new Set(Array.from({ length: 20 }, () => newSeed()));
        for (const s of seeds) expect(s).toMatch(/^[0-9a-z]{8}$/);
        expect(seeds.size).toBeGreaterThan(15);
    });
});
