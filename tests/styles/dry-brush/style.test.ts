import { describe, expect, test } from "bun:test";
import { ConfigError } from "../../../src/config/errors.js";
import {
    DRY_BRUSH_DEFAULTS,
    dryBrushForSize,
    dryBrushStyle,
} from "../../../src/styles/dry-brush/style.js";

function configError(f: () => unknown): ConfigError {
    try {
        f();
    } catch (e) {
        if (e instanceof ConfigError) return e;
        throw e;
    }
    throw new Error("expected a ConfigError");
}

describe("dryBrushStyle.validate", () => {
    test("{} gives the defaults", () => {
        expect(dryBrushStyle.validate({}, "settings")).toEqual(DRY_BRUSH_DEFAULTS);
    });
    test("a misspelt or out-of-range setting names its path", () => {
        expect(configError(() => dryBrushStyle.validate({ nope: 1 }, "settings")).path).toBe(
            "settings.nope",
        );
        expect(configError(() => dryBrushStyle.validate({ gap: 0.5 }, "settings")).path).toBe(
            "settings.gap",
        );
    });
    test("fibres is a count: rounded", () => {
        expect(dryBrushStyle.integers).toEqual(["fibres"]);
        expect(dryBrushStyle.validate({ fibres: 3.6 }, "s").fibres).toBe(4);
        expect(dryBrushStyle.validate({ fibres: 2.2 }, "s").fibres).toBe(2);
    });
    test("width is the importer's line width", () => {
        expect(dryBrushStyle.lineWidth(dryBrushStyle.validate({ width: 3 }, "s"))).toBe(3);
    });
});

describe("dryBrushForSize", () => {
    const s = DRY_BRUSH_DEFAULTS;
    test("no size: the settings as given, a 1.4-unit taper", () => {
        const full = { ...s, taper: 1.4 };
        expect(dryBrushForSize(s, undefined)).toEqual(full);
        expect(dryBrushForSize(s, 20)).toEqual(full);
    });
    test("16 px: no fibres, a smaller gap, less wobble, a shorter taper", () => {
        const p = dryBrushForSize(s, 16);
        expect(p.fibres).toBe(0);
        expect(p.gap).toBeCloseTo(s.gap * 0.6, 10);
        expect(p.wobble).toBeCloseTo(s.wobble * 0.55, 10);
        expect(p.taper).toBeCloseTo(0.6, 10);
        expect(p.width).toBe(s.width);
        expect(p.dryness).toBe(s.dryness);
    });
    test("18 px: half way, fibres kept", () => {
        const p = dryBrushForSize(s, 18);
        expect(p.fibres).toBe(s.fibres);
        expect(p.gap).toBeCloseTo(s.gap * 0.8, 10);
        expect(p.wobble).toBeCloseTo(s.wobble * 0.775, 10);
        expect(p.taper).toBeCloseTo(1, 10);
    });
});
