// The Pencil style: public settings, their ranges, and the pencil at each size.

import type { Style } from "../types.js";
import { isSmall, lerp, smallness } from "../shared/size.js";
import { type RangeTree, settingsValidator } from "../validate.js";
import { type Pencil, pencilBody, pencilWork } from "./render.js";

export interface PencilSettings {
    /** The pass width for a source stroke of 2. */
    width: number;
    /** Passes per line. */
    passes: number;
    /** Each pass's drift. */
    wobble: number;
    shading: {
        /** The first layer's angle in degrees; each further layer turns 30° more. */
        angle: number;
        /** Between shading strokes. */
        spacing: number;
        /** Layers of shading. */
        layers: number;
        /** The shading strokes' width. */
        width: number;
        opacity: number;
        /** The shaded fraction of a body's width, from its right-hand edge. */
        coverage: number;
    };
}

export const PENCIL_DEFAULTS: PencilSettings = {
    width: 0.85,
    passes: 3,
    wobble: 0.28,
    shading: { angle: 65, spacing: 0.9, layers: 2, width: 0.45, opacity: 0.32, coverage: 0.6 },
};

export const PENCIL_RANGES: RangeTree<PencilSettings> = {
    width: [0.3, 3],
    passes: [1, 4],
    wobble: [0, 1],
    shading: {
        angle: [0, 180],
        spacing: [0.4, 4],
        layers: [1, 3],
        width: [0.1, 1.5],
        opacity: [0, 1],
        coverage: [0, 1],
    },
};

const INTEGERS = ["passes", "shading.layers"];

/** The small form, in full at 16 px and below: at most this many passes and layers, these factors. */
const SMALL = { passes: 2, layers: 1, wobble: 0.6, spacing: 1.8 };

/** The renderer's pencil for a drawing at `size` pixels: two passes and one shading layer at 16 px and below. */
export function pencilForSize(s: PencilSettings, size: number | undefined): Pencil {
    const t = smallness(size),
        small = isSmall(size),
        h = s.shading;
    return {
        width: s.width,
        passes: small ? Math.min(s.passes, SMALL.passes) : s.passes,
        wobble: lerp(s.wobble, s.wobble * SMALL.wobble, t),
        shading: {
            angle: h.angle,
            spacing: lerp(h.spacing, h.spacing * SMALL.spacing, t),
            layers: small ? Math.min(h.layers, SMALL.layers) : h.layers,
            width: h.width,
            opacity: h.opacity,
            coverage: h.coverage,
        },
    };
}

export const pencilStyle: Style<PencilSettings> = {
    name: "pencil",
    animation: "boil",
    defaults: PENCIL_DEFAULTS,
    ranges: PENCIL_RANGES,
    integers: INTEGERS,
    validate: settingsValidator(PENCIL_DEFAULTS, PENCIL_RANGES, INTEGERS),
    lineWidth: (s) => s.width,
    draw: (art, s, ctx) =>
        pencilBody(art, { seed: ctx.seed, idPrefix: ctx.idPrefix, p: pencilForSize(s, ctx.size) }),
    work: (art, s, size) => pencilWork(art, pencilForSize(s, size)),
};
