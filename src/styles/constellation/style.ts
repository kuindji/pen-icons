// The Constellation style: public settings, their ranges, and the constellation at each size.

import type { Style } from "../types.js";
import { lerp, smallness } from "../shared/size.js";
import { type RangeTree, settingsValidator } from "../validate.js";
import { type Constellation, constellationBody, constellationWork } from "./render.js";

export interface ConstellationSettings {
    /** The importer's line width for a source stroke of 2; a stroke's link is `link.width` × its width. */
    width: number;
    /** The simplification's tolerance, in units: larger keeps fewer key points (fewer stars). */
    detail: number;
    /** A key point's star radius (each seeded 0.75–1.25 × this). */
    star: number;
    link: {
        /** The joining line's width, as a share of its stroke's width. */
        width: number;
        opacity: number;
    };
    /** The fill opacity of fills and filled bodies. */
    tint: number;
}

export const CONSTELLATION_DEFAULTS: ConstellationSettings = {
    width: 1.0,
    detail: 0.7,
    star: 1.1,
    link: { width: 0.6, opacity: 0.75 },
    tint: 0.25,
};

export const CONSTELLATION_RANGES: RangeTree<ConstellationSettings> = {
    width: [0.3, 3],
    detail: [0.2, 3],
    star: [0.3, 3],
    link: { width: [0.1, 1.5], opacity: [0, 1] },
    tint: [0, 0.6],
};

const INTEGERS: string[] = [];

/**
 * The small form, in full at 16 px and below: fewer key points, bigger stars, heavier links (their opacity raised
 * to at least 0.85, unless set to 0: links set off stay off), a stronger tint (at most the tint's own maximum).
 */
const SMALL = { detail: 1.3, star: 1.25, linkWidth: 1.8, linkOpacity: 0.85, tint: 1.4 };

/** The renderer's constellation for a drawing at `size` pixels. */
export function constellationForSize(
    s: ConstellationSettings,
    size: number | undefined,
): Constellation {
    const t = smallness(size);
    return {
        width: s.width,
        detail: lerp(s.detail, s.detail * SMALL.detail, t),
        star: lerp(s.star, s.star * SMALL.star, t),
        link: {
            width: lerp(s.link.width, s.link.width * SMALL.linkWidth, t),
            opacity: lerp(
                s.link.opacity,
                s.link.opacity > 0 ? Math.max(s.link.opacity, SMALL.linkOpacity) : 0,
                t,
            ),
        },
        tint: lerp(s.tint, Math.min(0.6, s.tint * SMALL.tint), t),
    };
}

export const constellationStyle: Style<ConstellationSettings> = {
    name: "constellation",
    animation: "twinkle",
    defaults: CONSTELLATION_DEFAULTS,
    ranges: CONSTELLATION_RANGES,
    integers: INTEGERS,
    validate: settingsValidator(CONSTELLATION_DEFAULTS, CONSTELLATION_RANGES, INTEGERS),
    lineWidth: (s) => s.width,
    draw: (art, s, ctx) =>
        constellationBody(art, {
            seed: ctx.seed,
            idPrefix: ctx.idPrefix,
            p: constellationForSize(s, ctx.size),
            animated: ctx.animated === true,
        }),
    work: (art, s, size) => constellationWork(art, constellationForSize(s, size)),
};
