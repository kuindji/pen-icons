import { describe, expect, test } from "bun:test";
import { ConfigError } from "../../../src/config/errors.js";
import { STAMP_DEFAULTS, stampForSize, stampStyle } from "../../../src/styles/stamp/style.js";

function configError(f: () => unknown): ConfigError {
    try {
        f();
    } catch (e) {
        if (e instanceof ConfigError) return e;
        throw e;
    }
    throw new Error("expected a ConfigError");
}

describe("stampStyle.validate", () => {
    test("{} gives the defaults", () => {
        expect(stampStyle.validate({}, "settings")).toEqual(STAMP_DEFAULTS);
    });
    test("a misspelt or out-of-range setting names its path", () => {
        expect(configError(() => stampStyle.validate({ nope: 1 }, "settings")).path).toBe(
            "settings.nope",
        );
        expect(configError(() => stampStyle.validate({ speckles: 401 }, "settings")).path).toBe(
            "settings.speckles",
        );
        expect(configError(() => stampStyle.validate({ speck: 0 }, "settings")).path).toBe(
            "settings.speck",
        );
    });
    test("speckles is a count: rounded", () => {
        expect(stampStyle.integers).toEqual(["speckles"]);
        expect(stampStyle.validate({ speckles: 99.6 }, "s").speckles).toBe(100);
    });
    test("width is the importer's line width", () => {
        expect(stampStyle.lineWidth(stampStyle.validate({ width: 3 }, "s"))).toBe(3);
    });
});

describe("stampForSize", () => {
    const s = STAMP_DEFAULTS;
    test("no size and 20 px: the settings as given", () => {
        expect(stampForSize(s, undefined)).toEqual({ ...s });
        expect(stampForSize(s, 20)).toEqual({ ...s });
    });
    test("16 px: speckles × 0.3 (rounded), speck × 1.5, patch × 0.55, wear × 0.55", () => {
        const p = stampForSize(s, 16);
        expect(p.speckles).toBe(42);
        expect(p.speck).toBeCloseTo(s.speck * 1.5, 10);
        expect(p.patch).toBeCloseTo(s.patch * 0.55, 10);
        expect(p.wear).toBeCloseTo(s.wear * 0.55, 10);
        expect(p.width).toBe(s.width);
    });
    test("18 px: half way", () => {
        const p = stampForSize(s, 18);
        expect(p.speckles).toBe(91);
        expect(p.speck).toBeCloseTo(s.speck * 1.25, 10);
        expect(p.patch).toBeCloseTo(s.patch * 0.775, 10);
        expect(p.wear).toBeCloseTo(s.wear * 0.775, 10);
    });
});
