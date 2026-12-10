// The Dry brush style: public settings, their ranges, and the brush at each size.

import type { Style } from "../types.js";
import { isSmall, lerp, smallness } from "../shared/size.js";
import { type RangeTree, settingsValidator } from "../validate.js";
import { type DryBrush, dryBrushBody, dryBrushWork } from "./render.js";

export interface DryBrushSettings {
    /** The stroke width for a source stroke of 2. */
    width: number;
    /** Bristle fibres per stroke. */
    fibres: number;
    /** How early the fibres start and how broken they get. */
    dryness: number;
    /** The fraction of a closed loop left open (±0.04 seeded). */
    gap: number;
    /** The gesture's drift. */
    wobble: number;
}

export const DRY_BRUSH_DEFAULTS: DryBrushSettings = {
    width: 2.4,
    fibres: 5,
    dryness: 0.5,
    gap: 0.1,
    wobble: 0.22,
};

export const DRY_BRUSH_RANGES: RangeTree<DryBrushSettings> = {
    width: [0.5, 4],
    fibres: [0, 9],
    dryness: [0, 1],
    gap: [0, 0.3],
    wobble: [0, 1],
};

const INTEGERS = ["fibres"];

/** The taper's length in units, full and small. */
const TAPER = { full: 1.4, small: 0.6 };
/** The small form, as factors of the settings, in full at 16 px and below. */
const SMALL = { gap: 0.6, wobble: 0.55 };

/** The renderer's dry brush for a drawing at `size` pixels: no fibres at 16 px and below. */
export function dryBrushForSize(s: DryBrushSettings, size: number | undefined): DryBrush {
    const t = smallness(size);
    return {
        width: s.width,
        fibres: isSmall(size) ? 0 : s.fibres,
        dryness: s.dryness,
        gap: lerp(s.gap, s.gap * SMALL.gap, t),
        wobble: lerp(s.wobble, s.wobble * SMALL.wobble, t),
        taper: lerp(TAPER.full, TAPER.small, t),
    };
}

export const dryBrushStyle: Style<DryBrushSettings> = {
    name: "dry-brush",
    animation: "boil",
    defaults: DRY_BRUSH_DEFAULTS,
    ranges: DRY_BRUSH_RANGES,
    integers: INTEGERS,
    validate: settingsValidator(DRY_BRUSH_DEFAULTS, DRY_BRUSH_RANGES, INTEGERS),
    lineWidth: (s) => s.width,
    draw: (art, s, ctx) =>
        dryBrushBody(art, {
            seed: ctx.seed,
            idPrefix: ctx.idPrefix,
            p: dryBrushForSize(s, ctx.size),
        }),
    work: (art, s, size) => dryBrushWork(art, dryBrushForSize(s, size)),
};
