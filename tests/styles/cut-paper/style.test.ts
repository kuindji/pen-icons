import { describe, expect, test } from "bun:test";
import { ConfigError } from "../../../src/config/errors.js";
import {
    CUT_PAPER_DEFAULTS,
    cutPaperForSize,
    cutPaperStyle,
} from "../../../src/styles/cut-paper/style.js";

function configError(f: () => unknown): ConfigError {
    try {
        f();
    } catch (e) {
        if (e instanceof ConfigError) return e;
        throw e;
    }
    throw new Error("expected a ConfigError");
}

describe("cutPaperStyle.validate", () => {
    test("{} gives the defaults", () => {
        expect(cutPaperStyle.validate({}, "settings")).toEqual(CUT_PAPER_DEFAULTS);
    });
    test("a misspelt or out-of-range setting names its path", () => {
        expect(configError(() => cutPaperStyle.validate({ nope: 1 }, "settings")).path).toBe(
            "settings.nope",
        );
        expect(
            configError(() => cutPaperStyle.validate({ shadow: { nope: 1 } }, "settings")).path,
        ).toBe("settings.shadow.nope");
        expect(
            configError(() => cutPaperStyle.validate({ shadow: { x: -3.5 } }, "settings")).path,
        ).toBe("settings.shadow.x");
        expect(configError(() => cutPaperStyle.validate({ tilt: 21 }, "settings")).path).toBe(
            "settings.tilt",
        );
    });
    test("no counts: nothing is rounded", () => {
        expect(cutPaperStyle.integers).toEqual([]);
        expect(cutPaperStyle.validate({ tilt: 6.37 }, "s").tilt).toBe(6.37);
    });
    test("width is the importer's line width", () => {
        expect(cutPaperStyle.lineWidth(cutPaperStyle.validate({ width: 3 }, "s"))).toBe(3);
    });
});

describe("cutPaperForSize", () => {
    const s = CUT_PAPER_DEFAULTS;
    test("no size and 20 px: the settings as given", () => {
        expect(cutPaperForSize(s, undefined)).toEqual(s);
        expect(cutPaperForSize(s, 20)).toEqual(s);
    });
    test("16 px: tilt × 0.5, tear × 0.6, shift × 0.6, shadow offset × 0.7", () => {
        const p = cutPaperForSize(s, 16);
        expect(p.tilt).toBeCloseTo(s.tilt * 0.5, 10);
        expect(p.tear).toBeCloseTo(s.tear * 0.6, 10);
        expect(p.shift).toBeCloseTo(s.shift * 0.6, 10);
        expect(p.shadow.x).toBeCloseTo(s.shadow.x * 0.7, 10);
        expect(p.shadow.y).toBeCloseTo(s.shadow.y * 0.7, 10);
        expect(p.shadow.opacity).toBe(s.shadow.opacity);
        expect(p.width).toBe(s.width);
        expect(cutPaperForSize(s, 12)).toEqual(p);
    });
    test("18 px: half way", () => {
        const p = cutPaperForSize(s, 18);
        expect(p.tilt).toBeCloseTo(s.tilt * 0.75, 10);
        expect(p.tear).toBeCloseTo(s.tear * 0.8, 10);
        expect(p.shift).toBeCloseTo(s.shift * 0.8, 10);
        expect(p.shadow.x).toBeCloseTo(s.shadow.x * 0.85, 10);
        expect(p.shadow.y).toBeCloseTo(s.shadow.y * 0.85, 10);
    });
});
