import { describe, expect, test } from "bun:test";
import { ConfigError } from "../../../src/config/errors.js";
import {
    PIXELATE_DEFAULTS,
    pixelateForSize,
    pixelateStyle,
} from "../../../src/styles/pixelate/style.js";

function configError(f: () => unknown): ConfigError {
    try {
        f();
    } catch (e) {
        if (e instanceof ConfigError) return e;
        throw e;
    }
    throw new Error("expected a ConfigError");
}

describe("pixelateStyle.validate", () => {
    test("{} gives the defaults", () => {
        expect(pixelateStyle.validate({}, "settings")).toEqual(PIXELATE_DEFAULTS);
    });
    test("a misspelt or out-of-range setting names its path", () => {
        expect(configError(() => pixelateStyle.validate({ nope: 1 }, "settings")).path).toBe(
            "settings.nope",
        );
        expect(configError(() => pixelateStyle.validate({ grid: 49 }, "settings")).path).toBe(
            "settings.grid",
        );
        expect(configError(() => pixelateStyle.validate({ coverage: 0 }, "settings")).path).toBe(
            "settings.coverage",
        );
        expect(configError(() => pixelateStyle.validate({ width: 4.1 }, "settings")).path).toBe(
            "settings.width",
        );
    });
    test("grid is a count: rounded", () => {
        expect(pixelateStyle.integers).toEqual(["grid"]);
        expect(pixelateStyle.validate({ grid: 12.6 }, "s").grid).toBe(13);
    });
    test("width is the importer's line width", () => {
        expect(pixelateStyle.lineWidth(pixelateStyle.validate({ width: 3 }, "s"))).toBe(3);
    });
});

describe("pixelateForSize", () => {
    test("no small form: the settings unchanged at no size, 16 and 18 px", () => {
        const s = { width: 1.5, grid: 20, coverage: 0.6 };
        for (const size of [undefined, 16, 18]) expect(pixelateForSize(s, size)).toEqual(s);
        expect(pixelateForSize(PIXELATE_DEFAULTS, 16)).toEqual({ ...PIXELATE_DEFAULTS });
    });
});
