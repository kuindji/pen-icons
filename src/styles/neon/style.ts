// The Neon style: public settings, their ranges, and the tube at each size.

import type { Style } from "../types.js";
import { lerp, smallness } from "../shared/size.js";
import { type RangeTree, settingsValidator } from "../validate.js";
import { type Neon, neonBody, neonWork } from "./render.js";

export interface NeonSettings {
    /** The tube's diameter for a source stroke of 2. */
    width: number;
    /** The tube's wall: its outline's stroke width (at most 0.4 × the tube's width). */
    wall: number;
    /** The tube breaks where it turns more than this, in degrees. */
    bend: number;
    glow: {
        /** The glow's width, as a multiple of the tube's. */
        width: number;
        opacity: number;
    };
}

export const NEON_DEFAULTS: NeonSettings = {
    width: 2.1,
    wall: 0.5,
    bend: 52,
    glow: { width: 2.6, opacity: 0.13 },
};

export const NEON_RANGES: RangeTree<NeonSettings> = {
    width: [0.8, 4],
    wall: [0.15, 1.5],
    bend: [15, 150],
    glow: { width: [1, 5], opacity: [0, 0.5] },
};

const INTEGERS: string[] = [];

/** The small form, in full at 16 px and below: the wall this much heavier (still capped), the rest kept. */
const SMALL = { wall: 1.3 };

/** The renderer's tube for a drawing at `size` pixels: a heavier wall, a narrower hollow, at 16 px and below. */
export function neonForSize(s: NeonSettings, size: number | undefined): Neon {
    const t = smallness(size);
    return {
        width: s.width,
        wall: lerp(s.wall, s.wall * SMALL.wall, t),
        bend: s.bend,
        glow: { width: s.glow.width, opacity: s.glow.opacity },
    };
}

export const neonStyle: Style<NeonSettings> = {
    name: "neon",
    animation: "flicker",
    defaults: NEON_DEFAULTS,
    ranges: NEON_RANGES,
    integers: INTEGERS,
    validate: settingsValidator(NEON_DEFAULTS, NEON_RANGES, INTEGERS),
    lineWidth: (s) => s.width,
    draw: (art, s, ctx) =>
        neonBody(art, {
            seed: ctx.seed,
            idPrefix: ctx.idPrefix,
            p: neonForSize(s, ctx.size),
            animated: ctx.animated === true,
        }),
    work: (art, s, size) => neonWork(art, neonForSize(s, size)),
};
