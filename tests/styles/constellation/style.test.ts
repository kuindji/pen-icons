import { describe, expect, test } from "bun:test";
import { ConfigError } from "../../../src/config/errors.js";
import {
    CONSTELLATION_DEFAULTS,
    constellationForSize,
    constellationStyle,
} from "../../../src/styles/constellation/style.js";

function configError(f: () => unknown): ConfigError {
    try {
        f();
    } catch (e) {
        if (e instanceof ConfigError) return e;
        throw e;
    }
    throw new Error("expected a ConfigError");
}

describe("constellationStyle.validate", () => {
    test("{} gives the defaults", () => {
        expect(constellationStyle.validate({}, "settings")).toEqual(CONSTELLATION_DEFAULTS);
    });
    test("a misspelt or out-of-range setting names its path", () => {
        expect(configError(() => constellationStyle.validate({ nope: 1 }, "settings")).path).toBe(
            "settings.nope",
        );
        expect(
            configError(() => constellationStyle.validate({ link: { nope: 1 } }, "settings")).path,
        ).toBe("settings.link.nope");
        expect(
            configError(() => constellationStyle.validate({ link: { opacity: 1.2 } }, "settings"))
                .path,
        ).toBe("settings.link.opacity");
        expect(
            configError(() => constellationStyle.validate({ detail: 0.1 }, "settings")).path,
        ).toBe("settings.detail");
    });
    test("no counts: nothing is rounded", () => {
        expect(constellationStyle.integers).toEqual([]);
        expect(constellationStyle.validate({ star: 1.37 }, "s").star).toBe(1.37);
    });
    test("width is the importer's line width", () => {
        expect(constellationStyle.lineWidth(constellationStyle.validate({ width: 2 }, "s"))).toBe(
            2,
        );
    });
});

describe("constellationForSize", () => {
    const s = CONSTELLATION_DEFAULTS;
    test("no size and 20 px: the settings as given", () => {
        expect(constellationForSize(s, undefined)).toEqual(s);
        expect(constellationForSize(s, 20)).toEqual(s);
    });
    test("16 px: detail × 1.3, star × 1.25, link width × 1.8, link opacity 0.85, tint × 1.4", () => {
        const p = constellationForSize(s, 16);
        expect(p.detail).toBeCloseTo(s.detail * 1.3, 10);
        expect(p.star).toBeCloseTo(s.star * 1.25, 10);
        expect(p.link.width).toBeCloseTo(s.link.width * 1.8, 10);
        expect(p.link.opacity).toBeCloseTo(0.85, 10);
        expect(
            constellationForSize({ ...s, link: { width: 0.5, opacity: 0.7 } }, 16).link.opacity,
        ).toBeCloseTo(0.85, 10);
        expect(p.width).toBe(s.width);
        expect(p.tint).toBeCloseTo(s.tint * 1.4, 10);
        expect(constellationForSize({ ...s, tint: 0.6 }, 16).tint).toBe(0.6);
        // raised by the same factor, at most 1; an invisible link stays invisible
        expect(
            constellationForSize({ ...s, link: { width: 0.5, opacity: 1 } }, 16).link.opacity,
        ).toBe(1);
        expect(
            constellationForSize({ ...s, link: { width: 0.5, opacity: 0 } }, 16).link.opacity,
        ).toBe(0);
    });
    test("18 px: half way", () => {
        const p = constellationForSize(s, 18);
        expect(p.detail).toBeCloseTo(s.detail * 1.15, 10);
        expect(p.star).toBeCloseTo(s.star * 1.125, 10);
        expect(p.link.width).toBeCloseTo(s.link.width * 1.4, 10);
        expect(p.link.opacity).toBeCloseTo((s.link.opacity + 0.85) / 2, 10);
        expect(p.tint).toBeCloseTo(s.tint * 1.2, 10);
    });
});

describe("constellationForSize review", () => {
    test("16 px raises link opacity to 0.85 (never lowers it; links set off stay off)", () => {
        const s = CONSTELLATION_DEFAULTS;
        const at = (o: number, size: number): number =>
            constellationForSize({ ...s, link: { ...s.link, opacity: o } }, size).link.opacity;
        expect(at(0.75, 16)).toBeCloseTo(0.85, 10);
        expect(at(0.75, 18)).toBeCloseTo(0.8, 10);
        expect(at(0.95, 16)).toBeCloseTo(0.95, 10);
        expect(at(0, 16)).toBe(0);
    });
});
