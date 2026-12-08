import { describe, expect, test } from "bun:test";
import { ConfigError } from "../../../src/config/errors.js";
import { WIND_DEFAULTS, windForSize, windStyle } from "../../../src/styles/wind/style.js";

function configError(f: () => unknown): ConfigError {
    try {
        f();
    } catch (e) {
        if (e instanceof ConfigError) return e;
        throw e;
    }
    throw new Error("expected a ConfigError");
}

describe("windStyle.validate", () => {
    test("{} gives the defaults", () => {
        expect(windStyle.validate({}, "settings")).toEqual(WIND_DEFAULTS);
    });
    test("a misspelt or out-of-range setting names its path", () => {
        expect(configError(() => windStyle.validate({ nope: 1 }, "settings")).path).toBe(
            "settings.nope",
        );
        expect(
            configError(() => windStyle.validate({ streaks: { nope: 1 } }, "settings")).path,
        ).toBe("settings.streaks.nope");
        expect(configError(() => windStyle.validate({ direction: 361 }, "settings")).path).toBe(
            "settings.direction",
        );
        expect(
            configError(() => windStyle.validate({ streaks: { spacing: 0.1 } }, "settings")).path,
        ).toBe("settings.streaks.spacing");
    });
    test("no counts: nothing rounded", () => {
        expect(windStyle.integers).toEqual([]);
        expect(windStyle.validate({ direction: 12.6 }, "s").direction).toBe(12.6);
    });
    test("width is the importer's line width", () => {
        expect(windStyle.lineWidth(windStyle.validate({ width: 3 }, "s"))).toBe(3);
    });
});

describe("windForSize", () => {
    test("no size: the settings, streaks start at their edge, inner streaks drawn", () => {
        expect(windForSize(WIND_DEFAULTS, undefined)).toEqual({
            width: 1.8,
            direction: 0,
            scale: 0.84,
            spacing: 0.45,
            density: 0.65,
            length: 7,
            opacity: 0.6,
            lead: 0,
            shortest: 0.3,
            inner: true,
        });
    });
    test("16 px: rows a pixel apart, fewer, bolder, detached streaks, a larger icon", () => {
        const p = windForSize(WIND_DEFAULTS, 16);
        expect(p.spacing).toBeCloseTo(1.5, 10);
        expect(p.density).toBeCloseTo(0.39, 10);
        expect(p.length).toBeCloseTo(7, 10);
        expect(p.scale).toBeCloseTo(0.9, 10);
        expect(p.opacity).toBeCloseTo(0.8, 10);
        expect(p.lead).toBeCloseTo(1, 10);
        expect(p.shortest).toBeCloseTo(1.8, 10);
        expect(p.inner).toBe(false);
        // a wide spacing doubles
        expect(
            windForSize({ ...WIND_DEFAULTS, streaks: { ...WIND_DEFAULTS.streaks, spacing: 1 } }, 16)
                .spacing,
        ).toBeCloseTo(2, 10);
    });
    test("18 px: halfway; inner streaks still drawn", () => {
        const p = windForSize(WIND_DEFAULTS, 18);
        expect(p.spacing).toBeCloseTo(0.975, 10);
        expect(p.density).toBeCloseTo(0.52, 10);
        expect(p.scale).toBeCloseTo(0.87, 10);
        expect(p.opacity).toBeCloseTo(0.7, 10);
        expect(p.lead).toBeCloseTo(0.5, 10);
        expect(p.shortest).toBeCloseTo(1.05, 10);
        expect(p.inner).toBe(true);
    });
});
