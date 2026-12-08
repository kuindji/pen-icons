import { describe, expect, test } from "bun:test";
import { ConfigError } from "../../../src/config/errors.js";
import { NEON_DEFAULTS, neonForSize, neonStyle } from "../../../src/styles/neon/style.js";

function configError(f: () => unknown): ConfigError {
    try {
        f();
    } catch (e) {
        if (e instanceof ConfigError) return e;
        throw e;
    }
    throw new Error("expected a ConfigError");
}

describe("neonStyle.validate", () => {
    test("{} gives the defaults", () => {
        expect(neonStyle.validate({}, "settings")).toEqual(NEON_DEFAULTS);
    });
    test("a misspelt or out-of-range setting names its path", () => {
        expect(configError(() => neonStyle.validate({ nope: 1 }, "settings")).path).toBe(
            "settings.nope",
        );
        expect(configError(() => neonStyle.validate({ glow: { nope: 1 } }, "settings")).path).toBe(
            "settings.glow.nope",
        );
        expect(
            configError(() => neonStyle.validate({ glow: { opacity: 0.6 } }, "settings")).path,
        ).toBe("settings.glow.opacity");
        expect(configError(() => neonStyle.validate({ bend: 10 }, "settings")).path).toBe(
            "settings.bend",
        );
    });
    test("no counts: nothing is rounded", () => {
        expect(neonStyle.integers).toEqual([]);
        expect(neonStyle.validate({ bend: 52.5 }, "s").bend).toBe(52.5);
    });
    test("width is the importer's line width", () => {
        expect(neonStyle.lineWidth(neonStyle.validate({ width: 3 }, "s"))).toBe(3);
    });
});

describe("neonForSize", () => {
    const s = NEON_DEFAULTS;
    test("no size and 20 px: the settings as given", () => {
        expect(neonForSize(s, undefined)).toEqual(s);
        expect(neonForSize(s, 20)).toEqual(s);
    });
    test("16 px: the wall × 1.3, the glow, bend and width kept", () => {
        const p = neonForSize(s, 16);
        expect(p.wall).toBeCloseTo(s.wall * 1.3, 10);
        expect(p.width).toBe(s.width);
        expect(p.bend).toBe(s.bend);
        expect(p.glow).toEqual(s.glow);
    });
    test("18 px: half way", () => {
        expect(neonForSize(s, 18).wall).toBeCloseTo(s.wall * 1.15, 10);
    });
});
