// The Stamp style: public settings, their ranges, and the stamp at each size.

import type { Style } from "../types.js";
import { lerp, smallness } from "../shared/size.js";
import { type RangeTree, settingsValidator } from "../validate.js";
import { type Stamp, stampBody, stampWork } from "./render.js";

export interface StampSettings {
    /** Stroke width for a source stroke of 2. */
    width: number;
    /** Roughness of the stroke edges, in units. */
    wear: number;
    /** Speckles over the box. */
    speckles: number;
    /** The largest speckle's radius (each seeded 0.55–1 × it). */
    speck: number;
    /** The pale patch's strength (0: none). */
    patch: number;
}

export const STAMP_DEFAULTS: StampSettings = {
    width: 2.4,
    wear: 0.22,
    speckles: 140,
    speck: 0.4,
    patch: 0.35,
};

export const STAMP_RANGES: RangeTree<StampSettings> = {
    width: [0.5, 4],
    wear: [0, 1],
    speckles: [0, 400],
    speck: [0.1, 1.5],
    patch: [0, 1],
};

const INTEGERS = ["speckles"];

/** The small form's factors, in full at 16 px and below. */
const SMALL = { speckles: 0.3, speck: 1.5, patch: 0.55, wear: 0.55 };

/** The renderer's stamp for a drawing at `size` pixels: fewer, larger speckles, a fainter patch, less wear when small. */
export function stampForSize(s: StampSettings, size: number | undefined): Stamp {
    const t = smallness(size);
    return {
        width: s.width,
        wear: lerp(s.wear, s.wear * SMALL.wear, t),
        speckles: Math.round(lerp(s.speckles, s.speckles * SMALL.speckles, t)),
        speck: lerp(s.speck, s.speck * SMALL.speck, t),
        patch: lerp(s.patch, s.patch * SMALL.patch, t),
    };
}

export const stampStyle: Style<StampSettings> = {
    name: "stamp",
    animation: "boil",
    defaults: STAMP_DEFAULTS,
    ranges: STAMP_RANGES,
    integers: INTEGERS,
    validate: settingsValidator(STAMP_DEFAULTS, STAMP_RANGES, INTEGERS),
    lineWidth: (s) => s.width,
    draw: (art, s, ctx) =>
        stampBody(art, { seed: ctx.seed, idPrefix: ctx.idPrefix, p: stampForSize(s, ctx.size) }),
    work: (art, s, size) => stampWork(art, stampForSize(s, size)),
};
