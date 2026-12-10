// The Brush style: public settings, their ranges, and the brush at each size.

import type { Style } from "../types.js";
import { lerp, smallness } from "../shared/size.js";
import { type RangeTree, settingsValidator } from "../validate.js";
import { type Brush, brushBody, brushWork } from "./render.js";

export interface BrushSettings {
    /** The stroke width for a source stroke of 2. */
    width: number;
    /** How far the width drifts along a stroke (0: even). */
    pressure: number;
    /** The length of an open stroke's tapers, in units (the end's is longer). */
    taper: number;
    /** The brush's drift. */
    wobble: number;
    /** A body's wash opacity (0: none). */
    wash: number;
}

export const BRUSH_DEFAULTS: BrushSettings = {
    width: 2.2,
    pressure: 0.55,
    taper: 1.6,
    wobble: 0.14,
    wash: 0.22,
};

export const BRUSH_RANGES: RangeTree<BrushSettings> = {
    width: [0.5, 4],
    pressure: [0, 1],
    taper: [0, 4],
    wobble: [0, 1],
    wash: [0, 1],
};

/** The small form, as factors of the settings, in full at 16 px and below. */
const SMALL = { pressure: 0.4, taper: 0.4, wobble: 0.6, widthScale: 0.9 };

/** The renderer's brush for a drawing at `size` pixels. */
export function brushForSize(s: BrushSettings, size: number | undefined): Brush {
    const t = smallness(size);
    return {
        width: s.width,
        pressure: lerp(s.pressure, s.pressure * SMALL.pressure, t),
        taper: lerp(s.taper, s.taper * SMALL.taper, t),
        wobble: lerp(s.wobble, s.wobble * SMALL.wobble, t),
        wash: s.wash,
        widthScale: lerp(1, SMALL.widthScale, t),
    };
}

export const brushStyle: Style<BrushSettings> = {
    name: "brush",
    animation: "boil",
    defaults: BRUSH_DEFAULTS,
    ranges: BRUSH_RANGES,
    integers: [],
    validate: settingsValidator(BRUSH_DEFAULTS, BRUSH_RANGES, []),
    lineWidth: (s) => s.width,
    draw: (art, s, ctx) =>
        brushBody(art, { seed: ctx.seed, idPrefix: ctx.idPrefix, p: brushForSize(s, ctx.size) }),
    work: (art, s, size) => brushWork(art, brushForSize(s, size)),
};
