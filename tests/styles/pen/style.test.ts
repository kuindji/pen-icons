import { describe, expect, test } from "bun:test";
import { ConfigError } from "../../../src/config/errors.js";
import type { Art } from "../../../src/geom/types.js";
import type { Style } from "../../../src/styles/types.js";
import { bindStyle, STYLE_NAMES } from "../../../src/styles/index.js";
import { ICON_PEN, penBody } from "../../../src/styles/pen/render.js";
import { PEN_DEFAULTS, penForSize, penStyle } from "../../../src/styles/pen/style.js";

function configError(f: () => unknown): ConfigError {
    try {
        f();
    } catch (e) {
        if (e instanceof ConfigError) return e;
        throw e;
    }
    throw new Error("expected a ConfigError");
}

const art: Art = {
    bodies: [
        [
            [4, 4],
            [20, 4],
            [20, 20],
            [4, 20],
        ],
    ],
    lines: [
        {
            pts: [
                [6, 12],
                [18, 12],
            ],
            w: 1.75,
        },
    ],
};

describe("penStyle.validate", () => {
    test("an empty object is the defaults", () => {
        expect(penStyle.validate({}, "settings")).toEqual(PEN_DEFAULTS);
        expect(penStyle.validate(undefined, "settings")).toEqual(PEN_DEFAULTS);
    });

    test("a partial hatch keeps the other hatch defaults", () => {
        expect(penStyle.validate({ hatch: { angle: 45 } }, "settings")).toEqual({
            ...PEN_DEFAULTS,
            hatch: { ...PEN_DEFAULTS.hatch, angle: 45 },
        });
    });

    test("errors name the key path", () => {
        expect(configError(() => penStyle.validate({ wobbel: 1 }, "settings")).path).toBe(
            "settings.wobbel",
        );
        const range = configError(() => penStyle.validate({ hatch: { angle: 200 } }, "settings"));
        expect(range.path).toBe("settings.hatch.angle");
        expect(range.message).toContain("settings.hatch.angle");
        expect(configError(() => penStyle.validate({ wobble: "1" }, "settings")).path).toBe(
            "settings.wobble",
        );
        expect(configError(() => penStyle.validate({ wobble: NaN }, "settings")).path).toBe(
            "settings.wobble",
        );
        expect(configError(() => penStyle.validate({ hatch: 3 }, "settings")).path).toBe(
            "settings.hatch",
        );
        expect(configError(() => penStyle.validate({ hatch: { sp: 1 } }, "s")).path).toBe(
            "s.hatch.sp",
        );
        expect(configError(() => penStyle.validate([], "settings")).path).toBe("settings");
        expect(configError(() => penStyle.validate({ wobble: undefined }, "settings")).path).toBe(
            "settings.wobble",
        );
        expect(configError(() => penStyle.validate({ hatch: undefined }, "settings")).path).toBe(
            "settings.hatch",
        );
    });

    test("an object with its own prototype is not settings, and its inherited values are never read", () => {
        const raw: unknown = Object.create({ wobble: 0.9 });
        expect(() => penStyle.validate(raw, "settings")).toThrow("settings: must be an object");
        const getter: unknown = Object.create({
            get wobble(): number {
                throw new Error("getter ran");
            },
        });
        expect(() => penStyle.validate(getter, "settings")).toThrow("settings: must be an object");
        expect(() => penStyle.validate(new Map([["wobble", 0.9]]), "settings")).toThrow(
            "settings: must be an object",
        );
        expect(
            penStyle.validate(Object.assign(Object.create(null), { wobble: 0.5 }), "settings")
                .wobble,
        ).toBe(0.5);
    });
});

test("a style's own name is any string", () => {
    const ink: Style<typeof PEN_DEFAULTS> = { ...penStyle, name: "ink" };
    expect(ink.name).toBe("ink");
});

describe("penForSize", () => {
    test("no size is the icon pen", () => {
        expect(penForSize(PEN_DEFAULTS, undefined)).toEqual({ ...ICON_PEN, lineScale: 1 });
        expect(penForSize(PEN_DEFAULTS, 24)).toEqual({ ...ICON_PEN, lineScale: 1 });
    });

    test("at 16 and below, the light pen with sparser, fainter hatching; at 14 and below, no second pass", () => {
        for (const size of [16, 14, 12]) {
            const pen = penForSize(PEN_DEFAULTS, size);
            expect(Math.abs(pen.outline - 1.15)).toBeLessThan(1e-9);
            expect(pen.lineW).toBeCloseTo(1.3, 12);
            expect(pen.lineScale).toBeCloseTo(1.3 / 1.75, 12);
            expect(pen.second).toBe(size > 14 ? 0.7 : 0);
            expect(pen.amp).toBeCloseTo(0.16, 12);
            expect(pen.hatch.sp).toBeCloseTo(2.8, 12);
            expect(pen.hatch.o).toBeCloseTo(0.5, 12);
            expect(pen.hatch.w).toBeCloseTo(0.42, 12);
            expect(pen.hatch.frac).toBeCloseTo(0.5, 12);
        }
    });

    test("between, interpolated, with the second pass kept", () => {
        const pen = penForSize(PEN_DEFAULTS, 18);
        expect(pen.outline).toBeGreaterThan(1.15);
        expect(pen.outline).toBeLessThan(1.6);
        expect(pen.hatch.sp).toBeGreaterThan(1.5);
        expect(pen.hatch.sp).toBeLessThan(2.8);
        expect(pen.second).toBe(0.7);
    });
});

describe("bindStyle", () => {
    test("pen draws through penBody", () => {
        const ctx = { seed: "s/lucide/x", size: 16, idPrefix: "p" };
        const bound = bindStyle("pen", {});
        expect(bound.name).toBe("pen");
        expect(bound.lineWidth).toBe(1.75);
        expect(bound.draw(art, ctx)).toBe(
            penBody(art, {
                seed: ctx.seed,
                idPrefix: ctx.idPrefix,
                pen: penForSize(PEN_DEFAULTS, ctx.size),
            }),
        );
    });

    test("settings reach the drawing", () => {
        expect(bindStyle("pen", { lineWidth: 2 }).lineWidth).toBe(2);
        expect(bindStyle("pen", { wobble: 0.5 }).settings).toEqual({
            ...PEN_DEFAULTS,
            wobble: 0.5,
        });
    });

    test("an unknown style names `style`; settings errors carry the prefix", () => {
        expect(STYLE_NAMES).toEqual(["pen"]);
        expect(configError(() => bindStyle("ink", {})).path).toBe("style");
        expect(configError(() => bindStyle("pen", { wobbel: 1 })).path).toBe("settings.wobbel");
        expect(configError(() => bindStyle("pen", { wobbel: 1 }, "x.settings")).path).toBe(
            "x.settings.wobbel",
        );
    });
});
