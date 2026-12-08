import { describe, expect, test } from "bun:test";
import { ConfigError } from "../../../src/config/errors.js";
import { PENCIL_DEFAULTS, pencilForSize, pencilStyle } from "../../../src/styles/pencil/style.js";

function configError(f: () => unknown): ConfigError {
    try {
        f();
    } catch (e) {
        if (e instanceof ConfigError) return e;
        throw e;
    }
    throw new Error("expected a ConfigError");
}

describe("pencilStyle.validate", () => {
    test("{} gives the defaults", () => {
        expect(pencilStyle.validate({}, "settings")).toEqual(PENCIL_DEFAULTS);
    });
    test("a misspelt or out-of-range setting names its path", () => {
        expect(configError(() => pencilStyle.validate({ nope: 1 }, "settings")).path).toBe(
            "settings.nope",
        );
        expect(
            configError(() => pencilStyle.validate({ shading: { nope: 1 } }, "settings")).path,
        ).toBe("settings.shading.nope");
        expect(
            configError(() => pencilStyle.validate({ shading: { spacing: 0.1 } }, "settings")).path,
        ).toBe("settings.shading.spacing");
    });
    test("passes and shading layers are counts: rounded", () => {
        expect(pencilStyle.integers).toEqual(["passes", "shading.layers"]);
        const s = pencilStyle.validate({ passes: 1.6, shading: { layers: 2.4 } }, "s");
        expect(s.passes).toBe(2);
        expect(s.shading.layers).toBe(2);
    });
    test("width is the importer's line width", () => {
        expect(pencilStyle.lineWidth(pencilStyle.validate({ width: 2 }, "s"))).toBe(2);
    });
});

describe("pencilForSize", () => {
    const s = PENCIL_DEFAULTS;
    test("no size and 20 px: the settings as given", () => {
        expect(pencilForSize(s, undefined)).toEqual(s);
        expect(pencilForSize(s, 20)).toEqual(s);
    });
    test("16 px: two passes, one layer, wobble × 0.6, spacing × 1.8", () => {
        const p = pencilForSize(s, 16);
        expect(p.passes).toBe(2);
        expect(p.shading.layers).toBe(1);
        expect(p.wobble).toBeCloseTo(s.wobble * 0.6, 10);
        expect(p.shading.spacing).toBeCloseTo(s.shading.spacing * 1.8, 10);
        expect(p.width).toBe(s.width);
        expect(p.shading.angle).toBe(s.shading.angle);
        // never more passes or layers than set
        const one = pencilForSize({ ...s, passes: 1 }, 16);
        expect(one.passes).toBe(1);
    });
    test("18 px: half way, passes and layers kept", () => {
        const p = pencilForSize(s, 18);
        expect(p.passes).toBe(3);
        expect(p.shading.layers).toBe(2);
        expect(p.wobble).toBeCloseTo(s.wobble * 0.8, 10);
        expect(p.shading.spacing).toBeCloseTo(s.shading.spacing * 1.4, 10);
    });
});
