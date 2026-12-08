import { describe, expect, test } from "bun:test";
import { ConfigError } from "../../../src/config/errors.js";
import { ROUGH_DEFAULTS, roughForSize, roughStyle } from "../../../src/styles/rough/style.js";

function configError(f: () => unknown): ConfigError {
    try {
        f();
    } catch (e) {
        if (e instanceof ConfigError) return e;
        throw e;
    }
    throw new Error("expected a ConfigError");
}

describe("roughStyle.validate", () => {
    test("{} gives the defaults", () => {
        expect(roughStyle.validate({}, "settings")).toEqual(ROUGH_DEFAULTS);
    });
    test("a misspelt or out-of-range setting names its path", () => {
        expect(configError(() => roughStyle.validate({ nope: 1 }, "settings")).path).toBe(
            "settings.nope",
        );
        expect(
            configError(() => roughStyle.validate({ scribble: { nope: 1 } }, "settings")).path,
        ).toBe("settings.scribble.nope");
        expect(
            configError(() => roughStyle.validate({ scribble: { spacing: 0.1 } }, "settings")).path,
        ).toBe("settings.scribble.spacing");
        expect(configError(() => roughStyle.validate({ passes: 4 }, "settings")).path).toBe(
            "settings.passes",
        );
    });
    test("passes is a count: rounded", () => {
        expect(roughStyle.integers).toEqual(["passes"]);
        expect(roughStyle.validate({ passes: 1.6 }, "s").passes).toBe(2);
    });
    test("width is the importer's line width", () => {
        expect(roughStyle.lineWidth(roughStyle.validate({ width: 2 }, "s"))).toBe(2);
    });
});

describe("roughForSize", () => {
    const s = ROUGH_DEFAULTS;
    test("no size and 20 px: the settings as given", () => {
        expect(roughForSize(s, undefined)).toEqual({ ...s, widthScale: 1 });
        expect(roughForSize(s, 20)).toEqual({ ...s, widthScale: 1 });
    });
    test("16 px: one pass at 1.4 × width, scribble spacing × 1.4, roughness and overshoot × 0.6", () => {
        const p = roughForSize(s, 16);
        expect(p.passes).toBe(1);
        expect(p.widthScale).toBe(1.4);
        expect(p.scribble.spacing).toBeCloseTo(s.scribble.spacing * 1.4, 10);
        expect(p.roughness).toBeCloseTo(s.roughness * 0.6, 10);
        expect(p.overshoot).toBeCloseTo(s.overshoot * 0.6, 10);
        expect(p.width).toBe(s.width);
        expect(p.scribble.angle).toBe(s.scribble.angle);
        expect(p.scribble.width).toBe(s.scribble.width);
        expect(p.scribble.opacity).toBe(s.scribble.opacity);
    });
    test("18 px: half way, passes and their width kept", () => {
        const p = roughForSize(s, 18);
        expect(p.passes).toBe(2);
        expect(p.widthScale).toBe(1);
        expect(p.scribble.spacing).toBeCloseTo(s.scribble.spacing * 1.2, 10);
        expect(p.roughness).toBeCloseTo(s.roughness * 0.8, 10);
        expect(p.overshoot).toBeCloseTo(s.overshoot * 0.8, 10);
    });
});
