import { describe, expect, test } from "bun:test";
import { ICON_PEN, type Art, type P, type Pen, penBody } from "../../../src/index.js";

const circle: P[] = Array.from({ length: 40 }, (_, i): P => {
    const a = (i / 40) * 2 * Math.PI;
    return [12 + 6 * Math.cos(a), 12 + 6 * Math.sin(a)];
});
const BODY: Art = { bodies: [circle] };
const draw = (art: Art, pen: Pen = ICON_PEN, seed = "x/pen"): string =>
    penBody(art, { seed, idPrefix: "p-x", pen });

describe("penBody", () => {
    test("prefixes every id and reference", () => {
        const out = draw(BODY);
        expect(out).toContain('id="p-x-');
        const refs = [...out.matchAll(/url\(#([^)]*)\)/g)].map((m) => m[1]);
        expect(refs.length).toBeGreaterThan(0);
        for (const r of refs) expect(r?.startsWith("p-x-")).toBe(true);
    });

    test("is deterministic in its seed", () => {
        expect(draw(BODY)).toBe(draw(BODY));
        expect(draw(BODY, ICON_PEN, "y/pen")).not.toBe(draw(BODY));
    });

    test("second: 0 drops the second pass", () => {
        expect(draw(BODY)).toContain('stroke-opacity="0.45"');
        expect(draw(BODY, { ...ICON_PEN, second: 0 })).not.toContain('stroke-opacity="0.45"');
    });

    test("hatch.frac: 0 drops the hatching only", () => {
        const out = draw(BODY, { ...ICON_PEN, hatch: { ...ICON_PEN.hatch, frac: 0 } });
        expect(out).not.toContain("<clipPath");
        expect(out).not.toContain('stroke-opacity="0.7"');
        expect(out).toContain('stroke-opacity="0.45"');
    });

    test("an art's own hatch fraction replaces the pen's", () => {
        const rectX = (out: string): string | undefined => /<rect x="([^"]*)"/.exec(out)?.[1];
        expect(rectX(draw({ ...BODY, hatch: 1 }))).toBe("6");
        expect(
            draw({ ...BODY, hatch: 1 }, { ...ICON_PEN, hatch: { ...ICON_PEN.hatch, frac: 0 } }),
        ).not.toContain("<clipPath");
    });

    test("lineScale scales lines that set their width; lineW draws the others", () => {
        const pts: P[] = [
            [4, 4],
            [20, 4],
        ];
        expect(draw({ lines: [{ pts, w: 2 }] }, { ...ICON_PEN, lineScale: 0.5 })).toContain(
            'stroke-width="1"',
        );
        expect(draw({ lines: [{ pts }] })).toContain(`stroke-width="${ICON_PEN.lineW}"`);
    });

    test("resamples by the portable hypot at an engine-sensitive boundary", () => {
        const out = draw({
            lines: [
                {
                    pts: [
                        [0, 0],
                        [0.275, 0.7778174593052023],
                    ],
                },
            ],
        });
        const d = /d="([^"]*)"/.exec(out)?.[1] ?? "";
        expect(d.match(/C/g)?.length).toBe(2);
    });

    test("non-positive or non-finite hatch spacing throws when hatching is active, not when frac is 0", () => {
        for (const sp of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
            expect(() => draw(BODY, { ...ICON_PEN, hatch: { ...ICON_PEN.hatch, sp } })).toThrow(
                RangeError,
            );
            expect(() =>
                draw(BODY, { ...ICON_PEN, hatch: { ...ICON_PEN.hatch, sp, frac: 0 } }),
            ).not.toThrow();
        }
    });
});
