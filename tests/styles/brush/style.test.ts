import { describe, expect, test } from "bun:test";
import { ConfigError } from "../../../src/config/errors.js";
import { BRUSH_DEFAULTS, brushForSize, brushStyle } from "../../../src/styles/brush/style.js";

function configError(f: () => unknown): ConfigError {
    try {
        f();
    } catch (e) {
        if (e instanceof ConfigError) return e;
        throw e;
    }
    throw new Error("expected a ConfigError");
}

describe("brushStyle.validate", () => {
    test("{} gives the defaults", () => {
        expect(brushStyle.validate({}, "settings")).toEqual(BRUSH_DEFAULTS);
        expect(brushStyle.integers).toEqual([]);
    });
    test("a misspelt or out-of-range setting names its path", () => {
        expect(configError(() => brushStyle.validate({ nope: 1 }, "settings")).path).toBe(
            "settings.nope",
        );
        expect(configError(() => brushStyle.validate({ wash: 2 }, "settings")).path).toBe(
            "settings.wash",
        );
    });
    test("width is the importer's line width", () => {
        expect(brushStyle.lineWidth(brushStyle.validate({ width: 3 }, "s"))).toBe(3);
    });
});

describe("brushForSize", () => {
    const s = BRUSH_DEFAULTS;
    test("no size: the settings as given", () => {
        expect(brushForSize(s, undefined)).toEqual({ ...s, widthScale: 1 });
        expect(brushForSize(s, 20)).toEqual({ ...s, widthScale: 1 });
    });
    test("16 px: the small form in full", () => {
        const p = brushForSize(s, 16);
        expect(p.pressure).toBeCloseTo(s.pressure * 0.4, 10);
        expect(p.taper).toBeCloseTo(s.taper * 0.4, 10);
        expect(p.wobble).toBeCloseTo(s.wobble * 0.6, 10);
        expect(p.widthScale).toBeCloseTo(0.9, 10);
        expect(p.width).toBe(s.width);
        expect(p.wash).toBe(s.wash);
    });
    test("18 px: half way", () => {
        const p = brushForSize(s, 18);
        expect(p.pressure).toBeCloseTo(s.pressure * 0.7, 10);
        expect(p.taper).toBeCloseTo(s.taper * 0.7, 10);
        expect(p.wobble).toBeCloseTo(s.wobble * 0.8, 10);
        expect(p.widthScale).toBeCloseTo(0.95, 10);
    });
});
