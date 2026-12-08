import { describe, expect, test } from "bun:test";
import { ConfigError } from "../../../src/config/errors.js";
import {
    SPATTER_DEFAULTS,
    spatterForSize,
    spatterStyle,
} from "../../../src/styles/spatter/style.js";

function configError(f: () => unknown): ConfigError {
    try {
        f();
    } catch (e) {
        if (e instanceof ConfigError) return e;
        throw e;
    }
    throw new Error("expected a ConfigError");
}

describe("spatterStyle.validate", () => {
    test("{} gives the defaults", () => {
        expect(spatterStyle.validate({}, "settings")).toEqual(SPATTER_DEFAULTS);
    });
    test("a misspelt or out-of-range setting names its path", () => {
        expect(configError(() => spatterStyle.validate({ nope: 1 }, "settings")).path).toBe(
            "settings.nope",
        );
        expect(
            configError(() => spatterStyle.validate({ body: { nope: 1 } }, "settings")).path,
        ).toBe("settings.body.nope");
        expect(
            configError(() => spatterStyle.validate({ body: { density: 13 } }, "settings")).path,
        ).toBe("settings.body.density");
        expect(configError(() => spatterStyle.validate({ core: 0.2 }, "settings")).path).toBe(
            "settings.core",
        );
    });
    test("no count settings: nothing is rounded", () => {
        expect(spatterStyle.integers).toEqual([]);
        expect(spatterStyle.validate({ density: 7.5 }, "s").density).toBe(7.5);
    });
    test("width is the importer's line width", () => {
        expect(spatterStyle.lineWidth(spatterStyle.validate({ width: 2 }, "s"))).toBe(2);
    });
});

describe("spatterForSize", () => {
    const s = SPATTER_DEFAULTS;
    test("no size and 20 px: the settings as given", () => {
        expect(spatterForSize(s, undefined)).toEqual(s);
        expect(spatterForSize(s, 20)).toEqual(s);
    });
    test("16 px: core × 1.2 (at most 1), density × 0.4, drop × 1.4, spread × 0.65", () => {
        const p = spatterForSize(s, 16);
        expect(p.core).toBeCloseTo(Math.min(1, s.core * 1.2), 10);
        expect(p.density).toBeCloseTo(s.density * 0.4, 10);
        expect(p.drop).toBeCloseTo(s.drop * 1.4, 10);
        expect(p.spread).toBeCloseTo(s.spread * 0.65, 10);
        expect(p.width).toBe(s.width);
        expect(p.opacity).toBe(s.opacity);
        expect(p.body).toEqual(s.body);
        expect(spatterForSize({ ...s, core: 0.9 }, 16).core).toBe(1);
    });
    test("18 px: half way", () => {
        const p = spatterForSize(s, 18);
        expect(p.core).toBeCloseTo(s.core * 1.1, 10);
        expect(p.density).toBeCloseTo(s.density * 0.7, 10);
        expect(p.drop).toBeCloseTo(s.drop * 1.2, 10);
        expect(p.spread).toBeCloseTo(s.spread * 0.825, 10);
    });
});
