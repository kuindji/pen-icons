// The Rough style: public settings, their ranges, and the sketch at each size.

import type { Style } from "../types.js";
import { isSmall, lerp, smallness } from "../shared/size.js";
import { type RangeTree, settingsValidator } from "../validate.js";
import { type Rough, roughBody, roughWork } from "./render.js";

export interface RoughSettings {
    /** The first pass's width for a source stroke of 2. */
    width: number;
    /** Passes per stroke; each later one at 0.7 × width. */
    passes: number;
    /** The passes' jitter. */
    roughness: number;
    /** The mean overshoot of an open end, in units. */
    overshoot: number;
    scribble: {
        /** The zig-zag's direction in degrees. */
        angle: number;
        /** Between the zig-zag's turns. */
        spacing: number;
        width: number;
        opacity: number;
    };
}

export const ROUGH_DEFAULTS: RoughSettings = {
    width: 1.2,
    passes: 2,
    roughness: 0.6,
    overshoot: 0.55,
    scribble: { angle: 139, spacing: 1.6, width: 0.55, opacity: 0.75 },
};

export const ROUGH_RANGES: RangeTree<RoughSettings> = {
    width: [0.3, 3],
    passes: [1, 3],
    roughness: [0, 1],
    overshoot: [0, 2],
    scribble: {
        angle: [0, 180],
        spacing: [0.5, 5],
        width: [0.1, 1.5],
        opacity: [0, 1],
    },
};

const INTEGERS = ["passes"];

/** The small form, in full at 16 px and below: at most this many passes, that pass's width factor, these factors. */
const SMALL = { passes: 1, width: 1.4, spacing: 1.4, roughness: 0.6, overshoot: 0.6 };

/**
 * The renderer's sketch for a drawing at `size` pixels: one heavier pass and a sparser scribble at 16 px and below.
 */
export function roughForSize(s: RoughSettings, size: number | undefined): Rough {
    const t = smallness(size),
        small = isSmall(size),
        sc = s.scribble;
    return {
        width: s.width,
        // the one pass is heavier, standing in for the passes dropped
        widthScale: small ? SMALL.width : 1,
        passes: small ? Math.min(s.passes, SMALL.passes) : s.passes,
        roughness: lerp(s.roughness, s.roughness * SMALL.roughness, t),
        overshoot: lerp(s.overshoot, s.overshoot * SMALL.overshoot, t),
        scribble: {
            angle: sc.angle,
            spacing: lerp(sc.spacing, sc.spacing * SMALL.spacing, t),
            width: sc.width,
            opacity: sc.opacity,
        },
    };
}

export const roughStyle: Style<RoughSettings> = {
    name: "rough",
    animation: "boil",
    defaults: ROUGH_DEFAULTS,
    ranges: ROUGH_RANGES,
    integers: INTEGERS,
    validate: settingsValidator(ROUGH_DEFAULTS, ROUGH_RANGES, INTEGERS),
    lineWidth: (s) => s.width,
    draw: (art, s, ctx) =>
        roughBody(art, { seed: ctx.seed, idPrefix: ctx.idPrefix, p: roughForSize(s, ctx.size) }),
    work: (art, s, size) => roughWork(art, roughForSize(s, size)),
};
