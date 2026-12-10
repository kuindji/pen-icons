// The Spatter style: public settings, their ranges, and the spray at each size.

import type { Style } from "../types.js";
import { lerp, smallness } from "../shared/size.js";
import { type RangeTree, settingsValidator } from "../validate.js";
import { type Spatter, spatterBody, spatterWork } from "./render.js";

export interface SpatterSettings {
    /** The stroke width for a source stroke of 2. */
    width: number;
    /** The core line's width, as a share of the stroke width. */
    core: number;
    /** The halo's reach, as a multiple of the stroke width. */
    spread: number;
    /** Halo droplets per unit of stroke length. */
    density: number;
    /** The largest droplet's radius (sizes skew small). */
    drop: number;
    /** The droplets' opacity. */
    opacity: number;
    body: {
        /** Spray droplets per unit² of an unfilled body's sprayed part. */
        density: number;
        /** The sprayed fraction of a body's width, from its right-hand edge. */
        coverage: number;
    };
}

export const SPATTER_DEFAULTS: SpatterSettings = {
    width: 1.6,
    core: 0.7,
    spread: 1.8,
    density: 6,
    drop: 0.42,
    opacity: 0.8,
    body: { density: 1.6, coverage: 0.55 },
};

export const SPATTER_RANGES: RangeTree<SpatterSettings> = {
    width: [0.3, 3],
    core: [0.3, 1],
    spread: [0.3, 4],
    density: [0, 24],
    drop: [0.05, 1],
    opacity: [0, 1],
    body: { density: [0, 12], coverage: [0, 1] },
};

const INTEGERS: string[] = [];

/** The small form, in full at 16 px and below: these factors (the core capped at the full stroke). */
const SMALL = { core: 1.2, density: 0.4, drop: 1.4, spread: 0.65 };

/** The renderer's spray for a drawing at `size` pixels: a thicker core and fewer, larger droplets at 16 px and below. */
export function spatterForSize(s: SpatterSettings, size: number | undefined): Spatter {
    const t = smallness(size);
    return {
        width: s.width,
        core: lerp(s.core, Math.min(1, s.core * SMALL.core), t),
        spread: lerp(s.spread, s.spread * SMALL.spread, t),
        density: lerp(s.density, s.density * SMALL.density, t),
        drop: lerp(s.drop, s.drop * SMALL.drop, t),
        opacity: s.opacity,
        body: { density: s.body.density, coverage: s.body.coverage },
    };
}

export const spatterStyle: Style<SpatterSettings> = {
    name: "spatter",
    animation: "boil",
    defaults: SPATTER_DEFAULTS,
    ranges: SPATTER_RANGES,
    integers: INTEGERS,
    validate: settingsValidator(SPATTER_DEFAULTS, SPATTER_RANGES, INTEGERS),
    lineWidth: (s) => s.width,
    draw: (art, s, ctx) =>
        spatterBody(art, {
            seed: ctx.seed,
            idPrefix: ctx.idPrefix,
            p: spatterForSize(s, ctx.size),
        }),
    work: (art, s, size) => spatterWork(art, spatterForSize(s, size)),
};
